use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use crate::safety::{
    is_protected_path, is_symlink_or_reparse_point, normalize_for_protection_check,
};
use crate::storage::{StorageError, StorageManager, now_iso, random_hex};
use crate::types::{
    ApplyPlanResult, HistoryMove, HistoryTransaction, HistoryTransactionKind, MovePathError,
    PlannedMove, RedoResult, UndoResult,
};

#[derive(Debug, Clone)]
pub struct ApplyMovesParams {
    pub kind: HistoryTransactionKind,
    pub label: String,
    pub root_path: PathBuf,
    pub moves: Vec<PlannedMove>,
}

/// Low-level filesystem hook allowing deterministic unit tests for `EXDEV` / `ENOSPC` rollback paths.
pub trait MoveFsOps {
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()>;
    fn remove_all(&self, path: &Path) -> io::Result<()>;
}

pub struct RealMoveFs;

impl MoveFsOps for RealMoveFs {
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()> {
        copy_recursive_no_follow(from, to)
    }

    fn remove_all(&self, path: &Path) -> io::Result<()> {
        let meta = fs::symlink_metadata(path)?;
        if meta.file_type().is_dir() && !is_symlink_or_reparse_point(path) {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        }
    }
}

fn is_cross_device_error(err: &io::Error) -> bool {
    match err.raw_os_error() {
        // Windows ERROR_NOT_SAME_DEVICE = 17; Unix EXDEV = 18
        Some(17) | Some(18) => true,
        _ => err.kind().to_string().to_ascii_lowercase().contains("cross"),
    }
}

fn copy_recursive_no_follow(from: &Path, to: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(from)?;
    if is_symlink_or_reparse_point(from) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Sembolik bağ/junction güvenlik nedeniyle kopyalanmadı.",
        ));
    }
    if meta.is_dir() {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            let child_src = entry.path();
            if is_symlink_or_reparse_point(&child_src) {
                continue;
            }
            let child_dst = to.join(entry.file_name());
            copy_recursive_no_follow(&child_src, &child_dst)?;
        }
        Ok(())
    } else {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(from, to)?;
        Ok(())
    }
}

/// Splits a file name like Node.js `path.parse` (dotfiles like `.env` have empty extension).
/// When `is_directory` is `true`, dotted folder names (e.g. `project.v1`) are preserved intact.
fn split_stem_and_ext(file_name: &str, is_directory: bool) -> (&str, &str) {
    if is_directory {
        return (file_name, "");
    }
    if let Some(dot_idx) = file_name.rfind('.') {
        if dot_idx == 0 {
            return (file_name, "");
        }
        return (&file_name[..dot_idx], &file_name[dot_idx..]);
    }
    (file_name, "")
}

fn is_safe_single_file_name(name: &str) -> bool {
    if name.is_empty()
        || name.contains('\0')
        || name.contains('/')
        || name.contains('\\')
        || name == "."
        || name == ".."
    {
        return false;
    }
    let mut comps = Path::new(name).components();
    matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none()
}

fn is_path_within_root(root: &Path, candidate: &Path) -> bool {
    let root_norm = normalize_for_protection_check(&root.to_string_lossy());
    let cand_norm = normalize_for_protection_check(&candidate.to_string_lossy());
    if root_norm.is_empty() || cand_norm.is_empty() {
        return false;
    }
    cand_norm == root_norm || cand_norm.starts_with(&format!("{root_norm}\\"))
}

pub fn resolve_collision_path(target_dir: &Path, file_name: &str, is_directory: bool) -> PathBuf {
    let (stem, ext) = split_stem_and_ext(file_name, is_directory);
    let mut candidate = target_dir.join(file_name);
    let mut counter: u32 = 1;
    while candidate.exists() || fs::symlink_metadata(&candidate).is_ok() {
        candidate = target_dir.join(format!("{stem} ({counter}){ext}"));
        counter += 1;
    }
    candidate
}

pub fn safe_move_with_ops(from: &Path, to: &Path, ops: &dyn MoveFsOps) -> io::Result<()> {
    match ops.rename(from, to) {
        Ok(()) => Ok(()),
        Err(err) if is_cross_device_error(&err) => {
            if let Err(cp_err) = ops.copy_recursive(from, to) {
                // Roll back partial destination copy on ENOSPC or mid-copy I/O failure.
                let _ = ops.remove_all(to);
                return Err(cp_err);
            }
            if let Err(rm_err) = ops.remove_all(from) {
                // Source could not be removed (e.g. locked) -> remove duplicate destination copy.
                let _ = ops.remove_all(to);
                return Err(rm_err);
            }
            Ok(())
        }
        Err(err) => Err(err),
    }
}

