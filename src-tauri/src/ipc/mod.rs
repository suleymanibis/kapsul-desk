use std::fs;
use std::path::PathBuf;

use kapsul_core::{
    AppSettings, AppSettingsPatch, AutoLaunchMode, AutoLaunchState, AutoLaunchStatus,
    BackupExportResult, BackupImportResult, BackupImportSummary, DesktopGroupRect,
    DesktopViewSnapshot, DiagnosticsBuildParams, DiagnosticsExportResult, PositionIconTarget,
    PositionIconsResult, RuntimeAboutInfo, SystemTelemetry, UndoRedoActionResult, UndoRedoStatus,
    build_diagnostics_report, build_portable_backup, parse_and_validate_backup,
};
use kapsul_win32::paths::get_known_windows_paths;
use kapsul_win32::system_info::{
    get_cpu_count, get_os_release_string, get_process_rss_bytes, get_system_telemetry,
    get_uptime_seconds, list_diagnostic_displays,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;
use crate::tray::{destroy_tray, ensure_tray, refresh_tray_menu};
use crate::windows::{MAIN_WINDOW_LABEL, ensure_overlay_window};

#[derive(Debug, Serialize)]
pub struct OkResult {
    pub ok: bool,
}

// ============================================================================
// Window Commands (`window:*`)
// ============================================================================

#[tauri::command]
pub fn window_minimize(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        win.minimize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn window_maximize(app: AppHandle) -> Result<bool, String> {
    let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(false);
    };
    let is_max = win.is_maximized().unwrap_or(false);
    if is_max {
        win.unmaximize().map_err(|e| e.to_string())?;
        let _ = win.emit("window:maximized-changed", false);
        Ok(false)
    } else {
        win.maximize().map_err(|e| e.to_string())?;
        let _ = win.emit("window:maximized-changed", true);
        Ok(true)
    }
}

#[tauri::command]
pub fn window_close(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn window_is_maximized(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false)
}

// ============================================================================
// System Commands (`system:*`)
// ============================================================================

#[tauri::command]
pub async fn system_get_telemetry(force_refresh: Option<bool>) -> Result<SystemTelemetry, String> {
    let force = force_refresh.unwrap_or(false);
    tokio::task::spawn_blocking(move || get_system_telemetry(force))
        .await
        .map_err(|e| format!("telemetry task failed: {e}"))
}

#[tauri::command]
pub fn system_open_external(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    let allowed = lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("ms-windows-store://");
    if !allowed {
        return Err("Blocked unsupported external URL scheme.".into());
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| e.to_string())
}

// ============================================================================
// Settings Commands (`settings:*`)
// ============================================================================

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> AppSettings {
    state.storage.load_user_data().settings
}

#[tauri::command]
pub fn settings_update(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: AppSettingsPatch,
) -> Result<AppSettings, String> {
    let updated = state
        .storage
        .update_app_settings(patch)
        .map_err(|e| e.to_string())?;

    if let Ok(mut rt) = state.runtime.lock() {
        rt.sync_from_settings(&updated);
    }

    if updated.should_keep_tray() {
        ensure_tray(&app);
        refresh_tray_menu(&app);
    } else {
        destroy_tray(&app);
    }

    Ok(updated)
}

#[tauri::command]
pub fn settings_get_auto_launch_status(state: State<'_, AppState>) -> AutoLaunchStatus {
    let settings = state.storage.load_user_data().settings;
    if state.identity.is_store_package {
        AutoLaunchStatus {
            mode: AutoLaunchMode::Store,
            supported: true,
            enabled: settings.launch_at_startup,
            state: if settings.launch_at_startup {
                AutoLaunchState::Enabled
            } else {
                AutoLaunchState::Disabled
            },
            registered_command: None,
            error: None,
        }
    } else if cfg!(debug_assertions) {
        AutoLaunchStatus {
            mode: AutoLaunchMode::Dev,
            supported: false,
            enabled: false,
            state: AutoLaunchState::Unsupported,
            registered_command: None,
            error: None,
        }
    } else {
        AutoLaunchStatus {
            mode: AutoLaunchMode::Registry,
            supported: true,
            enabled: settings.launch_at_startup,
            state: if settings.launch_at_startup {
                AutoLaunchState::Enabled
            } else {
                AutoLaunchState::Disabled
            },
            registered_command: None,
            error: None,
        }
    }
}

#[tauri::command]
pub fn settings_open_data_dir(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.storage.data_dir();
    let _ = fs::create_dir_all(dir);
    app.opener()
        .open_path(dir.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn settings_reset_overrides(state: State<'_, AppState>) -> Result<OkResult, String> {
    state
        .storage
        .reset_category_overrides()
        .map_err(|e| e.to_string())?;
    Ok(OkResult { ok: true })
}

#[tauri::command]
pub fn settings_clear_history(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OkResult, String> {
    state
        .storage
        .clear_history_log()
        .map_err(|e| e.to_string())?;
    state.undo_redo.clear();
    let status = state.undo_redo.get_status();
    let _ = app.emit("actions:status-changed", status);
    Ok(OkResult { ok: true })
}

// ============================================================================
// Command Palette Commands (`palette:*`)
// ============================================================================

#[tauri::command]
pub fn palette_get_pinned_apps(state: State<'_, AppState>) -> Option<Vec<String>> {
    state.storage.load_user_data().palette_pinned_apps
}

#[tauri::command]
pub fn palette_save_pinned_apps(
    state: State<'_, AppState>,
    app_ids: Option<Vec<String>>,
) -> Result<Option<Vec<String>>, String> {
    state
        .storage
        .save_palette_pinned_apps(app_ids)
        .map_err(|e| e.to_string())
}

// ============================================================================
// Global Undo/Redo Commands (`actions:*`)
// ============================================================================

#[tauri::command]
pub fn actions_status(state: State<'_, AppState>) -> UndoRedoStatus {
    state.undo_redo.get_status()
}

#[tauri::command]
pub async fn actions_undo(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UndoRedoActionResult, String> {
    let res = state.undo_redo.undo().await;
    let _ = app.emit("actions:status-changed", &res.status);
    Ok(res)
}

#[tauri::command]
pub async fn actions_redo(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UndoRedoActionResult, String> {
    let res = state.undo_redo.redo().await;
    let _ = app.emit("actions:status-changed", &res.status);
    Ok(res)
}

// ============================================================================
// Portable JSON Backup Commands (`backup:*`)
// ============================================================================

fn file_path_to_pathbuf(fp: FilePath) -> Option<PathBuf> {
    fp.into_path().ok()
}

#[tauri::command]
pub async fn backup_export(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<BackupExportResult, String> {
    let date_stamp = kapsul_core::now_iso()[..10].to_string();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Export Kapsul Profile Backup (JSON)")
        .set_file_name(format!("kapsul-profile-{date_stamp}.json"))
        .add_filter("JSON", &["json"])
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = rx.await.ok().flatten().and_then(file_path_to_pathbuf);
    let Some(file_path) = picked else {
        return Ok(BackupExportResult {
            ok: false,
            canceled: Some(true),
            file_path: None,
            error: None,
        });
    };

    let data = state.storage.load_user_data();
    let version = app.package_info().version.to_string();
    let payload = build_portable_backup(&data, &version);
    match serde_json::to_string_pretty(&payload) {
        Ok(json) => match fs::write(&file_path, json) {
            Ok(()) => Ok(BackupExportResult {
                ok: true,
                canceled: None,
                file_path: Some(file_path.to_string_lossy().into_owned()),
                error: None,
            }),
            Err(err) => Ok(BackupExportResult {
                ok: false,
                canceled: None,
                file_path: None,
                error: Some(err.to_string()),
            }),
        },
        Err(err) => Ok(BackupExportResult {
            ok: false,
            canceled: None,
            file_path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn backup_import(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<BackupImportResult, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Import Kapsul Profile Backup (JSON)")
        .add_filter("JSON", &["json"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = rx.await.ok().flatten().and_then(file_path_to_pathbuf);
    let Some(file_path) = picked else {
        return Ok(BackupImportResult {
            ok: false,
            canceled: Some(true),
            error: None,
            summary: None,
        });
    };

    let raw = match fs::read_to_string(&file_path) {
        Ok(text) => text,
        Err(err) => {
            return Ok(BackupImportResult {
                ok: false,
                canceled: None,
                error: Some(err.to_string()),
                summary: None,
            });
        }
    };

    let payload = match parse_and_validate_backup(&raw) {
        Ok(p) => p,
        Err(err) => {
            return Ok(BackupImportResult {
                ok: false,
                canceled: None,
                error: Some(err),
                summary: None,
            });
        }
    };

    let next_data = match state.storage.apply_imported_backup(&payload) {
        Ok(d) => d,
        Err(err) => {
            return Ok(BackupImportResult {
                ok: false,
                canceled: None,
                error: Some(err.to_string()),
                summary: None,
            });
        }
    };

    if let Ok(mut rt) = state.runtime.lock() {
        rt.sync_from_settings(&next_data.settings);
    }
    if next_data.settings.should_keep_tray() {
        ensure_tray(&app);
        refresh_tray_menu(&app);
    } else {
        destroy_tray(&app);
    }

    let _ = app.emit("settings:changed", ());

    Ok(BackupImportResult {
        ok: true,
        canceled: None,
        error: None,
        summary: Some(BackupImportSummary {
            rules_count: payload.custom_folder_rules.len(),
            overrides_count: payload.category_overrides.len(),
            favorites_count: payload.favorites.len(),
            profiles_count: payload.saved_zone_profiles.len(),
        }),
    })
}

// ============================================================================
// About & Diagnostics Commands (`about:*`)
// ============================================================================

#[tauri::command]
pub fn about_get_info(app: AppHandle, state: State<'_, AppState>) -> RuntimeAboutInfo {
    RuntimeAboutInfo {
        app_version: app.package_info().version.to_string(),
        electron_version: format!("Tauri {}", tauri::VERSION),
        node_version: "Rust (native)".into(),
        chrome_version: "WebView2".into(),
        data_dir: state.storage.data_dir().to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub async fn about_export_diagnostics(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DiagnosticsExportResult, String> {
    let user_data = state.storage.load_user_data();
    let app_version = app.package_info().version.to_string();

    let (telemetry, os_release, rss_bytes, displays) = tokio::task::spawn_blocking(|| {
        (
            get_system_telemetry(false),
            get_os_release_string(),
            get_process_rss_bytes(),
            list_diagnostic_displays(),
        )
    })
    .await
    .map_err(|e| format!("diagnostics collection failed: {e}"))?;

    let report = build_diagnostics_report(DiagnosticsBuildParams {
        app_version: &app_version,
        packaged: !cfg!(debug_assertions),
        runtime_engine: &format!("Tauri {}", tauri::VERSION),
        webview_version: "WebView2",
        os_release: &os_release,
        total_mem_bytes: telemetry.total_mem_bytes,
        free_mem_bytes: telemetry.free_mem_bytes,
        cpu_count: get_cpu_count(),
        uptime_sec: get_uptime_seconds(),
        process_rss_bytes: rss_bytes,
        user_data: &user_data,
        update_state: None,
        displays,
    });

    let date_tag = report.generated_at[..10].to_string();
    let desktop_dir = PathBuf::from(get_known_windows_paths().desktop);
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Export Diagnostics (JSON)")
        .set_directory(desktop_dir)
        .set_file_name(format!("kapsul-diagnostics-{date_tag}.json"))
        .add_filter("JSON", &["json"])
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let picked = rx.await.ok().flatten().and_then(file_path_to_pathbuf);
    let Some(file_path) = picked else {
        return Ok(DiagnosticsExportResult {
            canceled: true,
            file_path: None,
            generated_at: None,
            error: None,
        });
    };

    match serde_json::to_string_pretty(&report) {
        Ok(json) => match fs::write(&file_path, format!("{json}\n")) {
            Ok(()) => Ok(DiagnosticsExportResult {
                canceled: false,
                file_path: Some(file_path.to_string_lossy().into_owned()),
                generated_at: Some(report.generated_at),
                error: None,
            }),
            Err(err) => Ok(DiagnosticsExportResult {
                canceled: false,
                file_path: None,
                generated_at: None,
                error: Some(err.to_string()),
            }),
        },
        Err(err) => Ok(DiagnosticsExportResult {
            canceled: false,
            file_path: None,
            generated_at: None,
            error: Some(err.to_string()),
        }),
    }
}

// ============================================================================
// Phase 0 Spike & Overlay Bridge Commands (Preserved for Verification)
// ============================================================================

#[tauri::command]
pub fn spike_overlay_sync_regions(
    app: AppHandle,
    state: State<'_, AppState>,
    rects: Vec<DesktopGroupRect>,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_regions(&rects, None).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spike_overlay_set_interactive(
    app: AppHandle,
    state: State<'_, AppState>,
    interactive: bool,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    if interactive {
        bridge.set_full_interactive().map_err(|e| e.to_string())
    } else {
        bridge.set_regions(&[], None).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn spike_overlay_set_focusable(
    app: AppHandle,
    state: State<'_, AppState>,
    focusable: bool,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_focusable(focusable).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spike_overlay_send_to_bottom(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.send_to_bottom().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spike_desktop_read_icons(state: State<'_, AppState>) -> Result<DesktopViewSnapshot, String> {
    state.desktop_icons.read_state().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spike_desktop_position_icons(
    state: State<'_, AppState>,
    targets: Vec<PositionIconTarget>,
    disable_auto_arrange: bool,
    restore_flags: bool,
    target_flags: u32,
) -> Result<PositionIconsResult, String> {
    state
        .desktop_icons
        .position_icons(targets, disable_auto_arrange, restore_flags, target_flags)
        .map_err(|e| e.to_string())
}
