use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, SecondsFormat, Utc};
use rand::RngCore;
use rand::rngs::OsRng;
use regex::Regex;
use rusqlite::Connection;
use serde_json::Value;

use crate::cleaner::types::{
    CleanerActionSpec, CleanerCommandItem, CleanerHost, CleanerSearchMode,
};
use crate::safety::{
    is_protected_path, is_protected_registry_path, is_safe_steam_redist_path,
    is_symlink_or_reparse_point,
};
use crate::types::{JunkActionCommandKind, JunkCategoryId};

const SQLITE_HEADER_MAGIC: &[u8; 16] = b"SQLite format 3\0";
pub const MIN_VACUUM_RECLAIM_BYTES: u64 = 4096;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SqliteFreeSpaceInfo {
    pub is_valid_sqlite: bool,
    pub page_size: u64,
    pub freelist_pages: u64,
    pub reclaimable_bytes: u64,
    pub file_size: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ActionExecOutcome {
    pub ok: bool,
    pub freed_bytes: u64,
    pub skipped: bool,
    pub skipped_reason: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct JsonPruneInspect {
    pub has_matches: bool,
    pub matched_keys: Vec<String>,
    pub estimated_freed_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct IniPruneContent {
    pub changed: bool,
    pub content: String,
    pub removed_lines: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct IniPruneInspect {
    pub has_matches: bool,
    pub estimated_freed_bytes: u64,
    pub modified_at: String,
}

fn system_time_to_iso(st: SystemTime) -> String {
    let dt: DateTime<Utc> = st.into();
    dt.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn system_time_to_ms(st: SystemTime) -> u64 {
    st.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn now_ms() -> u64 {
    system_time_to_ms(SystemTime::now())
}

fn make_command_id(
    category_id: JunkCategoryId,
    command: JunkActionCommandKind,
    target_path: &str,
) -> String {
    format!(
        "{}:{}:{}",
        category_id.as_str(),
        command.as_str(),
        target_path.to_lowercase()
    )
}

fn random_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

fn passes_regex_filters(name: &str, full_path: &str, spec: &CleanerActionSpec) -> bool {
    if let Some(rx) = &spec.regex {
        if !rx.is_match(name) {
            return false;
        }
    }
    if let Some(rx) = &spec.nregex {
        if rx.is_match(name) {
            return false;
        }
    }
    if let Some(rx) = &spec.wholeregex {
        if !rx.is_match(full_path) {
            return false;
        }
    }
    if let Some(rx) = &spec.nwholeregex {
        if rx.is_match(full_path) {
            return false;
        }
    }
    true
}

pub fn glob_to_regex(glob: &str) -> Option<Regex> {
    let trimmed = glob.trim();
    if trimmed.is_empty() || trimmed.len() > 200 || trimmed.contains('\0') {
        return None;
    }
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
            collapsed.push(ch);
        }
    }
    let mut body = String::with_capacity(collapsed.len() * 2 + 6);
    body.push_str("(?i)^");
    for ch in collapsed.chars() {
        match ch {
            '*' => body.push_str(".*"),
            '?' => body.push('.'),
            _ => body.push_str(&regex::escape(&ch.to_string())),
        }
    }
    body.push('$');
    Regex::new(&body).ok()
}

/// Pure binary header reader for SQLite 3 databases (zero locks, zero SQLite opens).
/// Offset 16..17 (u16 BE) = page size (value 1 means 65536).
/// Offset 36..39 (u32 BE) = freelist page count.
pub fn inspect_sqlite_free_space(db_path: &Path) -> SqliteFreeSpaceInfo {
    if is_symlink_or_reparse_point(db_path) {
        return SqliteFreeSpaceInfo::default();
    }
    let Ok(meta) = fs::symlink_metadata(db_path) else {
        return SqliteFreeSpaceInfo::default();
    };
    if !meta.is_file() || meta.len() < 100 {
        return SqliteFreeSpaceInfo {
            file_size: meta.len(),
            ..Default::default()
        };
    }

    let Ok(mut file) = File::open(db_path) else {
        return SqliteFreeSpaceInfo::default();
    };
    let mut header = [0u8; 100];
    if file.read_exact(&mut header).is_err() {
        return SqliteFreeSpaceInfo {
            file_size: meta.len(),
            ..Default::default()
        };
    }
    if &header[0..16] != SQLITE_HEADER_MAGIC {
        return SqliteFreeSpaceInfo {
            file_size: meta.len(),
            ..Default::default()
        };
    }
    let raw_page_size = u16::from_be_bytes([header[16], header[17]]);
    let page_size = if raw_page_size == 1 {
        65536u64
    } else {
        u64::from(raw_page_size)
    };
    let freelist_pages = u64::from(u32::from_be_bytes([
        header[36], header[37], header[38], header[39],
    ]));
    let reclaimable_bytes = freelist_pages.saturating_mul(page_size);

    SqliteFreeSpaceInfo {
        is_valid_sqlite: page_size >= 512,
        page_size,
        freelist_pages,
        reclaimable_bytes,
        file_size: meta.len(),
    }
}

/// Executes lossless SQLite `VACUUM` via bundled `rusqlite`.
pub fn execute_sqlite_vacuum(db_path: &Path) -> ActionExecOutcome {
    let path_str = db_path.to_string_lossy();
    if is_protected_path(&path_str) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Protected path blocked.".into()),
            ..Default::default()
        };
    }
    if is_symlink_or_reparse_point(db_path) {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            skipped_reason: Some("symlink".into()),
            ..Default::default()
        };
    }
    let Ok(meta) = fs::symlink_metadata(db_path) else {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            skipped_reason: Some("ENOENT".into()),
            ..Default::default()
        };
    };
    if !meta.is_file() {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            skipped_reason: Some("not-file".into()),
            ..Default::default()
        };
    }
    let before_size = meta.len();

    let conn = match Connection::open(db_path) {
        Ok(c) => c,
        Err(err) => {
            let msg = err.to_string();
            if msg.to_ascii_lowercase().contains("locked")
                || msg.to_ascii_lowercase().contains("busy")
            {
                return ActionExecOutcome {
                    ok: false,
                    skipped: true,
                    skipped_reason: Some("locked".into()),
                    ..Default::default()
                };
            }
            return ActionExecOutcome {
                ok: false,
                error: Some(msg),
                ..Default::default()
            };
        }
    };

    let res = conn
        .execute_batch("PRAGMA busy_timeout = 1000; VACUUM;")
        .map_err(|e| e.to_string());
    let _ = conn.close();

    match res {
        Ok(()) => {
            let after_size = fs::metadata(db_path).map(|m| m.len()).unwrap_or(before_size);
            ActionExecOutcome {
                ok: true,
                freed_bytes: before_size.saturating_sub(after_size),
                ..Default::default()
            }
        }
        Err(msg) => {
            let lower = msg.to_ascii_lowercase();
            if lower.contains("locked") || lower.contains("busy") {
                ActionExecOutcome {
                    ok: false,
                    skipped: true,
                    skipped_reason: Some("locked".into()),
                    ..Default::default()
                }
            } else {
                ActionExecOutcome {
                    ok: false,
                    error: Some(msg),
                    ..Default::default()
                }
            }
        }
    }
}