pub fn safe_move(from: &Path, to: &Path) -> io::Result<()> {
    safe_move_with_ops(from, to, &RealMoveFs)
}

fn path_key_lower(path: &Path) -> String {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    };
    let mut parts: Vec<String> = Vec::new();
    for comp in abs.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop();
            }
            other => parts.push(other.as_os_str().to_string_lossy().to_lowercase()),
        }
    }
    parts.join("\\")
}

fn path_exists_or_link(path: &Path) -> bool {
    path.exists() || fs::symlink_metadata(path).is_ok()
}

fn is_path_directory(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .map(|m| m.file_type().is_dir())
        .unwrap_or(false)
}

fn relative_segments_inside_root(root: &Path, target_dir: &Path) -> Option<Vec<std::ffi::OsString>> {
    let root_norm = root.to_string_lossy().replace('/', "\\");
    let target_norm = target_dir.to_string_lossy().replace('/', "\\");
    let root_parts: Vec<&str> = root_norm
        .trim_end_matches('\\')
        .split('\\')
        .filter(|s| !s.is_empty())
        .collect();
    let target_parts: Vec<&str> = target_norm
        .trim_end_matches('\\')
        .split('\\')
        .filter(|s| !s.is_empty())
        .collect();
    if root_parts.is_empty() || target_parts.len() < root_parts.len() {
        return None;
    }
    for (r, t) in root_parts.iter().zip(target_parts.iter()) {
        if r.to_lowercase() != t.to_lowercase() {
            return None;
        }
    }
    let mut segments = Vec::with_capacity(target_parts.len() - root_parts.len());
    for seg in &target_parts[root_parts.len()..] {
        if *seg == "." {
            continue;
        }
        if *seg == ".." {
            return None;
        }
        segments.push(std::ffi::OsString::from(*seg));
    }
    Some(segments)
}

fn cleanup_empty_dirs_deepest_first(dirs: &[String]) {
    let mut sorted = dirs.to_vec();
    sorted.sort_by_key(|b| std::cmp::Reverse(b.len()));
    for dir in sorted {
        let p = Path::new(&dir);
        if let Ok(mut entries) = fs::read_dir(p) {
            if entries.next().is_none() {
                let _ = fs::remove_dir(p);
            }
        }
    }
}

pub fn apply_planned_moves(
    storage: &StorageManager,
    params: ApplyMovesParams,
) -> Result<ApplyPlanResult, StorageError> {
    apply_planned_moves_with_ops(storage, params, &RealMoveFs)
}

