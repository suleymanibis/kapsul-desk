use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

use chrono::{DateTime, Datelike, Local, SecondsFormat, Utc};
use regex::Regex;

use crate::categories::{FileDomainCategory, categorize_file_extension};
use crate::crypto::turkish_lowercase;
use crate::move_executor::{ApplyMovesParams, apply_planned_moves};
use crate::safety::{
    is_protected_path, is_reserved_windows_name, is_safe_regex_pattern, is_symlink_or_reparse_point,
};
use crate::storage::{StorageError, StorageManager, now_iso, random_hex};
use crate::types::{
    ApplyPlanResult, BucketSummary, BulkRenameCaseMode, BulkRenameOptions, BulkRenamePreviewItem,
    BulkRenameResult, CustomFolderRule, FolderAnalyzeOptions, FolderBreakdownItem, FolderMode,
    FolderStats, HistoryMove, HistoryTransaction, HistoryTransactionKind, MovePathError,
    OrganizePlan, PlannedMove, SkippedEntry, SubfolderCategoryGroup, SubfolderEntry,
};

pub const MAX_WATCHED_FOLDERS: usize = 2;

const DAY_MS: f64 = 86_400_000.0;
const MB_BYTES: f64 = 1024.0 * 1024.0;
const MAX_NAME_PATTERN_LEN: usize = 120;
const IGNORED_FILES: &[&str] = &["desktop.ini", "thumbs.db", ".ds_store"];
const IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    ".vscode",
    ".idea",
    "__pycache__",
    ".venv",
];
const SKIPPED_SUBFOLDER_NAMES: &[&str] = &[
    ".git",
    "node_modules",
    ".vscode",
    ".idea",
    "__pycache__",
    ".venv",
    "$recycle.bin",
    "system volume information",
];
const AUTO_GROUP_NAMES: &[&str] = &[
    "projeler_ve_kod",
    "medya_ve_tasarim",
    "belgeler",
    "oyun_ve_uygulama",
    "arsiv_ve_yedek",
    "bos_klasorler",
    "diger",
];

fn partial_download_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)(\.crdownload|\.part|\.tmp|\.temp|\.opdownload|\.download|\.partial|\.aria2|\.!qb|\.bc!|~)$",
        )
        .expect("partial download regex")
    })
}

fn ignored_system_file_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)^(desktop\.ini|thumbs\.db|\.ds_store|~\$.*)$")
            .expect("ignored system file regex")
    })
}

pub fn is_incomplete_download_file(file_name: &str) -> bool {
    let trimmed = file_name.trim();
    if trimmed.is_empty() || trimmed.starts_with('.') {
        return true;
    }
    ignored_system_file_re().is_match(trimmed) || partial_download_re().is_match(trimmed)
}

/// Deduplicates and normalizes watched folder paths while strictly enforcing `MAX_WATCHED_FOLDERS` (2).
pub fn normalize_watched_folder_paths(
    paths: Option<&[String]>,
    fallback_path: Option<&str>,
    default_downloads: &str,
) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut result = Vec::new();

    let mut raw_list: Vec<&str> = Vec::new();
    if let Some(list) = paths {
        if !list.is_empty() {
            raw_list.extend(list.iter().map(String::as_str));
        }
    }
    if raw_list.is_empty() {
        if let Some(fb) = fallback_path {
            if !fb.trim().is_empty() {
                raw_list.push(fb);
            }
        }
    }

    for raw in raw_list {
        let clean = raw.trim();
        if clean.is_empty() {
            continue;
        }
        let key = clean
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase();
        if seen.insert(key) {
            result.push(clean.to_string());
            if result.len() >= MAX_WATCHED_FOLDERS {
                break;
            }
        }
    }

    if result.is_empty() && !default_downloads.trim().is_empty() {
        result.push(default_downloads.to_string());
    }
    result
}

struct ScannedFile {
    name: String,
    full_path: PathBuf,
    extension: String,
    size_bytes: u64,
    modified_at: Option<DateTime<Utc>>,
    mtime_ms: f64,
}

fn system_time_to_ms_and_dt(st: SystemTime) -> (f64, Option<DateTime<Utc>>) {
    match st.duration_since(SystemTime::UNIX_EPOCH) {
        Ok(dur) => {
            let ms = dur.as_secs_f64() * 1000.0;
            let dt = DateTime::<Utc>::from_timestamp(dur.as_secs() as i64, dur.subsec_nanos());
            (ms, dt)
        }
        Err(_) => (0.0, None),
    }
}

fn scan_files_in_folder(
    root_dir: &Path,
    include_subfolders: bool,
    max_depth: usize,
) -> (Vec<ScannedFile>, usize) {
    let mut files = Vec::new();
    let mut folder_count = 0usize;

    fn walk(
        current_dir: &Path,
        depth: usize,
        include_subfolders: bool,
        max_depth: usize,
        files: &mut Vec<ScannedFile>,
        folder_count: &mut usize,
    ) {
        let Ok(entries) = fs::read_dir(current_dir) else {
            return;
        };

        for entry in entries.flatten() {
            let full_path = entry.path();
            if is_symlink_or_reparse_point(&full_path) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let lower = name.to_ascii_lowercase();
            if name.starts_with('.') || IGNORED_FILES.contains(&lower.as_str()) {
                continue;
            }

            let Ok(meta) = fs::symlink_metadata(&full_path) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }

            if meta.is_dir() {
                if IGNORED_DIRS.contains(&lower.as_str()) {
                    continue;
                }
                *folder_count += 1;
                if include_subfolders && depth < max_depth {
                    walk(
                        &full_path,
                        depth + 1,
                        include_subfolders,
                        max_depth,
                        files,
                        folder_count,
                    );
                }
                continue;
            }

            if !meta.is_file() {
                continue;
            }

            let ext = full_path
                .extension()
                .map(|e| e.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let (mtime_ms, modified_at) = meta
                .modified()
                .map(system_time_to_ms_and_dt)
                .unwrap_or((0.0, None));

            files.push(ScannedFile {
                name,
                full_path,
                extension: ext,
                size_bytes: meta.len(),
                modified_at,
                mtime_ms,
            });
        }
    }

    if !is_symlink_or_reparse_point(root_dir) {
        walk(root_dir, 0, include_subfolders, max_depth, &mut files, &mut folder_count);
    }
    (files, folder_count)
}

