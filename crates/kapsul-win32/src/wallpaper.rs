use std::ffi::c_void;
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use kapsul_core::{ActiveWallpaperInfo, WallpaperObjectFit, ZoneWallpaperTheme};

#[derive(Debug, Clone)]
struct WallpaperCacheEntry {
    key: String,
    info: ActiveWallpaperInfo,
}

static WALLPAPER_CACHE: OnceLock<Mutex<Option<WallpaperCacheEntry>>> = OnceLock::new();

fn cache_slot() -> &'static Mutex<Option<WallpaperCacheEntry>> {
    WALLPAPER_CACHE.get_or_init(|| Mutex::new(None))
}

pub fn invalidate_wallpaper_cache() {
    if let Ok(mut guard) = cache_slot().lock() {
        *guard = None;
    }
}

pub fn parse_windows_rgb_to_hex(rgb_string: &str) -> Option<String> {
    let parts: Vec<u8> = rgb_string
        .split_whitespace()
        .filter_map(|p| p.parse::<u8>().ok())
        .collect();
    if parts.len() < 3 {
        return None;
    }
    Some(format!("#{:02x}{:02x}{:02x}", parts[0], parts[1], parts[2]))
}

pub fn decode_transcoded_image_cache_bytes(bytes: &[u8]) -> Option<String> {
    if bytes.len() <= 24 {
        return None;
    }
    let slice = &bytes[24..];
    let mut u16s = Vec::with_capacity(slice.len() / 2);
    for chunk in slice.as_chunks::<2>().0 {
        let code = u16::from_le_bytes([chunk[0], chunk[1]]);
        if code == 0 {
            break;
        }
        u16s.push(code);
    }
    let decoded = String::from_utf16_lossy(&u16s).trim().to_string();
    let b = decoded.as_bytes();
    if (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\')
        || decoded.starts_with("\\\\")
    {
        Some(decoded)
    } else {
        None
    }
}

pub fn map_wallpaper_style_to_object_fit(style: &str, tile: &str) -> WallpaperObjectFit {
    if tile.trim() == "1" {
        return WallpaperObjectFit::None;
    }
    match style.trim() {
        "6" => WallpaperObjectFit::Contain,
        "2" => WallpaperObjectFit::Fill,
        "0" => WallpaperObjectFit::None,
        _ => WallpaperObjectFit::Cover,
    }
}

pub fn make_solid_color_svg_data_url(hex: &str) -> String {
    let clean = hex.trim();
    let safe = if clean.len() == 7
        && clean.starts_with('#')
        && clean.bytes().skip(1).all(|b| b.is_ascii_hexdigit())
    {
        clean
    } else {
        "#0b0c10"
    };
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="{safe}"/></svg>"#
    );
    format!(
        "data:image/svg+xml;base64,{}",
        BASE64_STD.encode(svg.as_bytes())
    )
}

fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("image/png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 2 && &bytes[0..2] == b"BM" {
        return Some("image/bmp");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("image/gif");
    }
    None
}

pub fn encode_image_file_to_data_url(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > 24 * 1024 * 1024 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let mime = detect_image_mime(&bytes)?;
    Some(format!("data:{mime};base64,{}", BASE64_STD.encode(&bytes)))
}

fn find_newest_cached_wallpaper_file(themes_dir: &Path) -> Option<PathBuf> {
    let dirs = [
        themes_dir.join("CachedFiles"),
        themes_dir.join("TranscodedWallpaperCache"),
    ];
    let mut best: Option<(PathBuf, u128)> = None;
    for dir in &dirs {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for ent in entries.flatten() {
            let p = ent.path();
            let Ok(st) = fs::metadata(&p) else {
                continue;
            };
            if !st.is_file() || st.len() <= 4096 {
                continue;
            }
            let mtime = st
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            if best.as_ref().is_none_or(|(_, bm)| mtime > *bm) {
                best = Some((p, mtime));
            }
        }
    }
    best.map(|(p, _)| p)
}

#[derive(Debug, Default)]
struct WallpaperRegistrySnapshot {
    background_type: u32,
    wallpaper_path: String,
    wallpaper_style: String,
    tile_wallpaper: String,
    background_rgb: String,
    transcoded_cache: Vec<u8>,
}

