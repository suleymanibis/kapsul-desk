use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use kapsul_core::clean_icon_path;

use crate::shell_links::resolve_shortcut_info_batch;

const MAX_ICON_CACHE: usize = 600;
const NEGATIVE_TTL: Duration = Duration::from_secs(60);

struct IconCacheEntry {
    data_url: Option<String>,
    cached_at: Instant,
}

static ICON_CACHE: OnceLock<Mutex<HashMap<String, IconCacheEntry>>> = OnceLock::new();

fn icon_cache() -> &'static Mutex<HashMap<String, IconCacheEntry>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn clear_icon_cache() {
    if let Ok(mut guard) = icon_cache().lock() {
        guard.clear();
    }
}

pub fn evict_icon_cache_paths(paths: &[String]) {
    if let Ok(mut guard) = icon_cache().lock() {
        for p in paths {
            guard.remove(p.trim());
        }
    }
}

fn set_cache_entry(key: String, data_url: Option<String>) {
    if let Ok(mut guard) = icon_cache().lock() {
        if guard.len() >= MAX_ICON_CACHE && !guard.contains_key(&key) {
            if let Some(oldest_key) = guard
                .iter()
                .min_by_key(|(_, v)| v.cached_at)
                .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(
            key,
            IconCacheEntry {
                data_url,
                cached_at: Instant::now(),
            },
        );
    }
}

pub fn expand_windows_env_vars(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '%' {
            let mut j = i + 1;
            while j < chars.len() && chars[j] != '%' {
                j += 1;
            }
            if j > i + 1 && j < chars.len() && chars[j] == '%' {
                let var_name: String = chars[i + 1..j].iter().collect();
                if let Ok(val) = std::env::var(&var_name) {
                    out.push_str(&val);
                } else {
                    out.push('%');
                    out.push_str(&var_name);
                    out.push('%');
                }
                i = j + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

fn sanitize_icon_candidate(raw: &str) -> String {
    let expanded = expand_windows_env_vars(raw.trim());
    clean_icon_path(&expanded)
}

fn resolve_icon_source_path_with_map(
    target_path: &str,
    pre_resolved: Option<&std::collections::BTreeMap<String, crate::shell_links::ShortcutInfo>>,
) -> String {
    let pb = Path::new(target_path);
    let ext = pb
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "lnk" {
        let owned_map;
        let info_opt = if let Some(map) = pre_resolved {
            map.get(target_path)
        } else {
            owned_map = resolve_shortcut_info_batch(&[target_path.to_string()]);
            owned_map.get(target_path)
        };
        if let Some(info) = info_opt {
            let mut candidates = Vec::new();
            if !info.icon_location.is_empty() && !info.icon_location.starts_with(',') {
                let clean = sanitize_icon_candidate(&info.icon_location);
                let icon_ext = Path::new(&clean)
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if matches!(icon_ext.as_str(), "ico" | "png" | "exe") {
                    candidates.push(clean);
                }
            }
            if !info.target_path.is_empty() {
                let clean_t = sanitize_icon_candidate(&info.target_path);
                if !clean_t.is_empty() {
                    candidates.push(clean_t);
                }
            }
            for cand in candidates {
                if Path::new(&cand).is_file() {
                    return cand;
                }
            }
        }
        return target_path.to_string();
    }

    if ext == "url" {
        if let Ok(raw) = fs::read_to_string(pb) {
            for line in raw.lines() {
                let trimmed = line.trim();
                if trimmed.len() >= 9 && trimmed[..9].eq_ignore_ascii_case("iconfile=") {
                    let clean = sanitize_icon_candidate(&trimmed[9..]);
                    if Path::new(&clean).is_file() {
                        return clean;
                    }
                }
            }
        }
    }

    target_path.to_string()
}

#[cfg(windows)]
fn extract_hicon_to_png_data_url(path: &str) -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS,
        DeleteDC, DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC,
    };
    use windows::Win32::UI::Shell::{
        SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGetFileInfoW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};
    use windows::core::PCWSTR;

    let wide: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
    let mut sfi = SHFILEINFOW::default();
    let res = unsafe {
        SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            Default::default(),
            Some(&mut sfi),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        )
    };
    if res == 0 || sfi.hIcon.is_invalid() {
        return None;
    }

    let hicon = sfi.hIcon;
    let encoded = (|| -> Option<String> {
        let mut icon_info = ICONINFO::default();
        if unsafe { GetIconInfo(hicon, &mut icon_info) }.is_err() {
            return None;
        }

        let result = (|| -> Option<String> {
            let color_bmp = icon_info.hbmColor;
            if color_bmp.is_invalid() {
                return None;
            }
            let mut bm = BITMAP::default();
            let got = unsafe {
                GetObjectW(
                    color_bmp,
                    std::mem::size_of::<BITMAP>() as i32,
                    Some((&mut bm as *mut BITMAP).cast()),
                )
            };
            if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
                return None;
            }
            let width = bm.bmWidth as u32;
            let height = bm.bmHeight as u32;
            if width > 256 || height > 256 {
                return None;
            }

            let screen_dc = unsafe { GetDC(None) };
            let mem_dc = unsafe { CreateCompatibleDC(screen_dc) };

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: bm.bmWidth,
                    biHeight: -bm.bmHeight, // top-down DIB
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };

            let mut bgra = vec![0u8; (width * height * 4) as usize];
            let lines = unsafe {
                GetDIBits(
                    mem_dc,
                    color_bmp,
                    0,
                    height,
                    Some(bgra.as_mut_ptr().cast()),
                    &mut bmi,
                    DIB_RGB_COLORS,
                )
            };

            // If all alpha bytes are zero (legacy 24-bit icon with mask), read hbmMask
            let mut has_any_alpha = bgra.as_chunks::<4>().0.iter().any(|px| px[3] != 0);
            if lines > 0 && !has_any_alpha && !icon_info.hbmMask.is_invalid() {
                let mut mask_bgra = vec![0u8; (width * height * 4) as usize];
                let mut mask_bmi = bmi;
                let mask_lines = unsafe {
                    GetDIBits(
                        mem_dc,
                        icon_info.hbmMask,
                        0,
                        height,
                        Some(mask_bgra.as_mut_ptr().cast()),
                        &mut mask_bmi,
                        DIB_RGB_COLORS,
                    )
                };
                if mask_lines > 0 {
                    for (px, mpx) in bgra
                        .as_chunks_mut::<4>()
                        .0
                        .iter_mut()
                        .zip(mask_bgra.as_chunks::<4>().0.iter())
                    {
                        // AND mask: 0 = opaque, 255 = transparent
                        px[3] = if mpx[0] == 0 { 255 } else { 0 };
                    }
                    has_any_alpha = true;
                }
            }

            let _ = unsafe { DeleteDC(mem_dc) };
            let _ = unsafe { ReleaseDC(None, screen_dc) };

            if lines == 0 {
                return None;
            }

            // Convert BGRA -> RGBA
            for px in bgra.as_chunks_mut::<4>().0 {
                px.swap(0, 2);
                if !has_any_alpha {
                    px[3] = 255;
                }
            }

            let mut png_bytes = Vec::with_capacity(4096);
            {
                let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
                encoder.set_color(png::ColorType::Rgba);
                encoder.set_depth(png::BitDepth::Eight);
                encoder.set_compression(png::Compression::Fast);
                let mut writer = encoder.write_header().ok()?;
                writer.write_image_data(&bgra).ok()?;
            }
            Some(format!("data:image/png;base64,{}", BASE64_STD.encode(&png_bytes)))
        })();

        if !icon_info.hbmColor.is_invalid() {
            let _ = unsafe { DeleteObject(icon_info.hbmColor) };
        }
        if !icon_info.hbmMask.is_invalid() {
            let _ = unsafe { DeleteObject(icon_info.hbmMask) };
        }
        result
    })();

    let _ = unsafe { DestroyIcon(hicon) };
    encoded
}

