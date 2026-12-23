use std::collections::HashSet;
use std::sync::OnceLock;

use regex::Regex;

use crate::types::WingetUpgradeItem;

pub fn is_safe_winget_id(id: &str) -> bool {
    static SAFE_ID_RX: OnceLock<Regex> = OnceLock::new();
    SAFE_ID_RX
        .get_or_init(|| Regex::new(r"^[A-Za-z0-9._+\-\\]{2,140}$").expect("valid winget id rx"))
        .is_match(id.trim())
}

/// Strips ANSI CSI/OSC escape sequences and carriage-return spinner noise from `winget` CLI output.
pub fn sanitize_winget_output(raw: &str) -> String {
    static ANSI_RX: OnceLock<Regex> = OnceLock::new();
    let no_ansi = ANSI_RX
        .get_or_init(|| Regex::new(r"\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07").expect("rx"))
        .replace_all(raw, "");

    no_ansi
        .split('\n')
        .map(|line| line.rsplit('\r').next().unwrap_or(line))
        .collect::<Vec<_>>()
        .join("\n")
}

fn is_likely_version_token(token: &str) -> bool {
    let t = token.trim();
    if t.is_empty() {
        return false;
    }
    if let Some(rest) = t.strip_prefix('<') {
        if rest.trim_start().chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
            return true;
        }
    }
    if t.eq_ignore_ascii_case("unknown") || t.eq_ignore_ascii_case("bilinmiyor") {
        return true;
    }
    t.chars().any(|c| c.is_ascii_digit()) && t.len() <= 48
}

fn char_slice(s: &str, start_col: usize, end_col: Option<usize>) -> String {
    match end_col {
        Some(end) if end > start_col => s
            .chars()
            .skip(start_col)
            .take(end - start_col)
            .collect::<String>()
            .trim()
            .to_string(),
        None => s.chars().skip(start_col).collect::<String>().trim().to_string(),
        _ => String::new(),
    }
}

/// Parses `winget upgrade --accept-source-agreements` tabular output (EN & TR locales).
pub fn parse_winget_upgrade_output(raw_stdout: &str) -> Vec<WingetUpgradeItem> {
    static SEP_RX: OnceLock<Regex> = OnceLock::new();
    static FOOTER_NUM_RX: OnceLock<Regex> = OnceLock::new();
    static FOOTER_TEXT_RX: OnceLock<Regex> = OnceLock::new();
    static MULTI_WS_RX: OnceLock<Regex> = OnceLock::new();

    let cleaned = sanitize_winget_output(raw_stdout);
    let lines: Vec<&str> = cleaned.split('\n').collect();

    let sep_rx = SEP_RX.get_or_init(|| Regex::new(r"^\s*-{20,}\s*$").expect("rx"));
    let Some(sep_idx) = lines.iter().position(|line| sep_rx.is_match(line)) else {
        return Vec::new();
    };
    if sep_idx == 0 {
        return Vec::new();
    }

    let header_line = lines[sep_idx - 1];
    // Extract column character start indices from non-space runs
    let mut col_starts: Vec<usize> = Vec::new();
    let mut in_word = false;
    for (char_idx, ch) in header_line.chars().enumerate() {
        if !ch.is_whitespace() {
            if !in_word {
                col_starts.push(char_idx);
                in_word = true;
            }
        } else {
            in_word = false;
        }
    }
    if col_starts.len() < 4 {
        return Vec::new();
    }

    let id_start = col_starts[1];
    let ver_start = col_starts[2];
    let avail_start = col_starts[3];
    let src_start = col_starts.get(4).copied();

    let footer_num = FOOTER_NUM_RX
        .get_or_init(|| Regex::new(r"(?i)^\d+\s+(upgrade|yükseltme|package|paket)").expect("rx"));
    let footer_txt = FOOTER_TEXT_RX
        .get_or_init(|| Regex::new(r"(?i)^(the following|aşağıdaki|not all|bazı)").expect("rx"));
    let multi_ws = MULTI_WS_RX.get_or_init(|| Regex::new(r"\s{2,}").expect("rx"));

    let mut items = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    for line in &lines[sep_idx + 1..] {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if footer_num.is_match(trimmed) || footer_txt.is_match(trimmed) {
            break;
        }

        let mut name = String::new();
        let mut id = String::new();
        let mut current_version = String::new();
        let mut available_version = String::new();
        let mut source = "winget".to_string();

        let char_len = line.chars().count();
        if char_len > avail_start {
            name = char_slice(line, 0, Some(id_start));
            id = char_slice(line, id_start, Some(ver_start));
            current_version = char_slice(line, ver_start, Some(avail_start));
            if let Some(ss) = src_start {
                if ss > avail_start && char_len > ss {
                    available_version = char_slice(line, avail_start, Some(ss));
                    let s = char_slice(line, ss, None);
                    if !s.is_empty() {
                        source = s;
                    }
                } else {
                    available_version = char_slice(line, avail_start, None);
                }
            } else {
                available_version = char_slice(line, avail_start, None);
            }
        }

        // Fallback when truncated unicode ellipsis shifts fixed-width offsets
        if id.is_empty()
            || id.chars().any(char::is_whitespace)
            || !is_likely_version_token(&available_version)
        {
            let tokens: Vec<&str> = multi_ws
                .split(trimmed)
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .collect();
            if tokens.len() >= 4 {
                let last = tokens[tokens.len() - 1];
                let has_source =
                    last.eq_ignore_ascii_case("winget") || last.eq_ignore_ascii_case("msstore");
                if has_source && tokens.len() >= 5 {
                    source = last.to_string();
                    available_version = tokens[tokens.len() - 2].to_string();
                    current_version = tokens[tokens.len() - 3].to_string();
                    id = tokens[tokens.len() - 4].to_string();
                    name = tokens[..tokens.len() - 4].join(" ");
                } else {
                    available_version = tokens[tokens.len() - 1].to_string();
                    current_version = tokens[tokens.len() - 2].to_string();
                    id = tokens[tokens.len() - 3].to_string();
                    name = tokens[..tokens.len() - 3].join(" ");
                }
            }
        }

        name = name.trim_end_matches('…').trim().to_string();
        id = id.trim_end_matches('…').trim().to_string();
        current_version = current_version
            .trim()
            .strip_prefix('<')
            .unwrap_or(&current_version)
            .trim()
            .to_string();
        available_version = available_version.trim().to_string();

        if name.is_empty() || id.is_empty() || !is_safe_winget_id(&id) {
            continue;
        }
        if available_version.is_empty() || !is_likely_version_token(&available_version) {
            continue;
        }
        if available_version.eq_ignore_ascii_case("unknown")
            || available_version.eq_ignore_ascii_case("bilinmiyor")
        {
            continue;
        }
        if !current_version.is_empty() && current_version.eq_ignore_ascii_case(&available_version) {
            continue;
        }
        if !seen_ids.insert(id.to_ascii_lowercase()) {
            continue;
        }

        items.push(WingetUpgradeItem {
            id,
            name,
            current_version: if current_version.is_empty() {
                "—".to_string()
            } else {
                current_version
            },
            available_version,
            source: if source.is_empty() {
                "winget".to_string()
            } else {
                source
            },
        });
    }

    items
}