#[cfg(windows)]
fn read_reg_sz(subkey: &str, name: &str) -> Option<String> {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE, RegCloseKey,
        RegOpenKeyExW, RegQueryValueExW,
    };
    use windows::core::{HSTRING, PCWSTR};

    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            &HSTRING::from(subkey),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }
        let mut val_type = REG_VALUE_TYPE::default();
        let mut size = 0u32;
        let val_name = HSTRING::from(name);
        let q1 = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut val_type),
            None,
            Some(&mut size),
        );
        if q1.is_err() || size == 0 || (val_type != REG_SZ && val_type != REG_EXPAND_SZ) {
            let _ = RegCloseKey(hkey);
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        let q2 = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut val_type),
            Some(buf.as_mut_ptr()),
            Some(&mut size),
        );
        let _ = RegCloseKey(hkey);
        if q2.is_err() {
            return None;
        }
        let used = (size as usize).min(buf.len());
        let u16s: Vec<u16> = buf[..used]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        let raw_str = String::from_utf16_lossy(&u16s).trim().to_string();
        if val_type == REG_EXPAND_SZ {
            Some(crate::paths::expand_windows_env_vars(&raw_str))
        } else {
            Some(raw_str)
        }
    }
}

#[cfg(windows)]
fn read_reg_dword(subkey: &str, name: &str) -> Option<u32> {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD, REG_VALUE_TYPE, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::core::{HSTRING, PCWSTR};

    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            &HSTRING::from(subkey),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }
        let mut val_type = REG_VALUE_TYPE::default();
        let mut data = 0u32;
        let mut size = std::mem::size_of::<u32>() as u32;
        let val_name = HSTRING::from(name);
        let res = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut val_type),
            Some(&mut data as *mut u32 as *mut u8),
            Some(&mut size),
        );
        let _ = RegCloseKey(hkey);
        if res.is_ok() && val_type == REG_DWORD {
            Some(data)
        } else {
            None
        }
    }
}

#[cfg(windows)]
fn read_reg_binary(subkey: &str, name: &str) -> Option<Vec<u8>> {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_BINARY, REG_VALUE_TYPE, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::core::{HSTRING, PCWSTR};

    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            &HSTRING::from(subkey),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }
        let mut val_type = REG_VALUE_TYPE::default();
        let mut size = 0u32;
        let val_name = HSTRING::from(name);
        let q1 = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut val_type),
            None,
            Some(&mut size),
        );
        if q1.is_err() || size == 0 || val_type != REG_BINARY {
            let _ = RegCloseKey(hkey);
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        let q2 = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut val_type),
            Some(buf.as_mut_ptr()),
            Some(&mut size),
        );
        let _ = RegCloseKey(hkey);
        if q2.is_ok() {
            buf.truncate(size as usize);
            Some(buf)
        } else {
            None
        }
    }
}

#[cfg(windows)]
fn read_wallpaper_registry_snapshot() -> WallpaperRegistrySnapshot {
    WallpaperRegistrySnapshot {
        background_type: read_reg_dword(
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\Wallpapers",
            "BackgroundType",
        )
        .unwrap_or(0),
        wallpaper_path: read_reg_sz(r"Control Panel\Desktop", "WallPaper").unwrap_or_default(),
        wallpaper_style: read_reg_sz(r"Control Panel\Desktop", "WallpaperStyle")
            .unwrap_or_else(|| "10".into()),
        tile_wallpaper: read_reg_sz(r"Control Panel\Desktop", "TileWallpaper")
            .unwrap_or_else(|| "0".into()),
        background_rgb: read_reg_sz(r"Control Panel\Colors", "Background").unwrap_or_default(),
        transcoded_cache: read_reg_binary(r"Control Panel\Desktop", "TranscodedImageCache")
            .unwrap_or_default(),
    }
}

#[cfg(not(windows))]
fn read_wallpaper_registry_snapshot() -> WallpaperRegistrySnapshot {
    WallpaperRegistrySnapshot::default()
}

pub fn read_wallpaper_style_and_tile() -> (String, String) {
    let snap = read_wallpaper_registry_snapshot();
    (snap.wallpaper_style, snap.tile_wallpaper)
}