fn is_forbidden_json_segment(seg: &str) -> bool {
    matches!(seg, "__proto__" | "constructor" | "prototype")
}

fn delete_dot_key(root: &mut serde_json::Map<String, Value>, dot_key: &str) -> bool {
    let parts: Vec<&str> = dot_key.split('.').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() || parts.iter().any(|p| is_forbidden_json_segment(p)) {
        return false;
    }

    let mut curr = root;
    for part in &parts[..parts.len() - 1] {
        match curr.get_mut(*part) {
            Some(Value::Object(map)) => curr = map,
            _ => return false,
        }
    }
    curr.remove(parts[parts.len() - 1]).is_some()
}

pub fn inspect_json_prune(file_path: &Path, json_keys: &[String]) -> JsonPruneInspect {
    if is_symlink_or_reparse_point(file_path) {
        return JsonPruneInspect::default();
    }
    let Ok(meta) = fs::symlink_metadata(file_path) else {
        return JsonPruneInspect::default();
    };
    if !meta.is_file() || meta.len() > 16 * 1024 * 1024 {
        return JsonPruneInspect::default();
    }
    let Ok(raw) = fs::read_to_string(file_path) else {
        return JsonPruneInspect::default();
    };
    let Ok(Value::Object(mut map)) = serde_json::from_str::<Value>(&raw) else {
        return JsonPruneInspect::default();
    };

    let mut matched = Vec::new();
    for key in json_keys {
        if delete_dot_key(&mut map, key) {
            matched.push(key.clone());
        }
    }
    if matched.is_empty() {
        return JsonPruneInspect::default();
    }
    let next_text = serde_json::to_string_pretty(&Value::Object(map)).unwrap_or_default();
    let delta = (raw.len() as u64).saturating_sub(next_text.len() as u64);
    let modified_at = meta
        .modified()
        .map(system_time_to_iso)
        .unwrap_or_default();

    JsonPruneInspect {
        has_matches: true,
        matched_keys: matched,
        estimated_freed_bytes: delta,
        modified_at,
    }
}

