use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, SecondsFormat, Utc};
use rayon::prelude::*;
use sha2::{Digest, Sha256};

use crate::safety::{
    is_metadata_symlink_or_reparse_point, is_protected_path, is_symlink_or_reparse_point,
    normalize_for_protection_check,
};
use crate::storage::now_iso;
use crate::types::{
    DiskAnalysisResult, DiskCleanResult, DuplicateFileItem, DuplicateGroup, LargeFileItem,
    MovePathError, StaleNodeModulesEntry, StaleNodeModulesScanResult,
};

const PARTIAL_CHUNK_BYTES: usize = 64 * 1024; // First 64 KB + Last 64 KB
const ONE_DAY_MS: u64 = 24 * 60 * 60 * 1000;

const SKIP_DIR_NAMES: &[&str] = &[
    "$recycle.bin",
    "system volume information",
    "node_modules",
    ".git",
    ".hg",
    ".svn",
    "appdata",
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "recovery",
    "msocache",
    "__pycache__",
    ".venv",
    "venv",
];

#[derive(Debug, Clone)]
pub struct DiskAnalyzeOptions {
    pub roots: Vec<String>,
    pub min_duplicate_bytes: Option<u64>,
    pub min_large_file_bytes: Option<u64>,
    pub max_large_files: Option<usize>,
    pub max_depth: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct StaleNodeModulesOptions {
    pub root_path: String,
    pub min_days: Option<u64>,
    pub max_depth: Option<usize>,
}

#[derive(Debug, Clone)]
struct WalkedFile {
    path: String,
    name: String,
    directory: String,
    extension: String,
    size_bytes: u64,
    mtime_ms: u64,
    birthtime_ms: u64,
}

fn system_time_to_ms(st: SystemTime) -> u64 {
    st.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn ms_to_iso(ms: u64) -> String {
    let dt = DateTime::<Utc>::from_timestamp_millis(ms as i64).unwrap_or_else(Utc::now);
    dt.to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Stage 2 hash: SHA-256 of `"{size}:"` + first 64 KB + last 64 KB (or entire file if <= 128 KB).
pub fn compute_head_tail_hash(file_path: &Path, size_bytes: u64) -> std::io::Result<String> {
    let mut hasher = Sha256::new();
    hasher.update(size_bytes.to_string().as_bytes());
    hasher.update(b":");

    let mut file = File::open(file_path)?;
    if size_bytes <= (PARTIAL_CHUNK_BYTES * 2) as u64 {
        let mut buf = vec![0u8; size_bytes as usize];
        let mut total = 0;
        while total < buf.len() {
            let n = file.read(&mut buf[total..])?;
            if n == 0 {
                break;
            }
            total += n;
        }
        hasher.update(&buf[..total]);
    } else {
        let mut head = vec![0u8; PARTIAL_CHUNK_BYTES];
        let mut head_read = 0;
        while head_read < head.len() {
            let n = file.read(&mut head[head_read..])?;
            if n == 0 {
                break;
            }
            head_read += n;
        }
        hasher.update(&head[..head_read]);

        let tail_offset = size_bytes.saturating_sub(PARTIAL_CHUNK_BYTES as u64);
        file.seek(SeekFrom::Start(tail_offset))?;
        let mut tail = vec![0u8; PARTIAL_CHUNK_BYTES];
        let mut tail_read = 0;
        while tail_read < tail.len() {
            let n = file.read(&mut tail[tail_read..])?;
            if n == 0 {
                break;
            }
            tail_read += n;
        }
        hasher.update(&tail[..tail_read]);
    }

    Ok(hex::encode(hasher.finalize()))
}

/// Stage 3 hash: streams full file SHA-256 verification (256 KB buffer).
pub fn compute_full_file_hash(file_path: &Path) -> std::io::Result<String> {
    let mut hasher = Sha256::new();
    let mut file = File::open(file_path)?;
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// High-performance Rayon-parallel 3-stage duplicate finder + large file analyzer:
/// - Stage 1: Exact byte size grouping (0 bytes read)
/// - Stage 2: Rayon-parallel head+tail 64 KB SHA-256 on size collisions
/// - Stage 3: Rayon-parallel full SHA-256 verification on Stage-2 collisions (>128 KB)
///
/// Never follows symlinks or NTFS junctions; skips protected paths automatically.
pub fn analyze_duplicates_and_large_files(options: &DiskAnalyzeOptions) -> DiskAnalysisResult {
    let started = Instant::now();
    let min_dup_bytes = options.min_duplicate_bytes.unwrap_or(1024 * 1024).max(1);
    let min_large_bytes = options
        .min_large_file_bytes
        .unwrap_or(50 * 1024 * 1024)
        .max(1024);
    let max_large_files = options.max_large_files.unwrap_or(100);
    let max_depth = options.max_depth.unwrap_or(8);

    let mut seen_roots = HashSet::new();
    let mut unique_roots = Vec::new();
    for r in &options.roots {
        let trimmed = r.trim();
        if trimmed.is_empty() || is_protected_path(trimmed) {
            continue;
        }
        let norm = normalize_for_protection_check(trimmed);
        if seen_roots.insert(norm) {
            unique_roots.push(trimmed.to_string());
        }
    }

    let mut visited_dirs: HashSet<String> = HashSet::new();
    let mut walked_files: Vec<WalkedFile> = Vec::new();
    let mut large_candidates: Vec<WalkedFile> = Vec::new();

    #[allow(clippy::too_many_arguments)]
    fn walk(
        dir: &Path,
        depth: usize,
        max_depth: usize,
        min_dup_bytes: u64,
        min_large_bytes: u64,
        visited_dirs: &mut HashSet<String>,
        walked_files: &mut Vec<WalkedFile>,
        large_candidates: &mut Vec<WalkedFile>,
    ) {
        let dir_str = dir.to_string_lossy().into_owned();
        if is_protected_path(&dir_str) || is_symlink_or_reparse_point(dir) {
            return;
        }
        let key = normalize_for_protection_check(&dir_str);
        if !visited_dirs.insert(key) {
            return;
        }

        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };

        for entry in entries.flatten() {
            let full = entry.path();
            let Ok(meta) = fs::symlink_metadata(&full) else {
                continue;
            };
            if is_metadata_symlink_or_reparse_point(&meta) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if meta.is_dir() {
                if depth >= max_depth {
                    continue;
                }
                let lower = name.to_ascii_lowercase();
                if SKIP_DIR_NAMES.contains(&lower.as_str()) {
                    continue;
                }
                walk(
                    &full,
                    depth + 1,
                    max_depth,
                    min_dup_bytes,
                    min_large_bytes,
                    visited_dirs,
                    walked_files,
                    large_candidates,
                );
                continue;
            }
            if !meta.is_file() || meta.len() == 0 {
                continue;
            }
            let full_str = full.to_string_lossy().into_owned();
            if is_protected_path(&full_str) {
                continue;
            }
            let size = meta.len();
            if size < min_dup_bytes && size < min_large_bytes {
                continue;
            }
            let ext = full
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let mtime_ms = meta.modified().map(system_time_to_ms).unwrap_or(0);
            let birthtime_ms = meta
                .created()
                .ok()
                .map(system_time_to_ms)
                .filter(|&v| v > 0)
                .unwrap_or(mtime_ms);
            let rec = WalkedFile {
                path: full_str,
                name,
                directory: dir_str.clone(),
                extension: ext,
                size_bytes: size,
                mtime_ms,
                birthtime_ms,
            };
            if size >= min_dup_bytes {
                walked_files.push(rec.clone());
            }
            if size >= min_large_bytes {
                large_candidates.push(rec);
            }
        }
    }

    for root in &unique_roots {
        walk(
            Path::new(root),
            0,
            max_depth,
            min_dup_bytes,
            min_large_bytes,
            &mut visited_dirs,
            &mut walked_files,
            &mut large_candidates,
        );
    }

    // Stage 1: Group by exact byte size
    let mut by_size: HashMap<u64, Vec<WalkedFile>> = HashMap::new();
    for f in &walked_files {
        by_size.entry(f.size_bytes).or_default().push(f.clone());
    }
    let stage1_survivors: Vec<WalkedFile> = by_size
        .into_values()
        .filter(|list| list.len() >= 2)
        .flatten()
        .collect();
    let stage1_candidates = stage1_survivors.len();

    // Stage 2: Rayon-parallel head+tail 64 KB SHA-256
    let partial_pairs: Vec<(String, WalkedFile)> = stage1_survivors
        .into_par_iter()
        .filter_map(|file| {
            compute_head_tail_hash(Path::new(&file.path), file.size_bytes)
                .ok()
                .map(|h| (h, file))
        })
        .collect();

    let mut by_partial: HashMap<String, Vec<WalkedFile>> = HashMap::new();
    for (h, f) in partial_pairs {
        by_partial.entry(h).or_default().push(f);
    }

    let mut by_full: HashMap<String, Vec<WalkedFile>> = HashMap::new();
    let mut needs_full: Vec<WalkedFile> = Vec::new();
    let mut stage2_candidates = 0usize;

    for (partial_key, list) in by_partial {
        if list.len() < 2 {
            continue;
        }
        stage2_candidates += list.len();
        if list[0].size_bytes <= (PARTIAL_CHUNK_BYTES * 2) as u64 {
            by_full.insert(partial_key, list);
        } else {
            needs_full.extend(list);
        }
    }

    // Stage 3: Rayon-parallel full SHA-256 verification
    let full_pairs: Vec<(String, WalkedFile)> = needs_full
        .into_par_iter()
        .filter_map(|file| {
            compute_full_file_hash(Path::new(&file.path))
                .ok()
                .map(|h| (format!("{}:{h}", file.size_bytes), file))
        })
        .collect();

    for (k, f) in full_pairs {
        by_full.entry(k).or_default().push(f);
    }

    let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
    for (hash_key, mut list) in by_full {
        if list.len() < 2 {
            continue;
        }
        // Sort oldest/original first so index 0 is automatically protected
        list.sort_by(|a, b| {
            let a_time = a.birthtime_ms.min(a.mtime_ms);
            let b_time = b.birthtime_ms.min(b.mtime_ms);
            a_time
                .cmp(&b_time)
                .then_with(|| a.path.len().cmp(&b.path.len()))
                .then_with(|| a.path.cmp(&b.path))
        });

        let size_bytes = list[0].size_bytes;
        let files: Vec<DuplicateFileItem> = list
            .into_iter()
            .enumerate()
            .map(|(idx, f)| DuplicateFileItem {
                path: f.path,
                name: f.name,
                directory: f.directory,
                size_bytes: f.size_bytes,
                modified_at: ms_to_iso(f.mtime_ms),
                created_at: ms_to_iso(f.birthtime_ms),
                is_original: idx == 0,
            })
            .collect();

        let hash = hash_key
            .split_once(':')
            .map(|(_, h)| h.to_string())
            .unwrap_or(hash_key);
        let wasted_bytes = size_bytes.saturating_mul((files.len() - 1) as u64);
        duplicate_groups.push(DuplicateGroup {
            hash,
            size_bytes,
            wasted_bytes,
            files,
        });
    }

    duplicate_groups.sort_by_key(|a| std::cmp::Reverse(a.wasted_bytes));

    large_candidates.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));
    let large_files: Vec<LargeFileItem> = large_candidates
        .into_iter()
        .take(max_large_files)
        .map(|f| LargeFileItem {
            path: f.path,
            name: f.name,
            directory: f.directory,
            extension: f.extension,
            size_bytes: f.size_bytes,
            modified_at: ms_to_iso(f.mtime_ms),
        })
        .collect();

    let total_wasted_bytes = duplicate_groups.iter().map(|g| g.wasted_bytes).sum();
    let total_large_bytes = large_files.iter().map(|f| f.size_bytes).sum();

    DiskAnalysisResult {
        roots: unique_roots,
        duplicate_groups,
        large_files,
        total_scanned_files: walked_files.len(),
        stage1_candidates,
        stage2_candidates,
        total_wasted_bytes,
        total_large_bytes,
        scanned_at: now_iso(),
        duration_ms: started.elapsed().as_millis() as u64,
    }
}

/// Safely removes selected duplicate / large files via Recycle Bin or permanent deletion
/// while enforcing protected-path and symlink/junction guardrails.
pub fn clean_analyzed_files<F>(
    paths: &[String],
    permanent: bool,
    mut trash_fn: F,
) -> DiskCleanResult
where
    F: FnMut(&str) -> Result<(), String>,
{
    let mut cleaned_count = 0usize;
    let mut failed_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();

    for raw in paths {
        let trimmed = raw.trim();
        let pb = Path::new(trimmed);
        if is_protected_path(trimmed) || is_symlink_or_reparse_point(pb) {
            failed_count += 1;
            errors.push(MovePathError {
                path: trimmed.to_string(),
                message: "Korumalı sistem yolu atlandı.".into(),
            });
            continue;
        }
        match fs::symlink_metadata(pb) {
            Ok(meta) => {
                let op_result = if permanent {
                    if meta.is_dir() {
                        fs::remove_dir(pb).map_err(|e| e.to_string())
                    } else {
                        fs::remove_file(pb).map_err(|e| e.to_string())
                    }
                } else {
                    trash_fn(trimmed)
                };
                match op_result {
                    Ok(()) => {
                        cleaned_count += 1;
                        freed_bytes = freed_bytes.saturating_add(meta.len());
                    }
                    Err(msg) => {
                        failed_count += 1;
                        errors.push(MovePathError {
                            path: trimmed.to_string(),
                            message: msg,
                        });
                    }
                }
            }
            Err(err) => {
                failed_count += 1;
                errors.push(MovePathError {
                    path: trimmed.to_string(),
                    message: err.to_string(),
                });
            }
        }
    }

    DiskCleanResult {
        cleaned_count,
        failed_count,
        freed_bytes,
        errors,
    }
}

/// Safely moves selected duplicate / large files to Recycle Bin via caller-provided trash function.
pub fn trash_analyzed_files<F>(paths: &[String], trash_fn: F) -> DiskCleanResult
where
    F: FnMut(&str) -> Result<(), String>,
{
    clean_analyzed_files(paths, false, trash_fn)
}

fn measure_dir_size_recursive(dir_path: &Path) -> (u64, usize) {
    let mut size_bytes = 0u64;
    let mut file_count = 0usize;
    let mut stack = vec![dir_path.to_path_buf()];

    while let Some(current) = stack.pop() {
        if is_symlink_or_reparse_point(&current) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let full = entry.path();
            let Ok(meta) = fs::symlink_metadata(&full) else {
                continue;
            };
            if is_metadata_symlink_or_reparse_point(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(full);
            } else if meta.is_file() {
                file_count += 1;
                size_bytes = size_bytes.saturating_add(meta.len());
            }
        }
    }