pub fn analyze_folder_stats(folder_path: &Path, include_subfolders: bool) -> FolderStats {
    let (files, folder_count) = scan_files_in_folder(folder_path, include_subfolders, 4);
    let mut by_domain: HashMap<FileDomainCategory, (usize, u64)> = HashMap::new();
    let mut total_size_bytes = 0u64;

    for f in &files {
        total_size_bytes = total_size_bytes.saturating_add(f.size_bytes);
        let domain = categorize_file_extension(&f.extension);
        let entry = by_domain.entry(domain).or_insert((0, 0));
        entry.0 += 1;
        entry.1 = entry.1.saturating_add(f.size_bytes);
    }

    let mut breakdown: Vec<FolderBreakdownItem> = by_domain
        .into_iter()
        .map(|(domain, (count, size_bytes))| FolderBreakdownItem {
            label: domain.as_str().to_string(),
            count,
            size_bytes,
            color: domain.color().to_string(),
        })
        .collect();
    breakdown.sort_by_key(|a| std::cmp::Reverse(a.count));

    FolderStats {
        folder_path: folder_path.to_string_lossy().into_owned(),
        total_files: files.len(),
        total_folders: folder_count,
        total_size_bytes,
        breakdown,
    }
}

fn classify_by_size(size_bytes: u64) -> (&'static str, u32, &'static str) {
    const MB: u64 = 1024 * 1024;
    if size_bytes >= 100 * MB {
        ("Buyuk_Dosyalar_100MB_Ustu", 1, "Boyut >= 100 MB")
    } else if size_bytes >= 10 * MB {
        ("Orta_Dosyalar_10_100MB", 2, "Boyut 10–100 MB")
    } else if size_bytes >= MB {
        ("Standart_Dosyalar_1_10MB", 3, "Boyut 1–10 MB")
    } else {
        ("Kucuk_Dosyalar_1MB_Alti", 4, "Boyut < 1 MB")
    }
}

fn is_invalid_windows_char(c: char) -> bool {
    matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (c as u32) <= 0x1f
}

pub fn sanitize_rule_bucket_name(raw: &str, fallback: &str) -> String {
    let mut collapsed = String::with_capacity(raw.len());
    let mut prev_dot = false;
    for ch in raw.trim().chars() {
        if is_invalid_windows_char(ch) {
            collapsed.push('_');
            prev_dot = false;
            continue;
        }
        if ch == '.' {
            if prev_dot {
                if collapsed.ends_with('.') {
                    collapsed.pop();
                }
                collapsed.push('_');
            } else {
                collapsed.push('.');
            }
            prev_dot = true;
        } else {
            collapsed.push(ch);
            prev_dot = false;
        }
    }
    let cleaned = collapsed
        .trim_matches(|c| c == '.' || c == '_')
        .trim()
        .to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." || is_reserved_windows_name(&cleaned)
    {
        return fallback.to_string();
    }
    cleaned
}

fn escape_glob_to_regex(pattern: &str) -> String {
    let mut collapsed = String::with_capacity(pattern.len());
    let mut prev_star = false;
    for ch in pattern.chars() {
        if ch == '*' {
            if !prev_star {
                collapsed.push('*');
            }
            prev_star = true;
        } else {
            collapsed.push(ch);
            prev_star = false;
        }
    }

    let mut out = String::with_capacity(collapsed.len() + 6);
    out.push_str("(?i)^");
    for ch in collapsed.chars() {
        match ch {
            '*' => out.push_str(".*"),
            '?' => out.push('.'),
            '.' | '+' | '^' | '$' | '{' | '}' | '(' | ')' | '|' | '[' | ']' | '\\' => {
                out.push('\\');
                out.push(ch);
            }
            other => out.push(other),
        }
    }
    out.push('$');
    out
}

fn matches_name_pattern(file_name: &str, raw_pattern: &str) -> bool {
    let pattern = raw_pattern.trim();
    if pattern.is_empty() || pattern.len() > MAX_NAME_PATTERN_LEN || pattern.contains('\0') {
        return false;
    }

    if let Some(rest) = pattern.strip_prefix('/') {
        if let Some(last_slash) = rest.rfind('/') {
            let body = &rest[..last_slash];
            let raw_flags = &rest[last_slash + 1..];
            if body.is_empty() || !is_safe_regex_pattern(body, MAX_NAME_PATTERN_LEN) {
                return false;
            }
            if !raw_flags.chars().all(|c| c == 'i' || c == 'u') {
                return false;
            }
            let prefix = if raw_flags.contains('i') { "(?i)" } else { "" };
            return Regex::new(&format!("{prefix}{body}"))
                .map(|re| re.is_match(file_name))
                .unwrap_or(false);
        }
    }

    Regex::new(&escape_glob_to_regex(pattern))
        .map(|re| re.is_match(file_name))
        .unwrap_or(false)
}

pub fn matches_custom_folder_rule(
    name: &str,
    ext: &str,
    size_bytes: u64,
    mtime_ms: f64,
    rule: &CustomFolderRule,
    now_ms: f64,
) -> bool {
    if !rule.enabled {
        return false;
    }

    let normalized_exts: Vec<String> = rule
        .extensions
        .iter()
        .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|e| !e.is_empty())
        .collect();
    let raw_pattern = rule.name_pattern.as_deref().unwrap_or("").trim();
    let min_age_days = rule.min_age_days.unwrap_or(0) as f64;
    let min_size_mb = rule
        .min_size_mb
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(0.0);

    if normalized_exts.is_empty()
        && raw_pattern.is_empty()
        && min_age_days <= 0.0
        && min_size_mb <= 0.0
    {
        return false;
    }

    if !normalized_exts.is_empty() {
        let clean_ext = ext.trim().trim_start_matches('.').to_ascii_lowercase();
        if !normalized_exts.iter().any(|e| e == &clean_ext) {
            return false;
        }
    }

    if !raw_pattern.is_empty() && !matches_name_pattern(name, raw_pattern) {
        return false;
    }

    if min_age_days > 0.0 && (!mtime_ms.is_finite() || (now_ms - mtime_ms) < min_age_days * DAY_MS)
    {
        return false;
    }

    if min_size_mb > 0.0 && (size_bytes as f64) < min_size_mb * MB_BYTES {
        return false;
    }

    true
}

