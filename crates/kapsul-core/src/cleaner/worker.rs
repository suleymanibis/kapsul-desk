use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use rayon::prelude::*;

use crate::cleaner::actions::{
    clear_readonly_if_needed, discover_action_commands, execute_ini_prune, execute_json_prune,
    execute_shred_file, execute_sqlite_vacuum, execute_truncate_file, extended_fs_path,
    is_dir_empty_safe, is_symlink_or_reparse_ext, path_exists_no_follow, remove_empty_dir_safe,
    remove_file_safe, restore_readonly_safe,
};
use crate::cleaner::definitions::build_cleaner_definitions_with_options;
use crate::cleaner::types::{
    CleanerCategoryPreview, CleanerCommandItem, CleanerEnvPaths, CleanerExecutionOptions,
    CleanerHost, CleanerRuleDefinition, JunkScanOptions,
};
use crate::safety::{
    CompiledWhitelist, is_metadata_symlink_or_reparse_point, is_protected_path,
    is_protected_registry_path, is_safe_steam_redist_path, normalize_for_protection_check,
};
use crate::storage::now_iso;
use crate::types::{
    JunkActionCommandKind, JunkCategoryId, JunkCategoryScan, JunkCleanMode, JunkCleanProgress,
    JunkCleanResult, JunkFileEntry, JunkScanResult, JunkSubBreakdown, MovePathError,
};

pub const CLEANER_ENGINE_VERSION: &str = "2.0-declarative";

fn top_sample_files(commands: &[CleanerCommandItem], limit: usize) -> Vec<JunkFileEntry> {
    if commands.is_empty() || limit == 0 {
        return Vec::new();
    }
    let mut indices: Vec<usize> = (0..commands.len()).collect();
    if indices.len() > limit {
        indices.select_nth_unstable_by_key(limit - 1, |&idx| {
            std::cmp::Reverse(commands[idx].size_bytes)
        });
        indices.truncate(limit);
    }
    indices.sort_by_key(|&idx| std::cmp::Reverse(commands[idx].size_bytes));
    indices
        .into_iter()
        .map(|idx| to_junk_file_entry(&commands[idx]))
        .collect()
}

fn to_junk_file_entry(cmd: &CleanerCommandItem) -> JunkFileEntry {
    JunkFileEntry {
        path: cmd.path.clone(),
        name: cmd.name.clone(),
        size_bytes: cmd.size_bytes,
        modified_at: cmd.modified_at.clone(),
        is_directory: if cmd.is_directory { Some(true) } else { None },
        command: Some(cmd.command),
        detail: cmd.detail.clone(),
    }
}

fn build_category_scan(preview: &CleanerCategoryPreview) -> JunkCategoryScan {
    JunkCategoryScan {
        id: preview.definition.id,
        group: Some(preview.definition.group),
        title: preview.definition.title.clone(),
        description: preview.definition.description.clone(),
        risk: preview.definition.risk,
        default_selected: preview.definition.default_selected,
        file_count: preview.file_count,
        total_size_bytes: preview.total_size_bytes,
        sample_files: preview.sample_files.clone(),
        all_paths: preview
            .commands
            .iter()
            .take(200)
            .map(|c| c.path.clone())
            .collect(),
        breakdown: if preview.breakdown.is_empty() {
            None
        } else {
            Some(preview.breakdown.clone())
        },
        access_note: if preview.access_denied {
            Some("Bazı sistem dosyaları yönetici izni gerektirebilir.".into())
        } else {
            None
        },
        running_apps: if preview.running_apps.is_empty() {
            None
        } else {
            Some(preview.running_apps.clone())
        },
        engine_commands: Some(preview.engine_commands.clone()),
    }
}

