use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;
use serde_json::Value;

use crate::cleaner::types::{
    CleanerActionSpec, CleanerEnvPaths, CleanerRuleDefinition, CleanerSearchMode,
    RunningProcessSpec,
};
use crate::safety::{is_protected_path, is_safe_regex_pattern, normalize_for_protection_check};
use crate::types::{JunkActionCommandKind, JunkCategoryGroup, JunkCategoryId, JunkRisk};

pub const ONE_HOUR_MS: u64 = 60 * 60 * 1000;
const ONE_DAY_MS: u64 = 24 * ONE_HOUR_MS;
const SEVEN_DAYS_MS: u64 = 7 * ONE_DAY_MS;
const THIRTY_DAYS_MS: u64 = 30 * ONE_DAY_MS;

struct DiscoveredBrowserProfile {
    browser_label: String,
    profile_dir: PathBuf,
}

fn discover_chromium_profiles(local_app_data: &Path) -> Vec<DiscoveredBrowserProfile> {
    let browsers: &[(&str, PathBuf, bool)] = &[
        (
            "Chrome",
            local_app_data.join("Google").join("Chrome").join("User Data"),
            false,
        ),
        (
            "Edge",
            local_app_data.join("Microsoft").join("Edge").join("User Data"),
            false,
        ),
        (
            "Brave",
            local_app_data
                .join("BraveSoftware")
                .join("Brave-Browser")
                .join("User Data"),
            false,
        ),
        (
            "Vivaldi",
            local_app_data.join("Vivaldi").join("User Data"),
            false,
        ),
        (
            "Opera",
            local_app_data.join("Opera Software").join("Opera Stable"),
            true,
        ),
        (
            "Opera GX",
            local_app_data.join("Opera Software").join("Opera GX Stable"),
            true,
        ),
    ];

    let profile_rx = Regex::new(r"(?i)^Profile \d+$").expect("valid profile regex");
    let mut profiles = Vec::new();

    for (label, user_data_dir, flat) in browsers {
        if *flat {
            if user_data_dir.is_dir() {
                profiles.push(DiscoveredBrowserProfile {
                    browser_label: (*label).to_string(),
                    profile_dir: user_data_dir.clone(),
                });
            }
            continue;
        }
        let Ok(entries) = fs::read_dir(user_data_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == "Default" || profile_rx.is_match(&name) {
                profiles.push(DiscoveredBrowserProfile {
                    browser_label: (*label).to_string(),
                    profile_dir: entry.path(),
                });
            }
        }
    }

    profiles
}

fn discover_firefox_profiles(
    local_app_data: &Path,
    app_data: &Path,
) -> (Vec<DiscoveredBrowserProfile>, Vec<DiscoveredBrowserProfile>) {
    let mut cache_profiles = Vec::new();
    let mut roaming_profiles = Vec::new();

    let bases = [
        (
            "Firefox",
            local_app_data.join("Mozilla").join("Firefox").join("Profiles"),
            app_data.join("Mozilla").join("Firefox").join("Profiles"),
        ),
        (
            "LibreWolf",
            local_app_data.join("LibreWolf").join("Profiles"),
            app_data.join("LibreWolf").join("Profiles"),
        ),
        (
            "Waterfox",
            local_app_data.join("Waterfox").join("Profiles"),
            app_data.join("Waterfox").join("Profiles"),
        ),
    ];

    for (label, local_dir, roaming_dir) in bases {
        if let Ok(entries) = fs::read_dir(local_dir) {
            for entry in entries.flatten() {
                if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    cache_profiles.push(DiscoveredBrowserProfile {
                        browser_label: label.to_string(),
                        profile_dir: entry.path(),
                    });
                }
            }
        }
        if let Ok(entries) = fs::read_dir(roaming_dir) {
            for entry in entries.flatten() {
                if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    roaming_profiles.push(DiscoveredBrowserProfile {
                        browser_label: label.to_string(),
                        profile_dir: entry.path(),
                    });
                }
            }
        }
    }

    (cache_profiles, roaming_profiles)
}