#[cfg(not(windows))]
fn extract_hicon_to_png_data_url(_path: &str) -> Option<String> {
    None
}

/// Extracts a native Windows file/app icon as `data:image/png;base64,...` with 600-entry cache.
pub fn get_file_icon_data_url(target_path: &str, force_refresh: bool) -> Option<String> {
    get_file_icon_data_url_with_map(target_path, force_refresh, None)
}

fn get_file_icon_data_url_with_map(
    target_path: &str,
    force_refresh: bool,
    pre_resolved: Option<&std::collections::BTreeMap<String, crate::shell_links::ShortcutInfo>>,
) -> Option<String> {
    if target_path.trim().is_empty() {
        return None;
    }
    let normalized = sanitize_icon_candidate(target_path);
    if normalized.is_empty() {
        return None;
    }

    if !force_refresh {
        if let Ok(mut guard) = icon_cache().lock() {
            if let Some(entry) = guard.get(&normalized) {
                if entry.data_url.is_some() || entry.cached_at.elapsed() < NEGATIVE_TTL {
                    return entry.data_url.clone();
                }
                guard.remove(&normalized);
            }
        }
    }

    if !Path::new(&normalized).exists() {
        set_cache_entry(normalized, None);
        return None;
    }

    let source = resolve_icon_source_path_with_map(&normalized, pre_resolved);
    let source_ext = Path::new(&source)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if source_ext == "png" {
        if let Ok(bytes) = fs::read(&source) {
            if !bytes.is_empty() && bytes.len() <= 512 * 1024 {
                let data_url = format!("data:image/png;base64,{}", BASE64_STD.encode(&bytes));
                set_cache_entry(normalized, Some(data_url.clone()));
                return Some(data_url);
            }
        }
    }

    let extracted = extract_hicon_to_png_data_url(&source).or_else(|| {
        if source != normalized {
            extract_hicon_to_png_data_url(&normalized)
        } else {
            None
        }
    });

    set_cache_entry(normalized, extracted.clone());
    extracted
}