pub fn get_active_wallpaper_info(force: bool) -> ActiveWallpaperInfo {
    let snap = read_wallpaper_registry_snapshot();
    let object_fit =
        map_wallpaper_style_to_object_fit(&snap.wallpaper_style, &snap.tile_wallpaper);
    let solid_hex =
        parse_windows_rgb_to_hex(&snap.background_rgb).unwrap_or_else(|| "#0b0c10".into());

    if snap.background_type == 1
        || (snap.wallpaper_path.is_empty()
            && snap.background_type != 2
            && snap.background_type != 3)
    {
        let cache_key = format!("solid:{solid_hex}");
        if !force {
            if let Ok(guard) = cache_slot().lock() {
                if let Some(entry) = guard.as_ref() {
                    if entry.key == cache_key {
                        return entry.info.clone();
                    }
                }
            }
        }
        let info = ActiveWallpaperInfo {
            data_url: Some(make_solid_color_svg_data_url(&solid_hex)),
            source_path: None,
            is_solid_color: true,
            solid_color_hex: Some(solid_hex),
            object_fit: WallpaperObjectFit::Fill,
        };
        if let Ok(mut guard) = cache_slot().lock() {
            *guard = Some(WallpaperCacheEntry {
                key: cache_key,
                info: info.clone(),
            });
        }
        return info;
    }

    let themes_dir = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .map(|d| d.join("Microsoft").join("Windows").join("Themes"));
    let transcoded = themes_dir.as_ref().map(|d| d.join("TranscodedWallpaper"));
    let tic_path = decode_transcoded_image_cache_bytes(&snap.transcoded_cache).map(PathBuf::from);
    let newest_cached = themes_dir
        .as_deref()
        .and_then(find_newest_cached_wallpaper_file);

    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut push_unique = |opt: Option<PathBuf>| {
        if let Some(p) = opt {
            let s = p.to_string_lossy().trim().to_string();
            if s.is_empty() {
                return;
            }
            if !candidates
                .iter()
                .any(|c| c.to_string_lossy().eq_ignore_ascii_case(&s))
            {
                candidates.push(PathBuf::from(s));
            }
        }
    };

    let reg_wp = if snap.wallpaper_path.is_empty() {
        None
    } else {
        Some(PathBuf::from(&snap.wallpaper_path))
    };

    if snap.background_type == 2 || snap.background_type == 3 {
        push_unique(transcoded);
        push_unique(newest_cached);
        push_unique(reg_wp.clone());
        push_unique(tic_path);
    } else {
        push_unique(transcoded);
        push_unique(reg_wp.clone());
        push_unique(tic_path);
        push_unique(newest_cached);
    }

    for candidate in candidates {
        let Ok(st) = fs::metadata(&candidate) else {
            continue;
        };
        if !st.is_file() || st.len() == 0 {
            continue;
        }
        let mtime = st
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let cache_key = format!(
            "img:{}:{}:{}:{:?}",
            candidate.to_string_lossy().to_ascii_lowercase(),
            mtime,
            st.len(),
            object_fit
        );
        if !force {
            if let Ok(guard) = cache_slot().lock() {
                if let Some(entry) = guard.as_ref() {
                    if entry.key == cache_key {
                        return entry.info.clone();
                    }
                }
            }
        }
        if let Some(data_url) = encode_image_file_to_data_url(&candidate) {
            let info = ActiveWallpaperInfo {
                data_url: Some(data_url),
                source_path: Some(if !snap.wallpaper_path.is_empty() {
                    snap.wallpaper_path.clone()
                } else {
                    candidate.to_string_lossy().into_owned()
                }),
                is_solid_color: false,
                solid_color_hex: Some(solid_hex),
                object_fit,
            };
            if let Ok(mut guard) = cache_slot().lock() {
                *guard = Some(WallpaperCacheEntry {
                    key: cache_key,
                    info: info.clone(),
                });
            }
            return info;
        }
    }

    ActiveWallpaperInfo {
        data_url: Some(make_solid_color_svg_data_url(&solid_hex)),
        source_path: None,
        is_solid_color: true,
        solid_color_hex: Some(solid_hex),
        object_fit: WallpaperObjectFit::Fill,
    }
}