fn build_custom_rule_reason(file: &ScannedFile, rule: &CustomFolderRule) -> String {
    let mut details = Vec::new();
    if !rule.extensions.is_empty() && !file.extension.is_empty() {
        details.push(format!(".{}", file.extension));
    }
    if let Some(p) = rule.name_pattern.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        details.push(format!("desen: {p}"));
    }
    if let Some(days) = rule.min_age_days.filter(|d| *d > 0) {
        details.push(format!(">= {days} gün"));
    }
    if let Some(mb) = rule.min_size_mb.filter(|v| v.is_finite() && *v > 0.0) {
        details.push(format!(">= {mb} MB"));
    }
    if details.is_empty() {
        "Özel kural eşleşti".to_string()
    } else {
        format!("Özel kural: {}", details.join(", "))
    }
}

fn classify_by_custom_rules(
    file: &ScannedFile,
    rules: &[CustomFolderRule],
    now_ms: f64,
) -> (String, u32, String) {
    let mut idx = 1u32;
    for rule in rules {
        if !rule.enabled {
            continue;
        }
        if matches_custom_folder_rule(
            &file.name,
            &file.extension,
            file.size_bytes,
            file.mtime_ms,
            rule,
            now_ms,
        ) {
            return (
                sanitize_rule_bucket_name(&rule.folder_name, &format!("Kural_{idx}")),
                idx,
                build_custom_rule_reason(file, rule),
            );
        }
        idx += 1;
    }
    ("Diger".to_string(), 99, "Özel kural eşleşmedi".to_string())
}

fn split_file_stem_ext(name: &str) -> (&str, &str) {
    if let Some(dot) = name.rfind('.') {
        if dot > 0 {
            return (&name[..dot], &name[dot..]);
        }
    }
    (name, "")
}

pub fn build_folder_plan(folder_path: &Path, options: &FolderAnalyzeOptions) -> OrganizePlan {
    let (files, _) = scan_files_in_folder(folder_path, options.include_subfolders, 4);

    let mut ext_counts: HashMap<String, usize> = HashMap::new();
    if options.mode == FolderMode::ByExtension {
        for f in &files {
            let k = if f.extension.is_empty() {
                "_uzantisiz".to_string()
            } else {
                f.extension.clone()
            };
            *ext_counts.entry(k).or_insert(0) += 1;
        }
    }

    let mut moves: Vec<PlannedMove> = Vec::new();
    let mut skipped: Vec<SkippedEntry> = Vec::new();
    let mut bucket_map: BTreeMap<String, (usize, u64, Vec<String>)> = BTreeMap::new();
    let mut target_dir_entries_cache: HashMap<String, HashSet<String>> = HashMap::new();
    let mut reserved_targets: HashSet<String> = HashSet::new();
    let (now_ms, _) = system_time_to_ms_and_dt(SystemTime::now());
    let custom_rules = options.custom_rules.as_deref().unwrap_or(&[]);

    for file in files {
        let (bucket, order, reason) = match options.mode {
            FolderMode::ByExtension => {
                let key = if file.extension.is_empty() {
                    "_uzantisiz"
                } else {
                    file.extension.as_str()
                };
                let count = ext_counts.get(key).copied().unwrap_or(0);
                let ext_display = if file.extension.is_empty() {
                    "yok"
                } else {
                    file.extension.as_str()
                };
                if options.group_rare_extensions && count < 2 {
                    (
                        "Diger_Uzantilar".to_string(),
                        99,
                        format!("Tekil uzantı (.{ext_display})"),
                    )
                } else {
                    let b = if file.extension.is_empty() {
                        "Uzantisiz".to_string()
                    } else {
                        file.extension.to_ascii_uppercase()
                    };
                    (b, 1, format!("Uzantı grubu (.{ext_display})"))
                }
            }
            FolderMode::ByDate => {
                let ym = match file.modified_at {
                    Some(dt) => {
                        let local = dt.with_timezone(&Local);
                        format!("{:04}-{:02}", local.year(), local.month())
                    }
                    None => "Bilinmeyen_Tarih".to_string(),
                };
                let r = format!("Tarih: {ym}");
                (ym, 1, r)
            }
            FolderMode::BySize => {
                let (b, o, r) = classify_by_size(file.size_bytes);
                (b.to_string(), o, r.to_string())
            }
            FolderMode::CustomRules => classify_by_custom_rules(&file, custom_rules, now_ms),
            FolderMode::SmartCategory => {
                let domain = categorize_file_extension(&file.extension);
                let ext_display = if file.extension.is_empty() {
                    "yok"
                } else {
                    file.extension.as_str()
                };
                (
                    domain.as_str().to_string(),
                    domain.order(),
                    format!("Akıllı kategori (.{ext_display})"),
                )
            }
        };

        let use_prefix = options.prefix_numbers
            && matches!(
                options.mode,
                FolderMode::SmartCategory | FolderMode::BySize
            );
        let final_bucket = if use_prefix {
            format!("{order:02}_{bucket}")
        } else {
            bucket
        };

        let target_dir = folder_path.join(&final_bucket);
        let target_path = target_dir.join(&file.name);

        let src_parent_lower = file
            .full_path
            .parent()
            .map(|p| p.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let target_dir_lower = target_dir.to_string_lossy().to_lowercase();
        if src_parent_lower == target_dir_lower {
            skipped.push(SkippedEntry {
                name: file.name,
                full_path: file.full_path.to_string_lossy().into_owned(),
                reason: "Zaten hedef klasörde".into(),
            });
            continue;
        }

        let existing_names = target_dir_entries_cache
            .entry(target_dir_lower.clone())
            .or_insert_with(|| {
                let mut set = HashSet::new();
                if let Ok(entries) = fs::read_dir(&target_dir) {
                    for entry in entries.flatten() {
                        set.insert(entry.file_name().to_string_lossy().to_lowercase());
                    }
                }
                set
            });

        let mut collision_rename = None;
        let mut candidate_name = file.name.clone();
        let mut candidate_path = target_path;

        if existing_names.contains(&candidate_name.to_lowercase())
            || reserved_targets.contains(&candidate_path.to_string_lossy().to_lowercase())
        {
            let (stem, ext) = split_file_stem_ext(&file.name);
            let mut counter = 1u32;
            loop {
                candidate_name = format!("{stem} ({counter}){ext}");
                candidate_path = target_dir.join(&candidate_name);
                if !existing_names.contains(&candidate_name.to_lowercase())
                    && !reserved_targets.contains(&candidate_path.to_string_lossy().to_lowercase())
                {
                    break;
                }
                counter += 1;
            }
            collision_rename = Some(candidate_name);
        }
        reserved_targets.insert(candidate_path.to_string_lossy().to_lowercase());

        moves.push(PlannedMove {
            id: format!("fmv-{}", moves.len() + 1),
            source_path: file.full_path.to_string_lossy().into_owned(),
            target_dir: target_dir.to_string_lossy().into_owned(),
            target_path: candidate_path.to_string_lossy().into_owned(),
            file_name: file.name.clone(),
            bucket: final_bucket.clone(),
            size_bytes: file.size_bytes,
            is_directory: false,
            reason,
            enabled: true,
            collision_rename,
        });

        let entry = bucket_map
            .entry(final_bucket)
            .or_insert_with(|| (0, 0, Vec::new()));
        entry.0 += 1;
        entry.1 = entry.1.saturating_add(file.size_bytes);
        entry.2.push(file.name);
    }

    let mut buckets: Vec<BucketSummary> = bucket_map
        .into_iter()
        .map(|(name, (count, total_size_bytes, items))| BucketSummary {
            name,
            count,
            total_size_bytes,
            items,
        })
        .collect();
    buckets.sort_by_key(|a| turkish_lowercase(&a.name));

    let pattern_name = match options.mode {
        FolderMode::SmartCategory => "Akıllı Kategori",
        FolderMode::ByExtension => "Uzantıya Göre",
        FolderMode::ByDate => "Tarihe Göre",
        FolderMode::BySize => "Boyuta Göre",
        FolderMode::CustomRules => "Özel Kurallar",
    };

    let total_files = moves.len();
    let total_size_bytes = moves.iter().map(|m| m.size_bytes).sum();

    OrganizePlan {
        root_path: folder_path.to_string_lossy().into_owned(),
        pattern_id: options.mode.as_str().to_string(),
        pattern_name: pattern_name.to_string(),
        moves,
        skipped,
        buckets,
        total_files,
        total_size_bytes,
    }
}

// ============================================================================
// Subfolder Manager (1:1 port of `electron/services/subfolderManager.ts`)
// ============================================================================

pub fn sanitize_folder_name(raw: &str) -> String {
    let replaced: String = raw
        .trim()
        .chars()
        .map(|c| if is_invalid_windows_char(c) { '_' } else { c })
        .collect();
    replaced.trim_end_matches('.').trim().to_string()
}

pub fn validate_new_folder_name(name: &str) -> Option<&'static str> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Some("Klasör adı boş olamaz.");
    }
    if trimmed == "." || trimmed == ".." {
        return Some("Geçersiz klasör adı.");
    }
    if trimmed.chars().any(is_invalid_windows_char) {
        return Some("Klasör adında < > : \" / \\ | ? * karakterleri kullanılamaz.");
    }
    if is_reserved_windows_name(trimmed) {
        return Some("Windows tarafından ayrılmış sistem adı kullanılamaz.");
    }
    None
}