pub fn execute_json_prune(file_path: &Path, json_keys: &[String]) -> ActionExecOutcome {
    let path_str = file_path.to_string_lossy();
    if is_protected_path(&path_str) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Protected path blocked.".into()),
            ..Default::default()
        };
    }
    if is_symlink_or_reparse_point(file_path) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Symbolic links are skipped for safety.".into()),
            ..Default::default()
        };
    }
    let Ok(meta) = fs::symlink_metadata(file_path) else {
        return ActionExecOutcome {
            ok: false,
            error: Some("File not found.".into()),
            ..Default::default()
        };
    };
    if !meta.is_file() {
        return ActionExecOutcome {
            ok: false,
            error: Some("Symbolic links are skipped for safety.".into()),
            ..Default::default()
        };
    }

    let raw = match fs::read_to_string(file_path) {
        Ok(s) => s,
        Err(e) => {
            return ActionExecOutcome {
                ok: false,
                error: Some(e.to_string()),
                ..Default::default()
            };
        }
    };
    let mut map = match serde_json::from_str::<Value>(&raw) {
        Ok(Value::Object(m)) => m,
        _ => {
            return ActionExecOutcome {
                ok: false,
                error: Some("Invalid JSON object".into()),
                ..Default::default()
            };
        }
    };

    let mut changed = false;
    for key in json_keys {
        if delete_dot_key(&mut map, key) {
            changed = true;
        }
    }
    if !changed {
        return ActionExecOutcome {
            ok: true,
            freed_bytes: 0,
            ..Default::default()
        };
    }

    let next_text = match serde_json::to_string_pretty(&Value::Object(map)) {
        Ok(t) => t,
        Err(e) => {
            return ActionExecOutcome {
                ok: false,
                error: Some(e.to_string()),
                ..Default::default()
            };
        }
    };

    let tmp_path = PathBuf::from(format!("{}.kapsul-{}.tmp", file_path.display(), random_hex(4)));
    let write_res = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp_path)?;
        f.write_all(next_text.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, file_path)?;
        Ok(())
    })();

    match write_res {
        Ok(()) => ActionExecOutcome {
            ok: true,
            freed_bytes: (raw.len() as u64).saturating_sub(next_text.len() as u64),
            ..Default::default()
        },
        Err(err) => {
            let _ = fs::remove_file(&tmp_path);
            ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            }
        }
    }
}

/// Selective INI pruning: removes a section or single key while keeping other settings intact.
pub fn prune_ini_content(raw: &str, section_name: &str, key_name: Option<&str>) -> IniPruneContent {
    let eol = if raw.contains("\r\n") { "\r\n" } else { "\n" };
    let target_section = section_name.trim().to_lowercase();
    let target_key = key_name.map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty());

    let mut in_target_section = false;
    let mut removed_lines = 0usize;
    let mut output: Vec<&str> = Vec::new();

    for line in raw.split('\n') {
        let clean_line = line.strip_suffix('\r').unwrap_or(line);
        let trimmed = clean_line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') && trimmed.len() >= 3 {
            let current = trimmed[1..trimmed.len() - 1].trim().to_lowercase();
            in_target_section = current == target_section;
            if in_target_section && target_key.is_none() {
                removed_lines += 1;
                continue;
            }
            output.push(clean_line);
            continue;
        }

        if in_target_section {
            if let Some(ref tk) = target_key {
                if !trimmed.is_empty() && !trimmed.starts_with(';') && !trimmed.starts_with('#') {
                    if let Some(eq_idx) = trimmed.find('=') {
                        if eq_idx > 0 && trimmed[..eq_idx].trim().to_lowercase() == *tk {
                            removed_lines += 1;
                            continue;
                        }
                    }
                }
            } else {
                removed_lines += 1;
                continue;
            }
        }

        output.push(clean_line);
    }

    IniPruneContent {
        changed: removed_lines > 0,
        content: output.join(eol),
        removed_lines,
    }
}

