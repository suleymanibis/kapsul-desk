use kapsul_core::{WallpaperObjectFit, ZoneWallpaperTheme};
use kapsul_win32::file_ops::{
    resolve_long_path_win32, schedule_delete_on_reboot_win32, trash_paths_batch_win32,
    trash_single_path_win32,
};
use kapsul_win32::paths::expand_windows_env_vars;
use kapsul_win32::power_events::install_frameless_sysmenu_guard;
use kapsul_win32::wallpaper::{
    WallpaperWatcher, ZoneWallpaperRectSpec, decode_transcoded_image_cache_bytes,
    make_solid_color_svg_data_url, map_wallpaper_style_to_object_fit, parse_windows_rgb_to_hex,
    render_zone_wallpaper_png,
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

#[test]
fn resolve_long_path_and_trash_safety_guards() {
    let dir = tempdir().unwrap();
    let long_sub = dir.path().join("LongFolderNameWithSpaces 2026");
    std::fs::create_dir_all(&long_sub).unwrap();
    let resolved = resolve_long_path_win32(&long_sub);
    assert!(resolved.is_dir());
    assert!(
        resolved
            .to_string_lossy()
            .ends_with("LongFolderNameWithSpaces 2026")
    );

    // If TEMP contains an 8.3 short component (~), resolve_long_path_win32 should expand it cleanly
    if let Some(raw_temp) = std::env::var_os("TEMP") {
        let p = std::path::PathBuf::from(raw_temp);
        let expanded = resolve_long_path_win32(&p);
        assert!(expanded.is_dir());
        assert!(!expanded.to_string_lossy().contains('~'));
    }

    // Protected paths MUST always be rejected by trash_single_path_win32
    assert!(trash_single_path_win32("C:\\Windows\\win.ini").is_err());
    assert!(trash_single_path_win32("\\\\?\\C:\\Windows\\System32\\cmd.exe").is_err());

    // Symlink / NTFS junction MUST be rejected without deleting its target
    #[cfg(windows)]
    {
        let target_dir = dir.path().join("junction_target");
        std::fs::create_dir_all(&target_dir).unwrap();
        let target_file = target_dir.join("keep.txt");
        std::fs::write(&target_file, b"keep").unwrap();

        let junction = dir.path().join("test_junction");
        let status = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &junction.to_string_lossy(),
                &target_dir.to_string_lossy(),
            ])
            .status();
        if status.map(|s| s.success()).unwrap_or(false) {
            assert!(trash_single_path_win32(&junction.to_string_lossy()).is_err());
            assert!(target_file.exists());
            let _ = std::fs::remove_dir(&junction);
        }
    }
}

#[test]
fn env_var_expansion_and_batch_trash_rejection_guards() {
    let profile = std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\Users\\Default".into());
    // Unpaired leading % must NOT swallow the following %USERPROFILE%
    let expanded = expand_windows_env_vars("100% %USERPROFILE%\\app.exe");
    assert_eq!(expanded, format!("100% {profile}\\app.exe"));

    // Case-insensitive lookup and unknown variable preservation
    let mixed = expand_windows_env_vars("%userprofile%\\%KAPSUL_NONEXISTENT_VAR_999%\\bin");
    assert_eq!(mixed, format!("{profile}\\%KAPSUL_NONEXISTENT_VAR_999%\\bin"));

    // trash_paths_batch_win32 must report false when relative or protected paths are rejected
    assert!(!trash_paths_batch_win32(&["relative\\file.txt".into()]));
    assert!(!trash_paths_batch_win32(&["C:\\Windows\\win.ini".into()]));

    // schedule_delete_on_reboot_win32 must reject relative and protected paths
    assert_eq!(
        schedule_delete_on_reboot_win32(&[
            "relative\\locked.tmp".into(),
            "C:\\Windows\\win.ini".into(),
        ]),
        0
    );

    // install_frameless_sysmenu_guard must reject null or foreign/invalid HWNDs
    assert!(!install_frameless_sysmenu_guard(0));
    assert!(!install_frameless_sysmenu_guard(0x1234));
}

#[test]
fn wallpaper_watcher_stops_immediately_via_condvar_and_renderer_handles_extreme_rects() {
    let mut watcher = WallpaperWatcher::new();
    watcher.start(|_| {});
    let start = std::time::Instant::now();
    watcher.stop();
    assert!(
        start.elapsed() < std::time::Duration::from_secs(1),
        "WallpaperWatcher::stop should wake Condvar immediately instead of sleeping 3s"
    );

    let dir = tempdir().unwrap();
    let out = dir.path().join("extreme.png");
    let zones = vec![ZoneWallpaperRectSpec {
        x: 100,
        y: 100,
        width: i32::MAX,
        height: i32::MAX,
        accent_hex: "#ffffff".into(),
    }];
    render_zone_wallpaper_png(
        640,
        400,
        ZoneWallpaperTheme::ObsidianGrid,
        0.5,
        false,
        &zones,
        &out,
    )
    .expect("saturating_add prevents i32 overflow");
    assert!(out.is_file());
}
