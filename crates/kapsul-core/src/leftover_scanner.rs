use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;

use regex::Regex;

use crate::safety::{
    is_protected_path, is_symlink_or_reparse_point, normalize_for_protection_check,
};
use crate::storage::now_iso;
use crate::types::{
    LeftoverCandidate, LeftoverCleanResult, LeftoverConfidence, LeftoverRootKind,
    LeftoverScanResult, MovePathError,
};

fn leftover_blacklist() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "windows",
            "microsoft",
            "microsoft corporation",
            "system32",
            "syswow64",
            "drivers",
            "driverstore",
            "common files",
            "windowsapps",
            "packages",
            "temp",
            "tmp",
            "cache",
            "caches",
            "logs",
            "crashdumps",
            "d3dscache",
            "nvidia",
            "nvidia corporation",
            "amd",
            "ati",
            "intel",
            "realtek",
            "qualcomm",
            "broadcom",
            "lenovo",
            "dell",
            "hp",
            "hewlett-packard",
            "asus",
            "acer",
            "msi",
            "dotnet",
            "directx",
            "vulkan",
            "programs",
            "program files",
            "program files (x86)",
            "programdata",
            "appdata",
            "roaming",
            "local",
            "locallow",
            "users",
            "public",
            "default",
            "kapsul-desk",
            "kapsul",
            "electron",
            "google",
            "mozilla",
            "adobe",
            "jetbrains",
            "valve",
            "steam",
            "epic games",
            "riot games",
            "oracle",
            "python",
            "nodejs",
            "npm",
            "npm-cache",
            "pnpm",
            "yarn",
            "git",
            "docker",
            "wsl",
            "onedrive",
            "squirreltemp",
            "elevateddiagnostics",
            "identities",
            "connecteddevicesplatform",
            "comms",
            "publishers",
            "history",
            "inetcache",
            "inethistory",
        ]
        .into_iter()
        .collect()
    })
}

fn generic_tokens() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "app",
            "application",
            "desktop",
            "client",
            "player",
            "viewer",
            "editor",
            "studio",
            "tools",
            "tool",
            "utility",
            "manager",
            "launcher",
            "setup",
            "installer",
            "updater",
            "update",
            "service",
            "helper",
            "windows",
            "win",
            "win64",
            "win32",
            "x64",
            "x86",
            "64bit",
            "32bit",
            "free",
            "pro",
            "plus",
            "home",
            "community",
            "edition",
            "inc",
            "llc",
            "ltd",
            "corp",
            "corporation",
            "software",
            "technologies",
            "technology",
            "systems",
            "labs",
            "games",
            "interactive",
            "entertainment",
            "gmbh",
            "sas",
            "sro",
        ]
        .into_iter()
        .collect()
    })
}

pub fn normalize_leftover_token(raw: &str) -> String {
    static PAREN_RX: OnceLock<Regex> = OnceLock::new();
    static VER_RX: OnceLock<Regex> = OnceLock::new();
    static NON_ALNUM_RX: OnceLock<Regex> = OnceLock::new();
    static WS_RX: OnceLock<Regex> = OnceLock::new();

    let lowered = raw
        .replace(['İ', 'I'], "i")
        .to_lowercase()
        .replace('\u{0307}', "");
    let s = PAREN_RX
        .get_or_init(|| {
            Regex::new(r"(?i)\((x64|x86|64-bit|32-bit|user|machine|system)\)").expect("rx")
        })
        .replace_all(&lowered, " ");
    let s = VER_RX
        .get_or_init(|| Regex::new(r"\bv?\d+(\.\d+){1,3}\b").expect("rx"))
        .replace_all(&s, " ");
    let s = NON_ALNUM_RX
        .get_or_init(|| Regex::new(r"[^a-z0-9çğıöşü]+").expect("rx"))
        .replace_all(&s, " ");
    WS_RX
        .get_or_init(|| Regex::new(r"\s+").expect("rx"))
        .replace_all(s.trim(), " ")
        .into_owned()
}

pub fn is_blacklisted_leftover_folder(folder_name: &str) -> bool {
    let lower = folder_name.trim().to_lowercase();
    if lower.is_empty() || lower.starts_with('.') {
        return true;
    }
    if leftover_blacklist().contains(lower.as_str()) {
        return true;
    }
    static PREFIX_RX: OnceLock<Regex> = OnceLock::new();
    PREFIX_RX
        .get_or_init(|| {
            Regex::new(r"(?i)^(windows|microsoft|driver|nvidia|amd|intel|realtek)\b").expect("rx")
        })
        .is_match(&lower)
}

#[derive(Debug, Clone)]
pub struct AppMatchKeys {
    pub app_exact: Vec<String>,
    pub app_compact: Vec<String>,
    pub publisher_exact: Vec<String>,
}