fn discover_steam_common_redist_dirs(env: &CleanerEnvPaths) -> Vec<String> {
    let candidates = [
        env.program_files_x86.join("Steam"),
        env.program_files.join("Steam"),
        PathBuf::from("D:\\Steam"),
        PathBuf::from("D:\\SteamLibrary"),
        PathBuf::from("E:\\SteamLibrary"),
    ];

    let path_rx = Regex::new(r#"(?i)"path"\s+"([^"]+)""#).expect("valid vdf regex");
    let mut library_roots: HashSet<PathBuf> = HashSet::new();

    for base in candidates {
        let steamapps = base.join("steamapps");
        if !steamapps.is_dir() {
            continue;
        }
        library_roots.insert(base.clone());
        let vdf_path = steamapps.join("libraryfolders.vdf");
        if let Ok(raw) = fs::read_to_string(vdf_path) {
            for cap in path_rx.captures_iter(&raw) {
                if let Some(m) = cap.get(1) {
                    let unescaped = m.as_str().replace("\\\\", "\\");
                    if !unescaped.is_empty() {
                        library_roots.insert(PathBuf::from(unescaped));
                    }
                }
            }
        }
    }

    let mut redist_dirs = Vec::new();
    for lib in library_roots {
        let common_dir = lib.join("steamapps").join("common");
        let Ok(games) = fs::read_dir(common_dir) else {
            continue;
        };
        for game in games.flatten() {
            if !game.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let redist = game.path().join("_CommonRedist");
            if redist.is_dir() {
                redist_dirs.push(redist.to_string_lossy().into_owned());
            }
        }
    }

    redist_dirs
}

fn expand_env_placeholders(raw: &str, env: &CleanerEnvPaths) -> Option<String> {
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if chars[i] == '%' {
            let mut j = i + 1;
            while j < chars.len() && (chars[j].is_ascii_alphanumeric() || chars[j] == '_') {
                j += 1;
            }
            if j > i + 1 && j < chars.len() && chars[j] == '%' {
                let key: String = chars[i + 1..j].iter().collect();
                let upper = key.to_ascii_uppercase();
                let val = match upper.as_str() {
                    "USERPROFILE" | "HOME" => Some(env.home.to_string_lossy().into_owned()),
                    "LOCALAPPDATA" => Some(env.local_app_data.to_string_lossy().into_owned()),
                    "APPDATA" => Some(env.app_data.to_string_lossy().into_owned()),
                    "TEMP" | "TMP" => Some(env.user_temp.to_string_lossy().into_owned()),
                    "PROGRAMDATA" => Some(
                        std::env::var("ProgramData")
                            .unwrap_or_else(|_| "C:\\ProgramData".to_string()),
                    ),
                    _ => None,
                };
                match val {
                    Some(v) if !v.is_empty() => out.push_str(&v),
                    _ => return None, // Reject unknown %ENV% placeholders
                }
                i = j + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }

    Some(out.trim().to_string())
}

fn is_absolute_windows_or_unix(p: &str) -> bool {
    let bytes = p.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return true;
    }
    p.starts_with("\\\\") || Path::new(p).is_absolute()
}

/// Loads optional user JSON cleaner rules from `%APPDATA%\kapsul-desk\cleaners\*.json`.
/// Rejects unknown `%ENV%` placeholders, relative/protected paths, unsafe regexes,
/// traversal globs, prototype-pollution keys, and malformed JSON.
pub fn load_custom_cleaner_rules(
    cleaners_dir: &Path,
    env: &CleanerEnvPaths,
) -> (HashMap<JunkCategoryId, Vec<CleanerActionSpec>>, usize) {
    let mut by_category: HashMap<JunkCategoryId, Vec<CleanerActionSpec>> = HashMap::new();
    let mut loaded_count = 0usize;

    let Ok(entries) = fs::read_dir(cleaners_dir) else {
        return (by_category, 0);
    };

    for entry in entries.flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !file_name.to_ascii_lowercase().ends_with(".json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let items: Vec<&Value> = match &parsed {
            Value::Array(arr) => arr.iter().collect(),
            Value::Object(_) => vec![&parsed],
            _ => continue,
        };

        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            let Some(raw_path) = obj.get("path").and_then(Value::as_str) else {
                continue;
            };
            if raw_path.contains('\0') {
                continue;
            }
            let Some(expanded) = expand_env_placeholders(raw_path, env) else {
                continue;
            };
            if expanded.is_empty()
                || !is_absolute_windows_or_unix(&expanded)
                || is_protected_path(&expanded)
            {
                continue;
            }

            let target_cat = obj
                .get("targetCategoryId")
                .and_then(Value::as_str)
                .and_then(JunkCategoryId::from_custom_str)
                .unwrap_or(JunkCategoryId::AppCaches);

            let regex = match obj.get("regex") {
                None | Some(Value::Null) => None,
                Some(Value::String(pat)) => {
                    if !is_safe_regex_pattern(pat, 160) {
                        continue;
                    }
                    match Regex::new(&format!("(?i){}", pat.trim())) {
                        Ok(r) => Some(r),
                        Err(_) => continue,
                    }
                }
                Some(_) => continue,
            };

            let nregex = match obj.get("nregex") {
                None | Some(Value::Null) => None,
                Some(Value::String(pat)) => {
                    if !is_safe_regex_pattern(pat, 160) {
                        continue;
                    }
                    match Regex::new(&format!("(?i){}", pat.trim())) {
                        Ok(r) => Some(r),
                        Err(_) => continue,
                    }
                }
                Some(_) => continue,
            };

            let glob_pattern = match obj.get("globPattern") {
                None | Some(Value::Null) => None,
                Some(Value::String(raw_glob)) => {
                    let trimmed = raw_glob.trim();
                    if trimmed.len() > 120
                        || trimmed.contains('\\')
                        || trimmed.contains('/')
                        || trimmed.contains('\0')
                    {
                        continue;
                    }
                    if trimmed.is_empty() {
                        None
                    } else {
                        Some(trimmed.to_string())
                    }
                }
                Some(_) => continue,
            };

            let search = match obj.get("search").and_then(Value::as_str) {
                Some("file") => CleanerSearchMode::File,
                Some("glob") => CleanerSearchMode::Glob,
                Some("walk.files") => CleanerSearchMode::WalkFiles,
                _ => continue,
            };

            let command = match obj.get("command").and_then(Value::as_str) {
                Some("delete") => JunkActionCommandKind::Delete,
                Some("truncate") => JunkActionCommandKind::Truncate,
                Some("json-prune") => JunkActionCommandKind::JsonPrune,
                Some("ini-prune") => JunkActionCommandKind::IniPrune,
                Some("sqlite-vacuum") => JunkActionCommandKind::SqliteVacuum,
                _ => continue,
            };

            let safe_json_keys: Option<Vec<String>> =
                obj.get("jsonKeys").and_then(Value::as_array).map(|arr| {
                    arr.iter()
                        .filter_map(Value::as_str)
                        .map(str::trim)
                        .filter(|k| {
                            !k.is_empty()
                                && !k.split('.').any(|seg| {
                                    matches!(seg, "__proto__" | "constructor" | "prototype")
                                })
                        })
                        .map(String::from)
                        .collect()
                });
            if command == JunkActionCommandKind::JsonPrune
                && safe_json_keys.as_ref().map(|v| v.is_empty()).unwrap_or(true)
            {
                continue;
            }

            let ini_section = obj
                .get("iniSection")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
            if command == JunkActionCommandKind::IniPrune && ini_section.is_none() {
                continue;
            }

            let ini_key = obj
                .get("iniKey")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);

            let label = obj
                .get("label")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| file_name.clone());

            let min_age_ms = obj
                .get("minAgeHours")
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|hrs| (hrs * 3_600_000.0) as u64);

            let max_depth = obj
                .get("maxDepth")
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite())
                .map(|d| (d.floor() as i64).clamp(1, 32) as usize)
                .or(Some(8));

            let spec = CleanerActionSpec {
                search,
                command,
                paths: vec![expanded],
                glob_pattern,
                regex,
                nregex,
                wholeregex: None,
                nwholeregex: None,
                min_age_ms,
                max_depth,
                label: Some(label),
                json_keys: safe_json_keys.filter(|v| !v.is_empty()),
                ini_section,
                ini_key,
                reg_path: None,
                reg_value_name: None,
                allow_safe_steam_redist: false,
            };

            by_category.entry(target_cat).or_default().push(spec);
            loaded_count += 1;
        }
    }

    (by_category, loaded_count)
}

