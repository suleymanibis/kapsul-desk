use std::collections::HashMap;

use chrono::{DateTime, NaiveDate, SecondsFormat, Utc};

use crate::apps::{
    is_app_running_in_processes, is_system_component_app, match_app_to_usage,
    match_app_to_user_assist,
};
use crate::types::{
    AppUsageSummary, HighImpactStartupSummary, InstalledApp, JunkCategoryGroup, JunkScanResult,
    PcHealthStatus, PcHealthSummary, StartupAppEntry, StartupImpact, SystemCriticalLevel,
    UnusedHeavyAppEntry,
};

const DAY_MS: i64 = 86_400_000;
const HEAVY_APP_MIN_BYTES: u64 = 500 * 1024 * 1024; // 500 MB
const UNUSED_DAYS_THRESHOLD: i64 = 60;
const UNUSED_APPS_LIMIT: usize = 12;

const JUNK_WARNING_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GB
const JUNK_ATTENTION_BYTES: u64 = 500 * 1024 * 1024; // 500 MB

pub struct PcHealthBuildInput<'a> {
    pub apps: &'a [InstalledApp],
    pub usage_items: &'a [AppUsageSummary],
    pub startup_apps: &'a [StartupAppEntry],
    pub junk_scan: Option<&'a JunkScanResult>,
    pub last_junk_cleaned_at: Option<&'a str>,
    pub now_ms: Option<i64>,
    pub tracking_since_ms: Option<i64>,
    pub running_processes: &'a [(String, String)],
    pub user_assist_last_used: &'a HashMap<String, i64>,
}

fn parse_install_date_ms(install_date: Option<&str>) -> Option<i64> {
    let raw = install_date?.trim();
    if raw.len() < 10 {
        return None;
    }
    let date = NaiveDate::parse_from_str(&raw[..10], "%Y-%m-%d").ok()?;
    date.and_hms_opt(0, 0, 0).map(|dt| dt.and_utc().timestamp_millis())
}

/// Computes an instant PC Health Summary without triggering a disk junk scan on startup.
/// Never falsely flags daily-used, recently installed, or newly-tracked apps as "60+ days unused".
pub fn build_pc_health_summary(input: PcHealthBuildInput<'_>) -> PcHealthSummary {
    let now_ms = input
        .now_ms
        .unwrap_or_else(|| Utc::now().timestamp_millis());
    let threshold_ms = UNUSED_DAYS_THRESHOLD * DAY_MS;
    let has_full_60d_tracking = input
        .tracking_since_ms
        .is_some_and(|start_ms| now_ms.saturating_sub(start_ms) >= threshold_ms);

    let mut unused_candidates: Vec<UnusedHeavyAppEntry> = Vec::new();

    for app in input.apps {
        let size_bytes = app.size_bytes.unwrap_or(0);
        if size_bytes < HEAVY_APP_MIN_BYTES {
            continue;
        }
        if app.system_critical_level == SystemCriticalLevel::Critical
            || is_system_component_app(app)
        {
            continue;
        }

        // 1. Currently running apps (either via usage tracker or live process list) are NEVER unused.
        if is_app_running_in_processes(app, input.running_processes) {
            continue;
        }

        // 2. Recently installed apps (< 60 days old) cannot be "60+ days unused".
        if let Some(installed_ms) = parse_install_date_ms(app.install_date.as_deref()) {
            if now_ms.saturating_sub(installed_ms) < threshold_ms {
                continue;
            }
        }

        // 3. Gather the most recent observed usage timestamp across Kapsul usage history AND Windows UserAssist.
        let mut most_recent_ms: Option<i64> = None;
        if let Some(matched) = match_app_to_usage(app, input.usage_items) {
            if matched.is_running_now {
                continue;
            }
            if let Ok(dt) = DateTime::parse_from_rfc3339(&matched.last_seen_at) {
                let ts = dt.timestamp_millis();
                most_recent_ms = Some(most_recent_ms.map_or(ts, |prev| prev.max(ts)));
            }
        }
        if let Some(ua_ts) = match_app_to_user_assist(app, input.user_assist_last_used) {
            most_recent_ms = Some(most_recent_ms.map_or(ua_ts, |prev| prev.max(ua_ts)));
        }

        let days_since_used: Option<u64> = if let Some(last_ms) = most_recent_ms {
            let elapsed_ms = now_ms.saturating_sub(last_ms);
            if elapsed_ms < threshold_ms {
                continue;
            }
            Some((elapsed_ms / DAY_MS) as u64)
        } else {
            // Without a recorded launch timestamp, ONLY classify as 60+ days unused when
            // Kapsul itself has continuously tracked usage for at least 60 days.
            if !has_full_60d_tracking {
                continue;
            }
            None
        };

        unused_candidates.push(UnusedHeavyAppEntry {
            id: app.id.clone(),
            name: app.name.clone(),
            publisher: app.publisher.clone(),
            size_bytes,
            days_since_used,
            category: app.category,
        });
    }

    unused_candidates.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));
    let unused_heavy_total_bytes = unused_candidates.iter().map(|i| i.size_bytes).sum();
    unused_candidates.truncate(UNUSED_APPS_LIMIT);

    let high_impact_startup_apps: Vec<HighImpactStartupSummary> = input
        .startup_apps
        .iter()
        .filter(|e| e.enabled && e.impact == StartupImpact::High)
        .map(|e| HighImpactStartupSummary {
            id: e.id.clone(),
            name: e.name.clone(),
            scope: e.scope,
        })
        .collect();

    let mut pending_junk_bytes = 0u64;
    let mut pending_junk_files = 0usize;
    if let Some(junk) = input.junk_scan {
        for cat in &junk.categories {
            if cat.group.is_none() || cat.group == Some(JunkCategoryGroup::Standard) {
                pending_junk_bytes = pending_junk_bytes.saturating_add(cat.total_size_bytes);
                pending_junk_files = pending_junk_files.saturating_add(cat.file_count);
            }
        }
    }

    let status = if pending_junk_bytes >= JUNK_WARNING_BYTES
        || high_impact_startup_apps.len() >= 4
    {
        PcHealthStatus::Warning
    } else if pending_junk_bytes >= JUNK_ATTENTION_BYTES
        || high_impact_startup_apps.len() >= 2
        || !unused_candidates.is_empty()
    {
        PcHealthStatus::Attention
    } else {
        PcHealthStatus::Good
    };

    let computed_at = DateTime::<Utc>::from_timestamp_millis(now_ms)
        .unwrap_or_else(Utc::now)
        .to_rfc3339_opts(SecondsFormat::Millis, true);

    PcHealthSummary {
        status,
        unused_heavy_apps: unused_candidates,
        unused_heavy_total_bytes,
        high_impact_startup_apps,
        pending_junk_bytes,
        pending_junk_files,
        last_junk_cleaned_at: input.last_junk_cleaned_at.map(String::from),
        computed_at,
    }
}