pub fn apply_planned_moves_with_ops(
    storage: &StorageManager,
    params: ApplyMovesParams,
    ops: &dyn MoveFsOps,
) -> Result<ApplyPlanResult, StorageError> {
    let transaction_id = format!(
        "tx-{}-{}",
        chrono::Utc::now().timestamp_millis(),
        random_hex(3)
    );
    let mut executed_moves: Vec<HistoryMove> = Vec::new();
    let mut created_dirs_set: HashSet<String> = HashSet::new();
    let mut errors: Vec<MovePathError> = Vec::new();

    for mv in params.moves.into_iter().filter(|m| m.enabled) {
        if is_protected_path(&mv.source_path) || is_protected_path(&mv.target_dir) {
            errors.push(MovePathError {
                path: mv.source_path,
                message: "Korumalı sistem yolu atlandı.".into(),
            });
            continue;
        }
        if !is_safe_single_file_name(&mv.file_name) {
            errors.push(MovePathError {
                path: mv.source_path,
                message: "Geçersiz dosya adı güvenlik nedeniyle atlandı.".into(),
            });
            continue;
        }

        let src_path = Path::new(&mv.source_path);
        let target_dir = Path::new(&mv.target_dir);

        if !params.root_path.as_os_str().is_empty() {
            if !is_path_within_root(&params.root_path, target_dir) {
                errors.push(MovePathError {
                    path: mv.source_path,
                    message: "Hedef klasör seçili kök dizin dışında olduğu için atlandı.".into(),
                });
                continue;
            }
            if params.kind == HistoryTransactionKind::Folder
                && !is_path_within_root(&params.root_path, src_path)
            {
                errors.push(MovePathError {
                    path: mv.source_path,
                    message: "Kaynak dosya seçili kök dizin dışında olduğu için atlandı.".into(),
                });
                continue;
            }
        }

        if fs::symlink_metadata(src_path).is_err() {
            errors.push(MovePathError {
                path: mv.source_path,
                message: "Kaynak dosya bulunamadı.".into(),
            });
            continue;
        }
        if is_symlink_or_reparse_point(src_path) {
            errors.push(MovePathError {
                path: mv.source_path,
                message: "Sembolik bağ/junction güvenlik nedeniyle atlandı.".into(),
            });
            continue;
        }

        // Track newly created directories so undo can cleanly remove them if empty.
        let ensure_result: io::Result<()> = (|| {
            if let Some(segments) = relative_segments_inside_root(&params.root_path, target_dir) {
                let mut cur = params.root_path.clone();
                for seg in segments {
                    cur.push(seg);
                    if !path_exists_or_link(&cur) {
                        fs::create_dir_all(&cur)?;
                        created_dirs_set.insert(cur.to_string_lossy().into_owned());
                    }
                }
            } else if !path_exists_or_link(target_dir) {
                fs::create_dir_all(target_dir)?;
                created_dirs_set.insert(target_dir.to_string_lossy().into_owned());
            }
            Ok(())
        })();

        if let Err(err) = ensure_result {
            errors.push(MovePathError {
                path: mv.source_path,
                message: err.to_string(),
            });
            continue;
        }

        let final_target = resolve_collision_path(target_dir, &mv.file_name, mv.is_directory);
        if is_protected_path(&final_target.to_string_lossy()) {
            errors.push(MovePathError {
                path: mv.source_path,
                message: "Korumalı hedef yol güvenlik nedeniyle atlandı.".into(),
            });
            continue;
        }
        match safe_move_with_ops(src_path, &final_target, ops) {
            Ok(()) => {
                executed_moves.push(HistoryMove {
                    from: mv.source_path,
                    to: final_target.to_string_lossy().into_owned(),
                });
            }
            Err(err) => {
                errors.push(MovePathError {
                    path: mv.source_path,
                    message: err.to_string(),
                });
            }
        }
    }

    let moved_count = executed_moves.len();
    let failed_count = errors.len();

    if !executed_moves.is_empty() {
        let mut created_dirs: Vec<String> = created_dirs_set.into_iter().collect();
        created_dirs.sort_by_key(|b| std::cmp::Reverse(b.len()));

        let tx = HistoryTransaction {
            id: transaction_id.clone(),
            kind: params.kind,
            label: params.label,
            root_path: params.root_path.to_string_lossy().into_owned(),
            created_at: now_iso(),
            undone: false,
            moves: executed_moves.clone(),
            created_dirs: created_dirs.clone(),
        };

        if let Err(persist_err) = storage.append_history_transaction(tx) {
            // Persistence failed (e.g. ENOSPC): roll back all moved files and created empty dirs.
            for mv in executed_moves.iter().rev() {
                let _ = safe_move_with_ops(Path::new(&mv.to), Path::new(&mv.from), ops);
            }
            cleanup_empty_dirs_deepest_first(&created_dirs);
            return Err(persist_err);
        }
    }

    Ok(ApplyPlanResult {
        transaction_id,
        moved_count,
        failed_count,
        errors,
    })
}

struct BatchStep {
    index: usize,
    src: PathBuf,
    dst: PathBuf,
}

struct PreparedStep {
    index: usize,
    src: PathBuf,
    dst: PathBuf,
    is_directory: bool,
    temp_path: Option<PathBuf>,
}