fn subfolder_name_regexes() -> &'static (Regex, Regex, Regex, Regex, Regex) {
    static RES: OnceLock<(Regex, Regex, Regex, Regex, Regex)> = OnceLock::new();
    RES.get_or_init(|| {
        (
            Regex::new(r"(?i)(proje|project|kod|code|repo|dev\b|geliştir|gelistir|src\b|app\b)")
                .unwrap(),
            Regex::new(r"(?i)(oyun|game|steam|epic|mod\b|save)").unwrap(),
            Regex::new(
                r"(?i)(foto|resim|gorsel|görsel|video|film|müzik|muzik|ses|tasarım|tasarim|media|medya|render)",
            )
            .unwrap(),
            Regex::new(r"(?i)(belge|doküman|dokuman|pdf|not|ders|okul|iş|fatura|ofis|office|doc)")
                .unwrap(),
            Regex::new(r"(?i)(arşiv|arsiv|yedek|backup|old|eski|zip)").unwrap(),
        )
    })
}

fn classify_subfolder(
    name: &str,
    file_count: usize,
    subfolder_count: usize,
    domain_counts: &HashMap<FileDomainCategory, usize>,
    has_project_marker: bool,
) -> SubfolderCategoryGroup {
    if file_count == 0 && subfolder_count == 0 {
        return SubfolderCategoryGroup::BosKlasorler;
    }

    let lower = turkish_lowercase(name);
    let (rx_proj, rx_game, rx_media, rx_doc, rx_arch) = subfolder_name_regexes();
    if has_project_marker || rx_proj.is_match(&lower) {
        return SubfolderCategoryGroup::ProjelerVeKod;
    }
    if rx_game.is_match(&lower) {
        return SubfolderCategoryGroup::OyunVeUygulama;
    }
    if rx_media.is_match(&lower) {
        return SubfolderCategoryGroup::MedyaVeTasarim;
    }
    if rx_doc.is_match(&lower) {
        return SubfolderCategoryGroup::Belgeler;
    }
    if rx_arch.is_match(&lower) {
        return SubfolderCategoryGroup::ArsivVeYedek;
    }

    let top = domain_counts
        .iter()
        .max_by_key(|(_, count)| *count)
        .map(|(domain, _)| *domain);
    match top {
        Some(FileDomainCategory::KodVeVeri) => SubfolderCategoryGroup::ProjelerVeKod,
        Some(
            FileDomainCategory::Gorseller
            | FileDomainCategory::Videolar
            | FileDomainCategory::Ses
            | FileDomainCategory::TasarimVe3D,
        ) => SubfolderCategoryGroup::MedyaVeTasarim,
        Some(FileDomainCategory::Belgeler | FileDomainCategory::EKitaplar) => {
            SubfolderCategoryGroup::Belgeler
        }
        Some(FileDomainCategory::Kurulumlar | FileDomainCategory::Kisayollar) => {
            SubfolderCategoryGroup::OyunVeUygulama
        }
        Some(FileDomainCategory::Arsivler) => SubfolderCategoryGroup::ArsivVeYedek,
        _ => SubfolderCategoryGroup::Diger,
    }
}

