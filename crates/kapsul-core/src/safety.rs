use std::fs;
use std::path::Path;
use std::sync::OnceLock;

use regex::Regex;

/// Windows `FILE_ATTRIBUTE_REPARSE_POINT` flag covering symlinks, NTFS junctions, and mount points.
#[cfg(windows)]
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;

const ALLOWED_WINDOWS_SUBDIRS: &[&str] = &[
    "temp",
    "logs\\cbs",
    "logs\\dism",
];

/// Calls Win32 `GetLongPathNameW` on a single path without following symlinks or junctions.
#[cfg(windows)]
fn get_long_path_name_win32(path: &str) -> Option<String> {
    use std::borrow::Cow;
    use std::ffi::{OsStr, OsString};
    use std::os::windows::ffi::{OsStrExt, OsStringExt};

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLongPathNameW(
            short_path: *const u16,
            long_path: *mut u16,
            buffer_len: u32,
        ) -> u32;
    }

    let query: Cow<'_, str> = if path.len() >= 248
        && !path.starts_with("\\\\?\\")
        && !path.starts_with("\\\\.\\")
    {
        let bytes = path.as_bytes();
        if bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && bytes[2] == b'\\'
        {
            Cow::Owned(format!("\\\\?\\{path}"))
        } else {
            Cow::Borrowed(path)
        }
    } else {
        Cow::Borrowed(path)
    };

    let wide: Vec<u16> = OsStr::new(query.as_ref())
        .encode_wide()
        .chain(Some(0))
        .collect();
    let needed = unsafe { GetLongPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0) };
    if needed == 0 {
        return None;
    }
    let mut buf = vec![0u16; needed as usize];
    let written = unsafe { GetLongPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) };
    if written == 0 || (written as usize) >= buf.len() {
        return None;
    }
    buf.truncate(written as usize);
    let expanded = OsString::from_wide(&buf).to_string_lossy().into_owned();
    let stripped = expanded
        .strip_prefix("\\\\?\\")
        .unwrap_or(&expanded)
        .to_string();
    Some(stripped)
}

/// Expands Windows 8.3 short path segments (e.g. `C:\PROGRA~1\NonExistent\foo.tmp` ->
/// `C:\Program Files\NonExistent\foo.tmp`) via Win32 `GetLongPathNameW` without following
/// symlinks or NTFS junctions.
///
/// When the full target does not exist yet on disk, walks up ancestors to the longest
/// existing prefix, expands that prefix, and re-appends the remaining tail segments.
#[cfg(windows)]
fn expand_windows_short_path_best_effort(normalized_path: &str) -> Option<String> {
    if !normalized_path.contains('~') {
        return None;
    }
    let bytes = normalized_path.as_bytes();
    // Only expand local drive paths (`X:\...`) so bogus UNC strings never block on SMB timeouts.
    if !(bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && bytes[2] == b'\\')
    {
        return None;
    }

    if let Some(full) = get_long_path_name_win32(normalized_path) {
        return Some(full);
    }

    let mut prefix = normalized_path;
    let mut tail: Vec<&str> = Vec::new();
    while let Some(idx) = prefix.rfind('\\') {
        if idx <= 2 {
            break;
        }
        tail.push(&prefix[idx + 1..]);
        prefix = &prefix[..idx];
        if !prefix.contains('~') {
            break;
        }
        if let Some(expanded_prefix) = get_long_path_name_win32(prefix) {
            let mut out = expanded_prefix.trim_end_matches('\\').to_string();
            for seg in tail.into_iter().rev() {
                out.push('\\');
                out.push_str(seg);
            }
            return Some(out);
        }
    }
    None
}