    (size_bytes, file_count)
}

/// Stale `node_modules` Hunter: scans a user-selected directory for `node_modules`
/// folders untouched for `>= min_days` (default 30 days) and measures size in parallel via Rayon.
pub fn scan_stale_node_modules(options: &StaleNodeModulesOptions) -> StaleNodeModulesScanResult {
    let started = Instant::now();
    let root_str = options.root_path.trim().to_string();
    let min_days = options.min_days.unwrap_or(30);
    let max_depth = options.max_depth.unwrap_or(6);
    let now_ms = system_time_to_ms(SystemTime::now());

    if root_str.is_empty() || is_protected_path(&root_str) {
        return StaleNodeModulesScanResult {
            root_path: root_str,
            min_days,
            entries: Vec::new(),
            total_size_bytes: 0,
            scanned_at: now_iso(),
            duration_ms: started.elapsed().as_millis() as u64,
        };
    }

    struct FoundNm {
        node_modules_path: PathBuf,
        project_path: PathBuf,
        last_touch_ms: u64,
    }

    let mut found: Vec<FoundNm> = Vec::new();

    fn walk_nm(
        dir: &Path,
        depth: usize,
        max_depth: usize,
        min_days: u64,
        now_ms: u64,
        found: &mut Vec<FoundNm>,
    ) {
        if depth > max_depth || is_symlink_or_reparse_point(dir) {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let full = entry.path();
            let Ok(meta) = fs::symlink_metadata(&full) else {
                continue;
            };
            if is_metadata_symlink_or_reparse_point(&meta) {
                continue;
            }
            if !meta.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let lower = name.to_ascii_lowercase();

            if lower == "node_modules" {
                let mut latest_ms = meta.modified().map(system_time_to_ms).unwrap_or(0);
                for sibling in [
                    "package.json",
                    "package-lock.json",
                    "pnpm-lock.yaml",
                    "yarn.lock",
                ] {
                    if let Ok(sib_meta) = fs::metadata(dir.join(sibling)) {
                        if let Ok(mtime) = sib_meta.modified() {
                            let ms = system_time_to_ms(mtime);
                            if ms > latest_ms {
                                latest_ms = ms;
                            }
                        }
                    }
                }
                let age_days = now_ms.saturating_sub(latest_ms) / ONE_DAY_MS;
                if age_days >= min_days {
                    found.push(FoundNm {
                        node_modules_path: full,
                        project_path: dir.to_path_buf(),
                        last_touch_ms: latest_ms,
                    });
                }
                continue;
            }

            if matches!(
                lower.as_str(),
                ".git"
                    | "dist"
                    | "build"
                    | ".next"
                    | "target"
                    | "venv"
                    | ".venv"
                    | "$recycle.bin"
            ) {
                continue;
            }

            walk_nm(&full, depth + 1, max_depth, min_days, now_ms, found);
        }
    }

    walk_nm(
        Path::new(&root_str),
        0,
        max_depth,
        min_days,
        now_ms,
        &mut found,
    );

    let mut entries: Vec<StaleNodeModulesEntry> = found
        .into_par_iter()
        .map(|item| {
            let (size_bytes, file_count) = measure_dir_size_recursive(&item.node_modules_path);
            let days_untouched = now_ms.saturating_sub(item.last_touch_ms) / ONE_DAY_MS;
            let project_name = item
                .project_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("project")
                .to_string();
            StaleNodeModulesEntry {
                path: item.node_modules_path.to_string_lossy().into_owned(),
                project_name,
                project_path: item.project_path.to_string_lossy().into_owned(),
                size_bytes,
                file_count,
                days_untouched,
                last_modified_at: ms_to_iso(item.last_touch_ms),
            }
        })
        .collect();

    entries.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));
    let total_size_bytes = entries.iter().map(|e| e.size_bytes).sum();

    StaleNodeModulesScanResult {
        root_path: root_str,
        min_days,
        entries,
        total_size_bytes,
        scanned_at: now_iso(),
        duration_ms: started.elapsed().as_millis() as u64,
    }
}