pub fn inspect_ini_prune(
    file_path: &Path,
    section_name: &str,
    key_name: Option<&str>,
) -> IniPruneInspect {
    if is_symlink_or_reparse_point(file_path) {
        return IniPruneInspect::default();
    }
    let Ok(meta) = fs::symlink_metadata(file_path) else {
        return IniPruneInspect::default();
    };
    if !meta.is_file() || meta.len() > 4 * 1024 * 1024 {
        return IniPruneInspect::default();
    }
    let Ok(raw) = fs::read_to_string(file_path) else {
        return IniPruneInspect::default();
    };
    let pruned = prune_ini_content(&raw, section_name, key_name);
    if !pruned.changed {
        return IniPruneInspect::default();
    }
    let delta = (raw.len() as u64).saturating_sub(pruned.content.len() as u64);
    let modified_at = meta
        .modified()
        .map(system_time_to_iso)
        .unwrap_or_default();
    IniPruneInspect {
        has_matches: true,
        estimated_freed_bytes: delta,
        modified_at,
    }
}

pub fn execute_ini_prune(
    file_path: &Path,
    section_name: &str,
    key_name: Option<&str>,
) -> ActionExecOutcome {
    let path_str = file_path.to_string_lossy();
    if is_protected_path(&path_str) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Protected path blocked.".into()),
            ..Default::default()
        };
    }
    if is_symlink_or_reparse_point(file_path) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Symbolic links are skipped for safety.".into()),
            ..Default::default()
        };
    }
    let Ok(meta) = fs::symlink_metadata(file_path) else {
        return ActionExecOutcome {
            ok: false,
            error: Some("File not found.".into()),
            ..Default::default()
        };
    };
    if !meta.is_file() {
        return ActionExecOutcome {
            ok: false,
            error: Some("Symbolic links are skipped for safety.".into()),
            ..Default::default()
        };
    }

    let raw = match fs::read_to_string(file_path) {
        Ok(s) => s,
        Err(e) => {
            return ActionExecOutcome {
                ok: false,
                error: Some(e.to_string()),
                ..Default::default()
            };
        }
    };
    let pruned = prune_ini_content(&raw, section_name, key_name);
    if !pruned.changed {
        return ActionExecOutcome {
            ok: true,
            freed_bytes: 0,
            ..Default::default()
        };
    }

    let tmp_path = PathBuf::from(format!("{}.kapsul-{}.tmp", file_path.display(), random_hex(4)));
    let write_res = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp_path)?;
        f.write_all(pruned.content.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, file_path)?;
        Ok(())
    })();

    match write_res {
        Ok(()) => ActionExecOutcome {
            ok: true,
            freed_bytes: (raw.len() as u64).saturating_sub(pruned.content.len() as u64),
            ..Default::default()
        },
        Err(err) => {
            let _ = fs::remove_file(&tmp_path);
            ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            }
        }
    }
}

/// Truncate command: zeroes file size in-place without unlinking active file handles.
pub fn execute_truncate_file(file_path: &Path) -> ActionExecOutcome {
    let path_str = file_path.to_string_lossy();
    if is_protected_path(&path_str) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Protected path blocked.".into()),
            ..Default::default()
        };
    }
    if is_symlink_or_reparse_point(file_path) {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            ..Default::default()
        };
    }
    let meta = match fs::symlink_metadata(file_path) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return ActionExecOutcome {
                ok: false,
                skipped: true,
                ..Default::default()
            };
        }
        Err(err) => {
            return ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            };
        }
    };
    if !meta.is_file() {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            ..Default::default()
        };
    }
    let prev_size = meta.len();
    if prev_size == 0 {
        return ActionExecOutcome {
            ok: true,
            freed_bytes: 0,
            ..Default::default()
        };
    }

    match OpenOptions::new().read(true).write(true).open(file_path) {
        Ok(file) => match file.set_len(0) {
            Ok(()) => ActionExecOutcome {
                ok: true,
                freed_bytes: prev_size,
                ..Default::default()
            },
            Err(err) => ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            },
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => ActionExecOutcome {
            ok: false,
            skipped: true,
            ..Default::default()
        },
        Err(err) => ActionExecOutcome {
            ok: false,
            error: Some(err.to_string()),
            ..Default::default()
        },
    }
}