fn inspect_single_subfolder(dir_path: &Path, name: String) -> SubfolderEntry {
    const MAX_ITEMS: usize = 400;
    let mut file_count = 0usize;
    let mut subfolder_count = 0usize;
    let mut total_size_bytes = 0u64;
    let mut has_project_marker = false;
    let mut domain_counts: HashMap<FileDomainCategory, usize> = HashMap::new();
    let mut visited = 0usize;

    #[allow(clippy::too_many_arguments)]
    fn walk(
        cur: &Path,
        depth: usize,
        visited: &mut usize,
        file_count: &mut usize,
        subfolder_count: &mut usize,
        total_size_bytes: &mut u64,
        has_project_marker: &mut bool,
        domain_counts: &mut HashMap<FileDomainCategory, usize>,
    ) {
        if *visited >= MAX_ITEMS {
            return;
        }
        let Ok(entries) = fs::read_dir(cur) else {
            return;
        };
        for entry in entries.flatten() {
            if *visited >= MAX_ITEMS {
                break;
            }
            let p = entry.path();
            if is_symlink_or_reparse_point(&p) {
                continue;
            }
            *visited += 1;
            let entry_name = entry.file_name().to_string_lossy().into_owned();
            let lower = entry_name.to_ascii_lowercase();
            if matches!(
                lower.as_str(),
                ".git" | "package.json" | "cargo.toml" | "pyproject.toml" | "pom.xml"
            ) || lower.ends_with(".sln")
                || lower.ends_with(".csproj")
            {
                *has_project_marker = true;
            }

            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.is_dir() {
                if depth == 0 {
                    *subfolder_count += 1;
                }
                if depth < 1 && !SKIPPED_SUBFOLDER_NAMES.contains(&lower.as_str()) {
                    walk(
                        &p,
                        depth + 1,
                        visited,
                        file_count,
                        subfolder_count,
                        total_size_bytes,
                        has_project_marker,
                        domain_counts,
                    );
                }
            } else if meta.is_file() {
                *file_count += 1;
                let ext = p
                    .extension()
                    .map(|e| e.to_string_lossy().to_ascii_lowercase())
                    .unwrap_or_default();
                let domain = categorize_file_extension(&ext);
                *domain_counts.entry(domain).or_insert(0) += 1;
                *total_size_bytes = total_size_bytes.saturating_add(meta.len());
            }
        }
    }

    let modified_at = fs::symlink_metadata(dir_path)
        .and_then(|m| m.modified())
        .map(|t| {
            let (_, dt) = system_time_to_ms_and_dt(t);
            dt.map(|d| d.to_rfc3339_opts(SecondsFormat::Millis, true))
                .unwrap_or_else(now_iso)
        })
        .unwrap_or_else(|_| now_iso());

    walk(
        dir_path,
        0,
        &mut visited,
        &mut file_count,
        &mut subfolder_count,
        &mut total_size_bytes,
        &mut has_project_marker,
        &mut domain_counts,
    );

    let dominant_group = classify_subfolder(
        &name,
        file_count,
        subfolder_count,
        &domain_counts,
        has_project_marker,
    );

    SubfolderEntry {
        name,
        full_path: dir_path.to_string_lossy().into_owned(),
        file_count,
        subfolder_count,
        total_size_bytes,
        modified_at,
        dominant_group,
    }
}

pub fn list_subfolders(parent_dir: &Path) -> Vec<SubfolderEntry> {
    if is_symlink_or_reparse_point(parent_dir) {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(parent_dir) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if is_symlink_or_reparse_point(&p) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || SKIPPED_SUBFOLDER_NAMES.contains(&name.to_ascii_lowercase().as_str())
        {
            continue;
        }
        out.push(inspect_single_subfolder(&p, name));
    }
    out.sort_by_key(|a| turkish_lowercase(&a.name));
    out
}

fn turkish_uppercase(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            'i' => out.push('İ'),
            'ı' => out.push('I'),
            other => {
                for up in other.to_uppercase() {
                    out.push(up);
                }
            }
        }
    }
    out
}

fn apply_case_transform(input: &str, mode: BulkRenameCaseMode) -> String {
    match mode {
        BulkRenameCaseMode::Lower => turkish_lowercase(input),
        BulkRenameCaseMode::Upper => turkish_uppercase(input),
        BulkRenameCaseMode::Title => {
            let mut out = String::with_capacity(input.len());
            let mut at_word_start = true;
            for ch in input.chars() {
                if ch.is_whitespace() || ch == '_' || ch == '-' {
                    out.push(ch);
                    at_word_start = true;
                } else if at_word_start {
                    out.push_str(&turkish_uppercase(&ch.to_string()));
                    at_word_start = false;
                } else {
                    out.push_str(&turkish_lowercase(&ch.to_string()));
                }
            }
            out
        }
        BulkRenameCaseMode::Slug => {
            let mapped: String = input
                .chars()
                .map(|ch| match ch {
                    'ç' | 'Ç' => 'c',
                    'ğ' | 'Ğ' => 'g',
                    'ı' | 'İ' => 'i',
                    'ö' | 'Ö' => 'o',
                    'ş' | 'Ş' => 's',
                    'ü' | 'Ü' => 'u',
                    other => other,
                })
                .collect();
            let mut out = String::with_capacity(mapped.len());
            let mut prev_underscore = false;
            for ch in mapped.to_ascii_lowercase().chars() {
                if ch.is_ascii_alphanumeric() {
                    out.push(ch);
                    prev_underscore = false;
                } else if !prev_underscore {
                    out.push('_');
                    prev_underscore = true;
                }
            }
            out.trim_matches('_').to_string()
        }
        BulkRenameCaseMode::Keep => input.to_string(),
    }
}

pub fn preview_bulk_rename(
    folders: &[(String, String)], // (full_path, name)
    options: &BulkRenameOptions,
    all_sibling_names: Option<&[String]>,
) -> Vec<BulkRenamePreviewItem> {
    let batch_old_lower: HashSet<String> = folders.iter().map(|(_, n)| n.to_lowercase()).collect();
    let unselected_sibling_lower: HashSet<String> = all_sibling_names
        .unwrap_or(&[])
        .iter()
        .map(|n| n.to_lowercase())
        .filter(|n| !batch_old_lower.contains(n))
        .collect();

    let mut raw: Vec<BulkRenamePreviewItem> = folders
        .iter()
        .enumerate()
        .map(|(idx, (full_path, name))| {
            let mut next = name.clone();
            if !options.find_text.is_empty() {
                next = next.replace(&options.find_text, &options.replace_text);
            }
            next = apply_case_transform(&next, options.case_mode);
            if !options.prefix.is_empty() {
                next = format!("{}{next}", options.prefix);
            }
            if !options.suffix.is_empty() {
                next = format!("{next}{}", options.suffix);
            }
            if options.add_numbering {
                next = format!("{:02}_{next}", idx + 1);
            }
            let sanitized = sanitize_folder_name(&next);
            let final_name = if sanitized.is_empty() {
                name.clone()
            } else {
                sanitized
            };
            BulkRenamePreviewItem {
                full_path: full_path.clone(),
                old_name: name.clone(),
                changed: final_name != *name,
                new_name: final_name,
                conflict: false,
            }
        })
        .collect();

    let mut count_map: HashMap<String, usize> = HashMap::new();
    for item in &raw {
        *count_map.entry(item.new_name.to_lowercase()).or_insert(0) += 1;
    }

    let mut seen_lower: HashSet<String> = HashSet::new();
    for item in &mut raw {
        let k = item.new_name.to_lowercase();
        if count_map.get(&k).copied().unwrap_or(0) > 1
            || seen_lower.contains(&k)
            || (item.changed && unselected_sibling_lower.contains(&k))
        {
            item.conflict = true;
        }
        seen_lower.insert(k);
    }

    raw
}