/// Applies a desktop wallpaper natively via `RegSetValueExW` + `SystemParametersInfoW(SPI_SETDESKWALLPAPER)`.
#[cfg(windows)]
pub fn set_desktop_wallpaper(
    image_path: &Path,
    wallpaper_style: Option<&str>,
    tile_wallpaper: Option<&str>,
) -> bool {
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_SZ, RegCloseKey, RegOpenKeyExW, RegSetValueExW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        SPI_SETDESKWALLPAPER, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SystemParametersInfoW,
    };
    use windows::core::{HSTRING, PCWSTR};

    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            &HSTRING::from(r"Control Panel\Desktop"),
            Some(0),
            KEY_WRITE,
            &mut hkey,
        )
        .is_ok()
        {
            if let Some(style) = wallpaper_style {
                let wide: Vec<u16> = style.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes =
                    std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                let _ = RegSetValueExW(
                    hkey,
                    PCWSTR(HSTRING::from("WallpaperStyle").as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                );
            }
            if let Some(tile) = tile_wallpaper {
                let wide: Vec<u16> = tile.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes =
                    std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                let _ = RegSetValueExW(
                    hkey,
                    PCWSTR(HSTRING::from("TileWallpaper").as_ptr()),
                    Some(0),
                    REG_SZ,
                    Some(bytes),
                );
            }
            let _ = RegCloseKey(hkey);
        }

        let wide_path: Vec<u16> = image_path
            .to_string_lossy()
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let ok = SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(wide_path.as_ptr() as *mut c_void),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
        .is_ok();
        if ok {
            invalidate_wallpaper_cache();
        }
        ok
    }
}

#[cfg(not(windows))]
pub fn set_desktop_wallpaper(
    _image_path: &Path,
    _wallpaper_style: Option<&str>,
    _tile_wallpaper: Option<&str>,
) -> bool {
    false
}

/// Pure-Rust RGBA software renderer for Visual Desktop Zones wallpaper PNG output (0 C#/GDI+).
#[derive(Debug, Clone)]
pub struct ZoneWallpaperRectSpec {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub accent_hex: String,
}

fn parse_hex_rgb(hex: &str) -> (u8, u8, u8) {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() == 6 && clean.is_ascii() {
        let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(56);
        let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(189);
        let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(248);
        return (r, g, b);
    }
    (56, 189, 248)
}

#[allow(clippy::too_many_arguments)]
pub fn render_zone_wallpaper_png(
    screen_width: u32,
    screen_height: u32,
    theme: ZoneWallpaperTheme,
    panel_opacity: f64,
    show_grid_overlay: bool,
    zones: &[ZoneWallpaperRectSpec],
    out_path: &Path,
) -> std::io::Result<()> {
    let w = screen_width.clamp(640, 7680);
    let h = screen_height.clamp(400, 4320);
    let (bg_r, bg_g, bg_b) = match theme {
        ZoneWallpaperTheme::ObsidianGrid => (8u8, 9u8, 12u8),
        ZoneWallpaperTheme::MidnightSlate => (14u8, 18u8, 28u8),
        ZoneWallpaperTheme::AmberStudio => (18u8, 15u8, 12u8),
        ZoneWallpaperTheme::CurrentWallpaper | ZoneWallpaperTheme::CustomImage => (10u8, 11u8, 15u8),
    };

    let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
    for y in 0..h {
        let grad = ((y as f32) / (h as f32) * 10.0) as u8;
        for x in 0..w {
            let idx = ((y as usize) * (w as usize) + (x as usize)) * 4;
            let mut r = bg_r.saturating_add(grad / 2);
            let mut g = bg_g.saturating_add(grad / 2);
            let mut b = bg_b.saturating_add(grad);
            if show_grid_overlay && (x % 48 == 0 || y % 48 == 0) {
                r = r.saturating_add(10);
                g = g.saturating_add(10);
                b = b.saturating_add(12);
            }
            pixels[idx] = r;
            pixels[idx + 1] = g;
            pixels[idx + 2] = b;
            pixels[idx + 3] = 255;
        }
    }

    let alpha = panel_opacity.clamp(0.25, 0.92) as f32;
    let blend = |dst: u8, src: u8, a: f32| -> u8 {
        ((f32::from(dst) * (1.0 - a)) + (f32::from(src) * a)).round() as u8
    };

    for z in zones {
        let x0 = z.x.max(0) as u32;
        let y0 = z.y.max(0) as u32;
        let x1 = z.x.saturating_add(z.width).min(w as i32).max(0) as u32;
        let y1 = z.y.saturating_add(z.height).min(h as i32).max(0) as u32;
        if x1 <= x0 || y1 <= y0 {
            continue;
        }
        let (ar, ag, ab) = parse_hex_rgb(&z.accent_hex);
        let header_bottom = (y0 + 44).min(y1);

        for y in y0..y1 {
            for x in x0..x1 {
                let idx = ((y as usize) * (w as usize) + (x as usize)) * 4;
                let is_border = x < x0 + 2 || x + 2 >= x1 || y < y0 + 2 || y + 2 >= y1;
                let is_accent_bar = y < y0 + 4;
                if is_accent_bar {
                    pixels[idx] = ar;
                    pixels[idx + 1] = ag;
                    pixels[idx + 2] = ab;
                } else if is_border {
                    pixels[idx] = blend(pixels[idx], ar, 0.45);
                    pixels[idx + 1] = blend(pixels[idx + 1], ag, 0.45);
                    pixels[idx + 2] = blend(pixels[idx + 2], ab, 0.45);
                } else if y < header_bottom {
                    pixels[idx] = blend(pixels[idx], 26, (alpha * 0.9).min(0.95));
                    pixels[idx + 1] = blend(pixels[idx + 1], 28, (alpha * 0.9).min(0.95));
                    pixels[idx + 2] = blend(pixels[idx + 2], 34, (alpha * 0.9).min(0.95));
                } else {
                    pixels[idx] = blend(pixels[idx], 18, alpha * 0.72);
                    pixels[idx + 1] = blend(pixels[idx + 1], 20, alpha * 0.72);
                    pixels[idx + 2] = blend(pixels[idx + 2], 25, alpha * 0.72);
                }
            }
        }
    }

    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = File::create(out_path)?;
    let writer = BufWriter::new(file);
    let mut encoder = png::Encoder::new(writer, w, h);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut png_writer = encoder.write_header()?;
    png_writer.write_image_data(&pixels)?;
    Ok(())
}