/// Executes a reversible batch of moves with 2-phase temp staging so cyclic (`A <-> B`),
/// chained (`01 -> 02, 02 -> 03`), and case-only renames succeed without collision corruption.
fn execute_reversible_batch_moves(
    steps: Vec<BatchStep>,
    temp_tag: &str,
    ops: &dyn MoveFsOps,
) -> (HashMap<usize, String>, Vec<MovePathError>) {
    let mut succeeded: HashMap<usize, String> = HashMap::new();
    let mut errors: Vec<MovePathError> = Vec::new();
    let mut existing: Vec<PreparedStep> = Vec::new();

    for step in steps {
        if !path_exists_or_link(&step.src) {
            // Idempotent recovery: if an earlier undo was interrupted mid-batch and this item
            // is already sitting at its destination, count it as recovered rather than failing.
            if temp_tag == "undo" && path_exists_or_link(&step.dst) {
                succeeded.insert(step.index, step.dst.to_string_lossy().into_owned());
                continue;
            }
            errors.push(MovePathError {
                path: step.src.to_string_lossy().into_owned(),
                message: if temp_tag == "undo" {
                    "Taşınan dosya artık mevcut değil.".into()
                } else {
                    "Kaynak dosya artık mevcut değil.".into()
                },
            });
            continue;
        }
        existing.push(PreparedStep {
            index: step.index,
            is_directory: is_path_directory(&step.src),
            src: step.src,
            dst: step.dst,
            temp_path: None,
        });
    }

    let src_lower_set: HashSet<String> = existing.iter().map(|s| path_key_lower(&s.src)).collect();
    let dst_lower_set: HashSet<String> = existing.iter().map(|s| path_key_lower(&s.dst)).collect();

    // Phase 1: stage case-only or cyclic/chained overlapping moves to unique temp siblings.
    let mut staged: Vec<PreparedStep> = Vec::with_capacity(existing.len());
    for mut step in existing {
        let src_lower = path_key_lower(&step.src);
        let dst_lower = path_key_lower(&step.dst);
        let is_case_only = src_lower == dst_lower;
        let is_overlapping = (is_case_only && step.src != step.dst)
            || (!is_case_only
                && (src_lower_set.contains(&dst_lower) || dst_lower_set.contains(&src_lower)));

        if is_overlapping {
            let parent = step.src.parent().unwrap_or_else(|| Path::new("."));
            let temp_path = parent.join(format!(".kapsul-{temp_tag}-{}", random_hex(4)));
            match ops.rename(&step.src, &temp_path) {
                Ok(()) => {
                    step.temp_path = Some(temp_path);
                    staged.push(step);
                }
                Err(err) => {
                    errors.push(MovePathError {
                        path: step.src.to_string_lossy().into_owned(),
                        message: err.to_string(),
                    });
                }
            }
        } else {
            staged.push(step);
        }
    }

    // Phase 2: move each item to its exact target (or collision-safe sibling if occupied by an unrelated file).
    for step in staged {
        let actual_src = step.temp_path.as_deref().unwrap_or(&step.src);
        let src_lower = path_key_lower(&step.src);
        let dst_lower = path_key_lower(&step.dst);
        let is_case_only = src_lower == dst_lower;

        if is_case_only && step.src == step.dst {
            succeeded.insert(step.index, step.dst.to_string_lossy().into_owned());
            continue;
        }

        let target_dir = step.dst.parent().unwrap_or_else(|| Path::new("."));
        if let Err(err) = fs::create_dir_all(target_dir) {
            if let Some(tmp) = &step.temp_path {
                let _ = ops.rename(tmp, &step.src);
            }
            errors.push(MovePathError {
                path: step.src.to_string_lossy().into_owned(),
                message: err.to_string(),
            });
            continue;
        }

        let target_name = step
            .dst
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();

        let final_target = if !is_case_only && path_exists_or_link(&step.dst) {
            resolve_collision_path(target_dir, &target_name, step.is_directory)
        } else {
            step.dst.clone()
        };

        match safe_move_with_ops(actual_src, &final_target, ops) {
            Ok(()) => {
                succeeded.insert(step.index, final_target.to_string_lossy().into_owned());
            }
            Err(err) => {
                if let Some(tmp) = &step.temp_path {
                    let _ = ops.rename(tmp, &step.src);
                }
                errors.push(MovePathError {
                    path: step.src.to_string_lossy().into_owned(),
                    message: err.to_string(),
                });
            }
        }
    }

    (succeeded, errors)
}

pub fn undo_history_transaction(
    storage: &StorageManager,
    transaction_id: &str,
) -> Result<UndoResult, String> {
    undo_history_transaction_with_ops(storage, transaction_id, &RealMoveFs)
}