struct PendingRename {
    from: PathBuf,
    to: PathBuf,
    dir: PathBuf,
    new_name: String,
    temp_path: Option<PathBuf>,
}

pub fn rename_subfolders_batch(
    storage: &StorageManager,
    parent_dir: &Path,
    items: &[(String, String)], // (full_path, new_name)
    label: Option<&str>,
) -> Result<BulkRenameResult, StorageError> {
    let transaction_id = format!(
        "tx-{}-{}",
        chrono::Utc::now().timestamp_millis(),
        random_hex(3)
    );
    let mut executed: Vec<HistoryMove> = Vec::new();
    let mut errors: Vec<MovePathError> = Vec::new();
    let mut pending: Vec<PendingRename> = Vec::new();
    let mut pending_source_lower: HashSet<String> = HashSet::new();
    let mut pending_target_lower: HashSet<String> = HashSet::new();

    for (full_path, new_name) in items {
        if let Some(err_msg) = validate_new_folder_name(new_name) {
            errors.push(MovePathError {
                path: full_path.clone(),
                message: err_msg.into(),
            });
            continue;
        }
        let from = PathBuf::from(full_path);
        let from_str = from.to_string_lossy();
        let parent_norm = crate::safety::normalize_for_protection_check(&parent_dir.to_string_lossy());
        let from_norm = crate::safety::normalize_for_protection_check(&from_str);
        let inside_parent = !parent_norm.is_empty()
            && from_norm.len() > parent_norm.len()
            && from_norm.starts_with(&parent_norm)
            && from_norm.as_bytes()[parent_norm.len()] == b'\\';
        if !inside_parent || is_protected_path(&from_str) || is_symlink_or_reparse_point(&from) {
            errors.push(MovePathError {
                path: full_path.clone(),
                message: "Korumalı veya hedef klasör dışındaki yol atlandı.".into(),
            });
            continue;
        }
        let dir = from.parent().unwrap_or(parent_dir).to_path_buf();
        let trimmed = new_name.trim().to_string();
        let to = dir.join(&trimmed);
        if is_protected_path(&to.to_string_lossy()) {
            errors.push(MovePathError {
                path: full_path.clone(),
                message: "Korumalı hedef yolu engellendi.".into(),
            });
            continue;
        }
        if to == from {
            continue;
        }
        pending_source_lower.insert(from.to_string_lossy().to_lowercase());
        pending_target_lower.insert(to.to_string_lossy().to_lowercase());
        pending.push(PendingRename {
            from,
            to,
            dir,
            new_name: trimmed,
            temp_path: None,
        });
    }

    // Phase 1: stage case-only or chained/cyclic renames to unique temp paths.
    let mut staged: Vec<PendingRename> = Vec::with_capacity(pending.len());
    for mut op in pending {
        let from_lower = op.from.to_string_lossy().to_lowercase();
        let target_lower = op.to.to_string_lossy().to_lowercase();
        let is_case_only = target_lower == from_lower;
        let is_chained = pending_source_lower.contains(&target_lower)
            || pending_target_lower.contains(&from_lower);

        if !is_case_only && !pending_source_lower.contains(&target_lower) && op.to.exists() {
            errors.push(MovePathError {
                path: op.from.to_string_lossy().into_owned(),
                message: format!("\"{}\" adında bir öğe zaten mevcut.", op.new_name),
            });
            continue;
        }

        if is_case_only || is_chained {
            let temp_path = op.dir.join(format!(".kapsul-tmp-{}", random_hex(4)));
            match fs::rename(&op.from, &temp_path) {
                Ok(()) => {
                    op.temp_path = Some(temp_path);
                    staged.push(op);
                }
                Err(err) => {
                    errors.push(MovePathError {
                        path: op.from.to_string_lossy().into_owned(),
                        message: err.to_string(),
                    });
                }
            }
        } else {
            staged.push(op);
        }
    }

    // Phase 2: move each item to its final target path.
    for op in staged {
        let source_now = op.temp_path.as_deref().unwrap_or(&op.from);
        if op.to.exists() {
            if let Some(tmp) = &op.temp_path {
                let _ = fs::rename(tmp, &op.from);
            }
            errors.push(MovePathError {
                path: op.from.to_string_lossy().into_owned(),
                message: format!("\"{}\" adında bir öğe zaten mevcut.", op.new_name),
            });
            continue;
        }
        match fs::rename(source_now, &op.to) {
            Ok(()) => {
                executed.push(HistoryMove {
                    from: op.from.to_string_lossy().into_owned(),
                    to: op.to.to_string_lossy().into_owned(),
                });
            }
            Err(err) => {
                if let Some(tmp) = &op.temp_path {
                    let _ = fs::rename(tmp, &op.from);
                }
                errors.push(MovePathError {
                    path: op.from.to_string_lossy().into_owned(),
                    message: err.to_string(),
                });
            }
        }
    }

    if !executed.is_empty() {
        let tx_label = if let Some(custom) = label.filter(|s| !s.trim().is_empty()) {
            custom.to_string()
        } else if executed.len() == 1 {
            let f_name = Path::new(&executed[0].from)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let t_name = Path::new(&executed[0].to)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            format!("Klasör Adı: {f_name} -> {t_name}")
        } else {
            format!("Toplu Klasör Yeniden Adlandırma ({})", executed.len())
        };

        let tx = HistoryTransaction {
            id: transaction_id.clone(),
            kind: HistoryTransactionKind::Folder,
            label: tx_label,
            root_path: parent_dir.to_string_lossy().into_owned(),
            created_at: now_iso(),
            undone: false,
            moves: executed.clone(),
            created_dirs: Vec::new(),
        };
        if let Err(persist_err) = storage.append_history_transaction(tx) {
            for mv in executed.iter().rev() {
                let _ = fs::rename(&mv.to, &mv.from);
            }
            return Err(persist_err);
        }
    }

    Ok(BulkRenameResult {
        transaction_id,
        renamed_count: executed.len(),
        failed_count: errors.len(),
        errors,
    })
}