fn pstr(p: PathBuf) -> String {
    p.to_string_lossy().into_owned()
}

fn collect_user_temp_paths(env: &CleanerEnvPaths) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut out: Vec<String> = Vec::new();

    let candidates = std::iter::once(env.user_temp.clone())
        .chain(env.extra_user_temp_dirs.iter().cloned())
        .chain(std::iter::once(env.local_app_data.join("Temp")));

    for dir in candidates {
        let raw = pstr(dir);
        if raw.trim().is_empty() || is_protected_path(&raw) {
            continue;
        }
        let key = normalize_for_protection_check(&raw);
        if !key.is_empty() && seen.insert(key) {
            out.push(raw);
        }
    }

    out
}

fn proc_spec(exe: &str, display_name: &str) -> RunningProcessSpec {
    RunningProcessSpec {
        exe: exe.to_string(),
        display_name: display_name.to_string(),
    }
}

/// Builds the full 14-category declarative cleaner registry + user JSON rules
/// using safe defaults (1-hour age buffer for `UserTemp` and `WindowsTemp`).
pub fn build_cleaner_definitions(
    env: &CleanerEnvPaths,
) -> (Vec<CleanerRuleDefinition>, usize) {
    build_cleaner_definitions_with_options(env, false)
}

/// Builds the full 14-category declarative cleaner registry + user JSON rules.
/// When `include_recent_temp` is `false` (default), `UserTemp` and `WindowsTemp`
/// apply a 1-hour (`ONE_HOUR_MS`) age buffer to avoid colliding with active installers;
/// when `true` (opt-in aggressive mode), `min_age_ms` is `None`.
pub fn build_cleaner_definitions_with_options(
    env: &CleanerEnvPaths,
    include_recent_temp: bool,
) -> (Vec<CleanerRuleDefinition>, usize) {
    let temp_min_age_ms = if include_recent_temp {
        None
    } else {
        Some(ONE_HOUR_MS)
    };
    let chromium_profiles = discover_chromium_profiles(&env.local_app_data);
    let (ff_cache_profiles, ff_roaming_profiles) =
        discover_firefox_profiles(&env.local_app_data, &env.app_data);
    let steam_redist_dirs = discover_steam_common_redist_dirs(env);
    let (mut custom_rules, custom_rules_loaded) = load_custom_cleaner_rules(&env.cleaners_dir, env);

    // 1) Browser Cache Actions
    let mut browser_cache_by_label: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for prof in &chromium_profiles {
        let dirs = browser_cache_by_label
            .entry(prof.browser_label.clone())
            .or_default();
        dirs.push(pstr(prof.profile_dir.join("Cache").join("Cache_Data")));
        dirs.push(pstr(prof.profile_dir.join("Code Cache")));
        dirs.push(pstr(prof.profile_dir.join("GPUCache")));
        dirs.push(pstr(
            prof.profile_dir.join("Service Worker").join("CacheStorage"),
        ));
    }
    for prof in &ff_cache_profiles {
        let dirs = browser_cache_by_label
            .entry(prof.browser_label.clone())
            .or_default();
        dirs.push(pstr(prof.profile_dir.join("cache2").join("entries")));
        dirs.push(pstr(prof.profile_dir.join("startupCache")));
    }
    let browser_actions: Vec<CleanerActionSpec> = browser_cache_by_label
        .into_iter()
        .map(|(label, paths)| CleanerActionSpec {
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths,
            max_depth: Some(16),
            label: Some(label),
            ..Default::default()
        })
        .collect();

    // 2) SQLite VACUUM Actions (Advanced, defaultSelected: false)
    let mut sqlite_by_label: BTreeMap<String, Vec<String>> = BTreeMap::new();
    const CHROMIUM_DBS: &[&str] = &[
        "History",
        "Favicons",
        "Web Data",
        "Top Sites",
        "Shortcuts",
        "Network Action Predictor",
    ];
    for prof in &chromium_profiles {
        let files = sqlite_by_label
            .entry(prof.browser_label.clone())
            .or_default();
        for db in CHROMIUM_DBS {
            files.push(pstr(prof.profile_dir.join(db)));
        }
    }
    const FIREFOX_DBS: &[&str] = &[
        "places.sqlite",
        "favicons.sqlite",
        "cookies.sqlite",
        "formhistory.sqlite",
        "content-prefs.sqlite",
    ];
    for prof in &ff_roaming_profiles {
        let files = sqlite_by_label
            .entry(prof.browser_label.clone())
            .or_default();
        for db in FIREFOX_DBS {
            files.push(pstr(prof.profile_dir.join(db)));
        }
    }
    let sqlite_actions: Vec<CleanerActionSpec> = sqlite_by_label
        .into_iter()
        .map(|(label, paths)| CleanerActionSpec {
            search: CleanerSearchMode::File,
            command: JunkActionCommandKind::SqliteVacuum,
            paths,
            label: Some(label),
            ..Default::default()
        })
        .collect();

    // 3) Desktop App Cache Actions
    let app_cache_actions = vec![
        CleanerActionSpec {
            label: Some("Discord".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![
                pstr(env.app_data.join("discord").join("Cache").join("Cache_Data")),
                pstr(env.app_data.join("discord").join("Code Cache")),
                pstr(env.app_data.join("discord").join("GPUCache")),
            ],
            max_depth: Some(16),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Spotify".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![
                pstr(env.local_app_data.join("Spotify").join("Data")),
                pstr(env.local_app_data.join("Spotify").join("Storage")),
                pstr(env.local_app_data.join("Spotify").join("Browser").join("Cache")),
            ],
            max_depth: Some(16),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("VS Code".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![
                pstr(env.app_data.join("Code").join("Cache").join("Cache_Data")),
                pstr(env.app_data.join("Code").join("CachedData")),
                pstr(env.app_data.join("Code").join("Code Cache")),
                pstr(env.app_data.join("Code").join("GPUCache")),
            ],
            max_depth: Some(16),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Slack".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![
                pstr(env.app_data.join("Slack").join("Cache").join("Cache_Data")),
                pstr(env.app_data.join("Slack").join("Code Cache")),
                pstr(env.app_data.join("Slack").join("GPUCache")),
            ],
            max_depth: Some(16),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Microsoft Teams".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![
                pstr(env.app_data.join("Microsoft").join("Teams").join("Cache")),
                pstr(env.app_data.join("Microsoft").join("Teams").join("Code Cache")),
                pstr(env.app_data.join("Microsoft").join("Teams").join("GPUCache")),
            ],
            max_depth: Some(16),
            ..Default::default()
        },
    ];

    let log_rx = Regex::new(r"(?i)\.log$").expect("valid log regex");
    let thumb_rx = Regex::new(r"(?i)^(thumb|icon)cache_.*\.db$").expect("valid thumb regex");
    let lnk_rx = Regex::new(r"(?i)\.lnk$").expect("valid lnk regex");
    let installer_rx = Regex::new(r"(?i)\.(exe|msi|msix|msp)$").expect("valid installer regex");

    // 4) Windows & App Log Actions
    let windows_log_actions = vec![
        CleanerActionSpec {
            label: Some("VS Code Logs".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![pstr(env.app_data.join("Code").join("logs"))],
            regex: Some(log_rx.clone()),
            min_age_ms: Some(SEVEN_DAYS_MS),
            max_depth: Some(8),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Windows Update / CBS Logs".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Truncate,
            paths: vec![
                pstr(env.win_root.join("Logs").join("CBS")),
                pstr(env.win_root.join("Logs").join("DISM")),
            ],
            regex: Some(log_rx),
            min_age_ms: Some(SEVEN_DAYS_MS),
            max_depth: Some(1),
            ..Default::default()
        },
    ];

    // 5) Explorer MRU & History
    let recent_dir = env
        .app_data
        .join("Microsoft")
        .join("Windows")
        .join("Recent");
    let explorer_mru_actions = vec![
        CleanerActionSpec {
            label: Some("RunMRU".into()),
            search: CleanerSearchMode::Winreg,
            command: JunkActionCommandKind::WinregDelete,
            reg_path: Some(
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU".into(),
            ),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("TypedPaths".into()),
            search: CleanerSearchMode::Winreg,
            command: JunkActionCommandKind::WinregDelete,
            reg_path: Some(
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths".into(),
            ),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Search History".into()),
            search: CleanerSearchMode::Winreg,
            command: JunkActionCommandKind::WinregDelete,
            reg_path: Some(
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\WordWheelQuery"
                    .into(),
            ),
            ..Default::default()
        },
        CleanerActionSpec {
            label: Some("Recent Shortcuts".into()),
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![pstr(recent_dir)],
            regex: Some(lnk_rx),
            max_depth: Some(1),
            ..Default::default()
        },
    ];

    let explorer_dir = env
        .local_app_data
        .join("Microsoft")
        .join("Windows")
        .join("Explorer");
    let crash_dumps_dir = env.local_app_data.join("CrashDumps");
    let wer_queue = env
        .local_app_data
        .join("Microsoft")
        .join("Windows")
        .join("WER")
        .join("ReportQueue");
    let wer_archive = env
        .local_app_data
        .join("Microsoft")
        .join("Windows")
        .join("WER")
        .join("ReportArchive");
    let d3d_cache = env.local_app_data.join("D3DSCache");

    let mut definitions = vec![
        CleanerRuleDefinition {
            id: JunkCategoryId::UserTemp,
            group: JunkCategoryGroup::Standard,
            title: "Kullanıcı Geçici Dosyaları (%TEMP%)".into(),
            description: "1 saatten eski geçici uygulama dosyaları ve boşaltılan alt klasörler (isteğe bağlı son 1 saat modu). Aktif kullanımdaki kilitli dosyalar güvenle atlanır.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkAll,
                command: JunkActionCommandKind::Delete,
                paths: collect_user_temp_paths(env),
                min_age_ms: temp_min_age_ms,
                max_depth: Some(32),
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::BrowserCache,
            group: JunkCategoryGroup::Standard,
            title: "Tarayıcı Önbellekleri".into(),
            description: "Chrome, Edge, Brave, Opera, Vivaldi ve Firefox disk önbelleği. Oturumlar, çerezler ve yer imleri korunur.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: vec![
                proc_spec("chrome.exe", "Chrome"),
                proc_spec("msedge.exe", "Edge"),
                proc_spec("brave.exe", "Brave"),
                proc_spec("opera.exe", "Opera"),
                proc_spec("vivaldi.exe", "Vivaldi"),
                proc_spec("firefox.exe", "Firefox"),
            ],
            actions: browser_actions,
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::AppCaches,
            group: JunkCategoryGroup::Standard,
            title: "Masaüstü Uygulama Önbellekleri".into(),
            description: "Discord, Spotify, VS Code, Slack ve Teams disk/GPU önbellekleri. Oturum ve ayarlar korunur.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: vec![
                proc_spec("discord.exe", "Discord"),
                proc_spec("spotify.exe", "Spotify"),
                proc_spec("code.exe", "VS Code"),
                proc_spec("slack.exe", "Slack"),
                proc_spec("ms-teams.exe", "Teams"),
            ],
            actions: app_cache_actions,
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::WindowsTemp,
            group: JunkCategoryGroup::Standard,
            title: "Windows Sistem Temp".into(),
            description: "C:\\Windows\\Temp klasöründeki 1 saatten eski geçici sistem dosyaları (isteğe bağlı son 1 saat modu). Aktif kullanımdaki dosyalar atlanır.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkAll,
                command: JunkActionCommandKind::Delete,
                paths: vec![pstr(env.win_root.join("Temp"))],
                min_age_ms: temp_min_age_ms,
                max_depth: Some(32),
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::WindowsLogs,
            group: JunkCategoryGroup::Standard,
            title: "Sistem ve Uygulama Günlükleri".into(),
            description: "Eski .log dosyaları sıfırlanır (truncate) veya temizlenir; çalışan servisler etkilenmez.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: windows_log_actions,
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::CrashDumps,
            group: JunkCategoryGroup::Standard,
            title: "Çökme Dökümleri & Shader Önbelleği".into(),
            description: "CrashDumps, WER hata raporları ve eski Direct3D shader önbellek dosyaları.".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: vec![
                CleanerActionSpec {
                    label: Some("CrashDumps".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(crash_dumps_dir), pstr(wer_queue), pstr(wer_archive)],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Direct3D Shader".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(d3d_cache)],
                    min_age_ms: Some(ONE_DAY_MS),
                    max_depth: Some(16),
                    ..Default::default()
                },
            ],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::SqliteVacuum,
            group: JunkCategoryGroup::Advanced,
            title: "SQLite Veritabanı Sıkıştırma (VACUUM)".into(),
            description: "Tarayıcı SQLite veritabanlarındaki boş sayfaları sıkıştırır. Varsayılan olarak kapalıdır; tarayıcı kapalıyken çalıştırın.".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: vec![
                proc_spec("chrome.exe", "Chrome"),
                proc_spec("msedge.exe", "Edge"),
                proc_spec("brave.exe", "Brave"),
                proc_spec("opera.exe", "Opera"),
                proc_spec("firefox.exe", "Firefox"),
            ],
            actions: sqlite_actions,
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::ThumbnailCache,
            group: JunkCategoryGroup::Standard,
            title: "Küçük Resim Önbelleği".into(),
            description: "Windows Gezgini thumbcache ve iconcache veritabanları (Windows otomatik yeniden oluşturur).".into(),
            risk: JunkRisk::Safe,
            default_selected: false,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkFiles,
                command: JunkActionCommandKind::Delete,
                paths: vec![pstr(explorer_dir)],
                regex: Some(thumb_rx),
                max_depth: Some(1),
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::ExplorerMru,
            group: JunkCategoryGroup::Standard,
            title: "Windows Gezgini Geçmişi ve MRU".into(),
            description: "Çalıştır (RunMRU), adres çubuğu, arama geçmişi kayıt defteri girdileri ve Son Kullanılan kısayollar.".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: Vec::new(),
            actions: explorer_mru_actions,
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::RecycleBin,
            group: JunkCategoryGroup::Standard,
            title: "Geri Dönüşüm Kutusu".into(),
            description: "Silinmiş ve Geri Dönüşüm Kutusunda bekleyen öğeler. Kurtarmak isteyebileceğin dosyalar olabilir.".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::RecycleBin,
                command: JunkActionCommandKind::EmptyRecycleBin,
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::OldInstallers,
            group: JunkCategoryGroup::Standard,
            title: "Eski Kurulum Dosyaları (İndirilenler)".into(),
            description: "İndirilenler klasöründe 30 günden eski .exe / .msi kurulum paketleri.".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkFiles,
                command: JunkActionCommandKind::Delete,
                paths: vec![pstr(env.downloads.clone())],
                regex: Some(installer_rx),
                min_age_ms: Some(THIRTY_DAYS_MS),
                max_depth: Some(1),
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::EmptyFolders,
            group: JunkCategoryGroup::Standard,
            title: "Boş Klasörler".into(),
            description: "Masaüstü ve İndirilenler içindeki tamamen boş alt klasörler.".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::EmptyDirs,
                command: JunkActionCommandKind::Delete,
                paths: vec![pstr(env.downloads.clone()), pstr(env.desktop.clone())],
                ..Default::default()
            }],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::DevCaches,
            group: JunkCategoryGroup::Developer,
            title: "Geliştirici Paket Önbellekleri".into(),
            description: "npm, pnpm, Yarn, pip, NuGet, Gradle, Cargo ve Go paket önbellekleri (yeniden indirilebilir, opsiyonel).".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: Vec::new(),
            actions: vec![
                CleanerActionSpec {
                    label: Some("npm".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.local_app_data.join("npm-cache")),
                        pstr(env.app_data.join("npm-cache")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("pnpm".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.local_app_data.join("pnpm").join("store")),
                        pstr(env.local_app_data.join("pnpm-store")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Yarn".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(env.local_app_data.join("Yarn").join("Cache"))],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("pip".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(env.local_app_data.join("pip").join("Cache"))],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("NuGet".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.home.join(".nuget").join("packages")),
                        pstr(env.local_app_data.join("NuGet").join("v3-cache")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Gradle".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(env.home.join(".gradle").join("caches"))],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Cargo".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.home.join(".cargo").join("registry").join("cache")),
                        pstr(env.home.join(".cargo").join("registry").join("src")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Go Build".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![pstr(env.local_app_data.join("go-build"))],
                    max_depth: Some(16),
                    ..Default::default()
                },
            ],
            custom_rule_source: None,
        },
        CleanerRuleDefinition {
            id: JunkCategoryId::GamerCaches,
            group: JunkCategoryGroup::Gamer,
            title: "Oyuncu Shader & Redist Önbellekleri".into(),
            description: "NVIDIA DXCache/GLCache, AMD DxCache, Steam _CommonRedist ve oyun başlatıcı önbellekleri (opsiyonel).".into(),
            risk: JunkRisk::Review,
            default_selected: false,
            running_processes: vec![
                proc_spec("steam.exe", "Steam"),
                proc_spec("epicgameslauncher.exe", "Epic Games"),
            ],
            actions: vec![
                CleanerActionSpec {
                    label: Some("NVIDIA DX/GLCache".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.local_app_data.join("NVIDIA").join("DXCache")),
                        pstr(env.local_app_data.join("NVIDIA").join("GLCache")),
                        pstr(
                            env.local_low
                                .join("NVIDIA")
                                .join("PerDriverVersion")
                                .join("DXCache"),
                        ),
                        pstr(env.local_app_data.join("NVIDIA Corporation").join("NV_Cache")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("AMD DxCache".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(env.local_app_data.join("AMD").join("DxCache")),
                        pstr(env.local_app_data.join("AMD").join("GLCache")),
                        pstr(env.local_app_data.join("AMD").join("VkCache")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Steam _CommonRedist".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: steam_redist_dirs,
                    max_depth: Some(16),
                    allow_safe_steam_redist: true,
                    ..Default::default()
                },
                CleanerActionSpec {
                    label: Some("Epic / Steam WebCache".into()),
                    search: CleanerSearchMode::WalkFiles,
                    command: JunkActionCommandKind::Delete,
                    paths: vec![
                        pstr(
                            env.local_app_data
                                .join("EpicGamesLauncher")
                                .join("Saved")
                                .join("webcache"),
                        ),
                        pstr(
                            env.local_app_data
                                .join("EpicGamesLauncher")
                                .join("Saved")
                                .join("webcache_4430"),
                        ),
                        pstr(env.local_app_data.join("Steam").join("htmlcache").join("Cache")),
                    ],
                    max_depth: Some(16),
                    ..Default::default()
                },
            ],
            custom_rule_source: None,
        },
    ];

    for def in &mut definitions {
        if let Some(extra) = custom_rules.remove(&def.id) {
            def.actions.extend(extra);
        }
    }

    (definitions, custom_rules_loaded)
}
