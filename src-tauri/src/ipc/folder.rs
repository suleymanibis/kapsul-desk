use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use kapsul_core::{
    ApplyMovesParams, ApplyPlanResult, BulkRenameOptions, BulkRenamePreviewItem, BulkRenameResult,
    CustomFolderRule, FolderAnalyzeOptions, FolderAutoWatchStatus, FolderStats,
    HistoryTransaction, HistoryTransactionKind, OrganizePlan, PlannedMove, RedoResult,
    StorageManager, SubfolderEntry, UndoRedoOperation, UndoResult, analyze_folder_stats,
    apply_planned_moves, build_folder_plan, build_subfolder_auto_group_plan, create_subfolder,
    list_subfolders, move_subfolders_to_destination, preview_bulk_rename,
    redo_history_transaction, rename_subfolders_batch, undo_history_transaction,
};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;

fn file_path_to_pathbuf(fp: FilePath) -> Option<PathBuf> {
    fp.into_path().ok()
}

pub fn make_history_tx_operation(
    storage: Arc<StorageManager>,
    transaction_id: String,
    label: String,
) -> UndoRedoOperation {
    let undo_storage = Arc::clone(&storage);
    let undo_id = transaction_id.clone();
    let redo_storage = storage;
    let redo_id = transaction_id.clone();

    UndoRedoOperation {
        id: transaction_id,
        label,
        undo: Arc::new(move || {
            let st = Arc::clone(&undo_storage);
            let id = undo_id.clone();
            Box::pin(async move {
                tokio::task::spawn_blocking(move || undo_history_transaction(&st, &id))
                    .await
                    .map_err(|e| format!("undo task failed: {e}"))?
                    .map(|_| ())
            })
        }),
        redo: Arc::new(move || {
            let st = Arc::clone(&redo_storage);
            let id = redo_id.clone();
            Box::pin(async move {
                tokio::task::spawn_blocking(move || redo_history_transaction(&st, &id))
                    .await
                    .map_err(|e| format!("redo task failed: {e}"))?
                    .map(|_| ())
            })
        }),
    }
}

pub fn emit_undo_redo_status(app: &AppHandle, state: &AppState) {
    let status = state.undo_redo.get_status();
    let _ = app.emit("actions:status-changed", status);
}

// ============================================================================
// Folder Organizer Commands (`folder:*`)
// ============================================================================

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderApplyPayload {
    pub label: String,
    pub root_path: String,
    pub moves: Vec<PlannedMove>,
}