fn user_home_dir_normalized() -> String {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| "C:\\Users\\Default".to_string())
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn system_root_normalized() -> String {
    std::env::var("SystemRoot")
        .unwrap_or_else(|_| "C:\\Windows".to_string())
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn system_drive_normalized() -> String {
    std::env::var("SystemDrive")
        .unwrap_or_else(|_| "C:".to_string())
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn parent_windows_dir(normalized: &str) -> String {
    match normalized.rfind('\\') {
        Some(idx) if idx > 0 => normalized[..idx].to_string(),
        _ => String::new(),
    }
}

/// Normalizes a Windows path for security protection checks:
/// - strips extended-length / device prefixes (`\\?\`, `\\.\`, `\\?\UNC\`)
/// - resolves `.` and `..` lexical segments
/// - strips trailing dots and spaces from path segments (Windows canonicalization quirk)
pub fn normalize_for_protection_check(target_path: &str) -> String {
    let mut cleaned = target_path.trim().replace('/', "\\");
    let lower_prefix = cleaned.to_ascii_lowercase();
    if lower_prefix.starts_with("\\\\?\\unc\\") {
        cleaned = format!("\\\\{}", &cleaned[8..]);
    } else if cleaned.starts_with("\\\\?\\") || cleaned.starts_with("\\\\.\\") {
        cleaned = cleaned[4..].to_string();
    }

    let is_unc = cleaned.starts_with("\\\\");
    let mut prefix = String::new();
    let rest = if is_unc {
        prefix.push_str("\\\\");
        &cleaned[2..]
    } else if cleaned.len() >= 2
        && cleaned.as_bytes()[0].is_ascii_alphabetic()
        && cleaned.as_bytes()[1] == b':'
    {
        prefix.push_str(&cleaned[..2].to_ascii_lowercase());
        &cleaned[2..]
    } else {
        cleaned.as_str()
    };

    let mut stack: Vec<String> = Vec::new();
    for raw_seg in rest.split('\\') {
        if raw_seg.is_empty() || raw_seg == "." {
            continue;
        }
        if raw_seg == ".." {
            stack.pop();
            continue;
        }
        let stripped = raw_seg.trim_end_matches(['.', ' ']).to_lowercase();
        if !stripped.is_empty() {
            stack.push(stripped);
        }
    }

    if prefix.is_empty() {
        stack.join("\\")
    } else if stack.is_empty() {
        prefix
    } else if is_unc {
        format!("{}{}", prefix, stack.join("\\"))
    } else {
        format!("{}\\{}", prefix, stack.join("\\"))
    }
}

struct ProtectedPathsCache {
    home_dir: String,
    users_dir: String,
    win_roots: Vec<String>,
    allowed_win_roots: Vec<String>,
    allowed_win_prefixes: Vec<String>,
    protected_prefixes: Vec<String>,
}

fn protected_paths_cache() -> &'static ProtectedPathsCache {
    static CACHE: OnceLock<ProtectedPathsCache> = OnceLock::new();
    CACHE.get_or_init(|| {
        let raw_sys_root = system_root_normalized();
        let sys_root = {
            #[cfg(windows)]
            {
                expand_windows_short_path_best_effort(&raw_sys_root)
                    .map(|p| normalize_for_protection_check(&p))
                    .unwrap_or(raw_sys_root)
            }
            #[cfg(not(windows))]
            {
                raw_sys_root
            }
        };
        let sys_drive = system_drive_normalized();
        let raw_home_dir = user_home_dir_normalized();
        let home_dir = {
            #[cfg(windows)]
            {
                expand_windows_short_path_best_effort(&raw_home_dir)
                    .map(|p| normalize_for_protection_check(&p))
                    .unwrap_or(raw_home_dir)
            }
            #[cfg(not(windows))]
            {
                raw_home_dir
            }
        };
        let users_dir = parent_windows_dir(&home_dir);

        let win_roots = if sys_root == "c:\\windows" {
            vec![sys_root.clone()]
        } else {
            vec![sys_root.clone(), "c:\\windows".to_string()]
        };

        let mut allowed_win_roots = Vec::with_capacity(win_roots.len() * ALLOWED_WINDOWS_SUBDIRS.len());
        let mut allowed_win_prefixes = Vec::with_capacity(win_roots.len() * ALLOWED_WINDOWS_SUBDIRS.len());
        for wr in &win_roots {
            for sub in ALLOWED_WINDOWS_SUBDIRS {
                allowed_win_roots.push(format!("{wr}\\{sub}"));
                allowed_win_prefixes.push(format!("{wr}\\{sub}\\"));
            }
        }

        let protected_prefixes = vec![
            format!("{sys_root}\\system32"),
            format!("{sys_root}\\syswow64"),
            format!("{sys_root}\\winsxs"),
            format!("{sys_drive}\\program files"),
            format!("{sys_drive}\\program files (x86)"),
            format!("{sys_drive}\\boot"),
            format!("{sys_drive}\\recovery"),
            "c:\\windows\\system32".to_string(),
            "c:\\windows\\syswow64".to_string(),
            "c:\\windows\\winsxs".to_string(),
            "c:\\program files".to_string(),
            "c:\\program files (x86)".to_string(),
            "c:\\boot".to_string(),
            "c:\\recovery".to_string(),
        ];

        ProtectedPathsCache {
            home_dir,
            users_dir,
            win_roots,
            allowed_win_roots,
            allowed_win_prefixes,
            protected_prefixes,
        }
    })
}

fn is_under_root(normalized: &str, root: &str) -> bool {
    if root.is_empty() {
        return false;
    }
    normalized == root
        || (normalized.len() > root.len()
            && normalized.starts_with(root)
            && normalized.as_bytes()[root.len()] == b'\\')
}

fn is_protected_path_normalized(normalized: &str) -> bool {
    if normalized.is_empty() {
        return true;
    }
    let bytes = normalized.as_bytes();
    if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return true;
    }

    let cache = protected_paths_cache();

    if normalized == cache.home_dir
        || (!cache.users_dir.is_empty() && normalized == cache.users_dir)
    {
        return true;
    }

    // Default-deny everything under SystemRoot / C:\Windows except strictly inside safe temp/log subdirs.
    for win_root in &cache.win_roots {
        if is_under_root(normalized, win_root) {
            return !cache
                .allowed_win_prefixes
                .iter()
                .any(|prefix| normalized.starts_with(prefix.as_str()));
        }
    }

    if normalized.contains("\\.git\\") || normalized.ends_with("\\.git") {
        return true;
    }

    cache
        .protected_prefixes
        .iter()
        .any(|prefix| is_under_root(normalized, prefix))
}