pub fn build_app_match_keys(app_name: &str, publisher: Option<&str>) -> AppMatchKeys {
    let app_norm = normalize_leftover_token(app_name);
    let words: Vec<&str> = app_norm
        .split(' ')
        .filter(|w| !w.is_empty() && !generic_tokens().contains(w))
        .collect();
    let core_norm = words.join(" ");

    let mut exact_set: Vec<String> = Vec::new();
    let mut compact_set: Vec<String> = Vec::new();

    for variant in [&app_norm, &core_norm] {
        if variant.chars().count() >= 4 {
            if !exact_set.contains(variant) {
                exact_set.push(variant.clone());
            }
            let compact = variant.replace(' ', "");
            if compact.chars().count() >= 4 && !compact_set.contains(&compact) {
                compact_set.push(compact);
            }
        }
    }

    if words.len() >= 2
        && words[0].chars().count() >= 6
        && !leftover_blacklist().contains(words[0])
    {
        let first = words[0].to_string();
        if !exact_set.contains(&first) {
            exact_set.push(first.clone());
        }
        if !compact_set.contains(&first) {
            compact_set.push(first);
        }
    }

    let pub_norm = normalize_leftover_token(publisher.unwrap_or(""));
    let pub_words: Vec<&str> = pub_norm
        .split(' ')
        .filter(|w| !w.is_empty() && !generic_tokens().contains(w))
        .collect();
    let pub_core = pub_words.join(" ");

    let mut publisher_exact = Vec::new();
    for p in [pub_norm, pub_core] {
        if p.chars().count() >= 4 && !publisher_exact.contains(&p) {
            publisher_exact.push(p);
        }
    }

    AppMatchKeys {
        app_exact: exact_set,
        app_compact: compact_set,
        publisher_exact,
    }
}

fn match_folder_against_keys(
    folder_name: &str,
    keys: &AppMatchKeys,
) -> Option<(LeftoverConfidence, &'static str)> {
    if is_blacklisted_leftover_folder(folder_name) {
        return None;
    }
    let norm = normalize_leftover_token(folder_name);
    let compact = norm.replace(' ', "");
    if compact.chars().count() < 4 {
        return None;
    }
    for exact in &keys.app_exact {
        if norm == *exact {
            return Some((LeftoverConfidence::High, "Uygulama adıyla birebir eşleşme"));
        }
    }
    for c in &keys.app_compact {
        if compact == *c {
            return Some((LeftoverConfidence::High, "Uygulama adıyla tam eşleşme"));
        }
    }
    for c in &keys.app_compact {
        if c.chars().count() >= 6
            && (compact.starts_with(c) || (compact.chars().count() >= 6 && c.starts_with(&compact)))
        {
            return Some((LeftoverConfidence::Medium, "Uygulama adıyla yüksek benzerlik"));
        }
    }
    None
}

fn measure_directory_safe(dir_path: &Path, max_depth: usize, max_files: usize) -> (u64, usize) {
    let mut size_bytes = 0u64;
    let mut file_count = 0usize;

    fn walk(
        current: &Path,
        depth: usize,
        max_depth: usize,
        max_files: usize,
        size_bytes: &mut u64,
        file_count: &mut usize,
    ) {
        if *file_count >= max_files || is_symlink_or_reparse_point(current) {
            return;
        }
        let Ok(entries) = fs::read_dir(current) else {
            return;
        };
        for entry in entries.flatten() {
            if *file_count >= max_files {
                return;
            }
            let full = entry.path();
            if is_symlink_or_reparse_point(&full) {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&full) else {
                continue;
            };
            if meta.is_dir() {
                if depth < max_depth {
                    walk(&full, depth + 1, max_depth, max_files, size_bytes, file_count);
                }
            } else if meta.is_file() {
                *file_count += 1;
                *size_bytes = size_bytes.saturating_add(meta.len());
            }
        }
    }

    walk(dir_path, 0, max_depth, max_files, &mut size_bytes, &mut file_count);
    (size_bytes, file_count)
}