#[tauri::command]
pub async fn folder_pick(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Kategorilendirilecek Klasörü Seç")
        .pick_folder(move |picked| {
            let _ = tx.send(picked);
        });

    Ok(rx
        .await
        .ok()
        .flatten()
        .and_then(file_path_to_pathbuf)
        .map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn folder_stats(
    folder_path: String,
    include_subfolders: bool,
) -> Result<FolderStats, String> {
    tokio::task::spawn_blocking(move || {
        analyze_folder_stats(Path::new(&folder_path), include_subfolders)
    })
    .await
    .map_err(|e| format!("folder stats failed: {e}"))
}

#[tauri::command]
pub async fn folder_plan(
    folder_path: String,
    options: FolderAnalyzeOptions,
) -> Result<OrganizePlan, String> {
    tokio::task::spawn_blocking(move || build_folder_plan(Path::new(&folder_path), &options))
        .await
        .map_err(|e| format!("folder plan failed: {e}"))
}

#[tauri::command]
pub async fn folder_apply(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: FolderApplyPayload,
) -> Result<ApplyPlanResult, String> {
    let storage = Arc::clone(&state.storage);
    let label = payload.label.clone();
    let res = tokio::task::spawn_blocking(move || {
        apply_planned_moves(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: payload.label,
                root_path: PathBuf::from(payload.root_path),
                moves: payload.moves,
            },
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("folder apply failed: {e}"))??;

    if res.moved_count > 0 {
        state.undo_redo.push(make_history_tx_operation(
            Arc::clone(&state.storage),
            res.transaction_id.clone(),
            label,
        ));
        emit_undo_redo_status(&app, &state);
    }

    Ok(res)
}

#[tauri::command]
pub fn folder_get_rules(state: State<'_, AppState>) -> Vec<CustomFolderRule> {
    state.storage.load_user_data().custom_folder_rules
}

#[tauri::command]
pub fn folder_save_rules(
    state: State<'_, AppState>,
    rules: Vec<CustomFolderRule>,
) -> Result<Vec<CustomFolderRule>, String> {
    state
        .storage
        .save_custom_folder_rules(rules)
        .map(|d| d.custom_folder_rules)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn folder_open_path(app: AppHandle, target_path: String) -> Result<(), String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    // Reject UNC network paths and non-existent paths to prevent arbitrary remote execution.
    if trimmed.starts_with("\\\\") || trimmed.starts_with("//") {
        return Err("UNC network paths are not allowed.".into());
    }
    let path = Path::new(trimmed);
    if !path.is_dir() {
        return Err("Target directory does not exist.".into());
    }
    app.opener()
        .open_path(trimmed.to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

// ============================================================================
// Subfolder Manager Commands (`subfolder:*`)
// ============================================================================

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNameInput {
    pub full_path: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderRenameItem {
    pub full_path: String,
    pub new_name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderRenameBatchPayload {
    pub parent_dir: String,
    pub items: Vec<SubfolderRenameItem>,
    pub label: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderMovePayload {
    pub parent_dir: String,
    pub source_paths: Vec<String>,
    pub destination_dir: String,
    pub label: Option<String>,
}

#[tauri::command]
pub async fn subfolder_list(parent_dir: String) -> Result<Vec<SubfolderEntry>, String> {
    tokio::task::spawn_blocking(move || list_subfolders(Path::new(&parent_dir)))
        .await
        .map_err(|e| format!("subfolder list failed: {e}"))
}

#[tauri::command]
pub fn subfolder_preview_bulk_rename(
    folders: Vec<FolderNameInput>,
    options: BulkRenameOptions,
    all_sibling_names: Option<Vec<String>>,
) -> Vec<BulkRenamePreviewItem> {
    let pairs: Vec<(String, String)> = folders.into_iter().map(|f| (f.full_path, f.name)).collect();
    preview_bulk_rename(&pairs, &options, all_sibling_names.as_deref())
}

#[tauri::command]
pub async fn subfolder_rename_batch(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SubfolderRenameBatchPayload,
) -> Result<BulkRenameResult, String> {
    let storage = Arc::clone(&state.storage);
    let label_for_stack = payload
        .label
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Rename Subfolders".into());
    let pairs: Vec<(String, String)> = payload
        .items
        .into_iter()
        .map(|i| (i.full_path, i.new_name))
        .collect();

    let res = tokio::task::spawn_blocking(move || {
        rename_subfolders_batch(
            &storage,
            Path::new(&payload.parent_dir),
            &pairs,
            payload.label.as_deref(),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("subfolder rename batch failed: {e}"))??;

    if res.renamed_count > 0 && !res.transaction_id.is_empty() {
        state.undo_redo.push(make_history_tx_operation(
            Arc::clone(&state.storage),
            res.transaction_id.clone(),
            label_for_stack,
        ));
        emit_undo_redo_status(&app, &state);
    }

    Ok(res)
}

#[derive(Debug, serde::Serialize)]
pub struct CreatedSubfolderResult {
    pub path: String,
}

#[tauri::command]
pub async fn subfolder_create(
    app: AppHandle,
    state: State<'_, AppState>,
    parent_dir: String,
    folder_name: String,
) -> Result<CreatedSubfolderResult, String> {
    let created = tokio::task::spawn_blocking(move || {
        create_subfolder(Path::new(&parent_dir), &folder_name)
    })
    .await
    .map_err(|e| format!("subfolder create failed: {e}"))??;

    let display_name = created
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let undo_path = created.clone();
    let redo_path = created.clone();

    state.undo_redo.push(UndoRedoOperation {
        id: format!(
            "sub-create-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ),
        label: format!("Create folder: {display_name}"),
        undo: Arc::new(move || {
            let p = undo_path.clone();
            Box::pin(async move {
                // Only remove if empty so user files added afterwards are never lost.
                if let Ok(mut entries) = fs::read_dir(&p) {
                    if entries.next().is_none() {
                        let _ = fs::remove_dir(&p);
                    }
                }
                Ok(())
            })
        }),
        redo: Arc::new(move || {
            let p = redo_path.clone();
            Box::pin(async move { fs::create_dir_all(&p).map_err(|e| e.to_string()) })
        }),
    });
    emit_undo_redo_status(&app, &state);

    Ok(CreatedSubfolderResult {
        path: created.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn subfolder_move(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SubfolderMovePayload,
) -> Result<ApplyPlanResult, String> {
    let storage = Arc::clone(&state.storage);
    let label_for_stack = payload
        .label
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Move Subfolders".into());

    let res = tokio::task::spawn_blocking(move || {
        move_subfolders_to_destination(
            &storage,
            Path::new(&payload.parent_dir),
            &payload.source_paths,
            Path::new(&payload.destination_dir),
            payload.label.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("subfolder move failed: {e}"))??;

    if res.moved_count > 0 && !res.transaction_id.is_empty() {
        state.undo_redo.push(make_history_tx_operation(
            Arc::clone(&state.storage),
            res.transaction_id.clone(),
            label_for_stack,
        ));
        emit_undo_redo_status(&app, &state);
    }

    Ok(res)
}

#[tauri::command]
pub fn subfolder_auto_group_plan(
    parent_dir: String,
    subfolders: Vec<SubfolderEntry>,
    prefix_numbers: bool,
) -> OrganizePlan {
    build_subfolder_auto_group_plan(Path::new(&parent_dir), &subfolders, prefix_numbers)
}

// ============================================================================
// History Commands (`history:*`)
// ============================================================================

#[tauri::command]
pub fn history_list(state: State<'_, AppState>) -> Vec<HistoryTransaction> {
    state.storage.load_user_data().history
}

#[tauri::command]
pub async fn history_undo(
    app: AppHandle,
    state: State<'_, AppState>,
    transaction_id: String,
) -> Result<UndoResult, String> {
    let data = state.storage.load_user_data();
    let tx_label = data
        .history
        .into_iter()
        .find(|h| h.id == transaction_id)
        .map(|h| h.label);

    let storage = Arc::clone(&state.storage);
    let tx_id = transaction_id.clone();
    let res = tokio::task::spawn_blocking(move || undo_history_transaction(&storage, &tx_id))
        .await
        .map_err(|e| format!("history undo task failed: {e}"))??;

    if res.failed_count == 0 {
        if let Some(label) = tx_label {
            let op = make_history_tx_operation(
                Arc::clone(&state.storage),
                transaction_id.clone(),
                label,
            );
            state.undo_redo.sync_history_manual_undo(&transaction_id, op);
            emit_undo_redo_status(&app, &state);
        }
    }

    Ok(res)
}

#[tauri::command]
pub async fn history_redo(
    app: AppHandle,
    state: State<'_, AppState>,
    transaction_id: String,
) -> Result<RedoResult, String> {
    let data = state.storage.load_user_data();
    let tx_label = data
        .history
        .into_iter()
        .find(|h| h.id == transaction_id)
        .map(|h| h.label);

    let storage = Arc::clone(&state.storage);
    let tx_id = transaction_id.clone();
    let res = tokio::task::spawn_blocking(move || redo_history_transaction(&storage, &tx_id))
        .await
        .map_err(|e| format!("history redo task failed: {e}"))??;

    if let Some(label) = tx_label {
        let op = make_history_tx_operation(
            Arc::clone(&state.storage),
            transaction_id.clone(),
            label,
        );
        state.undo_redo.sync_history_manual_redo(&transaction_id, op);
        emit_undo_redo_status(&app, &state);
    }

    Ok(res)
}

// ============================================================================
// Folder Auto-Watch Commands (`folderwatch:*`)
// ============================================================================

#[tauri::command]
pub fn folderwatch_status(state: State<'_, AppState>) -> FolderAutoWatchStatus {
    state.folder_watcher.get_status(&state.storage)
}

/// Seeds the global Undo stack on startup from persisted non-undone history records.
pub fn seed_history_undo_stack(state: &AppState) {
    let data = state.storage.load_user_data();
    let ops: Vec<UndoRedoOperation> = data
        .history
        .into_iter()
        .filter(|tx| !tx.undone)
        .rev()
        .map(|tx| make_history_tx_operation(Arc::clone(&state.storage), tx.id, tx.label))
        .collect();
    state.undo_redo.seed_undo(ops);
}

/// Registers the event listener that syncs auto-watch transactions into Undo/Redo and notifies the UI.
pub fn wire_folder_watcher_events(app: AppHandle, state: &AppState) {
    let storage = Arc::clone(&state.storage);
    state.folder_watcher.set_on_events(Arc::new(move |events| {
        let mut seen = HashSet::new();
        if let Some(st) = app.try_state::<AppState>() {
            for ev in &events {
                if !ev.transaction_id.is_empty() && seen.insert(ev.transaction_id.clone()) {
                    let folder_name = Path::new(&ev.folder_path)
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_else(|| ev.folder_path.clone());
                    st.undo_redo.push(make_history_tx_operation(
                        Arc::clone(&storage),
                        ev.transaction_id.clone(),
                        format!("Auto-Watch ({folder_name})"),
                    ));
                }
            }
            if !seen.is_empty() {
                emit_undo_redo_status(&app, &st);
            }
        }
        let _ = app.emit("folderwatch:event", events);
    }));
}
