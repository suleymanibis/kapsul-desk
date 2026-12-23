use kapsul_core::{WallpaperObjectFit, ZoneWallpaperTheme};
use kapsul_win32::wallpaper::{
    ZoneWallpaperRectSpec, decode_transcoded_image_cache_bytes, make_solid_color_svg_data_url,
    map_wallpaper_style_to_object_fit, parse_windows_rgb_to_hex, render_zone_wallpaper_png,
};
use tempfile::tempdir;

#[test]
fn wallpaper_helpers_decode_rgb_style_svg_and_transcoded_cache() {
    assert_eq!(
        parse_windows_rgb_to_hex("15 23 42").as_deref(),
        Some("#0f172a")
    );
    assert_eq!(parse_windows_rgb_to_hex("invalid"), None);

    assert_eq!(
        map_wallpaper_style_to_object_fit("10", "0"),
        WallpaperObjectFit::Cover
    );
    assert_eq!(
        map_wallpaper_style_to_object_fit("6", "0"),
        WallpaperObjectFit::Contain
    );
    assert_eq!(
        map_wallpaper_style_to_object_fit("2", "0"),
        WallpaperObjectFit::Fill
    );
    assert_eq!(
        map_wallpaper_style_to_object_fit("10", "1"),
        WallpaperObjectFit::None
    );

    let svg = make_solid_color_svg_data_url("#1e293b");
    assert!(svg.starts_with("data:image/svg+xml;base64,"));

    let mut raw = vec![0u8; 24];
    for ch in r"C:\Windows\Web\Wallpaper\img0.jpg".encode_utf16() {
        raw.extend_from_slice(&ch.to_le_bytes());
    }
    raw.extend_from_slice(&[0, 0]);
    assert_eq!(
        decode_transcoded_image_cache_bytes(&raw).as_deref(),
        Some(r"C:\Windows\Web\Wallpaper\img0.jpg")
    );
}

#[test]
fn pure_rust_zone_wallpaper_renderer_outputs_valid_png() {
    let dir = tempdir().unwrap();
    let out_path = dir.path().join("zones.png");
    let zones = vec![ZoneWallpaperRectSpec {
        x: 32,
        y: 32,
        width: 240,
        height: 180,
        accent_hex: "#6366f1".into(),
    }];

    render_zone_wallpaper_png(
        640,
        400,
        ZoneWallpaperTheme::ObsidianGrid,
        0.55,
        true,
        &zones,
        &out_path,
    )
    .expect("render png");

    let bytes = std::fs::read(&out_path).unwrap();
    assert!(bytes.len() > 200);
    assert_eq!(&bytes[0..8], b"\x89PNG\r\n\x1a\n");
}
