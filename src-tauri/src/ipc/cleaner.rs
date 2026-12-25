use std::path::PathBuf;
use std::sync::Arc;

use kapsul_core::{
    CleanerEnvPaths, CleanerExecutionOptions, DiskAnalysisResult, DiskAnalyzeOptions,
    DiskCleanResult, JunkCategoryId, JunkCleanMode, JunkCleanResult, JunkScanResult,
    StaleNodeModulesOptions, StaleNodeModulesScanResult, analyze_duplicates_and_large_files,
    clean_analyzed_files, clean_stale_node_modules, scan_stale_node_modules,
};
use kapsul_win32::file_ops::{
    Win32CleanerHost, resolve_long_path_win32, trash_single_path_win32,
};
use kapsul_win32::paths::get_known_windows_paths;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, State};

use crate::ipc::OkResult;
use crate::state::AppState;

pub fn build_cleaner_env_paths(data_dir: &std::path::Path) -> CleanerEnvPaths {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Users\\Default"));
    let local_app_data = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join("AppData").join("Local"));
    let local_low = home.join("AppData").join("LocalLow");
    let app_data = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join("AppData").join("Roaming"));
    let user_temp_raw = std::env::var_os("TEMP")
        .map(PathBuf::from)
        .unwrap_or_else(|| local_app_data.join("Temp"));
    let user_temp = resolve_long_path_win32(&user_temp_raw);
    let mut extra_user_temp_dirs = Vec::new();
    if let Some(tmp_raw) = std::env::var_os("TMP").map(PathBuf::from) {
        let tmp_resolved = resolve_long_path_win32(&tmp_raw);
        if tmp_resolved.is_dir() {
            extra_user_temp_dirs.push(tmp_resolved);
        }
    }
    let local_temp = resolve_long_path_win32(&local_app_data.join("Temp"));
    if local_temp.is_dir() {
        extra_user_temp_dirs.push(local_temp);
    }
    let win_root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Windows"));
    let program_files = std::env::var_os("ProgramFiles")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Program Files"));
    let program_files_x86 = std::env::var_os("ProgramFiles(x86)")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Program Files (x86)"));
    let known = get_known_windows_paths();

    CleanerEnvPaths {
        home,
        local_app_data,
        local_low,
        app_data,
        user_temp,
        extra_user_temp_dirs,
        win_root,
        downloads: PathBuf::from(known.downloads),
        desktop: PathBuf::from(known.desktop),
        cleaners_dir: data_dir.join("cleaners"),
        program_files,
        program_files_x86,
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkScanOptions {
    #[serde(default)]
    pub whitelist_patterns: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkCleanPayload {
    pub category_ids: Vec<JunkCategoryId>,
    pub mode: JunkCleanMode,
    #[serde(default)]
    pub excluded_paths: Vec<String>,
    #[serde(default)]
    pub whitelist_patterns: Vec<String>,
    #[serde(default)]
    pub defer_locked_to_reboot: bool,
}

#[tauri::command]
pub async fn junk_scan(
    state: State<'_, AppState>,
    options: Option<JunkScanOptions>,
) -> Result<JunkScanResult, String> {
    let cleaner = Arc::clone(&state.cleaner);
    let env_paths = build_cleaner_env_paths(state.storage.data_dir());
    let whitelist = options.map(|o| o.whitelist_patterns).unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        let host = Win32CleanerHost;
        cleaner.preview_all(&host, &env_paths, &whitelist, None)
    })
    .await
    .map_err(|e| format!("junk scan task failed: {e}"))
}

#[tauri::command]
pub fn junk_cancel(state: State<'_, AppState>) -> OkResult {
    state.cleaner.cancel();
    OkResult { ok: true }
}

#[tauri::command]
pub async fn junk_clean(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: JunkCleanPayload,
) -> Result<JunkCleanResult, String> {
    let _job = state.begin_active_job();

    let cleaner = Arc::clone(&state.cleaner);
    let storage = Arc::clone(&state.storage);
    let app_clone = app.clone();

    let opts = CleanerExecutionOptions {
        category_ids: payload.category_ids,
        mode: payload.mode,
        excluded_paths: payload.excluded_paths,
        whitelist_patterns: payload.whitelist_patterns,
        defer_locked_to_reboot: payload.defer_locked_to_reboot,
    };

    let task_res = tokio::task::spawn_blocking(move || {
        let host = Win32CleanerHost;
        let mut emit_cb = |progress: kapsul_core::JunkCleanProgress| {
            let _ = app_clone.emit("junk:progress", progress);
        };
        let res = cleaner.execute_selection(&host, opts, Some(&mut emit_cb))?;
        if res.cleaned_files > 0 {
            let _ = storage.record_last_junk_cleaned_at(None);
        }
        Ok::<JunkCleanResult, String>(res)
    })
    .await;

    task_res.map_err(|e| format!("junk clean task failed: {e}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskAnalyzePayload {
    pub roots: Vec<String>,
    pub min_duplicate_bytes: Option<u64>,
    pub min_large_file_bytes: Option<u64>,
}

#[tauri::command]
pub async fn disk_analyze(options: DiskAnalyzePayload) -> Result<DiskAnalysisResult, String> {
    tokio::task::spawn_blocking(move || {
        analyze_duplicates_and_large_files(&DiskAnalyzeOptions {
            roots: options.roots,
            min_duplicate_bytes: options.min_duplicate_bytes,
            min_large_file_bytes: options.min_large_file_bytes,
            max_large_files: None,
            max_depth: None,
        })
    })
    .await
    .map_err(|e| format!("disk analyze failed: {e}"))
}

#[tauri::command]
pub async fn disk_trash_files(
    paths: Vec<String>,
    mode: Option<String>,
) -> Result<DiskCleanResult, String> {
    let permanent = mode
        .as_deref()
        .is_some_and(|m| m.eq_ignore_ascii_case("permanent"));
    tokio::task::spawn_blocking(move || {
        clean_analyzed_files(&paths, permanent, trash_single_path_win32)
    })
    .await
    .map_err(|e| format!("disk clean failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanNodeModulesPayload {
    pub root_path: String,
    pub min_days: Option<u64>,
}

#[tauri::command]
pub async fn disk_scan_node_modules(
    options: ScanNodeModulesPayload,
) -> Result<StaleNodeModulesScanResult, String> {
    tokio::task::spawn_blocking(move || {
        scan_stale_node_modules(&StaleNodeModulesOptions {
            root_path: options.root_path,
            min_days: options.min_days,
            max_depth: None,
        })
    })
    .await
    .map_err(|e| format!("node_modules scan failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanNodeModulesPayload {
    pub paths: Vec<String>,
    pub mode: String,
}

#[tauri::command]
pub async fn disk_clean_node_modules(
    payload: CleanNodeModulesPayload,
) -> Result<DiskCleanResult, String> {
    let permanent = payload.mode.eq_ignore_ascii_case("permanent");
    tokio::task::spawn_blocking(move || {
        clean_stale_node_modules(&payload.paths, permanent, trash_single_path_win32)
    })
    .await
    .map_err(|e| format!("node_modules clean failed: {e}"))
}
