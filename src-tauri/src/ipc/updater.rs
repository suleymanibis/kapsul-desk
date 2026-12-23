use kapsul_core::UpdateState;
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterInstallResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[tauri::command]
pub fn updater_get_state(state: State<'_, AppState>) -> UpdateState {
    state.updater.get_state()
}

#[tauri::command]
pub async fn updater_check(state: State<'_, AppState>) -> Result<UpdateState, String> {
    Ok(state.updater.check_for_updates(false).await)
}

#[tauri::command]
pub async fn updater_download(state: State<'_, AppState>) -> Result<UpdateState, String> {
    let _job = state.begin_active_job();
    Ok(state.updater.download_update().await)
}

#[tauri::command]
pub fn updater_cancel(state: State<'_, AppState>) -> UpdateState {
    state.updater.cancel_download()
}

#[tauri::command]
pub fn updater_install(
    app: AppHandle,
    state: State<'_, AppState>,
) -> UpdaterInstallResponse {
    match state.updater.install_update() {
        Ok(()) => {
            if let Ok(mut rt) = state.runtime.lock() {
                rt.is_quitting = true;
            }
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                crate::tray::destroy_tray(&handle);
                handle.exit(0);
            });
            UpdaterInstallResponse {
                ok: true,
                error: None,
            }
        }
        Err(err) => UpdaterInstallResponse {
            ok: false,
            error: Some(err),
        },
    }
}

#[tauri::command]
pub fn updater_skip(state: State<'_, AppState>, version: Option<String>) -> UpdateState {
    state.updater.skip_version(version)
}