/// Returns `true` when `target_path` must NEVER be mutated, deleted, or moved by Kapsul.
pub fn is_protected_path(target_path: &str) -> bool {
    let trimmed = target_path.trim();
    if trimmed.is_empty() || target_path.contains('\0') {
        return true;
    }
    let slashed = trimmed.replace('/', "\\");
    let lower_slashed = slashed.to_ascii_lowercase();
    if (lower_slashed.starts_with("\\\\?\\") || lower_slashed.starts_with("\\\\.\\"))
        && !lower_slashed.starts_with("\\\\?\\unc\\")
        && !(slashed.len() >= 6
            && slashed.as_bytes()[4].is_ascii_alphabetic()
            && slashed.as_bytes()[5] == b':')
    {
        return true;
    }
    let normalized = normalize_for_protection_check(target_path);
    if is_protected_path_normalized(&normalized) {
        return true;
    }

    #[cfg(windows)]
    if normalized.contains('~') {
        if let Some(expanded) = expand_windows_short_path_best_effort(&normalized) {
            let expanded_norm = normalize_for_protection_check(&expanded);
            if is_protected_path_normalized(&expanded_norm) {
                return true;
            }
        }
    }

    false
}

/// Returns `true` ONLY for exact matches of safe Windows cleanup root directories
/// (`{SystemRoot}\Temp`, `Logs\CBS`, `Logs\DISM`) so scanners may traverse INSIDE them
/// while `is_protected_path` continues to forbid deleting or mutating those root directories themselves.
pub fn is_allowed_windows_walk_root(target_path: &str) -> bool {
    let trimmed = target_path.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.starts_with("\\\\?\\")
        || trimmed.starts_with("\\\\.\\")
    {
        return false;
    }
    let normalized = normalize_for_protection_check(trimmed);
    if normalized.is_empty() {
        return false;
    }
    let cache = protected_paths_cache();
    let raw_allowed = cache
        .allowed_win_roots
        .iter()
        .any(|root| root == &normalized);

    #[cfg(windows)]
    if normalized.contains('~') {
        let Some(expanded) = expand_windows_short_path_best_effort(&normalized) else {
            return false;
        };
        let expanded_norm = normalize_for_protection_check(&expanded);
        return cache
            .allowed_win_roots
            .iter()
            .any(|root| root == &expanded_norm);
    }

    raw_allowed
}

/// Returns `true` if already-fetched `fs::Metadata` represents a symlink or Windows reparse point.
pub fn is_metadata_symlink_or_reparse_point(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return true;
        }
    }
    false
}