pub fn create_subfolder(parent_dir: &Path, folder_name: &str) -> Result<PathBuf, String> {
    let parent_str = parent_dir.to_string_lossy();
    if is_protected_path(&parent_str) || is_symlink_or_reparse_point(parent_dir) {
        return Err("Korumalı veya geçersiz üst klasör.".into());
    }
    if let Some(err_msg) = validate_new_folder_name(folder_name) {
        return Err(err_msg.into());
    }
    let trimmed = folder_name.trim();
    let full_path = parent_dir.join(trimmed);
    if is_protected_path(&full_path.to_string_lossy()) {
        return Err("Korumalı klasör yolu engellendi.".into());
    }
    if full_path.exists() {
        return Err(format!("\"{trimmed}\" adında klasör zaten var."));
    }
    fs::create_dir_all(&full_path).map_err(|e| e.to_string())?;
    Ok(full_path)
}

pub fn move_subfolders_to_destination(
    storage: &StorageManager,
    parent_dir: &Path,
    source_paths: &[String],
    destination_dir: &Path,
    label: Option<&str>,
) -> Result<ApplyPlanResult, String> {
    let dest_str = destination_dir
        .to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_string();
    let dest_lower = dest_str.to_lowercase();
    let dest_name = destination_dir
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| dest_str.clone());

    let mut valid_moves: Vec<PlannedMove> = Vec::new();
    for src in source_paths {
        let src_str = src.replace('/', "\\").trim_end_matches('\\').to_string();
        let src_lower = src_str.to_lowercase();
        let src_path = Path::new(&src_str);
        let name = src_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| src_str.clone());

        if dest_lower == src_lower || dest_lower.starts_with(&format!("{src_lower}\\")) {
            return Err(format!("\"{name}\" klasörü kendi içine taşınamaz."));
        }
        let parent_lower = src_path
            .parent()
            .map(|p| p.to_string_lossy().trim_end_matches('\\').to_lowercase())
            .unwrap_or_default();
        if parent_lower == dest_lower {
            continue;
        }

        valid_moves.push(PlannedMove {
            id: format!("submv-{}", valid_moves.len() + 1),
            source_path: src_str,
            target_dir: dest_str.clone(),
            target_path: destination_dir.join(&name).to_string_lossy().into_owned(),
            file_name: name,
            bucket: dest_name.clone(),
            size_bytes: 0,
            is_directory: true,
            reason: "Alt klasör taşıma".into(),
            enabled: true,
            collision_rename: None,
        });
    }

    let tx_label = label
        .filter(|s| !s.trim().is_empty())
        .map(String::from)
        .unwrap_or_else(|| format!("Alt Klasör Taşıma ({} -> {dest_name})", valid_moves.len()));

    apply_planned_moves(
        storage,
        ApplyMovesParams {
            kind: HistoryTransactionKind::Folder,
            label: tx_label,
            root_path: parent_dir.to_path_buf(),
            moves: valid_moves,
        },
    )
    .map_err(|e| e.to_string())
}

fn strip_two_digit_prefix(name: &str) -> String {
    let bytes = name.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_digit()
        && bytes[1].is_ascii_digit()
        && bytes[2] == b'_'
    {
        name[3..].to_ascii_lowercase()
    } else {
        name.to_ascii_lowercase()
    }
}