pub fn is_safe_install_location_leftover(install_loc: &str) -> bool {
    let trimmed = install_loc.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.starts_with("\\\\") {
        return false;
    }
    let norm = normalize_for_protection_check(trimmed);
    let parts: Vec<&str> = norm.split('\\').filter(|s| !s.is_empty()).collect();
    if parts.len() < 3 {
        return false;
    }
    if norm.contains("\\.git\\") || norm.ends_with("\\.git") {
        return false;
    }
    let sys_root = std::env::var("SystemRoot")
        .unwrap_or_else(|_| "C:\\Windows".into())
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase();
    if norm == sys_root || norm.starts_with(&format!("{sys_root}\\")) {
        return false;
    }
    // Reject critical OS system directories even under a 3-segment path (e.g. C:\Boot\..., C:\Recovery\...)
    let top_two = format!("{}\\{}", parts[0], parts[1]);
    static SYSTEM_TOP_RX: OnceLock<Regex> = OnceLock::new();
    if SYSTEM_TOP_RX
        .get_or_init(|| {
            Regex::new(r"(?i)^[a-z]:\\(windows|boot|recovery|system volume information|\$recycle\.bin|perflogs|efi)$")
                .expect("rx")
        })
        .is_match(&top_two)
    {
        return false;
    }
    let base_name = parts.last().copied().unwrap_or("");
    if is_blacklisted_leftover_folder(base_name) {
        return false;
    }
    static ROOT_RX: OnceLock<Regex> = OnceLock::new();
    !ROOT_RX
        .get_or_init(|| {
            Regex::new(r"(?i)^[a-z]:\\(program files|program files \(x86\)|programdata|users|windows)$")
                .expect("rx")
        })
        .is_match(&norm)
}

#[derive(Debug, Clone)]
pub struct LeftoverRoots {
    pub app_data: PathBuf,
    pub local_app_data: PathBuf,
    pub program_data: PathBuf,
}

impl LeftoverRoots {
    pub fn from_env() -> Self {
        let home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("C:\\Users\\Default"));
        Self {
            app_data: std::env::var_os("APPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join("AppData").join("Roaming")),
            local_app_data: std::env::var_os("LOCALAPPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join("AppData").join("Local")),
            program_data: std::env::var_os("ProgramData")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("C:\\ProgramData")),
        }
    }
}

#[derive(Debug, Clone)]
pub struct ScanLeftoversInput {
    pub name: String,
    pub publisher: Option<String>,
    pub install_location: Option<String>,
    pub roots: Option<LeftoverRoots>,
}

/// Read-only post-uninstall leftover scanner. Never deletes automatically.
pub fn scan_app_leftovers(input: &ScanLeftoversInput) -> LeftoverScanResult {
    let started = Instant::now();
    let keys = build_app_match_keys(&input.name, input.publisher.as_deref());
    let roots = input.roots.clone().unwrap_or_else(LeftoverRoots::from_env);

    let root_list = [
        (&roots.app_data, LeftoverRootKind::Appdata),
        (&roots.local_app_data, LeftoverRootKind::Localappdata),
        (&roots.program_data, LeftoverRootKind::Programdata),
    ];

    let mut found_map: HashMap<String, LeftoverCandidate> = HashMap::new();

    for (root_dir, kind) in root_list {
        let Ok(top_entries) = fs::read_dir(root_dir) else {
            continue;
        };
        for entry in top_entries.flatten() {
            let full_path = entry.path();
            if is_symlink_or_reparse_point(&full_path) {
                continue;
            }
            if !fs::symlink_metadata(&full_path)
                .map(|m| m.is_dir())
                .unwrap_or(false)
            {
                continue;
            }
            let entry_name = entry.file_name().to_string_lossy().into_owned();
            let full_str = full_path.to_string_lossy().into_owned();
            let lower_key = normalize_for_protection_check(&full_str);
            if found_map.contains_key(&lower_key) {
                continue;
            }

            if let Some((confidence, reason)) = match_folder_against_keys(&entry_name, &keys) {
                if !is_protected_path(&full_str) {
                    let (size_bytes, file_count) = measure_directory_safe(&full_path, 5, 8000);
                    found_map.insert(
                        lower_key,
                        LeftoverCandidate {
                            path: full_str,
                            name: entry_name,
                            root_kind: kind,
                            size_bytes,
                            file_count,
                            confidence,
                            reason: reason.to_string(),
                        },
                    );
                    continue;
                }
            }

            // Publisher folder -> inspect strictly 1 level deeper
            let entry_norm = normalize_leftover_token(&entry_name);
            let entry_compact = entry_norm.replace(' ', "");
            let is_publisher_folder = entry_norm.chars().count() >= 4
                && keys
                    .publisher_exact
                    .iter()
                    .any(|p| entry_norm == *p || entry_compact == p.replace(' ', ""));
            if is_publisher_folder
                && !matches!(
                    entry_name.to_ascii_lowercase().as_str(),
                    "windows" | "system32" | "drivers"
                )
            {
                let Ok(sub_entries) = fs::read_dir(&full_path) else {
                    continue;
                };
                for sub in sub_entries.flatten() {
                    let sub_path = sub.path();
                    if is_symlink_or_reparse_point(&sub_path) {
                        continue;
                    }
                    if !fs::symlink_metadata(&sub_path)
                        .map(|m| m.is_dir())
                        .unwrap_or(false)
                    {
                        continue;
                    }
                    let sub_name = sub.file_name().to_string_lossy().into_owned();
                    let sub_str = sub_path.to_string_lossy().into_owned();
                    let sub_key = normalize_for_protection_check(&sub_str);
                    if found_map.contains_key(&sub_key) {
                        continue;
                    }
                    if let Some((confidence, _)) = match_folder_against_keys(&sub_name, &keys) {
                        if !is_protected_path(&sub_str) {
                            let (size_bytes, file_count) =
                                measure_directory_safe(&sub_path, 5, 8000);
                            found_map.insert(
                                sub_key,
                                LeftoverCandidate {
                                    path: sub_str,
                                    name: format!("{entry_name}\\{sub_name}"),
                                    root_kind: kind,
                                    size_bytes,
                                    file_count,
                                    confidence,
                                    reason: format!("Yayıncı altında uygulama artığı ({entry_name})"),
                                },
                            );
                        }
                    }
                }
            }
        }
    }

    if let Some(ref install_loc) = input.install_location {
        if is_safe_install_location_leftover(install_loc) {
            let pb = Path::new(install_loc);
            let lower_install = normalize_for_protection_check(install_loc);
            if !found_map.contains_key(&lower_install)
                && !is_symlink_or_reparse_point(pb)
                && fs::symlink_metadata(pb).map(|m| m.is_dir()).unwrap_or(false)
            {
                let (size_bytes, file_count) = measure_directory_safe(pb, 5, 8000);
                let name = pb
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(install_loc)
                    .to_string();
                found_map.insert(
                    lower_install,
                    LeftoverCandidate {
                        path: install_loc.clone(),
                        name,
                        root_kind: LeftoverRootKind::InstallLocation,
                        size_bytes,
                        file_count,
                        confidence: LeftoverConfidence::High,
                        reason: "Eski kurulum klasörü kalıntısı".into(),
                    },
                );
            }
        }
    }

    let mut candidates: Vec<LeftoverCandidate> = found_map.into_values().collect();
    candidates.sort_by(|a, b| {
        let a_rank = matches!(a.confidence, LeftoverConfidence::High);
        let b_rank = matches!(b.confidence, LeftoverConfidence::High);
        b_rank
            .cmp(&a_rank)
            .then_with(|| b.size_bytes.cmp(&a.size_bytes))
    });

    let total_size_bytes = candidates.iter().map(|c| c.size_bytes).sum();

    LeftoverScanResult {
        app_name: input.name.clone(),
        candidates,
        total_size_bytes,
        scanned_at: now_iso(),
        duration_ms: started.elapsed().as_millis() as u64,
    }
}