/// Returns `true` if `path` is a symbolic link or Windows reparse point (NTFS junction/mount point).
pub fn is_symlink_or_reparse_point(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    is_metadata_symlink_or_reparse_point(&meta)
}

/// Checks if a single filename component is a Windows reserved device name (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`).
pub fn is_reserved_windows_name(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "con"
            | "prn"
            | "aux"
            | "nul"
            | "com1"
            | "com2"
            | "com3"
            | "com4"
            | "com5"
            | "com6"
            | "com7"
            | "com8"
            | "com9"
            | "lpt1"
            | "lpt2"
            | "lpt3"
            | "lpt4"
            | "lpt5"
            | "lpt6"
            | "lpt7"
            | "lpt8"
            | "lpt9"
    )
}

/// Validates a user-supplied regex body to reject syntax errors, backreferences, excessive nesting,
/// and nested/stacked quantifiers. Rust's `regex` engine is additionally guaranteed linear-time O(n).
pub fn is_safe_regex_pattern(pattern: &str, max_length: usize) -> bool {
    let trimmed = pattern.trim();
    if trimmed.is_empty() || trimmed.len() > max_length || trimmed.contains('\0') {
        return false;
    }

    // Reject backreferences (\1 .. \9) which are also unsupported in Rust's linear-time regex crate.
    let bytes = trimmed.as_bytes();
    for i in 0..bytes.len().saturating_sub(1) {
        if bytes[i] == b'\\' && (b'1'..=b'9').contains(&bytes[i + 1]) {
            return false;
        }
    }

    // Reject directly stacked quantifiers outside char classes (e.g. a++, a*+, {1,2}+).
    let mut group_depth: usize = 0;
    let mut group_has_quantifier: Vec<bool> = Vec::new();
    let mut in_char_class = false;
    let mut prev_was_quantifier = false;
    let mut i = 0;

    while i < bytes.len() {
        let ch = bytes[i];
        if ch == b'\\' {
            i += 2;
            prev_was_quantifier = false;
            continue;
        }
        if ch == b'[' && !in_char_class {
            in_char_class = true;
            prev_was_quantifier = false;
            i += 1;
            continue;
        }
        if ch == b']' && in_char_class {
            in_char_class = false;
            prev_was_quantifier = false;
            i += 1;
            continue;
        }
        if in_char_class {
            i += 1;
            continue;
        }

        if prev_was_quantifier && matches!(ch, b'*' | b'+') {
            return false;
        }

        match ch {
            b'(' => {
                group_depth += 1;
                if group_depth > 6 {
                    return false;
                }
                group_has_quantifier.push(false);
                prev_was_quantifier = false;
            }
            b')' => {
                if group_depth == 0 {
                    return false;
                }
                let had_inner = group_has_quantifier.pop().unwrap_or(false);
                group_depth -= 1;
                let next = bytes.get(i + 1).copied();
                let group_is_quantified = matches!(next, Some(b'+' | b'*' | b'{'));
                if had_inner && group_is_quantified {
                    return false;
                }
                if group_depth > 0 && (had_inner || group_is_quantified) {
                    if let Some(last) = group_has_quantifier.last_mut() {
                        *last = true;
                    }
                }
                prev_was_quantifier = false;
            }
            b'+' | b'*' => {
                if let Some(last) = group_has_quantifier.last_mut() {
                    *last = true;
                }
                prev_was_quantifier = true;
            }
            b'?' => {
                prev_was_quantifier = true;
            }
            b'{' => {
                if let Some(last) = group_has_quantifier.last_mut() {
                    *last = true;
                }
                // Detect {n,m} quantifier end to catch `{n,m}+` stacked quantifiers.
                let mut j = i + 1;
                let mut has_digit = false;
                while j < bytes.len() && (bytes[j].is_ascii_digit() || bytes[j] == b',') {
                    if bytes[j].is_ascii_digit() {
                        has_digit = true;
                    }
                    j += 1;
                }
                if has_digit && bytes.get(j) == Some(&b'}') {
                    i = j;
                    prev_was_quantifier = true;
                } else {
                    prev_was_quantifier = false;
                }
            }
            _ => {
                prev_was_quantifier = false;
            }
        }
        i += 1;
    }

    Regex::new(&format!("(?i){trimmed}")).is_ok()
}