pub fn get_file_icons_batch(
    items: &[(String, Option<String>)],
    force_refresh: bool,
) -> HashMap<String, String> {
    // Pre-resolve all uncached .lnk shortcuts in a single COM STA batch call.
    let mut lnks_to_resolve: Vec<String> = Vec::new();
    {
        let cache_guard = icon_cache().lock().ok();
        for (_, icon_path) in items {
            let Some(raw) = icon_path.as_deref().filter(|s| !s.trim().is_empty()) else {
                continue;
            };
            let normalized = sanitize_icon_candidate(raw);
            if normalized.is_empty() {
                continue;
            }
            if !force_refresh {
                if let Some(guard) = cache_guard.as_ref() {
                    if let Some(entry) = guard.get(&normalized) {
                        if entry.data_url.is_some() || entry.cached_at.elapsed() < NEGATIVE_TTL {
                            continue;
                        }
                    }
                }
            }
            if Path::new(&normalized)
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
                && Path::new(&normalized).exists()
            {
                lnks_to_resolve.push(normalized);
            }
        }
    }
    let resolved_map = if lnks_to_resolve.is_empty() {
        std::collections::BTreeMap::new()
    } else {
        resolve_shortcut_info_batch(&lnks_to_resolve)
    };

    let mut out = HashMap::new();
    for (id, icon_path) in items {
        let Some(path) = icon_path.as_deref().filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        if let Some(data_url) =
            get_file_icon_data_url_with_map(path, force_refresh, Some(&resolved_map))
        {
            out.insert(id.clone(), data_url);
        }
    }
    out
}