/// Safely moves user-confirmed leftover directories to Windows Recycle Bin.
/// Re-validates every path against blacklist, allowed roots, symlink/reparse, and `is_protected_path`.
pub fn clean_leftover_paths<F>(
    paths: &[String],
    allowed_install_location: Option<&str>,
    roots_override: Option<LeftoverRoots>,
    mut trash_fn: F,
) -> LeftoverCleanResult
where
    F: FnMut(&str) -> Result<(), String>,
{
    let roots = roots_override.unwrap_or_else(LeftoverRoots::from_env);
    let allowed_roots: Vec<String> = [
        roots.app_data.to_string_lossy().into_owned(),
        roots.local_app_data.to_string_lossy().into_owned(),
        roots.program_data.to_string_lossy().into_owned(),
    ]
    .into_iter()
    .map(|r| normalize_for_protection_check(&r))
    .filter(|r| !r.is_empty())
    .collect();

    let allowed_install = allowed_install_location
        .filter(|loc| is_safe_install_location_leftover(loc))
        .map(normalize_for_protection_check);

    let mut cleaned_count = 0usize;
    let mut failed_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();

    for raw in paths {
        let trimmed = raw.trim();
        let pb = Path::new(trimmed);
        let norm = normalize_for_protection_check(trimmed);
        let base = pb.file_name().and_then(|n| n.to_str()).unwrap_or("");

        let inside_allowed_root = allowed_roots
            .iter()
            .any(|r| norm != *r && norm.starts_with(&format!("{r}\\")));
        let is_allowed_install = allowed_install.as_deref() == Some(norm.as_str());

        if (!inside_allowed_root && !is_allowed_install)
            || is_blacklisted_leftover_folder(base)
            || is_symlink_or_reparse_point(pb)
        {
            failed_count += 1;
            errors.push(MovePathError {
                path: trimmed.to_string(),
                message: "Güvenlik kalkanı: korunan dizin atlandı.".into(),
            });
            continue;
        }
        if !is_allowed_install && is_protected_path(trimmed) {
            failed_count += 1;
            errors.push(MovePathError {
                path: trimmed.to_string(),
                message: "Güvenlik kalkanı: korunan sistem yolu atlandı.".into(),
            });
            continue;
        }

        let (size_bytes, _) = measure_directory_safe(pb, 5, 8000);
        match trash_fn(trimmed) {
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

    LeftoverCleanResult {
        cleaned_count,
        failed_count,
        freed_bytes,
        errors,
    }
}