pub fn build_subfolder_auto_group_plan(
    parent_dir: &Path,
    subfolders: &[SubfolderEntry],
    prefix_numbers: bool,
) -> OrganizePlan {
    let mut moves: Vec<PlannedMove> = Vec::new();
    let mut skipped: Vec<SkippedEntry> = Vec::new();
    let mut bucket_map: BTreeMap<String, (usize, u64, Vec<String>)> = BTreeMap::new();

    for sub in subfolders {
        let stripped = strip_two_digit_prefix(&sub.name);
        if AUTO_GROUP_NAMES.contains(&stripped.as_str()) {
            skipped.push(SkippedEntry {
                name: sub.name.clone(),
                full_path: sub.full_path.clone(),
                reason: "Zaten üst kategori klasörü".into(),
            });
            continue;
        }

        let order = sub.dominant_group.order();
        let bucket = if prefix_numbers {
            format!("{order:02}_{}", sub.dominant_group.as_str())
        } else {
            sub.dominant_group.as_str().to_string()
        };
        let target_dir = parent_dir.join(&bucket);

        moves.push(PlannedMove {
            id: format!("sgmv-{}", moves.len() + 1),
            source_path: sub.full_path.clone(),
            target_dir: target_dir.to_string_lossy().into_owned(),
            target_path: target_dir.join(&sub.name).to_string_lossy().into_owned(),
            file_name: sub.name.clone(),
            bucket: bucket.clone(),
            size_bytes: sub.total_size_bytes,
            is_directory: true,
            reason: format!("İçerik analizi ({} dosya)", sub.file_count),
            enabled: true,
            collision_rename: None,
        });

        let entry = bucket_map
            .entry(bucket)
            .or_insert_with(|| (0, 0, Vec::new()));
        entry.0 += 1;
        entry.1 = entry.1.saturating_add(sub.total_size_bytes);
        entry.2.push(sub.name.clone());
    }

    let mut buckets: Vec<BucketSummary> = bucket_map
        .into_iter()
        .map(|(name, (count, total_size_bytes, items))| BucketSummary {
            name,
            count,
            total_size_bytes,
            items,
        })
        .collect();
    buckets.sort_by_key(|a| turkish_lowercase(&a.name));

    let total_files = moves.len();
    let total_size_bytes = moves.iter().map(|m| m.size_bytes).sum();

    OrganizePlan {
        root_path: parent_dir.to_string_lossy().into_owned(),
        pattern_id: "subfolder-auto-group".into(),
        pattern_name: "Alt Klasör Akıllı Gruplama".into(),
        moves,
        skipped,
        buckets,
        total_files,
        total_size_bytes,
    }
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use crate::move_executor::undo_history_transaction;

    #[test]
    fn enforces_custom_rule_safety_and_redos_free_matching() {
        let now = 1_750_000_000_000.0;
        let sample = "a".repeat(40) + "!";
        assert!(!matches_custom_folder_rule(
            &sample,
            "txt",
            1024,
            now,
            &CustomFolderRule {
                id: "r1".into(),
                folder_name: "../../../Windows".into(),
                extensions: vec![],
                name_pattern: Some("/^(a+)+$/".into()),
                min_age_days: None,
                min_size_mb: None,
                enabled: true,
            },
            now
        ));
        assert!(!matches_custom_folder_rule(
            &sample,
            "txt",
            1024,
            now,
            &CustomFolderRule {
                id: "r2".into(),
                folder_name: "CON".into(),
                extensions: vec![],
                name_pattern: Some("/a+/g".into()),
                min_age_days: None,
                min_size_mb: None,
                enabled: true,
            },
            now
        ));
        assert!(matches_custom_folder_rule(
            &sample,
            "txt",
            1024,
            now,
            &CustomFolderRule {
                id: "r3".into(),
                folder_name: "Safe".into(),
                extensions: vec![],
                name_pattern: Some("*********a*********!".into()),
                min_age_days: None,
                min_size_mb: None,
                enabled: true,
            },
            now
        ));

        let dir = tempdir().unwrap();
        fs::write(dir.path().join("doc.pdf"), "PDF").unwrap();
        let plan = build_folder_plan(
            dir.path(),
            &FolderAnalyzeOptions {
                mode: FolderMode::CustomRules,
                include_subfolders: false,
                group_rare_extensions: false,
                prefix_numbers: false,
                custom_rules: Some(vec![CustomFolderRule {
                    id: "c1".into(),
                    folder_name: "CON".into(),
                    extensions: vec!["pdf".into()],
                    name_pattern: None,
                    min_age_days: None,
                    min_size_mb: None,
                    enabled: true,
                }]),
            },
        );
        assert_eq!(plan.moves[0].bucket, "Kural_1");
    }

    #[test]
    fn previews_collisions_and_executes_chained_subfolder_renames_with_undo() {
        let dir = tempdir().unwrap();
        let storage = StorageManager::new(dir.path().join("_state"));

        // Existing target collision preview
        fs::create_dir_all(dir.path().join("Belgeler")).unwrap();
        fs::write(dir.path().join("Belgeler").join("notes.pdf"), "OLD").unwrap();
        fs::write(dir.path().join("notes.pdf"), "NEW").unwrap();

        let plan = build_folder_plan(
            dir.path(),
            &FolderAnalyzeOptions {
                mode: FolderMode::SmartCategory,
                include_subfolders: false,
                group_rare_extensions: false,
                prefix_numbers: false,
                custom_rules: None,
            },
        );
        assert_eq!(plan.moves.len(), 1);
        assert_eq!(
            plan.moves[0].collision_rename.as_deref(),
            Some("notes (1).pdf")
        );

        // Chained subfolder renames 01 -> 02, 02 -> 03 + sibling conflict flag
        let sub_root = dir.path().join("subs");
        fs::create_dir_all(sub_root.join("01")).unwrap();
        fs::create_dir_all(sub_root.join("02")).unwrap();
        fs::create_dir_all(sub_root.join("03_taken")).unwrap();
        fs::write(sub_root.join("01").join("f.txt"), "ONE").unwrap();
        fs::write(sub_root.join("02").join("f.txt"), "TWO").unwrap();

        let preview = preview_bulk_rename(
            &[(sub_root.join("01").to_string_lossy().into_owned(), "01".into())],
            &BulkRenameOptions {
                prefix: "".into(),
                suffix: "_taken".into(),
                find_text: "01".into(),
                replace_text: "03".into(),
                case_mode: BulkRenameCaseMode::Keep,
                add_numbering: false,
            },
            Some(&["01".into(), "02".into(), "03_taken".into()]),
        );
        assert!(preview[0].conflict);

        let batch = rename_subfolders_batch(
            &storage,
            &sub_root,
            &[
                (sub_root.join("01").to_string_lossy().into_owned(), "02".into()),
                (sub_root.join("02").to_string_lossy().into_owned(), "03".into()),
            ],
            None,
        )
        .unwrap();
        assert_eq!(batch.renamed_count, 2);
        assert_eq!(batch.failed_count, 0);
        assert_eq!(fs::read_to_string(sub_root.join("02").join("f.txt")).unwrap(), "ONE");
        assert_eq!(fs::read_to_string(sub_root.join("03").join("f.txt")).unwrap(), "TWO");

        let undo = undo_history_transaction(&storage, &batch.transaction_id).unwrap();
        assert_eq!(undo.failed_count, 0);
        assert_eq!(fs::read_to_string(sub_root.join("01").join("f.txt")).unwrap(), "ONE");
        assert_eq!(fs::read_to_string(sub_root.join("02").join("f.txt")).unwrap(), "TWO");
    }

    #[test]
    fn enforces_self_move_guard_and_two_folder_watch_cap_and_partial_downloads() {
        let dir = tempdir().unwrap();
        let storage = StorageManager::new(dir.path().join("_state"));
        let parent = dir.path().join("p");
        let child = parent.join("child");
        fs::create_dir_all(&child).unwrap();

        let self_move = move_subfolders_to_destination(
            &storage,
            &parent,
            &[parent.to_string_lossy().into_owned()],
            &child,
            None,
        );
        assert!(self_move.is_err());

        assert!(is_incomplete_download_file("movie.crdownload"));
        assert!(is_incomplete_download_file("archive.part"));
        assert!(is_incomplete_download_file("data.tmp"));
        assert!(is_incomplete_download_file(".hidden"));
        assert!(is_incomplete_download_file("~$doc.docx"));
        assert!(!is_incomplete_download_file("invoice.pdf"));

        let capped = normalize_watched_folder_paths(
            Some(&[
                "C:\\A".into(),
                "c:\\a\\".into(),
                "C:\\B".into(),
                "C:\\C".into(),
            ]),
            None,
            "C:\\Downloads",
        );
        assert_eq!(capped, vec!["C:\\A", "C:\\B"]);

        let fallback = normalize_watched_folder_paths(None, None, "C:\\Downloads");
        assert_eq!(fallback, vec!["C:\\Downloads"]);
    }
}