/// Explicit allowlist of safe HKCU Windows Explorer MRU/history registry keys.
/// Default-deny: any registry key outside this allowlist is strictly blocked.
const ALLOWED_HKCU_REGISTRY_PREFIXES: &[&str] = &[
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\runmru",
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\typedpaths",
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\wordwheelquery",
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\recentdocs",
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\comdlg32\\opensavepidlmru",
    "hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\comdlg32\\lastvisitedpidlmru",
    "hkcu\\software\\microsoft\\windows\\currentversion\\search\\recentapps",
];

/// Returns `true` when `target_path` points to a Steam `_CommonRedist` directory or file inside it.
pub fn is_safe_steam_redist_path(target_path: &str) -> bool {
    if target_path.trim().is_empty() || target_path.contains('\0') {
        return false;
    }
    let normalized = normalize_for_protection_check(target_path);
    static STEAM_REDIST_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let rx = STEAM_REDIST_RE.get_or_init(|| {
        Regex::new(r"(?i)\\steamapps\\common\\[^\\]+\\_commonredist(?:\\|$)")
            .expect("valid steam redist regex")
    });
    rx.is_match(&normalized)
}

/// Returns `true` if `reg_path` is NOT in the explicit safe HKCU Explorer MRU allowlist.
pub fn is_protected_registry_path(reg_path: &str) -> bool {
    let trimmed = reg_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return true;
    }
    let mut normalized = trimmed.replace('/', "\\");
    let lower_head = normalized.to_ascii_lowercase();
    if lower_head.starts_with("hkey_current_user\\") {
        normalized = format!("hkcu\\{}", &normalized[18..]);
    }
    while normalized.contains("\\\\") {
        normalized = normalized.replace("\\\\", "\\");
    }
    let normalized = normalized.trim_end_matches('\\').to_lowercase();

    if !normalized.starts_with("hkcu\\") || normalized.contains("..") {
        return true;
    }

    for allowed in ALLOWED_HKCU_REGISTRY_PREFIXES {
        if normalized == *allowed || normalized.starts_with(&format!("{allowed}\\")) {
            return false;
        }
    }
    true
}

/// Pre-compiled whitelist matcher avoiding per-file regex compilation in hot loops.
#[derive(Debug, Default)]
pub struct CompiledWhitelist {
    wildcards: Vec<Regex>,
    prefixes: Vec<String>,
}

impl CompiledWhitelist {
    pub fn new(whitelist_patterns: &[String]) -> Self {
        let mut wildcards = Vec::new();
        let mut prefixes = Vec::new();
        for raw in whitelist_patterns {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.len() > 260 || trimmed.contains('\0') {
                continue;
            }
            if trimmed.contains('*') || trimmed.contains('?') {
                let mut collapsed = String::with_capacity(trimmed.len());
                let mut prev_star = false;
                for ch in trimmed.chars() {
                    if ch == '*' {
                        if !prev_star {
                            collapsed.push('*');
                            prev_star = true;
                        }
                    } else {
                        prev_star = false;
                        collapsed.push(if ch == '/' { '\\' } else { ch });
                    }
                }
                let lower = collapsed.to_lowercase();
                let mut rx_body = String::with_capacity(lower.len() * 2 + 6);
                rx_body.push_str("(?i)^");
                for ch in lower.chars() {
                    match ch {
                        '*' => rx_body.push_str(".*"),
                        '?' => rx_body.push('.'),
                        _ => rx_body.push_str(&regex::escape(&ch.to_string())),
                    }
                }
                rx_body.push('$');
                if let Ok(rx) = Regex::new(&rx_body) {
                    wildcards.push(rx);
                }
            } else {
                let norm_pattern = normalize_for_protection_check(trimmed);
                if !norm_pattern.is_empty() {
                    prefixes.push(norm_pattern);
                }
            }
        }
        Self { wildcards, prefixes }
    }

    pub fn is_empty(&self) -> bool {
        self.wildcards.is_empty() && self.prefixes.is_empty()
    }

    pub fn matches(&self, target_path: &str) -> bool {
        if self.is_empty() || target_path.trim().is_empty() || target_path.contains('\0') {
            return false;
        }
        let normalized = normalize_for_protection_check(target_path);
        if normalized.is_empty() {
            return false;
        }
        for rx in &self.wildcards {
            if rx.is_match(&normalized) {
                return true;
            }
        }
        for norm_pattern in &self.prefixes {
            if is_under_root(&normalized, norm_pattern) {
                return true;
            }
        }
        false
    }
}

