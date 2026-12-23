use serde::{Deserialize, Serialize};

use crate::storage::now_iso;
use crate::types::{DesktopGroupKind, PersistedUserData, UpdateState};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticDisplayInfo {
    pub primary: bool,
    pub width: i32,
    pub height: i32,
    pub work_area_width: i32,
    pub work_area_height: i32,
    pub scale_factor: f64,
    pub rotation: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsAppInfo {
    pub version: String,
    pub packaged: bool,
    pub install_mode: String,
    pub electron: String,
    pub chrome: String,
    pub node: String,
    pub v8: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsOsInfo {
    pub platform: String,
    pub release: String,
    pub arch: String,
    pub total_mem_mb: f64,
    pub free_mem_mb: f64,
    pub cpu_count: usize,
    pub uptime_sec: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsProcessMemory {
    pub rss_mb: f64,
    pub heap_used_mb: f64,
    pub heap_total_mb: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsSettingsSummary {
    pub language: String,
    pub theme: String,
    pub desktop_groups_enabled: bool,
    pub desktop_auto_watch: bool,
    pub anti_scramble_enabled: bool,
    pub folder_watch_count: usize,
    pub auto_check_updates: bool,
    pub start_with_windows: bool,
    pub uptime_notify_enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsCounts {
    pub desktop_groups: usize,
    pub private_groups: usize,
    pub todo_widgets: usize,
    pub weather_widgets: usize,
    pub saved_group_profiles: usize,
    pub saved_zone_profiles: usize,
    pub custom_folder_rules: usize,
    pub history_transactions: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsUpdaterSummary {
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsReport {
    pub schema_version: u32,
    pub generated_at: String,
    pub privacy_notice: String,
    pub app: DiagnosticsAppInfo,
    pub os: DiagnosticsOsInfo,
    pub process_memory: DiagnosticsProcessMemory,
    pub displays: Vec<DiagnosticDisplayInfo>,
    pub settings_summary: DiagnosticsSettingsSummary,
    pub counts: DiagnosticsCounts,
    pub updater: DiagnosticsUpdaterSummary,
}

pub struct DiagnosticsBuildParams<'a> {
    pub app_version: &'a str,
    pub packaged: bool,
    pub runtime_engine: &'a str,
    pub webview_version: &'a str,
    pub os_release: &'a str,
    pub total_mem_bytes: u64,
    pub free_mem_bytes: u64,
    pub cpu_count: usize,
    pub uptime_sec: u64,
    pub process_rss_bytes: u64,
    pub user_data: &'a PersistedUserData,
    pub update_state: Option<&'a UpdateState>,
    pub displays: Vec<DiagnosticDisplayInfo>,
}

fn to_mb(bytes: u64) -> f64 {
    ((bytes as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0
}

/// Redacts local user profile paths and `\Users\<username>` segments case-insensitively.
pub fn redact_sensitive_text(
    input: &str,
    home_dir: Option<&str>,
    username: Option<&str>,
) -> String {
    let mut out = input.to_string();
    if let Some(home) = home_dir.filter(|s| !s.is_empty()) {
        out = replace_case_insensitive(&out, home, "<USERPROFILE>");
    }
    if let Some(user) = username.filter(|u| u.len() >= 2) {
        let needle = format!("\\Users\\{user}");
        out = replace_case_insensitive_boundary(&out, &needle, "\\Users\\<REDACTED>");
    }
    out
}

fn replace_case_insensitive(haystack: &str, needle: &str, replacement: &str) -> String {
    let h_lower = haystack.to_lowercase();
    let n_lower = needle.to_lowercase();
    if n_lower.is_empty() {
        return haystack.to_string();
    }
    let mut result = String::with_capacity(haystack.len());
    let mut pos = 0;
    while let Some(rel) = h_lower[pos..].find(&n_lower) {
        let idx = pos + rel;
        result.push_str(&haystack[pos..idx]);
        result.push_str(replacement);
        pos = idx + needle.len();
    }
    result.push_str(&haystack[pos..]);
    result
}

fn replace_case_insensitive_boundary(haystack: &str, needle: &str, replacement: &str) -> String {
    let h_lower = haystack.to_lowercase();
    let n_lower = needle.to_lowercase();
    if n_lower.is_empty() {
        return haystack.to_string();
    }
    let mut result = String::with_capacity(haystack.len());
    let mut pos = 0;
    while let Some(rel) = h_lower[pos..].find(&n_lower) {
        let idx = pos + rel;
        let end = idx + needle.len();
        let next_ok = haystack[end..]
            .chars()
            .next()
            .map(|c| c == '\\')
            .unwrap_or(true);
        if next_ok {
            result.push_str(&haystack[pos..idx]);
            result.push_str(replacement);
            pos = end;
        } else {
            result.push_str(&haystack[pos..end]);
            pos = end;
        }
    }
    result.push_str(&haystack[pos..]);
    result
}

pub fn build_diagnostics_report(params: DiagnosticsBuildParams<'_>) -> DiagnosticsReport {
    let settings = &params.user_data.settings;
    let groups = &params.user_data.desktop_groups;

    let folder_watch_count = if settings.auto_watch_folder {
        let multi = settings
            .auto_watch_folder_paths
            .as_ref()
            .map(Vec::len)
            .unwrap_or(0);
        if multi > 0 {
            multi
        } else if !settings.auto_watch_folder_path.is_empty() {
            1
        } else {
            0
        }
    } else {
        0
    };

    let install_mode = params
        .update_state
        .map(|s| match s.install_mode {
            crate::types::UpdateInstallMode::Installer => "installer",
            crate::types::UpdateInstallMode::Portable => "portable",
            crate::types::UpdateInstallMode::Store => "store",
        })
        .unwrap_or("unknown")
        .to_string();

    let updater_status = params
        .update_state
        .and_then(|s| serde_json::to_value(s.status).ok())
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| "idle".to_string());

    DiagnosticsReport {
        schema_version: 1,
        generated_at: now_iso(),
        privacy_notice: "Generated locally by Kapsul. Contains no usernames, personal file paths, password hashes, or telemetry.".into(),
        app: DiagnosticsAppInfo {
            version: params.app_version.to_string(),
            packaged: params.packaged,
            install_mode,
            electron: params.runtime_engine.to_string(),
            chrome: params.webview_version.to_string(),
            node: "native-rust".into(),
            v8: "webview2".into(),
        },
        os: DiagnosticsOsInfo {
            platform: std::env::consts::OS.to_string(),
            release: params.os_release.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            total_mem_mb: to_mb(params.total_mem_bytes),
            free_mem_mb: to_mb(params.free_mem_bytes),
            cpu_count: params.cpu_count,
            uptime_sec: params.uptime_sec,
        },
        process_memory: DiagnosticsProcessMemory {
            rss_mb: to_mb(params.process_rss_bytes),
            heap_used_mb: 0.0,
            heap_total_mb: 0.0,
        },
        displays: params.displays,
        settings_summary: DiagnosticsSettingsSummary {
            language: settings.language.as_code().to_string(),
            theme: settings.theme.as_str().to_string(),
            desktop_groups_enabled: settings.desktop_groups_enabled,
            desktop_auto_watch: settings.auto_watch_desktop,
            anti_scramble_enabled: settings.anti_scramble_desktop,
            folder_watch_count,
            auto_check_updates: settings.auto_check_updates,
            start_with_windows: settings.launch_at_startup,
            uptime_notify_enabled: settings.uptime_alerts_enabled,
        },
        counts: DiagnosticsCounts {
            desktop_groups: groups
                .iter()
                .filter(|g| g.kind.unwrap_or(DesktopGroupKind::Files) == DesktopGroupKind::Files)
                .count(),
            private_groups: groups
                .iter()
                .filter(|g| g.password_protected == Some(true))
                .count(),
            todo_widgets: groups
                .iter()
                .filter(|g| g.kind == Some(DesktopGroupKind::Todo))
                .count(),
            weather_widgets: groups
                .iter()
                .filter(|g| g.kind == Some(DesktopGroupKind::Weather))
                .count(),
            saved_group_profiles: params.user_data.saved_group_profiles.len(),
            saved_zone_profiles: params.user_data.saved_zone_profiles.len(),
            custom_folder_rules: params.user_data.custom_folder_rules.len(),
            history_transactions: params.user_data.history.len(),
        },
        updater: DiagnosticsUpdaterSummary {
            status: updater_status,
            current_version: params
                .update_state
                .map(|s| s.current_version.clone())
                .unwrap_or_else(|| params.app_version.to_string()),
            latest_version: params
                .update_state
                .and_then(|s| s.release.as_ref().map(|r| r.version.clone())),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_user_home_and_username_case_insensitively() {
        let out = redact_sensitive_text(
            "Error at C:\\Users\\Alice\\Desktop\\file.txt and D:\\Users\\alice\\temp",
            Some("C:\\Users\\Alice"),
            Some("Alice"),
        );
        assert_eq!(
            out,
            "Error at <USERPROFILE>\\Desktop\\file.txt and D:\\Users\\<REDACTED>\\temp"
        );
    }

    #[test]
    fn builds_pii_free_diagnostics_report() {
        let mut user_data = PersistedUserData::default();
        user_data.settings.auto_watch_folder = true;
        user_data.settings.auto_watch_folder_path = "C:\\Users\\SecretName\\Downloads".into();

        let report = build_diagnostics_report(DiagnosticsBuildParams {
            app_version: "2.0.0-alpha",
            packaged: false,
            runtime_engine: "Tauri 2 (Rust)",
            webview_version: "WebView2",
            os_release: "10.0.26100",
            total_mem_bytes: 16 * 1024 * 1024 * 1024,
            free_mem_bytes: 8 * 1024 * 1024 * 1024,
            cpu_count: 8,
            uptime_sec: 3600,
            process_rss_bytes: 20 * 1024 * 1024,
            user_data: &user_data,
            update_state: None,
            displays: vec![],
        });

        let json = serde_json::to_string(&report).unwrap();
        assert!(!json.contains("SecretName"));
        assert_eq!(report.schema_version, 1);
        assert_eq!(report.settings_summary.folder_watch_count, 1);
    }
}