pub fn undo_history_transaction_with_ops(
    storage: &StorageManager,
    transaction_id: &str,
    ops: &dyn MoveFsOps,
) -> Result<UndoResult, String> {
    let data = storage.load_user_data();
    let tx = data
        .history
        .into_iter()
        .find(|h| h.id == transaction_id)
        .ok_or_else(|| "Geri alınacak işlem kaydı bulunamadı.".to_string())?;
    if tx.undone {
        return Err("Bu işlem zaten geri alınmış.".to_string());
    }

    let mut steps: Vec<BatchStep> = Vec::with_capacity(tx.moves.len());
    for (i, mv) in tx.moves.iter().enumerate().rev() {
        steps.push(BatchStep {
            index: i,
            src: PathBuf::from(&mv.to),
            dst: PathBuf::from(&mv.from),
        });
    }

    let (succeeded, errors) = execute_reversible_batch_moves(steps, "undo", ops);
    let restored_count = succeeded.len();

    let updated_moves: Vec<HistoryMove> = tx
        .moves
        .iter()
        .enumerate()
        .map(|(idx, mv)| match succeeded.get(&idx) {
            Some(actual_from) => HistoryMove {
                from: actual_from.clone(),
                to: mv.to.clone(),
            },
            None => mv.clone(),
        })
        .collect();

    let mut removed_dirs = 0usize;
    let mut sorted_dirs = tx.created_dirs.clone();
    sorted_dirs.sort_by_key(|b| std::cmp::Reverse(b.len()));
    for dir in sorted_dirs {
        let p = Path::new(&dir);
        if let Ok(mut entries) = fs::read_dir(p) {
            if entries.next().is_none() && fs::remove_dir(p).is_ok() {
                removed_dirs += 1;
            }
        }
    }

    // Only mark fully undone when zero errors remain so retry can recover locked/interrupted items.
    if errors.is_empty() && (restored_count > 0 || tx.moves.is_empty()) {
        storage
            .update_history_transaction_state(transaction_id, true, Some(updated_moves))
            .map_err(|e| e.to_string())?;
    } else if restored_count > 0 {
        storage
            .update_history_transaction_state(transaction_id, false, Some(updated_moves))
            .map_err(|e| e.to_string())?;
    }

    Ok(UndoResult {
        transaction_id: transaction_id.to_string(),
        restored_count,
        failed_count: errors.len(),
        removed_dirs,
        errors,
    })
}

pub fn redo_history_transaction(
    storage: &StorageManager,
    transaction_id: &str,
) -> Result<RedoResult, String> {
    redo_history_transaction_with_ops(storage, transaction_id, &RealMoveFs)
}