/// Cleans selected stale `node_modules` folders (Recycle Bin or fast recursive delete).
/// Strictly enforces basename == `node_modules`, non-symlink, and `!is_protected_path`.
pub fn clean_stale_node_modules<F>(
    paths: &[String],
    permanent: bool,
    mut trash_fn: F,
) -> DiskCleanResult
where
    F: FnMut(&str) -> Result<(), String>,
{
    let mut cleaned_count = 0usize;
    let mut failed_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();

    for raw in paths {
        let trimmed = raw.trim();
        let pb = Path::new(trimmed);
        let base_ok = pb
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case("node_modules"))
            .unwrap_or(false);
        if !base_ok || is_protected_path(trimmed) || is_symlink_or_reparse_point(pb) {
            failed_count += 1;
            errors.push(MovePathError {
                path: trimmed.to_string(),
                message: "Yalnızca geçerli node_modules klasörleri silinebilir.".into(),
            });
            continue;
        }

        let (size_bytes, _) = measure_dir_size_recursive(pb);
        let res = if permanent {
            fs::remove_dir_all(pb).map_err(|e| e.to_string())
        } else {
            trash_fn(trimmed)
        };
        match res {
            Ok(()) => {
                cleaned_count += 1;
                freed_bytes = freed_bytes.saturating_add(size_bytes);
            }
            Err(msg) => {
                failed_count += 1;
                errors.push(MovePathError {
                    path: trimmed.to_string(),
                    message: msg,
                });
            }
        }
    }

    DiskCleanResult {
        cleaned_count,
        failed_count,
        freed_bytes,
        errors,
    }
}