fn preview_single_cleaner(
    def: CleanerRuleDefinition,
    running_procs: &HashSet<String>,
    whitelist_patterns: &[String],
    host: &dyn CleanerHost,
) -> CleanerCategoryPreview {
    let mut running_apps = Vec::new();
    for proc_spec in &def.running_processes {
        if running_procs.contains(&proc_spec.exe.to_ascii_lowercase()) {
            running_apps.push(proc_spec.display_name.clone());
        }
    }

    if def.id == JunkCategoryId::RecycleBin {
        let rb = host.scan_recycle_bin();
        let samples: Vec<JunkFileEntry> = rb
            .samples
            .into_iter()
            .map(|s| JunkFileEntry {
                path: s.path,
                name: s.name,
                size_bytes: s.size_bytes,
                modified_at: s.modified_at,
                is_directory: None,
                command: Some(JunkActionCommandKind::EmptyRecycleBin),
                detail: None,
            })
            .collect();
        return CleanerCategoryPreview {
            definition: def,
            commands: Vec::new(),
            sample_files: samples,
            file_count: rb.count,
            total_size_bytes: rb.total_size_bytes,
            access_denied: false,
            running_apps,
            breakdown: Vec::new(),
            engine_commands: vec![JunkActionCommandKind::EmptyRecycleBin],
        };
    }

    let action_results: Vec<(Vec<CleanerCommandItem>, bool)> = def
        .actions
        .par_iter()
        .map(|spec| discover_action_commands(def.id, spec, host))
        .collect();

    let access_denied = action_results.iter().any(|(_, denied)| *denied);
    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut commands: Vec<CleanerCommandItem> = Vec::new();

    let compiled_whitelist = CompiledWhitelist::new(whitelist_patterns);
    for (cmds, _) in action_results {
        for cmd in cmds {
            if cmd.command != JunkActionCommandKind::WinregDelete
                && compiled_whitelist.matches(&cmd.path)
            {
                continue;
            }
            if seen_ids.insert(cmd.id.clone()) {
                commands.push(cmd);
            }
        }
    }

    let sample_files = top_sample_files(&commands, 150);

    let mut label_agg: BTreeMap<String, (u64, usize)> = BTreeMap::new();
    let mut command_kinds: Vec<JunkActionCommandKind> = Vec::new();
    for cmd in &commands {
        if !command_kinds.contains(&cmd.command) {
            command_kinds.push(cmd.command);
        }
        if let Some(ref lbl) = cmd.label {
            let entry = label_agg.entry(lbl.clone()).or_insert((0, 0));
            entry.0 = entry.0.saturating_add(cmd.size_bytes);
            entry.1 += 1;
        }
    }

    let mut breakdown: Vec<JunkSubBreakdown> = label_agg
        .into_iter()
        .filter(|(_, (_, cnt))| *cnt > 0)
        .map(|(label, (size_bytes, file_count))| JunkSubBreakdown {
            label,
            size_bytes,
            file_count,
        })
        .collect();
    breakdown.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));

    if command_kinds.is_empty() {
        for a in &def.actions {
            if !command_kinds.contains(&a.command) {
                command_kinds.push(a.command);
            }
        }
    }

    let total_size_bytes = commands.iter().map(|c| c.size_bytes).sum();
    let file_count = commands.len();

    CleanerCategoryPreview {
        definition: def,
        commands,
        sample_files,
        file_count,
        total_size_bytes,
        access_denied,
        running_apps,
        breakdown,
        engine_commands: command_kinds,
    }
}

fn norm_exclusion_key(p: &str, is_winreg: bool) -> String {
    if is_winreg || p.trim().to_ascii_lowercase().starts_with("hkcu\\") {
        p.trim().to_lowercase()
    } else {
        normalize_for_protection_check(p)
    }
}

fn path_depth(p: &str) -> usize {
    p.bytes().filter(|&b| b == b'\\' || b == b'/').count()
}

struct TrashBatchCounters<'a> {
    cleaned_files: &'a mut usize,
    skipped_files: &'a mut usize,
    failed_files: &'a mut usize,
    processed_files: &'a mut usize,
    freed_bytes: &'a mut u64,
    completed_ids: &'a mut HashSet<String>,
    locked_for_reboot: &'a mut Vec<String>,
    errors: &'a mut Vec<MovePathError>,
    defer_locked_to_reboot: bool,
    cancel_requested: &'a AtomicBool,
}

impl TrashBatchCounters<'_> {
    fn push_error(&mut self, target_path: &str, message: String) {
        if self.errors.len() < 30 {
            self.errors.push(MovePathError {
                path: target_path.to_string(),
                message,
            });
        }
    }
}