/// Cryptographic secure file shredder:
/// 1) Overwrite file bytes with OsRng random chunks (1 MB) + sync_all
/// 2) Zero-fill pass for files <= 32 MB + sync_all
/// 3) Truncate to 0
/// 4) Rename to obfuscated random name `.kshred-<rand>.tmp`
/// 5) Unlink
pub fn execute_shred_file(file_path: &Path) -> ActionExecOutcome {
    let path_str = file_path.to_string_lossy();
    if is_protected_path(&path_str) && !is_safe_steam_redist_path(&path_str) {
        return ActionExecOutcome {
            ok: false,
            error: Some("Protected path blocked.".into()),
            ..Default::default()
        };
    }
    if is_symlink_or_reparse_point(file_path) {
        return ActionExecOutcome {
            ok: false,
            skipped: true,
            ..Default::default()
        };
    }
    let meta = match fs::symlink_metadata(file_path) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return ActionExecOutcome {
                ok: false,
                skipped: true,
                ..Default::default()
            };
        }
        Err(err) => {
            return ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            };
        }
    };
    if meta.is_dir() {
        return match fs::remove_dir(file_path) {
            Ok(()) => ActionExecOutcome {
                ok: true,
                freed_bytes: 0,
                ..Default::default()
            },
            Err(err) => ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            },
        };
    }

    let total_size = meta.len();
    if total_size > 0 {
        let mut file = match OpenOptions::new().read(true).write(true).open(file_path) {
            Ok(f) => f,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return ActionExecOutcome {
                    ok: false,
                    skipped: true,
                    ..Default::default()
                };
            }
            Err(err) => {
                return ActionExecOutcome {
                    ok: false,
                    error: Some(err.to_string()),
                    ..Default::default()
                };
            }
        };

        let chunk_size = (total_size as usize).clamp(4096, 1024 * 1024);
        let mut rand_buf = vec![0u8; chunk_size];

        // Pass 1: cryptographic random bytes
        let mut remaining = total_size;
        while remaining > 0 {
            let n = (remaining as usize).min(chunk_size);
            OsRng.fill_bytes(&mut rand_buf[..n]);
            if let Err(err) = file.write_all(&rand_buf[..n]) {
                return ActionExecOutcome {
                    ok: false,
                    error: Some(err.to_string()),
                    ..Default::default()
                };
            }
            remaining -= n as u64;
        }
        if let Err(err) = file.sync_all() {
            return ActionExecOutcome {
                ok: false,
                error: Some(err.to_string()),
                ..Default::default()
            };
        }

        // Pass 2: zero-fill for files <= 32 MB
        if total_size <= 32 * 1024 * 1024 && file.seek(SeekFrom::Start(0)).is_ok() {
            let zero_buf = vec![0u8; chunk_size];
            let mut rem = total_size;
            while rem > 0 {
                let n = (rem as usize).min(chunk_size);
                if let Err(err) = file.write_all(&zero_buf[..n]) {
                    return ActionExecOutcome {
                        ok: false,
                        error: Some(err.to_string()),
                        ..Default::default()
                    };
                }
                rem -= n as u64;
            }
            let _ = file.sync_all();
        }

        let _ = file.set_len(0);
    }

    // Rename obfuscation before unlink
    let unlink_target = if let Some(parent) = file_path.parent() {
        let obfuscated = parent.join(format!(".kshred-{}.tmp", random_hex(8)));
        if fs::rename(file_path, &obfuscated).is_ok() {
            obfuscated
        } else {
            file_path.to_path_buf()
        }
    } else {
        file_path.to_path_buf()
    };

    match fs::remove_file(&unlink_target) {
        Ok(()) => ActionExecOutcome {
            ok: true,
            freed_bytes: total_size,
            ..Default::default()
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => ActionExecOutcome {
            ok: false,
            skipped: true,
            ..Default::default()
        },
        Err(err) => ActionExecOutcome {
            ok: false,
            error: Some(err.to_string()),
            ..Default::default()
        },
    }
}

use std::path::PathBuf;

