use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use kapsul_core::{
    AddStartupAppInput, AppCategoryId, AppLaunchResult, AppLaunchType, AppScanResult,
    AppUninstallResult, LeftoverCleanResult, LeftoverScanResult, PcHealthBuildInput,
    PcHealthSummary, ScanLeftoversInput, StartupAppEntry, StartupOpResult, StartupScope,
    UptimeAlertStatus, UptimeNotificationPayload, UsageRange, UsageSnapshot, WingetAvailability,
    WingetBatchUpgradeResult, WingetCheckResult, WingetUpgradeResult, build_pc_health_summary,
    clean_leftover_paths, normalize_for_protection_check, scan_app_leftovers,
};
use kapsul_win32::app_scanner::{invalidate_app_scan_cache, scan_installed_apps_win32};
use kapsul_win32::app_uninstaller::{
    launch_application_win32, open_folder_or_select_win32, uninstall_application_win32,
};
use kapsul_win32::file_ops::{Win32CleanerHost, trash_single_path_win32};
use kapsul_win32::icon_extractor::get_file_icons_batch;
use kapsul_win32::startup::{
    add_startup_app_win32, list_startup_apps_win32, remove_startup_app_win32,
    toggle_startup_app_win32,
};
use kapsul_win32::usage_monitor::{
    list_running_process_images, read_windows_user_assist_last_used,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::ipc::OkResult;
use crate::ipc::cleaner::build_cleaner_env_paths;
use crate::state::AppState;
use crate::windows::MAIN_WINDOW_LABEL;

fn file_path_to_pathbuf(fp: FilePath) -> Option<PathBuf> {
    fp.into_path().ok()
}

// ============================================================================
// Installed Apps & Leftovers Commands (`apps:*`)
// ============================================================================

#[tauri::command]
pub async fn apps_scan(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<AppScanResult, String> {
    let user_data = state.storage.load_user_data();
    let force = force_refresh.unwrap_or(false);
    let usage = Arc::clone(&state.usage);
    let verified_locs = Arc::clone(&state.verified_install_locations);

    tokio::task::spawn_blocking(move || {
        let res = scan_installed_apps_win32(&user_data, force);
        usage.seed_installed_apps(&res.apps);
        if let Ok(mut guard) = verified_locs.lock() {
            for app in &res.apps {
                if let Some(ref loc) = app.install_location {
                    let norm = normalize_for_protection_check(loc);
                    if !norm.is_empty() {
                        guard.insert(norm);
                    }
                }
            }
        }
        res
    })
    .await
    .map_err(|e| format!("apps scan failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconBatchRequestItem {
    pub id: String,
    pub icon_path: Option<String>,
}

#[tauri::command]
pub async fn apps_get_icons(
    items: Vec<IconBatchRequestItem>,
    force_refresh: Option<bool>,
) -> Result<HashMap<String, String>, String> {
    let force = force_refresh.unwrap_or(false);
    let pairs: Vec<(String, Option<String>)> = items
        .into_iter()
        .map(|i| (i.id, i.icon_path))
        .collect();
    tokio::task::spawn_blocking(move || get_file_icons_batch(&pairs, force))
        .await
        .map_err(|e| format!("icon batch failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLaunchTarget {
    pub launch_target: String,
    pub launch_type: AppLaunchType,
    pub name: Option<String>,
    pub prefer_focus_existing: Option<bool>,
}

fn is_safe_app_launch_target(target: &str, launch_type: AppLaunchType) -> bool {
    let trimmed = target.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return false;
    }
    match launch_type {
        AppLaunchType::Uri => {
            let lower = trimmed.to_ascii_lowercase();
            (lower.starts_with("steam://rungameid/")
                && trimmed[18..].chars().all(|c| c.is_ascii_digit())
                && trimmed.len() > 18)
                || lower.starts_with("com.epicgames.launcher://")
                || lower.starts_with("ms-settings:")
        }
        AppLaunchType::Uwp => {
            trimmed.contains('!')
                && trimmed.len() <= 260
                && trimmed
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '!'))
        }
        AppLaunchType::Exe | AppLaunchType::Lnk => {
            if trimmed.starts_with("\\\\") || trimmed.contains("://") {
                return false;
            }
            let p = std::path::Path::new(trimmed);
            p.is_absolute() && p.exists()
        }
    }
}

#[tauri::command]
pub async fn apps_launch(
    state: State<'_, AppState>,
    target: AppLaunchTarget,
) -> Result<AppLaunchResult, String> {
    let prefer_focus = target.prefer_focus_existing.unwrap_or(true);
    let ud = state.storage.load_user_data();
    tokio::task::spawn_blocking(move || {
        let trimmed = target.launch_target.trim();
        let in_catalog = scan_installed_apps_win32(&ud, false).apps.iter().any(|app| {
            app.launch_type == target.launch_type
                && app.launch_target.trim().eq_ignore_ascii_case(trimmed)
        });
        if !in_catalog && !is_safe_app_launch_target(trimmed, target.launch_type) {
            return AppLaunchResult {
                ok: false,
                focused_existing: None,
                error: Some("Launch target blocked by security validation.".into()),
            };
        }
        launch_application_win32(
            trimmed,
            target.launch_type,
            target.name.as_deref(),
            prefer_focus,
        )
    })
    .await
    .map_err(|e| format!("app launch failed: {e}"))
}

#[tauri::command]
pub async fn apps_open_folder(target_path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let trimmed = target_path.trim();
        if trimmed.is_empty()
            || trimmed.contains('\0')
            || trimmed.starts_with("\\\\")
            || trimmed.contains("://")
        {
            return Err("Invalid or unsupported folder path.".into());
        }
        let pb = std::path::Path::new(trimmed);
        if !pb.is_absolute() || !pb.exists() {
            return Err("Target path does not exist.".into());
        }
        open_folder_or_select_win32(trimmed)
    })
    .await
    .map_err(|e| format!("open folder failed: {e}"))?
}

#[tauri::command]
pub fn apps_set_category(
    state: State<'_, AppState>,
    app_id: String,
    category: Option<AppCategoryId>,
) -> Result<OkResult, String> {
    state
        .storage
        .set_app_category_override(&app_id, category)
        .map_err(|e| e.to_string())?;
    invalidate_app_scan_cache();
    Ok(OkResult { ok: true })
}

#[derive(Debug, Serialize)]
pub struct ToggleFavoriteResult {
    pub favorites: Vec<String>,
}

#[tauri::command]
pub fn apps_toggle_favorite(
    state: State<'_, AppState>,
    app_id: String,
) -> Result<ToggleFavoriteResult, String> {
    let data = state
        .storage
        .toggle_app_favorite(&app_id)
        .map_err(|e| e.to_string())?;
    invalidate_app_scan_cache();
    Ok(ToggleFavoriteResult {
        favorites: data.favorites,
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUninstallTarget {
    pub name: String,
    pub launch_type: AppLaunchType,
    pub launch_target: String,
    /// Accepted from frontend payload for wire compatibility; intentionally ignored in favor of catalog-verified uninstall string.
    #[allow(dead_code)]
    pub uninstall_string: Option<String>,
    pub steam_app_id: Option<String>,
}

#[tauri::command]
pub async fn apps_uninstall(
    state: State<'_, AppState>,
    target: AppUninstallTarget,
) -> Result<AppUninstallResult, String> {
    let ud = state.storage.load_user_data();
    let verified_locs = Arc::clone(&state.verified_install_locations);
    tokio::task::spawn_blocking(move || {
        // Verify the requested uninstall target belongs to a real installed app from the scanner
        // so untrusted IPC payloads cannot execute arbitrary commands via ShellExecuteExW.
        let scanned = scan_installed_apps_win32(&ud, false);
        let matched = scanned.apps.iter().find(|app| {
            let same_name = app.name.eq_ignore_ascii_case(target.name.trim());
            let same_type = app.launch_type == target.launch_type;
            let same_target = !target.launch_target.trim().is_empty()
                && app
                    .launch_target
                    .eq_ignore_ascii_case(target.launch_target.trim());
            let same_steam = target
                .steam_app_id
                .as_deref()
                .is_some_and(|sid| app.steam_app_id.as_deref() == Some(sid));
            same_steam
                || (same_target && same_type && (same_name || target.name.trim().is_empty()))
                || (same_name && same_type)
        });
        let Some(verified) = matched else {
            return AppUninstallResult {
                ok: false,
                method: kapsul_core::AppUninstallMethod::Settings,
                waited: None,
                message: Some("App entry could not be verified in installed catalog.".into()),
            };
        };

        if let Some(ref loc) = verified.install_location {
            let norm = normalize_for_protection_check(loc);
            if !norm.is_empty() {
                if let Ok(mut guard) = verified_locs.lock() {
                    guard.insert(norm);
                }
            }
        }

        let res = uninstall_application_win32(
            verified.launch_type,
            &verified.launch_target,
            verified.uninstall_string.as_deref(),
            verified.steam_app_id.as_deref(),
        );
        invalidate_app_scan_cache();
        res
    })
    .await
    .map_err(|e| format!("uninstall failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanLeftoversPayload {
    pub name: String,
    pub publisher: Option<String>,
    pub install_location: Option<String>,
}

#[tauri::command]
pub async fn apps_scan_leftovers(
    target: ScanLeftoversPayload,
) -> Result<LeftoverScanResult, String> {
    tokio::task::spawn_blocking(move || {
        scan_app_leftovers(&ScanLeftoversInput {
            name: target.name,
            publisher: target.publisher,
            install_location: target.install_location,
            roots: None,
        })
    })
    .await
    .map_err(|e| format!("leftover scan failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanLeftoversPayload {
    pub paths: Vec<String>,
    pub allowed_install_location: Option<String>,
}

#[tauri::command]
pub async fn apps_clean_leftovers(
    state: State<'_, AppState>,
    payload: CleanLeftoversPayload,
) -> Result<LeftoverCleanResult, String> {
    let ud = state.storage.load_user_data();
    let verified_locs = Arc::clone(&state.verified_install_locations);
    tokio::task::spawn_blocking(move || {
        // Only honor `allowed_install_location` when it was previously observed from the
        // installed-app catalog (either via `apps_scan`, `apps_uninstall`, or live scan).
        let verified_install = payload.allowed_install_location.as_deref().and_then(|raw| {
            let norm = normalize_for_protection_check(raw);
            if norm.is_empty() {
                return None;
            }
            let in_cache = verified_locs
                .lock()
                .ok()
                .is_some_and(|guard| guard.contains(&norm));
            if in_cache {
                return Some(raw);
            }
            let scanned = scan_installed_apps_win32(&ud, false);
            let in_live = scanned.apps.iter().any(|app| {
                app.install_location
                    .as_deref()
                    .is_some_and(|loc| normalize_for_protection_check(loc) == norm)
            });
            in_live.then_some(raw)
        });
        clean_leftover_paths(
            &payload.paths,
            verified_install,
            None,
            trash_single_path_win32,
        )
    })
    .await
    .map_err(|e| format!("leftover clean failed: {e}"))
}

// ============================================================================
// WinGet Updater Commands (`winget:*`)
// ============================================================================

#[tauri::command]
pub async fn winget_availability(state: State<'_, AppState>) -> Result<WingetAvailability, String> {
    Ok(state.winget.check_availability().await)
}

#[tauri::command]
pub async fn winget_check(state: State<'_, AppState>) -> Result<WingetCheckResult, String> {
    Ok(state.winget.check_upgrades().await)
}

#[tauri::command]
pub async fn winget_upgrade(
    state: State<'_, AppState>,
    id: String,
    name: Option<String>,
) -> Result<WingetUpgradeResult, String> {
    let _job = state.begin_active_job();
    Ok(state.winget.upgrade_package(&id, name.as_deref()).await)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetPackageInput {
    pub id: String,
    pub name: String,
}

#[tauri::command]
pub async fn winget_upgrade_all(
    app: AppHandle,
    state: State<'_, AppState>,
    packages: Vec<WingetPackageInput>,
) -> Result<WingetBatchUpgradeResult, String> {
    let _job = state.begin_active_job();
    let pairs: Vec<(String, String)> = packages.into_iter().map(|p| (p.id, p.name)).collect();
    let res = state
        .winget
        .upgrade_batch(pairs, |progress| {
            let _ = app.emit("winget:progress", progress);
        })
        .await;
    Ok(res)
}

#[tauri::command]
pub fn winget_cancel(state: State<'_, AppState>) -> OkResult {
    state.winget.cancel_batch();
    OkResult { ok: true }
}

// ============================================================================
// Startup Manager Commands (`startup:*`)
// ============================================================================

#[tauri::command]
pub async fn startup_list() -> Result<Vec<StartupAppEntry>, String> {
    tokio::task::spawn_blocking(list_startup_apps_win32)
        .await
        .map_err(|e| format!("startup list failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupToggleEntry {
    pub name: String,
    pub scope: StartupScope,
}

#[tauri::command]
pub async fn startup_toggle(
    entry: StartupToggleEntry,
    enabled: bool,
) -> Result<StartupOpResult, String> {
    tokio::task::spawn_blocking(move || toggle_startup_app_win32(&entry.name, entry.scope, enabled))
        .await
        .map_err(|e| format!("startup toggle failed: {e}"))
}

#[tauri::command]
pub async fn startup_add(input: AddStartupAppInput) -> Result<StartupOpResult, String> {
    tokio::task::spawn_blocking(move || add_startup_app_win32(&input))
        .await
        .map_err(|e| format!("startup add failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupRemoveEntry {
    pub name: String,
    pub scope: StartupScope,
    pub command: String,
}

#[tauri::command]
pub async fn startup_remove(entry: StartupRemoveEntry) -> Result<StartupOpResult, String> {
    tokio::task::spawn_blocking(move || {
        remove_startup_app_win32(&entry.name, entry.scope, &entry.command)
    })
    .await
    .map_err(|e| format!("startup remove failed: {e}"))
}

#[tauri::command]
pub async fn startup_pick_exe(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Başlangıç Uygulaması Seç")
        .add_filter("Uygulamalar", &["exe", "lnk", "bat", "cmd"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });

    Ok(rx
        .await
        .ok()
        .flatten()
        .and_then(file_path_to_pathbuf)
        .map(|p| p.to_string_lossy().into_owned()))
}

// ============================================================================
// Usage Telemetry Commands (`usage:*`)
// ============================================================================

#[tauri::command]
pub fn usage_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    range: UsageRange,
    boost_active: Option<bool>,
) -> UsageSnapshot {
    if boost_active.unwrap_or(false) {
        if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            if win.is_visible().unwrap_or(false) {
                state.usage.boost_active_mode();
            }
        }
    }
    state.usage.get_snapshot(range)
}

#[tauri::command]
pub async fn usage_sample_now(state: State<'_, AppState>) -> Result<OkResult, String> {
    state.usage.sample_once(true).await;
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn usage_reset(state: State<'_, AppState>) -> OkResult {
    state.usage.reset();
    OkResult { ok: true }
}

// ============================================================================
// PC Health Summary Command (`health:*`)
// ============================================================================

#[tauri::command]
pub async fn health_get_summary(
    state: State<'_, AppState>,
    force_junk_scan: Option<bool>,
) -> Result<PcHealthSummary, String> {
    let force_junk = force_junk_scan.unwrap_or(false);
    let user_data = state.storage.load_user_data();
    let usage_snap = state.usage.get_snapshot(UsageRange::All);
    let tracking_since_ms = state.usage.earliest_tracked_ms();

    // Only run junk scan if explicitly requested (startup never runs disk junk scan)
    let ud_clone = user_data.clone();
    let cleaner_arc = std::sync::Arc::clone(&state.cleaner);
    let storage_arc = std::sync::Arc::clone(&state.storage);
    let (apps_res, startup_apps, junk_scan, running_processes, user_assist_last_used) =
        tokio::task::spawn_blocking(move || {
            let apps = scan_installed_apps_win32(&ud_clone, false);
            let startups = list_startup_apps_win32();
            let running = list_running_process_images();
            let user_assist = read_windows_user_assist_last_used();
            let junk = if force_junk {
                let host = Win32CleanerHost;
                let data_dir = storage_arc.data_dir().to_path_buf();
                let env_paths = build_cleaner_env_paths(&data_dir);
                Some(cleaner_arc.preview_all(&host, &env_paths, &[], None))
            } else {
                cleaner_arc.last_scan_snapshot()
            };
            (apps, startups, junk, running, user_assist)
        })
        .await
        .map_err(|e| format!("health summary failed: {e}"))?;

    Ok(build_pc_health_summary(PcHealthBuildInput {
        apps: &apps_res.apps,
        usage_items: &usage_snap.items,
        startup_apps: &startup_apps,
        junk_scan: junk_scan.as_ref(),
        last_junk_cleaned_at: user_data.last_junk_cleaned_at.as_deref(),
        now_ms: None,
        tracking_since_ms,
        running_processes: &running_processes,
        user_assist_last_used: &user_assist_last_used,
    }))
}

// ============================================================================
// PC Uptime Notification Commands (`uptime:*`)
// ============================================================================

#[tauri::command]
pub fn uptime_status(state: State<'_, AppState>) -> UptimeAlertStatus {
    state.uptime.get_status()
}

#[tauri::command]
pub async fn uptime_test(state: State<'_, AppState>) -> Result<UptimeNotificationPayload, String> {
    let uptime = std::sync::Arc::clone(&state.uptime);
    tokio::task::spawn_blocking(move || uptime.trigger_test_notification())
        .await
        .map_err(|e| format!("uptime test failed: {e}"))
}
