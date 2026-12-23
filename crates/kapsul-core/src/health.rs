use chrono::{DateTime, SecondsFormat, Utc};

use crate::apps::{is_system_component_app, match_app_to_usage};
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
}

/// Computes an instant PC Health Summary without triggering a disk junk scan on startup.
pub fn build_pc_health_summary(input: PcHealthBuildInput<'_>) -> PcHealthSummary {
    let now_ms = input
        .now_ms
        .unwrap_or_else(|| Utc::now().timestamp_millis());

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

        let mut days_since_used: Option<u64> = None;
        if let Some(matched) = match_app_to_usage(app, input.usage_items) {
            if matched.is_running_now {
                continue;
            }
            if let Ok(dt) = DateTime::parse_from_rfc3339(&matched.last_seen_at) {
                let elapsed_ms = (now_ms - dt.timestamp_millis()).max(0);
                if elapsed_ms < UNUSED_DAYS_THRESHOLD * DAY_MS {
                    continue;
                }
                days_since_used = Some((elapsed_ms / DAY_MS) as u64);
            }
        }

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