/// Resiliently moves a slice of mutually-independent items (either all files, or all empty
/// directories at the same depth) to the Recycle Bin. When `trash_paths_batch` aborts because
/// of a locked item, already-removed items are credited immediately and the remaining items
/// are recursively bisected so locked siblings are isolated in O(k log N) calls instead of
/// aborting the whole batch or degrading to O(N) single-item shell calls.
fn trash_items_resilient(
    host: &dyn CleanerHost,
    items: &[&CleanerCommandItem],
    ctx: &mut TrashBatchCounters<'_>,
) {
    if items.is_empty() || ctx.cancel_requested.load(Ordering::SeqCst) {
        return;
    }

    if items.len() == 1 {
        let item = items[0];
        let p = Path::new(&item.path);
        if is_symlink_or_reparse_ext(p) {
            *ctx.skipped_files += 1;
            *ctx.processed_files += 1;
            return;
        }
        if !path_exists_no_follow(p) {
            *ctx.skipped_files += 1;
            *ctx.processed_files += 1;
            return;
        }
        if item.is_directory && !is_dir_empty_safe(p) {
            *ctx.skipped_files += 1;
            *ctx.processed_files += 1;
            return;
        }

        let first_err = match host.trash_single_path(&item.path) {
            Ok(()) if !path_exists_no_follow(p) => {
                *ctx.cleaned_files += 1;
                *ctx.freed_bytes = ctx.freed_bytes.saturating_add(item.size_bytes);
                ctx.completed_ids.insert(item.id.clone());
                *ctx.processed_files += 1;
                return;
            }
            Ok(()) => "Dosya kullanımda veya kilitli.".to_string(),
            Err(err) => err,
        };

        if !path_exists_no_follow(p) {
            *ctx.skipped_files += 1;
            *ctx.processed_files += 1;
            return;
        }

        if clear_readonly_if_needed(p) {
            if host.trash_single_path(&item.path).is_ok() && !path_exists_no_follow(p) {
                *ctx.cleaned_files += 1;
                *ctx.freed_bytes = ctx.freed_bytes.saturating_add(item.size_bytes);
                ctx.completed_ids.insert(item.id.clone());
                *ctx.processed_files += 1;
                return;
            }
            restore_readonly_safe(p);
        }

        *ctx.failed_files += 1;
        if ctx.defer_locked_to_reboot && !item.is_directory {
            ctx.locked_for_reboot.push(item.path.clone());
        }
        ctx.push_error(&item.path, first_err);
        *ctx.processed_files += 1;
        return;
    }

    let batch_paths: Vec<String> = items.iter().map(|c| c.path.clone()).collect();
    if host.trash_paths_batch(&batch_paths) {
        let mut leftovers: Vec<&CleanerCommandItem> = Vec::new();
        for &item in items {
            let p = Path::new(&item.path);
            if path_exists_no_follow(p) {
                leftovers.push(item);
            } else {
                *ctx.cleaned_files += 1;
                *ctx.freed_bytes = ctx.freed_bytes.saturating_add(item.size_bytes);
                ctx.completed_ids.insert(item.id.clone());
                *ctx.processed_files += 1;
            }
        }
        // Retry any items still on disk individually (e.g. readonly or skipped by host batch).
        for item in leftovers {
            if ctx.cancel_requested.load(Ordering::SeqCst) {
                break;
            }
            trash_items_resilient(host, &[item], ctx);
        }
        return;
    }

    // Batch returned false: credit any items already moved before the abort, bisect the rest.
    let mut still_present: Vec<&CleanerCommandItem> = Vec::new();
    for &item in items {
        let p = Path::new(&item.path);
        if path_exists_no_follow(p) {
            still_present.push(item);
        } else {
            *ctx.cleaned_files += 1;
            *ctx.freed_bytes = ctx.freed_bytes.saturating_add(item.size_bytes);
            ctx.completed_ids.insert(item.id.clone());
            *ctx.processed_files += 1;
        }
    }

    if still_present.is_empty() || ctx.cancel_requested.load(Ordering::SeqCst) {
        return;
    }
    if still_present.len() == 1 {
        trash_items_resilient(host, &still_present, ctx);
        return;
    }

    let mid = still_present.len() / 2;
    trash_items_resilient(host, &still_present[..mid], ctx);
    if !ctx.cancel_requested.load(Ordering::SeqCst) {
        trash_items_resilient(host, &still_present[mid..], ctx);
    }
}

pub struct CleanerWorker {
    last_preview: Mutex<HashMap<JunkCategoryId, CleanerCategoryPreview>>,
    last_scan: Mutex<Option<JunkScanResult>>,
    cancel_requested: Arc<AtomicBool>,
    is_busy: Arc<AtomicBool>,
}

impl Default for CleanerWorker {
    fn default() -> Self {
        Self::new()
    }
}