/// Evaluates a single declarative `CleanerActionSpec` in Preview (Dry-Run) mode.
/// Never mutates disk or registry.
pub fn discover_action_commands(
    category_id: JunkCategoryId,
    spec: &CleanerActionSpec,
    host: &dyn CleanerHost,
) -> (Vec<CleanerCommandItem>, bool) {
    let mut commands = Vec::new();
    let mut access_denied = false;
    let now = now_ms();
    let min_age_ms = spec.min_age_ms.unwrap_or(0);

    if spec.search == CleanerSearchMode::Winreg
        && spec.command == JunkActionCommandKind::WinregDelete
    {
        if let Some(ref reg_path) = spec.reg_path {
            if !is_protected_registry_path(reg_path) {
                let info = host.inspect_winreg_key(reg_path, spec.reg_value_name.as_deref());
                if info.exists && info.value_count > 0 {
                    let short_key = reg_path.rsplit('\\').next().unwrap_or(reg_path);
                    let id_key = match &spec.reg_value_name {
                        Some(v) => format!("{reg_path}::{v}"),
                        None => reg_path.clone(),
                    };
                    let display_name = match &spec.reg_value_name {
                        Some(v) => format!("{short_key} -> {v}"),
                        None => short_key.to_string(),
                    };
                    commands.push(CleanerCommandItem {
                        id: make_command_id(category_id, spec.command, &id_key),
                        category_id,
                        command: JunkActionCommandKind::WinregDelete,
                        path: reg_path.clone(),
                        name: display_name,
                        size_bytes: (info.value_count as u64).saturating_mul(256),
                        modified_at: String::new(),
                        is_directory: false,
                        label: spec.label.clone(),
                        detail: Some(format!("{} registry entries", info.value_count)),
                        allow_safe_steam_redist: false,
                        json_keys: None,
                        ini_section: None,
                        ini_key: None,
                        reg_path: Some(reg_path.clone()),
                        reg_value_name: spec.reg_value_name.clone(),
                        reg_value_count: Some(info.value_count),
                    });
                }
            }
        }
        return (commands, access_denied);
    }

    if spec.paths.is_empty() {
        return (commands, access_denied);
    }

    let emit_file = |full_path: &Path, name: &str, out: &mut Vec<CleanerCommandItem>| {
        let full_str = full_path.to_string_lossy().into_owned();
        if !passes_regex_filters(name, &full_str, spec) {
            return;
        }
        if is_symlink_or_reparse_point(full_path) {
            return;
        }

        match spec.command {
            JunkActionCommandKind::SqliteVacuum => {
                let sq = inspect_sqlite_free_space(full_path);
                if sq.is_valid_sqlite && sq.reclaimable_bytes >= MIN_VACUUM_RECLAIM_BYTES {
                    let modified_at = fs::metadata(full_path)
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .map(system_time_to_iso)
                        .unwrap_or_default();
                    out.push(CleanerCommandItem {
                        id: make_command_id(category_id, spec.command, &full_str),
                        category_id,
                        command: JunkActionCommandKind::SqliteVacuum,
                        path: full_str,
                        name: name.to_string(),
                        size_bytes: sq.reclaimable_bytes,
                        modified_at,
                        is_directory: false,
                        label: spec.label.clone(),
                        detail: Some(format!(
                            "{} free pages ({} KB/page)",
                            sq.freelist_pages,
                            (sq.page_size + 512) / 1024
                        )),
                        allow_safe_steam_redist: false,
                        json_keys: None,
                        ini_section: None,
                        ini_key: None,
                        reg_path: None,
                        reg_value_name: None,
                        reg_value_count: None,
                    });
                }
            }
            JunkActionCommandKind::JsonPrune => {
                if let Some(ref keys) = spec.json_keys {
                    if !keys.is_empty() {
                        let jp = inspect_json_prune(full_path, keys);
                        if jp.has_matches {
                            out.push(CleanerCommandItem {
                                id: make_command_id(category_id, spec.command, &full_str),
                                category_id,
                                command: JunkActionCommandKind::JsonPrune,
                                path: full_str,
                                name: name.to_string(),
                                size_bytes: jp.estimated_freed_bytes,
                                modified_at: jp.modified_at,
                                is_directory: false,
                                label: spec.label.clone(),
                                detail: Some(format!("Prune {} JSON key(s)", jp.matched_keys.len())),
                                allow_safe_steam_redist: false,
                                json_keys: Some(keys.clone()),
                                ini_section: None,
                                ini_key: None,
                                reg_path: None,
                                reg_value_name: None,
                                reg_value_count: None,
                            });
                        }
                    }
                }
            }
            JunkActionCommandKind::IniPrune => {
                if let Some(ref section) = spec.ini_section {
                    let ip = inspect_ini_prune(full_path, section, spec.ini_key.as_deref());
                    if ip.has_matches {
                        let detail = match &spec.ini_key {
                            Some(k) => format!("INI [{section}] {k}"),
                            None => format!("INI [{section}]"),
                        };
                        out.push(CleanerCommandItem {
                            id: make_command_id(category_id, spec.command, &full_str),
                            category_id,
                            command: JunkActionCommandKind::IniPrune,
                            path: full_str,
                            name: name.to_string(),
                            size_bytes: ip.estimated_freed_bytes,
                            modified_at: ip.modified_at,
                            is_directory: false,
                            label: spec.label.clone(),
                            detail: Some(detail),
                            allow_safe_steam_redist: false,
                            json_keys: None,
                            ini_section: Some(section.clone()),
                            ini_key: spec.ini_key.clone(),
                            reg_path: None,
                            reg_value_name: None,
                            reg_value_count: None,
                        });
                    }
                }
            }
            _ => {
                let Ok(meta) = fs::symlink_metadata(full_path) else {
                    return;
                };
                if !meta.is_file() {
                    return;
                }
                let mtime_ms = meta.modified().map(system_time_to_ms).unwrap_or(now);
                if min_age_ms > 0 && now.saturating_sub(mtime_ms) < min_age_ms {
                    return;
                }
                if spec.command == JunkActionCommandKind::Truncate && meta.len() == 0 {
                    return;
                }
                let modified_at = meta
                    .modified()
                    .map(system_time_to_iso)
                    .unwrap_or_default();
                out.push(CleanerCommandItem {
                    id: make_command_id(category_id, spec.command, &full_str),
                    category_id,
                    command: spec.command,
                    path: full_str,
                    name: name.to_string(),
                    size_bytes: meta.len(),
                    modified_at,
                    is_directory: false,
                    label: spec.label.clone(),
                    detail: if spec.command == JunkActionCommandKind::Truncate {
                        Some("Truncate to 0 B".into())
                    } else {
                        None
                    },
                    allow_safe_steam_redist: spec.allow_safe_steam_redist,
                    json_keys: None,
                    ini_section: None,
                    ini_key: None,
                    reg_path: None,
                    reg_value_name: None,
                    reg_value_count: None,
                });
            }
        }
    };

    let path_is_blocked = |p: &str| {
        is_protected_path(p) && !(spec.allow_safe_steam_redist && is_safe_steam_redist_path(p))
    };

    match spec.search {
        CleanerSearchMode::File => {
            for p in &spec.paths {
                if path_is_blocked(p) {
                    continue;
                }
                let pb = Path::new(p);
                let name = pb
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(p.as_str());
                emit_file(pb, name, &mut commands);
            }
        }
        CleanerSearchMode::Glob => {
            let matcher = match &spec.glob_pattern {
                Some(pat) => match glob_to_regex(pat) {
                    Some(rx) => Some(rx),
                    None => return (commands, access_denied),
                },
                None => None,
            };
            for root in &spec.paths {
                if path_is_blocked(root) {
                    continue;
                }
                let root_path = Path::new(root);
                if is_symlink_or_reparse_point(root_path) {
                    continue;
                }
                let Ok(meta) = fs::symlink_metadata(root_path) else {
                    continue;
                };
                if !meta.is_dir() {
                    continue;
                }
                let entries = match fs::read_dir(root_path) {
                    Ok(rd) => rd,
                    Err(err) => {
                        if err.kind() == std::io::ErrorKind::PermissionDenied {
                            access_denied = true;
                        }
                        continue;
                    }
                };
                for entry in entries.flatten() {
                    let full = entry.path();
                    if is_symlink_or_reparse_point(&full) {
                        continue;
                    }
                    let Ok(ft) = entry.file_type() else {
                        continue;
                    };
                    if !ft.is_file() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if let Some(ref rx) = matcher {
                        if !rx.is_match(&name) {
                            continue;
                        }
                    }
                    emit_file(&full, &name, &mut commands);
                }
            }
        }
        CleanerSearchMode::EmptyDirs => {
            for root in &spec.paths {
                if is_protected_path(root) {
                    continue;
                }
                let root_path = Path::new(root);
                if is_symlink_or_reparse_point(root_path) {
                    continue;
                }
                let Ok(root_meta) = fs::symlink_metadata(root_path) else {
                    continue;
                };
                if !root_meta.is_dir() {
                    continue;
                }
                let Ok(entries) = fs::read_dir(root_path) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let full = entry.path();
                    if is_symlink_or_reparse_point(&full) {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if name.starts_with('.') {
                        continue;
                    }
                    let Ok(meta) = fs::symlink_metadata(&full) else {
                        continue;
                    };
                    if !meta.is_dir() {
                        continue;
                    }
                    let full_str = full.to_string_lossy().into_owned();
                    if !passes_regex_filters(&name, &full_str, spec) {
                        continue;
                    }
                    if let Ok(mut sub) = fs::read_dir(&full) {
                        if sub.next().is_none() {
                            commands.push(CleanerCommandItem {
                                id: make_command_id(category_id, spec.command, &full_str),
                                category_id,
                                command: spec.command,
                                path: full_str,
                                name,
                                size_bytes: 0,
                                modified_at: meta
                                    .modified()
                                    .map(system_time_to_iso)
                                    .unwrap_or_default(),
                                is_directory: true,
                                label: spec.label.clone(),
                                detail: None,
                                allow_safe_steam_redist: false,
                                json_keys: None,
                                ini_section: None,
                                ini_key: None,
                                reg_path: None,
                                reg_value_name: None,
                                reg_value_count: None,
                            });
                        }
                    }
                }
            }
        }
        CleanerSearchMode::WalkFiles | CleanerSearchMode::WalkAll | CleanerSearchMode::WalkTop => {
            let max_depth = spec.max_depth.unwrap_or(4);
            let include_dirs =
                matches!(spec.search, CleanerSearchMode::WalkAll | CleanerSearchMode::WalkTop);

            #[allow(clippy::too_many_arguments)]
            fn walk_dir(
                dir: &Path,
                depth: usize,
                max_depth: usize,
                include_dirs: bool,
                category_id: JunkCategoryId,
                spec: &CleanerActionSpec,
                emit_file: &dyn Fn(&Path, &str, &mut Vec<CleanerCommandItem>),
                commands: &mut Vec<CleanerCommandItem>,
                access_denied: &mut bool,
            ) {
                let entries = match fs::read_dir(dir) {
                    Ok(rd) => rd,
                    Err(err) => {
                        if err.kind() == std::io::ErrorKind::PermissionDenied {
                            *access_denied = true;
                        }
                        return;
                    }
                };
                for entry in entries.flatten() {
                    let full = entry.path();
                    if is_symlink_or_reparse_point(&full) {
                        continue;
                    }
                    let Ok(meta) = fs::symlink_metadata(&full) else {
                        continue;
                    };
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if meta.is_dir() {
                        if depth < max_depth {
                            walk_dir(
                                &full,
                                depth + 1,
                                max_depth,
                                include_dirs,
                                category_id,
                                spec,
                                emit_file,
                                commands,
                                access_denied,
                            );
                        }
                        if include_dirs {
                            let full_str = full.to_string_lossy().into_owned();
                            if passes_regex_filters(&name, &full_str, spec) {
                                commands.push(CleanerCommandItem {
                                    id: make_command_id(category_id, spec.command, &full_str),
                                    category_id,
                                    command: spec.command,
                                    path: full_str,
                                    name,
                                    size_bytes: 0,
                                    modified_at: meta
                                        .modified()
                                        .map(system_time_to_iso)
                                        .unwrap_or_default(),
                                    is_directory: true,
                                    label: spec.label.clone(),
                                    detail: None,
                                    allow_safe_steam_redist: spec.allow_safe_steam_redist,
                                    json_keys: None,
                                    ini_section: None,
                                    ini_key: None,
                                    reg_path: None,
                                    reg_value_name: None,
                                    reg_value_count: None,
                                });
                            }
                        }
                        continue;
                    }
                    if meta.is_file() {
                        emit_file(&full, &name, commands);
                    }
                }
            }

            for root in &spec.paths {
                if path_is_blocked(root) {
                    continue;
                }
                let root_path = Path::new(root);
                if is_symlink_or_reparse_point(root_path) {
                    continue;
                }
                let Ok(meta) = fs::symlink_metadata(root_path) else {
                    continue;
                };
                if !meta.is_dir() {
                    continue;
                }
                walk_dir(
                    root_path,
                    0,
                    max_depth,
                    include_dirs,
                    category_id,
                    spec,
                    &emit_file,
                    &mut commands,
                    &mut access_denied,
                );
                if spec.search == CleanerSearchMode::WalkTop {
                    let name = root_path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(root.as_str())
                        .to_string();
                    commands.push(CleanerCommandItem {
                        id: make_command_id(category_id, spec.command, root),
                        category_id,
                        command: spec.command,
                        path: root.clone(),
                        name,
                        size_bytes: 0,
                        modified_at: meta
                            .modified()
                            .map(system_time_to_iso)
                            .unwrap_or_default(),
                        is_directory: true,
                        label: spec.label.clone(),
                        detail: None,
                        allow_safe_steam_redist: spec.allow_safe_steam_redist,
                        json_keys: None,
                        ini_section: None,
                        ini_key: None,
                        reg_path: None,
                        reg_value_name: None,
                        reg_value_count: None,
                    });
                }
            }
        }
        CleanerSearchMode::Winreg | CleanerSearchMode::RecycleBin => {}
    }

    (commands, access_denied)
}