/// Whitelist matcher: supports exact paths, directory prefixes, and `*` / `?` wildcards.
/// Uses Rust's linear-time `regex` engine so adversarial wildcard patterns cannot ReDoS.
pub fn matches_whitelist(target_path: &str, whitelist_patterns: &[String]) -> bool {
    if whitelist_patterns.is_empty() || target_path.trim().is_empty() || target_path.contains('\0') {
        return false;
    }
    CompiledWhitelist::new(whitelist_patterns).matches(target_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_protected_windows_and_extended_paths() {
        let home = std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\Users\\Default".into());
        let users_root = parent_windows_dir(&home.replace('/', "\\"));

        assert!(is_protected_path(""));
        assert!(is_protected_path("   "));
        assert!(is_protected_path("C:\\Temp\\bad\0file.txt"));
        assert!(is_protected_path("C:\\"));
        assert!(is_protected_path(&home));
        assert!(is_protected_path(&users_root));
        assert!(is_protected_path("C:\\Windows"));
        assert!(is_protected_path("C:\\Windows\\win.ini"));
        assert!(is_protected_path("C:\\Windows\\regedit.exe"));
        assert!(is_protected_path("C:\\Windows\\Temp"));
        assert!(!is_protected_path("C:\\Windows\\Temp\\old-cache.tmp"));
        assert!(!is_protected_path("C:\\Windows\\Logs\\CBS\\CBS.log"));
        assert!(is_protected_path("C:\\Windows\\System32\\cmd.exe"));
        assert!(is_protected_path("\\\\?\\C:\\Windows\\System32\\cmd.exe"));
        assert!(is_protected_path(
            "\\\\.\\C:\\Windows\\System32\\drivers\\etc\\hosts"
        ));
        assert!(is_protected_path(
            "\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\Windows\\System32\\cmd.exe"
        ));
        assert!(is_protected_path(
            "\\\\?\\GlobalRoot\\Device\\HarddiskVolume1\\Windows\\win.ini"
        ));
        assert!(is_protected_path("\\\\.\\PhysicalDrive0"));
        assert!(is_protected_path("C:\\Windows\\System32. \\"));
        assert!(is_protected_path("C:\\Windows\\System32\\..\\win.ini"));
        assert!(is_protected_path("C:\\Program Files\\SomeApp\\app.exe"));
        assert!(is_protected_path("D:\\Repo\\.git\\config"));

        // Exact allowed Windows walk roots: protected from deletion, allowed for traversal
        assert!(is_protected_path("C:\\Windows\\Temp"));
        assert!(is_allowed_windows_walk_root("C:\\Windows\\Temp"));
        assert!(is_allowed_windows_walk_root("C:\\Windows\\Logs\\CBS"));
        assert!(is_allowed_windows_walk_root("C:\\Windows\\Logs\\DISM"));
        assert!(!is_allowed_windows_walk_root("C:\\"));
        assert!(!is_allowed_windows_walk_root("C:\\Windows"));
        assert!(!is_allowed_windows_walk_root("C:\\Windows\\System32"));
        assert!(!is_allowed_windows_walk_root(&home));
        assert!(!is_allowed_windows_walk_root(&users_root));
        assert!(!is_allowed_windows_walk_root("\\\\?\\C:\\Windows\\Temp"));
        assert!(!is_allowed_windows_walk_root("C:\\Windows\\Temp\\child.tmp"));

        // Narrowed ALLOWED_WINDOWS_SUBDIRS: unused Windows subdirs MUST now be blocked
        for removed in [
            "C:\\Windows\\SoftwareDistribution\\Download",
            "C:\\Windows\\SoftwareDistribution\\Download\\wu_pkg.cab",
            "C:\\Windows\\Minidump",
            "C:\\Windows\\Minidump\\010126-12345-01.dmp",
            "C:\\Windows\\Prefetch",
            "C:\\Windows\\Prefetch\\CMD.EXE-1234ABCD.pf",
        ] {
            assert!(
                is_protected_path(removed),
                "narrowed Windows path must be protected: {removed}"
            );
            assert!(
                !is_allowed_windows_walk_root(removed),
                "narrowed Windows path must not be an allowed walk root: {removed}"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn blocks_windows_8dot3_short_paths_including_nonexistent_children() {
        use std::ffi::{OsStr, OsString};
        use std::os::windows::ffi::{OsStrExt, OsStringExt};

        #[link(name = "kernel32")]
        extern "system" {
            fn GetShortPathNameW(
                long_path: *const u16,
                short_path: *mut u16,
                buffer_len: u32,
            ) -> u32;
        }

        fn get_short_path(path: &str) -> Option<String> {
            let wide: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
            let needed = unsafe { GetShortPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0) };
            if needed == 0 {
                return None;
            }
            let mut buf = vec![0u16; needed as usize];
            let written =
                unsafe { GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) };
            if written == 0 || (written as usize) >= buf.len() {
                return None;
            }
            buf.truncate(written as usize);
            Some(OsString::from_wide(&buf).to_string_lossy().into_owned())
        }

        // Known standard Windows 8.3 short paths (existing and nonexistent descendants)
        assert!(is_protected_path("C:\\PROGRA~1"));
        assert!(is_protected_path("C:\\PROGRA~1\\SomeApp\\app.exe"));
        assert!(is_protected_path("C:\\PROGRA~1\\NonExistent\\foo.tmp"));
        assert!(is_protected_path("\\\\?\\C:\\PROGRA~1\\NonExistent\\foo.tmp"));
        assert!(is_protected_path("C:\\PROGRA~1. \\NonExistent\\foo.tmp"));
        if Path::new("C:\\Program Files (x86)").is_dir() {
            assert!(is_protected_path("C:\\PROGRA~2"));
            assert!(is_protected_path("C:\\PROGRA~2\\foo.dll"));
            assert!(is_protected_path("C:\\PROGRA~2\\NonExistent\\bar.dll"));
        }
        assert!(!is_allowed_windows_walk_root("C:\\PROGRA~1\\Temp"));
        assert!(!is_allowed_windows_walk_root(
            "C:\\Windows\\SOFTWA~1\\Download"
        ));

        // Dynamic short-path resolution via GetShortPathNameW for real system directories
        for target in ["C:\\Program Files", "C:\\Program Files (x86)"] {
            if Path::new(target).is_dir() {
                if let Some(short) = get_short_path(target) {
                    assert!(
                        is_protected_path(&short),
                        "dynamic short path for {target} ({short}) must be protected"
                    );
                    let child = format!("{short}\\NonExistentApp\\sub\\payload.tmp");
                    assert!(
                        is_protected_path(&child),
                        "nonexistent child under short path {child} must be protected"
                    );
                }
            }
        }

        if let Ok(home) = std::env::var("USERPROFILE") {
            if let Some(short_home) = get_short_path(&home) {
                assert!(
                    is_protected_path(&short_home),
                    "USERPROFILE short path ({short_home}) must be protected"
                );
            }
        }

        // Dynamic .git short path if volume creates 8.3 names in temp
        if let Ok(tmp) = tempfile::tempdir() {
            let git_dir = tmp.path().join(".git");
            if fs::create_dir(&git_dir).is_ok() {
                if let Some(short_git) = get_short_path(&git_dir.to_string_lossy()) {
                    assert!(
                        is_protected_path(&short_git),
                        "short path for .git ({short_git}) must be protected"
                    );
                    assert!(is_protected_path(&format!("{short_git}\\config")));
                }
            }
        }

        // Normal temp filename containing '~' must NOT be falsely blocked
        assert!(!is_protected_path("C:\\Windows\\Temp\\~WRL0001.tmp"));
    }

    #[test]
    fn validates_regex_safety_deterministically() {
        assert!(is_safe_regex_pattern(r"\.log$", 160));
        assert!(is_safe_regex_pattern(r"^(invoice|receipt)_\d{4}\.pdf$", 160));
        assert!(!is_safe_regex_pattern("(a+)+$", 160));
        assert!(!is_safe_regex_pattern("([a-zA-Z]+)*$", 160));
        assert!(!is_safe_regex_pattern("(.+)+b", 160));
        assert!(!is_safe_regex_pattern("a++", 160));
        assert!(!is_safe_regex_pattern(r"(a)\1+", 160));
        assert!(!is_safe_regex_pattern("[unclosed", 160));
        assert!(!is_safe_regex_pattern(&"a".repeat(200), 160));
    }
}