impl CleanerWorker {
    pub fn new() -> Self {
        Self {
            last_preview: Mutex::new(HashMap::new()),
            last_scan: Mutex::new(None),
            cancel_requested: Arc::new(AtomicBool::new(false)),
            is_busy: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn cancel(&self) {
        self.cancel_requested.store(true, Ordering::SeqCst);
    }

    pub fn is_busy(&self) -> bool {
        self.is_busy.load(Ordering::SeqCst)
    }

    pub fn last_scan_snapshot(&self) -> Option<JunkScanResult> {
        self.last_scan.lock().ok().and_then(|g| g.clone())
    }

    /// Preview (Dry-Run) Phase: discovers all commands across all 14 declarative categories
    /// using safe defaults (`include_recent_temp: false`, 1-hour temp age buffer).
    pub fn preview_all(
        &self,
        host: &dyn CleanerHost,
        env_paths: &CleanerEnvPaths,
        whitelist_patterns: &[String],
        definitions_override: Option<Vec<CleanerRuleDefinition>>,
    ) -> JunkScanResult {
        let options = JunkScanOptions {
            whitelist_patterns: whitelist_patterns.to_vec(),
            include_recent_temp: false,
        };
        self.preview_all_with_options(host, env_paths, &options, definitions_override)
    }

    /// Preview (Dry-Run) Phase with explicit `JunkScanOptions` (supports opt-in `include_recent_temp`).
    pub fn preview_all_with_options(
        &self,
        host: &dyn CleanerHost,
        env_paths: &CleanerEnvPaths,
        options: &JunkScanOptions,
        definitions_override: Option<Vec<CleanerRuleDefinition>>,
    ) -> JunkScanResult {
        let started = Instant::now();
        let (definitions, custom_rules_loaded) = match definitions_override {
            Some(defs) => (defs, 0usize),
            None => build_cleaner_definitions_with_options(env_paths, options.include_recent_temp),
        };
        let running_procs = host.detect_running_processes();

        let previews: Vec<CleanerCategoryPreview> = definitions
            .into_par_iter()
            .map(|def| {
                preview_single_cleaner(def, &running_procs, &options.whitelist_patterns, host)
            })
            .collect();

        let categories: Vec<JunkCategoryScan> = previews.iter().map(build_category_scan).collect();
        let total_reclaimable_bytes = categories.iter().map(|c| c.total_size_bytes).sum();
        let total_files = categories.iter().map(|c| c.file_count).sum();

        if let Ok(mut guard) = self.last_preview.lock() {
            guard.clear();
            for p in previews {
                guard.insert(p.definition.id, p);
            }
        }

        let result = JunkScanResult {
            categories,
            total_reclaimable_bytes,
            total_files,
            scanned_at: now_iso(),
            duration_ms: started.elapsed().as_millis() as u64,
            engine_version: Some(CLEANER_ENGINE_VERSION.to_string()),
            custom_rules_loaded: Some(custom_rules_loaded),
        };
        if let Ok(mut scan_guard) = self.last_scan.lock() {
            *scan_guard = Some(result.clone());
        }
        result
    }

    /// Execute Phase: runs selected commands with safety guardrails, whitelist checks,
    /// progress telemetry, cancellation, Shred/Permanent/RecycleBin deletion, SQLite VACUUM,
    /// Truncate, JSON/INI prune, Winreg delete, and MoveFileExW reboot scheduling.
    pub fn execute_selection(
        &self,
        host: &dyn CleanerHost,
        opts: CleanerExecutionOptions,
        mut on_progress: Option<&mut dyn FnMut(JunkCleanProgress)>,
    ) -> Result<JunkCleanResult, String> {
        if self
            .is_busy
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("Temizlik işlemi zaten devam ediyor.".into());
        }

        struct BusyGuard(Arc<AtomicBool>);
        impl Drop for BusyGuard {
            fn drop(&mut self) {
                self.0.store(false, Ordering::SeqCst);
            }
        }
        let _busy_guard = BusyGuard(Arc::clone(&self.is_busy));
        self.cancel_requested.store(false, Ordering::SeqCst);

        let started = Instant::now();
        let excluded_set: HashSet<String> = opts
            .excluded_paths
            .iter()
            .map(|p| norm_exclusion_key(p, false))
            .collect();

        // Snapshot current preview map so we don't hold the mutex while doing disk I/O
        let mut working_previews: HashMap<JunkCategoryId, CleanerCategoryPreview> = self
            .last_preview
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();

        let mut total_files = 0usize;
        for cat_id in &opts.category_ids {
            if let Some(preview) = working_previews.get(cat_id) {
                if *cat_id == JunkCategoryId::RecycleBin {
                    total_files += preview.file_count;
                } else {
                    total_files += preview
                        .commands
                        .iter()
                        .filter(|c| {
                            let key = norm_exclusion_key(
                                &c.path,
                                c.command == JunkActionCommandKind::WinregDelete,
                            );
                            !excluded_set.contains(&key)
                        })
                        .count();
                }
            }
        }

        let mut processed_files = 0usize;
        let mut cleaned_files = 0usize;
        let mut skipped_files = 0usize;
        let mut failed_files = 0usize;
        let mut freed_bytes = 0u64;
        let mut shredded_files = 0usize;
        let mut vacuumed_dbs = 0usize;
        let mut truncated_files = 0usize;
        let mut registry_cleaned = 0usize;
        let mut structured_pruned = 0usize;
        let mut locked_for_reboot: Vec<String> = Vec::new();
        let mut errors: Vec<MovePathError> = Vec::new();
        let mut last_emit = Instant::now() - std::time::Duration::from_secs(1);

        macro_rules! push_error {
            ($target_path:expr, $message:expr $(,)?) => {
                if errors.len() < 30 {
                    errors.push(MovePathError {
                        path: ($target_path).to_string(),
                        message: $message,
                    });
                }
            };
        }

        macro_rules! emit_prog {
            ($cat_id:expr, $cmd:expr, $cur:expr, $force:expr) => {
                if let Some(cb) = on_progress.as_deref_mut() {
                    let now = Instant::now();
                    if $force || now.duration_since(last_emit).as_millis() >= 90 {
                        last_emit = now;
                        let elapsed_ms = (started.elapsed().as_millis() as u64).max(1);
                        let percent = if total_files > 0 {
                            ((processed_files.saturating_mul(100) + total_files / 2) / total_files)
                                .min(100) as u8
                        } else {
                            100
                        };
                        let rate = (processed_files as u64).saturating_mul(1000) / elapsed_ms;
                        cb(JunkCleanProgress {
                            active_category_id: $cat_id,
                            active_command: Some($cmd),
                            processed_files,
                            total_files,
                            percent,
                            cleaned_files,
                            skipped_files,
                            freed_bytes,
                            current_file: $cur.to_string(),
                            elapsed_ms,
                            rate_files_per_sec: rate,
                        });
                    }
                }
            };
        }

        for &cat_id in &opts.category_ids {
            if self.cancel_requested.load(Ordering::SeqCst) {
                break;
            }
            let Some(preview) = working_previews.get(&cat_id).cloned() else {
                continue;
            };

            if cat_id == JunkCategoryId::RecycleBin {
                emit_prog!(
                    cat_id,
                    JunkActionCommandKind::EmptyRecycleBin,
                    "Recycle Bin",
                    true
                );
                if preview.file_count > 0 {
                    match host.empty_recycle_bin() {
                        Ok(()) => {
                            cleaned_files += preview.file_count;
                            freed_bytes = freed_bytes.saturating_add(preview.total_size_bytes);
                            let mut updated = preview.clone();
                            updated.file_count = 0;
                            updated.total_size_bytes = 0;
                            updated.sample_files.clear();
                            working_previews.insert(cat_id, updated);
                        }
                        Err(err) => {
                            failed_files += preview.file_count;
                            push_error!("Recycle Bin", err);
                        }
                    }
                    processed_files += preview.file_count;
                    emit_prog!(
                        cat_id,
                        JunkActionCommandKind::EmptyRecycleBin,
                        "Recycle Bin",
                        true
                    );
                }
                continue;
            }

            let mut safe_delete_cmds: Vec<CleanerCommandItem> = Vec::new();
            let mut specialized_cmds: Vec<CleanerCommandItem> = Vec::new();
            let compiled_whitelist = CompiledWhitelist::new(&opts.whitelist_patterns);

            for cmd in &preview.commands {
                let norm_key = norm_exclusion_key(
                    &cmd.path,
                    cmd.command == JunkActionCommandKind::WinregDelete,
                );
                if excluded_set.contains(&norm_key) {
                    skipped_files += 1;
                    continue;
                }

                if cmd.command == JunkActionCommandKind::WinregDelete {
                    let target_reg = cmd.reg_path.as_deref().unwrap_or(&cmd.path);
                    if is_protected_registry_path(target_reg) {
                        skipped_files += 1;
                        processed_files += 1;
                        push_error!(&cmd.path, "Korumalı kayıt defteri yolu atlandı.".into());
                        continue;
                    }
                    specialized_cmds.push(cmd.clone());
                    continue;
                }

                if compiled_whitelist.matches(&cmd.path) {
                    skipped_files += 1;
                    processed_files += 1;
                    continue;
                }

                let allowed_redist =
                    cmd.allow_safe_steam_redist && is_safe_steam_redist_path(&cmd.path);
                if is_protected_path(&cmd.path) && !allowed_redist {
                    skipped_files += 1;
                    processed_files += 1;
                    push_error!(&cmd.path, "Korumalı sistem yolu atlandı.".into());
                    continue;
                }

                if cmd.command == JunkActionCommandKind::Delete {
                    safe_delete_cmds.push(cmd.clone());
                } else {
                    specialized_cmds.push(cmd.clone());
                }
            }

            let mut completed_ids: HashSet<String> = HashSet::new();

            // A) Specialized Commands
            for cmd in &specialized_cmds {
                if self.cancel_requested.load(Ordering::SeqCst) {
                    break;
                }
                emit_prog!(cat_id, cmd.command, &cmd.name, false);

                match cmd.command {
                    JunkActionCommandKind::SqliteVacuum => {
                        let res = execute_sqlite_vacuum(Path::new(&cmd.path));
                        if res.ok {
                            cleaned_files += 1;
                            vacuumed_dbs += 1;
                            freed_bytes = freed_bytes.saturating_add(res.freed_bytes);
                            completed_ids.insert(cmd.id.clone());
                        } else if res.skipped || res.skipped_reason.is_some() {
                            skipped_files += 1;
                        } else {
                            failed_files += 1;
                            push_error!(
                                &cmd.path,
                                res.error.unwrap_or_else(|| "SQLite VACUUM failed".into()),
                            );
                        }
                    }
                    JunkActionCommandKind::Truncate => {
                        let res = execute_truncate_file(Path::new(&cmd.path));
                        if res.ok {
                            cleaned_files += 1;
                            truncated_files += 1;
                            freed_bytes = freed_bytes.saturating_add(res.freed_bytes);
                            completed_ids.insert(cmd.id.clone());
                        } else if res.skipped {
                            skipped_files += 1;
                        } else {
                            failed_files += 1;
                            push_error!(
                                &cmd.path,
                                res.error.unwrap_or_else(|| "Truncate failed".into()),
                            );
                        }
                    }
                    JunkActionCommandKind::JsonPrune => {
                        if let Some(ref keys) = cmd.json_keys {
                            let res = execute_json_prune(Path::new(&cmd.path), keys);
                            if res.ok {
                                cleaned_files += 1;
                                structured_pruned += 1;
                                freed_bytes = freed_bytes.saturating_add(res.freed_bytes);
                                completed_ids.insert(cmd.id.clone());
                            } else {
                                failed_files += 1;
                                push_error!(
                                    &cmd.path,
                                    res.error.unwrap_or_else(|| "JSON prune failed".into()),
                                );
                            }
                        }
                    }
                    JunkActionCommandKind::IniPrune => {
                        if let Some(ref sec) = cmd.ini_section {
                            let res = execute_ini_prune(
                                Path::new(&cmd.path),
                                sec,
                                cmd.ini_key.as_deref(),
                            );
                            if res.ok {
                                cleaned_files += 1;
                                structured_pruned += 1;
                                freed_bytes = freed_bytes.saturating_add(res.freed_bytes);
                                completed_ids.insert(cmd.id.clone());
                            } else {
                                failed_files += 1;
                                push_error!(
                                    &cmd.path,
                                    res.error.unwrap_or_else(|| "INI prune failed".into()),
                                );
                            }
                        }
                    }
                    JunkActionCommandKind::WinregDelete => {
                        let reg_path = cmd.reg_path.as_deref().unwrap_or(&cmd.path);
                        match host.delete_winreg(reg_path, cmd.reg_value_name.as_deref()) {
                            Ok(()) => {
                                cleaned_files += 1;
                                registry_cleaned += 1;
                                freed_bytes = freed_bytes.saturating_add(cmd.size_bytes);
                                completed_ids.insert(cmd.id.clone());
                            }
                            Err(err) => {
                                failed_files += 1;
                                push_error!(&cmd.path, err);
                            }
                        }
                    }
                    _ => {}
                }

                processed_files += 1;
                emit_prog!(cat_id, cmd.command, &cmd.name, false);
            }

            // B) File/Directory Delete Commands (2-Phase: files first, then empty dirs deepest-first)
            if !safe_delete_cmds.is_empty() && !self.cancel_requested.load(Ordering::SeqCst) {
                let (mut dir_cmds, file_cmds): (Vec<CleanerCommandItem>, Vec<CleanerCommandItem>) =
                    safe_delete_cmds.into_iter().partition(|c| c.is_directory);
                dir_cmds.sort_by_key(|c| std::cmp::Reverse((path_depth(&c.path), c.path.len())));

                match opts.mode {
                    JunkCleanMode::Shred => {
                        for chunk in file_cmds.chunks(16) {
                            if self.cancel_requested.load(Ordering::SeqCst) {
                                break;
                            }
                            let results: Vec<(&CleanerCommandItem, _)> = chunk
                                .par_iter()
                                .map(|item| (item, execute_shred_file(Path::new(&item.path))))
                                .collect();
                            for (item, res) in results {
                                if res.ok {
                                    cleaned_files += 1;
                                    shredded_files += 1;
                                    freed_bytes = freed_bytes.saturating_add(res.freed_bytes);
                                    completed_ids.insert(item.id.clone());
                                } else if res.skipped {
                                    skipped_files += 1;
                                } else {
                                    failed_files += 1;
                                    if opts.defer_locked_to_reboot {
                                        locked_for_reboot.push(item.path.clone());
                                    }
                                    push_error!(
                                        &item.path,
                                        res.error.unwrap_or_else(|| "Shred failed".into()),
                                    );
                                }
                                processed_files += 1;
                            }
                            if let Some(last) = chunk.last() {
                                emit_prog!(cat_id, JunkActionCommandKind::Delete, &last.name, false);
                            }
                        }

                        // Phase 2: remove now-empty subdirectories sequentially, deepest-first
                        for item in &dir_cmds {
                            if self.cancel_requested.load(Ordering::SeqCst) {
                                break;
                            }
                            let p = Path::new(&item.path);
                            let fs_p = extended_fs_path(p);
                            let Ok(meta) = fs::symlink_metadata(&fs_p) else {
                                skipped_files += 1;
                                processed_files += 1;
                                continue;
                            };
                            if is_metadata_symlink_or_reparse_point(&meta)
                                || !meta.is_dir()
                                || !is_dir_empty_safe(p)
                            {
                                skipped_files += 1;
                                processed_files += 1;
                                continue;
                            }
                            match remove_empty_dir_safe(p) {
                                Ok(()) => {
                                    cleaned_files += 1;
                                    completed_ids.insert(item.id.clone());
                                }
                                Err(err)
                                    if matches!(
                                        err.kind(),
                                        std::io::ErrorKind::NotFound
                                            | std::io::ErrorKind::DirectoryNotEmpty
                                    ) =>
                                {
                                    skipped_files += 1;
                                }
                                Err(err) => {
                                    failed_files += 1;
                                    push_error!(&item.path, err.to_string());
                                }
                            }
                            processed_files += 1;
                            emit_prog!(cat_id, JunkActionCommandKind::Delete, &item.name, false);
                        }

                        if let Some(last) = dir_cmds.last().or_else(|| file_cmds.last()) {
                            emit_prog!(cat_id, JunkActionCommandKind::Delete, &last.name, true);
                        }
                    }
                    JunkCleanMode::Permanent => {
                        for chunk in file_cmds.chunks(64) {
                            if self.cancel_requested.load(Ordering::SeqCst) {
                                break;
                            }
                            let results: Vec<(&CleanerCommandItem, Result<Option<u64>, String>)> =
                                chunk
                                    .par_iter()
                                    .map(|item| {
                                        let p = Path::new(&item.path);
                                        if is_symlink_or_reparse_ext(p) {
                                            return (item, Ok(None));
                                        }
                                        match remove_file_safe(p) {
                                            Ok(()) => (item, Ok(Some(item.size_bytes))),
                                            Err(err)
                                                if err.kind() == std::io::ErrorKind::NotFound =>
                                            {
                                                (item, Ok(None))
                                            }
                                            Err(err) => (item, Err(err.to_string())),
                                        }
                                    })
                                    .collect();
                            for (item, outcome) in results {
                                match outcome {
                                    Ok(Some(bytes)) => {
                                        cleaned_files += 1;
                                        freed_bytes = freed_bytes.saturating_add(bytes);
                                        completed_ids.insert(item.id.clone());
                                    }
                                    Ok(None) => {
                                        skipped_files += 1;
                                    }
                                    Err(err) => {
                                        failed_files += 1;
                                        if opts.defer_locked_to_reboot {
                                            locked_for_reboot.push(item.path.clone());
                                        }
                                        push_error!(&item.path, err);
                                    }
                                }
                                processed_files += 1;
                            }
                            if let Some(last) = chunk.last() {
                                emit_prog!(cat_id, JunkActionCommandKind::Delete, &last.name, false);
                            }
                        }

                        // Phase 2: remove now-empty subdirectories sequentially, deepest-first
                        for item in &dir_cmds {
                            if self.cancel_requested.load(Ordering::SeqCst) {
                                break;
                            }
                            let p = Path::new(&item.path);
                            let fs_p = extended_fs_path(p);
                            let Ok(meta) = fs::symlink_metadata(&fs_p) else {
                                skipped_files += 1;
                                processed_files += 1;
                                continue;
                            };
                            if is_metadata_symlink_or_reparse_point(&meta)
                                || !meta.is_dir()
                                || !is_dir_empty_safe(p)
                            {
                                skipped_files += 1;
                                processed_files += 1;
                                continue;
                            }
                            match remove_empty_dir_safe(p) {
                                Ok(()) => {
                                    cleaned_files += 1;
                                    completed_ids.insert(item.id.clone());
                                }
                                Err(err)
                                    if matches!(
                                        err.kind(),
                                        std::io::ErrorKind::NotFound
                                            | std::io::ErrorKind::DirectoryNotEmpty
                                    ) =>
                                {
                                    skipped_files += 1;
                                }
                                Err(err) => {
                                    failed_files += 1;
                                    push_error!(&item.path, err.to_string());
                                }
                            }
                            processed_files += 1;
                            emit_prog!(cat_id, JunkActionCommandKind::Delete, &item.name, false);
                        }

                        if let Some(last) = dir_cmds.last().or_else(|| file_cmds.last()) {
                            emit_prog!(cat_id, JunkActionCommandKind::Delete, &last.name, true);
                        }
                    }
                    JunkCleanMode::Trash => {
                        const BATCH_SIZE: usize = 200;
                        // Phase 1: move files to Recycle Bin in resilient batches
                        for raw_chunk in file_cmds.chunks(BATCH_SIZE) {
                            if self.cancel_requested.load(Ordering::SeqCst) {
                                break;
                            }
                            let mut chunk: Vec<&CleanerCommandItem> = Vec::new();
                            for item in raw_chunk {
                                let p = Path::new(&item.path);
                                let fs_p = extended_fs_path(p);
                                let Ok(meta) = fs::symlink_metadata(&fs_p) else {
                                    skipped_files += 1;
                                    processed_files += 1;
                                    continue;
                                };
                                if is_metadata_symlink_or_reparse_point(&meta) || !meta.is_file() {
                                    skipped_files += 1;
                                    processed_files += 1;
                                    continue;
                                }
                                chunk.push(item);
                            }
                            if chunk.is_empty() {
                                continue;
                            }
                            emit_prog!(cat_id, JunkActionCommandKind::Delete, &chunk[0].name, true);

                            let mut ctx = TrashBatchCounters {
                                cleaned_files: &mut cleaned_files,
                                skipped_files: &mut skipped_files,
                                failed_files: &mut failed_files,
                                processed_files: &mut processed_files,
                                freed_bytes: &mut freed_bytes,
                                completed_ids: &mut completed_ids,
                                locked_for_reboot: &mut locked_for_reboot,
                                errors: &mut errors,
                                defer_locked_to_reboot: opts.defer_locked_to_reboot,
                                cancel_requested: &self.cancel_requested,
                            };
                            trash_items_resilient(host, &chunk, &mut ctx);

                            if let Some(last) = chunk.last() {
                                emit_prog!(cat_id, JunkActionCommandKind::Delete, &last.name, true);
                            }
                        }

                        // Phase 2: move now-empty subdirectories to Recycle Bin, grouped by
                        // depth descending so every depth level is mutually disjoint and child
                        // dirs are always removed before their parents are checked for emptiness.
                        let mut depth_start = 0usize;
                        while depth_start < dir_cmds.len()
                            && !self.cancel_requested.load(Ordering::SeqCst)
                        {
                            let level_depth = path_depth(&dir_cmds[depth_start].path);
                            let mut depth_end = depth_start + 1;
                            while depth_end < dir_cmds.len()
                                && path_depth(&dir_cmds[depth_end].path) == level_depth
                            {
                                depth_end += 1;
                            }
                            let level_slice = &dir_cmds[depth_start..depth_end];
                            depth_start = depth_end;

                            for raw_chunk in level_slice.chunks(BATCH_SIZE) {
                                if self.cancel_requested.load(Ordering::SeqCst) {
                                    break;
                                }
                                let mut chunk: Vec<&CleanerCommandItem> = Vec::new();
                                for item in raw_chunk {
                                    let p = Path::new(&item.path);
                                    let fs_p = extended_fs_path(p);
                                    let Ok(meta) = fs::symlink_metadata(&fs_p) else {
                                        skipped_files += 1;
                                        processed_files += 1;
                                        continue;
                                    };
                                    if is_metadata_symlink_or_reparse_point(&meta)
                                        || !meta.is_dir()
                                        || !is_dir_empty_safe(p)
                                    {
                                        skipped_files += 1;
                                        processed_files += 1;
                                        continue;
                                    }
                                    chunk.push(item);
                                }
                                if chunk.is_empty() {
                                    continue;
                                }
                                emit_prog!(
                                    cat_id,
                                    JunkActionCommandKind::Delete,
                                    &chunk[0].name,
                                    false
                                );

                                let mut ctx = TrashBatchCounters {
                                    cleaned_files: &mut cleaned_files,
                                    skipped_files: &mut skipped_files,
                                    failed_files: &mut failed_files,
                                    processed_files: &mut processed_files,
                                    freed_bytes: &mut freed_bytes,
                                    completed_ids: &mut completed_ids,
                                    locked_for_reboot: &mut locked_for_reboot,
                                    errors: &mut errors,
                                    defer_locked_to_reboot: opts.defer_locked_to_reboot,
                                    cancel_requested: &self.cancel_requested,
                                };
                                trash_items_resilient(host, &chunk, &mut ctx);

                                if let Some(last) = chunk.last() {
                                    emit_prog!(
                                        cat_id,
                                        JunkActionCommandKind::Delete,
                                        &last.name,
                                        true
                                    );
                                }
                            }
                        }
                    }
                }
            }

            if !completed_ids.is_empty() {
                let remaining: Vec<CleanerCommandItem> = preview
                    .commands
                    .into_iter()
                    .filter(|c| !completed_ids.contains(&c.id))
                    .collect();
                let file_count = remaining.len();
                let total_size_bytes = remaining.iter().map(|c| c.size_bytes).sum();
                let sample_files = top_sample_files(&remaining, 150);
                working_previews.insert(
                    cat_id,
                    CleanerCategoryPreview {
                        commands: remaining,
                        sample_files,
                        file_count,
                        total_size_bytes,
                        ..preview
                    },
                );
            }
        }

        let cancelled = self.cancel_requested.load(Ordering::SeqCst);
        let deferred_to_reboot =
            if opts.defer_locked_to_reboot && !locked_for_reboot.is_empty() && !cancelled {
                host.schedule_delete_on_reboot(&locked_for_reboot)
            } else {
                0
            };

        if let Ok(mut guard) = self.last_preview.lock() {
            *guard = working_previews;
        }
        if cleaned_files > 0 || freed_bytes > 0 {
            if let Ok(mut scan_guard) = self.last_scan.lock() {
                *scan_guard = None;
            }
        }

        Ok(JunkCleanResult {
            cleaned_files,
            skipped_files,
            failed_files,
            freed_bytes,
            mode: opts.mode,
            cancelled: Some(cancelled),
            duration_ms: started.elapsed().as_millis() as u64,
            errors,
            shredded_files: (shredded_files > 0).then_some(shredded_files),
            vacuumed_dbs: (vacuumed_dbs > 0).then_some(vacuumed_dbs),
            truncated_files: (truncated_files > 0).then_some(truncated_files),
            registry_cleaned: (registry_cleaned > 0).then_some(registry_cleaned),
            structured_pruned: (structured_pruned > 0).then_some(structured_pruned),
            deferred_to_reboot: (deferred_to_reboot > 0).then_some(deferred_to_reboot),
        })
    }
}