pub fn redo_history_transaction_with_ops(
    storage: &StorageManager,
    transaction_id: &str,
    ops: &dyn MoveFsOps,
) -> Result<RedoResult, String> {
    let data = storage.load_user_data();
    let tx = data
        .history
        .into_iter()
        .find(|h| h.id == transaction_id)
        .ok_or_else(|| "Yinelenecek işlem kaydı bulunamadı.".to_string())?;
    if !tx.undone {
        return Err("Bu işlem zaten uygulanmış durumda.".to_string());
    }

    let steps: Vec<BatchStep> = tx
        .moves
        .iter()
        .enumerate()
        .map(|(index, mv)| BatchStep {
            index,
            src: PathBuf::from(&mv.from),
            dst: PathBuf::from(&mv.to),
        })
        .collect();

    let (succeeded, errors) = execute_reversible_batch_moves(steps, "redo", ops);
    let reapplied_count = succeeded.len();

    let updated_moves: Vec<HistoryMove> = tx
        .moves
        .iter()
        .enumerate()
        .map(|(idx, mv)| match succeeded.get(&idx) {
            Some(actual_to) => HistoryMove {
                from: mv.from.clone(),
                to: actual_to.clone(),
            },
            None => mv.clone(),
        })
        .collect();

    if reapplied_count > 0 || tx.moves.is_empty() {
        storage
            .update_history_transaction_state(transaction_id, false, Some(updated_moves))
            .map_err(|e| e.to_string())?;
    }

    Ok(RedoResult {
        transaction_id: transaction_id.to_string(),
        reapplied_count,
        failed_count: errors.len(),
        errors,
    })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use tempfile::tempdir;

    use super::*;

    fn mk_move(id: &str, src: &Path, dst_dir: &Path, name: &str, is_dir: bool) -> PlannedMove {
        PlannedMove {
            id: id.into(),
            source_path: src.to_string_lossy().into_owned(),
            target_dir: dst_dir.to_string_lossy().into_owned(),
            target_path: dst_dir.join(name).to_string_lossy().into_owned(),
            file_name: name.into(),
            bucket: dst_dir
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default(),
            size_bytes: 5,
            is_directory: is_dir,
            reason: "test".into(),
            enabled: true,
            collision_rename: None,
        }
    }

    #[test]
    fn preserves_dotted_folder_names_on_collision() {
        let dir = tempdir().unwrap();
        let folder = dir.path().join("project.v1");
        let file = dir.path().join("report.pdf");
        let dotfile = dir.path().join(".env");
        fs::create_dir(&folder).unwrap();
        fs::write(&file, "a").unwrap();
        fs::write(&dotfile, "b").unwrap();

        let next_folder = resolve_collision_path(dir.path(), "project.v1", true);
        assert_eq!(next_folder.file_name().unwrap(), "project.v1 (1)");

        let next_file = resolve_collision_path(dir.path(), "report.pdf", false);
        assert_eq!(next_file.file_name().unwrap(), "report (1).pdf");

        let next_dot = resolve_collision_path(dir.path(), ".env", false);
        assert_eq!(next_dot.file_name().unwrap(), ".env (1)");
    }

    #[test]
    fn apply_undo_redo_with_collision_and_idempotent_power_loss_recovery() {
        let root = tempdir().unwrap();
        let state_dir = root.path().join("_state");
        let storage = StorageManager::new(state_dir);

        let f1 = root.path().join("a.txt");
        let f2 = root.path().join("b.txt");
        let dest = root.path().join("Docs");
        fs::write(&f1, "ALPHA").unwrap();
        fs::write(&f2, "BETA").unwrap();

        let res = apply_planned_moves(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "Sort".into(),
                root_path: root.path().to_path_buf(),
                moves: vec![
                    mk_move("m1", &f1, &dest, "a.txt", false),
                    mk_move("m2", &f2, &dest, "b.txt", false),
                ],
            },
        )
        .unwrap();
        assert_eq!(res.moved_count, 2);
        assert_eq!(res.failed_count, 0);

        // Put an unrelated file at original f1 location to force collision-safe restore
        fs::write(&f1, "UNRELATED").unwrap();

        // Simulate power-loss mid-undo: f2 already moved back before state.json update
        fs::rename(dest.join("b.txt"), &f2).unwrap();

        let undo = undo_history_transaction(&storage, &res.transaction_id).unwrap();
        assert_eq!(undo.failed_count, 0);
        assert_eq!(undo.restored_count, 2);
        assert_eq!(fs::read_to_string(&f1).unwrap(), "UNRELATED");
        assert_eq!(
            fs::read_to_string(root.path().join("a (1).txt")).unwrap(),
            "ALPHA"
        );
        assert_eq!(fs::read_to_string(&f2).unwrap(), "BETA");
        assert!(!dest.exists());

        // Redo tracks collision-adjusted `a (1).txt` back into Docs/a.txt
        let redo = redo_history_transaction(&storage, &res.transaction_id).unwrap();
        assert_eq!(redo.failed_count, 0);
        assert_eq!(redo.reapplied_count, 2);
        assert_eq!(fs::read_to_string(dest.join("a.txt")).unwrap(), "ALPHA");
        assert_eq!(fs::read_to_string(dest.join("b.txt")).unwrap(), "BETA");
    }

    #[test]
    fn rolls_back_moves_and_partial_copies_on_exdev_enospc_and_persist_failure() {
        let root = tempdir().unwrap();

        // 1. EXDEV + ENOSPC mid-copy cleans up partial destination file and preserves source.
        struct ExdevEnospcOps {
            fail_once: AtomicBool,
        }
        impl MoveFsOps for ExdevEnospcOps {
            fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
                if self.fail_once.swap(false, Ordering::SeqCst) {
                    return Err(io::Error::from_raw_os_error(17));
                }
                fs::rename(from, to)
            }
            fn copy_recursive(&self, _from: &Path, to: &Path) -> io::Result<()> {
                if let Some(p) = to.parent() {
                    fs::create_dir_all(p)?;
                }
                fs::write(to, "PARTIAL_")?;
                Err(io::Error::new(io::ErrorKind::StorageFull, "ENOSPC"))
            }
            fn remove_all(&self, path: &Path) -> io::Result<()> {
                RealMoveFs.remove_all(path)
            }
        }

        let storage = StorageManager::new(root.path().join("_state"));
        let src = root.path().join("big.bin");
        let dest = root.path().join("OtherVol");
        fs::write(&src, "FULL_PAYLOAD").unwrap();

        let res = apply_planned_moves_with_ops(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "EXDEV ENOSPC".into(),
                root_path: root.path().to_path_buf(),
                moves: vec![mk_move("ex1", &src, &dest, "big.bin", false)],
            },
            &ExdevEnospcOps {
                fail_once: AtomicBool::new(true),
            },
        )
        .unwrap();
        assert_eq!(res.moved_count, 0);
        assert_eq!(res.failed_count, 1);
        assert_eq!(fs::read_to_string(&src).unwrap(), "FULL_PAYLOAD");
        assert!(!dest.join("big.bin").exists());

        // 2. EXDEV + locked source removal failure cleans up duplicate destination copy.
        struct ExdevLockedRmOps {
            blocked_parent: PathBuf,
        }
        impl MoveFsOps for ExdevLockedRmOps {
            fn rename(&self, _from: &Path, _to: &Path) -> io::Result<()> {
                Err(io::Error::from_raw_os_error(17))
            }
            fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()> {
                RealMoveFs.copy_recursive(from, to)
            }
            fn remove_all(&self, path: &Path) -> io::Result<()> {
                if path.file_name().and_then(|n| n.to_str()) == Some("big.bin")
                    && path.parent() == Some(self.blocked_parent.as_path())
                {
                    return Err(io::Error::new(io::ErrorKind::PermissionDenied, "EBUSY"));
                }
                RealMoveFs.remove_all(path)
            }
        }
        let res_lock = apply_planned_moves_with_ops(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "EXDEV Lock".into(),
                root_path: root.path().to_path_buf(),
                moves: vec![mk_move("ex2", &src, &dest, "big.bin", false)],
            },
            &ExdevLockedRmOps {
                blocked_parent: root.path().to_path_buf(),
            },
        )
        .unwrap();
        assert_eq!(res_lock.moved_count, 0);
        assert_eq!(res_lock.failed_count, 1);
        assert_eq!(fs::read_to_string(&src).unwrap(), "FULL_PAYLOAD");
        assert!(!dest.join("big.bin").exists());

        // 3. Persistence failure (state_dir blocked by a regular file) rolls back moved files + empty created dirs.
        let blocked_state_path = root.path().join("blocked_state_file");
        fs::write(&blocked_state_path, "not-a-dir").unwrap();
        let bad_storage = StorageManager::new(blocked_state_path);
        let report = root.path().join("report.txt");
        let archive = root.path().join("Archive");
        fs::write(&report, "IMPORTANT").unwrap();

        let err = apply_planned_moves(
            &bad_storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "Persist Fail".into(),
                root_path: root.path().to_path_buf(),
                moves: vec![mk_move("pf1", &report, &archive, "report.txt", false)],
            },
        );
        assert!(err.is_err());
        assert_eq!(fs::read_to_string(&report).unwrap(), "IMPORTANT");
        assert!(!archive.exists());
    }

    #[test]
    fn blocks_protected_destination_and_handles_cyclic_undo_redo() {
        let root = tempdir().unwrap();
        let storage = StorageManager::new(root.path().join("_state"));
        let safe = root.path().join("normal.txt");
        fs::write(&safe, "hello").unwrap();

        let bad = apply_planned_moves(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "Protected".into(),
                root_path: root.path().to_path_buf(),
                moves: vec![mk_move(
                    "p1",
                    &safe,
                    Path::new("\\\\?\\C:\\Windows\\System32"),
                    "normal.txt",
                    false,
                )],
            },
        )
        .unwrap();
        assert_eq!(bad.moved_count, 0);
        assert_eq!(bad.failed_count, 1);
        assert_eq!(fs::read_to_string(&safe).unwrap(), "hello");

        // Cyclic swap transaction A <-> B undo and redo via 2-phase temp staging
        let a = root.path().join("alpha");
        let b = root.path().join("beta");
        fs::create_dir(&a).unwrap();
        fs::create_dir(&b).unwrap();
        fs::write(a.join("id.txt"), "A").unwrap();
        fs::write(b.join("id.txt"), "B").unwrap();

        storage
            .append_history_transaction(HistoryTransaction {
                id: "tx-swap".into(),
                kind: HistoryTransactionKind::Folder,
                label: "Swap".into(),
                root_path: root.path().to_string_lossy().into_owned(),
                created_at: now_iso(),
                undone: false,
                moves: vec![
                    HistoryMove {
                        from: a.to_string_lossy().into_owned(),
                        to: b.to_string_lossy().into_owned(),
                    },
                    HistoryMove {
                        from: b.to_string_lossy().into_owned(),
                        to: a.to_string_lossy().into_owned(),
                    },
                ],
                created_dirs: vec![],
            })
            .unwrap();

        let u = undo_history_transaction(&storage, "tx-swap").unwrap();
        assert_eq!(u.failed_count, 0);
        assert_eq!(u.restored_count, 2);
        assert_eq!(fs::read_to_string(a.join("id.txt")).unwrap(), "B");
        assert_eq!(fs::read_to_string(b.join("id.txt")).unwrap(), "A");

        let r = redo_history_transaction(&storage, "tx-swap").unwrap();
        assert_eq!(r.failed_count, 0);
        assert_eq!(r.reapplied_count, 2);
        assert_eq!(fs::read_to_string(a.join("id.txt")).unwrap(), "A");
        assert_eq!(fs::read_to_string(b.join("id.txt")).unwrap(), "B");
    }

    #[cfg(windows)]
    #[test]
    fn skips_real_windows_junctions_and_recovers_from_exclusive_file_lock() {
        use std::os::windows::fs::OpenOptionsExt;

        let root = tempdir().unwrap();
        let storage = StorageManager::new(root.path().join("_state"));
        let sandbox = root.path().join("sandbox");
        let external = root.path().join("external");
        fs::create_dir_all(&sandbox).unwrap();
        fs::create_dir_all(&external).unwrap();
        fs::write(external.join("secret.txt"), "SAFE").unwrap();

        // Create real NTFS directory junction without requiring admin privileges.
        let junction = sandbox.join("ext-junction");
        let status = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &junction.to_string_lossy(),
                &external.to_string_lossy(),
            ])
            .output();
        if let Ok(out) = status {
            if out.status.success() {
                let res = apply_planned_moves(
                    &storage,
                    ApplyMovesParams {
                        kind: HistoryTransactionKind::Folder,
                        label: "Junction Guard".into(),
                        root_path: sandbox.clone(),
                        moves: vec![mk_move(
                            "j1",
                            &junction,
                            &sandbox.join("Moved"),
                            "ext-junction",
                            true,
                        )],
                    },
                )
                .unwrap();
                assert_eq!(res.moved_count, 0);
                assert_eq!(res.failed_count, 1);
                assert_eq!(fs::read_to_string(external.join("secret.txt")).unwrap(), "SAFE");
                let _ = fs::remove_dir(&junction);
            }
        }

        // Exclusive Windows lock (share_mode = 0) during undo leaves tx.undone = false and allows retry recovery.
        let f1 = sandbox.join("one.txt");
        let f2 = sandbox.join("two.txt");
        let dest = sandbox.join("Sorted");
        fs::write(&f1, "ONE").unwrap();
        fs::write(&f2, "TWO").unwrap();

        let applied = apply_planned_moves(
            &storage,
            ApplyMovesParams {
                kind: HistoryTransactionKind::Folder,
                label: "Lock Test".into(),
                root_path: sandbox.clone(),
                moves: vec![
                    mk_move("l1", &f1, &dest, "one.txt", false),
                    mk_move("l2", &f2, &dest, "two.txt", false),
                ],
            },
        )
        .unwrap();
        assert_eq!(applied.moved_count, 2);

        let moved_f2 = dest.join("two.txt");
        let locked_handle = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&moved_f2)
            .unwrap();

        let partial = undo_history_transaction(&storage, &applied.transaction_id).unwrap();
        assert_eq!(partial.restored_count, 1);
        assert_eq!(partial.failed_count, 1);
        let mid_tx = storage
            .load_user_data()
            .history
            .into_iter()
            .find(|t| t.id == applied.transaction_id)
            .unwrap();
        assert!(!mid_tx.undone);

        drop(locked_handle);

        let retried = undo_history_transaction(&storage, &applied.transaction_id).unwrap();
        assert_eq!(retried.failed_count, 0);
        assert_eq!(retried.restored_count, 2);
        let done_tx = storage
            .load_user_data()
            .history
            .into_iter()
            .find(|t| t.id == applied.transaction_id)
            .unwrap();
        assert!(done_tx.undone);
        assert_eq!(fs::read_to_string(&f1).unwrap(), "ONE");
        assert_eq!(fs::read_to_string(&f2).unwrap(), "TWO");
        assert!(!dest.exists());
    }
}