/// Native wallpaper watcher using a Condvar-interruptible low-cost registry/mtime check
/// (0 `reg.exe` subprocesses, instant shutdown on `stop()`).
pub struct WallpaperWatcher {
    stop_signal: Arc<(Mutex<bool>, Condvar)>,
    handle: Option<JoinHandle<()>>,
}

impl Default for WallpaperWatcher {
    fn default() -> Self {
        Self::new()
    }
}

impl WallpaperWatcher {
    pub fn new() -> Self {
        Self {
            stop_signal: Arc::new((Mutex::new(false), Condvar::new())),
            handle: None,
        }
    }

    pub fn start<F>(&mut self, on_changed: F)
    where
        F: Fn(ActiveWallpaperInfo) + Send + Sync + 'static,
    {
        self.stop();
        let signal = Arc::new((Mutex::new(false), Condvar::new()));
        self.stop_signal = Arc::clone(&signal);

        let handle = thread::Builder::new()
            .name("kapsul-wallpaper-watcher".into())
            .spawn(move || {
                let (lock, cvar) = &*signal;
                let mut last_sig = current_registry_signature();
                let mut last_themes_mtime = themes_transcoded_mtime();

                loop {
                    let guard = lock.lock().unwrap_or_else(|e| e.into_inner());
                    if *guard {
                        break;
                    }
                    let (guard, _) = cvar
                        .wait_timeout(guard, Duration::from_secs(3))
                        .unwrap_or_else(|e| e.into_inner());
                    if *guard {
                        break;
                    }
                    drop(guard);

                    let sig = current_registry_signature();
                    let mtime = themes_transcoded_mtime();
                    if sig != last_sig || mtime != last_themes_mtime {
                        last_sig = sig;
                        last_themes_mtime = mtime;
                        invalidate_wallpaper_cache();
                        let info = get_active_wallpaper_info(true);
                        on_changed(info);
                    }
                }
            })
            .ok();
        self.handle = handle;
    }

    pub fn stop(&mut self) {
        let (lock, cvar) = &*self.stop_signal;
        if let Ok(mut stopped) = lock.lock() {
            *stopped = true;
            cvar.notify_all();
        }
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for WallpaperWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

fn current_registry_signature() -> String {
    let s = read_wallpaper_registry_snapshot();
    format!(
        "{}|{}|{}|{}|{}",
        s.background_type, s.wallpaper_path, s.background_rgb, s.wallpaper_style, s.tile_wallpaper
    )
}

fn themes_transcoded_mtime() -> u128 {
    let Some(app_data) = std::env::var_os("APPDATA") else {
        return 0;
    };
    let p = PathBuf::from(app_data)
        .join("Microsoft")
        .join("Windows")
        .join("Themes")
        .join("TranscodedWallpaper");
    fs::metadata(p)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}
