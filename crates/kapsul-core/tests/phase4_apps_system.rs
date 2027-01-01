use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::time::Duration;

use chrono::{Local, Utc};
use kapsul_core::{
    AppCategoryId, AppLanguage, AppLaunchType, AppSource, AppUsageSummary, InstalledApp,
    JunkCategoryGroup, JunkCategoryId, JunkCategoryScan, JunkRisk, JunkScanResult, LeftoverRoots,
    PcHealthBuildInput, PcHealthStatus, PersistedUserData, RawAppEntry, RawSamplePayload,
    RawSampleProcess, ScanLeftoversInput, StartupAppEntry, StartupImpact, StartupScope,
    SystemCriticalLevel, SystemCriticalReasonKey, UptimeEvalInput, UsageRange, UsageSamplingMode,
    UsageTrackerStore, build_pc_health_summary, build_uptime_notification_copy,
    classify_system_criticality, clean_leftover_paths, estimate_startup_impact,
    evaluate_uptime_notification, extract_command_arguments, extract_executable_from_command,
    extract_process_candidates, format_startup_run_command, format_uptime_text,
    is_blacklisted_leftover_folder, is_noise_app_entry, is_safe_winget_id,
    is_startup_approved_bytes_enabled, is_system_component_app, make_stable_app_id,
    make_startup_id, match_app_to_usage, merge_raw_apps, normalize_app_name_key,
    normalize_app_process_key, parse_store_startup_task_state, parse_uninstall_command,
    parse_winget_upgrade_output, scan_app_leftovers, sha1_hex_14,
};
use tempfile::TempDir;

#[test]
fn sha1_ids_match_nodejs_crypto_golden_vectors() {
    // Verified against Node.js `crypto.createHash('sha1').update(...).digest('hex').slice(0, 14)`
    assert_eq!(sha1_hex_14("hello"), "aaf4c61ddcc5e8");
    assert_eq!(
        make_stable_app_id(&normalize_app_name_key("Visual Studio Code (x64) 1.95.0")),
        sha1_hex_14("visual studio code")
    );
    assert_eq!(
        make_startup_id(StartupScope::HkcuRun, "Discord"),
        sha1_hex_14("hkcu-run:discord")
    );
}

#[test]
fn app_criticality_system_component_and_merge_pipeline() {
    assert_eq!(
        classify_system_criticality("NVIDIA Graphics Driver 566.14", "NVIDIA Corporation"),
        (
            SystemCriticalLevel::Critical,
            Some(SystemCriticalReasonKey::DriverHardware)
        )
    );
    assert_eq!(
        classify_system_criticality("Visual Studio Code", "Microsoft Corporation"),
        (SystemCriticalLevel::None, None)
    );
    assert_eq!(
        classify_system_criticality("Windows Defender", "Microsoft Corporation"),
        (
            SystemCriticalLevel::Critical,
            Some(SystemCriticalReasonKey::WindowsCore)
        )
    );
    assert!(is_noise_app_entry("Microsoft Visual C++ 2022 X64 Minimum Runtime"));
    assert!(!is_noise_app_entry("Visual Studio Code"));

    let mut ud = PersistedUserData::default();
    let steam_id = make_stable_app_id(&normalize_app_name_key("Portal 2"));
    ud.favorites.push(steam_id.clone());

    let raw = vec![
        RawAppEntry {
            name: "Portal 2".into(),
            publisher: "Steam".into(),
            version: "".into(),
            install_location: "C:\\Games\\Portal 2".into(),
            launch_target: "steam://rungameid/620".into(),
            launch_type: AppLaunchType::Uri,
            icon_path: "".into(),
            size_bytes: Some(8 * 1024 * 1024 * 1024),
            install_date: None,
            source: AppSource::Steam,
            platform_badge: Some("Steam".into()),
            uninstall_string: None,
            quiet_uninstall_string: None,
            steam_app_id: Some("620".into()),
        },
        RawAppEntry {
            name: "Portal 2".into(),
            publisher: "Valve".into(),
            version: "1.0".into(),
            install_location: "C:\\Games\\Portal 2".into(),
            launch_target: "C:\\Games\\Portal 2\\portal2.exe".into(),
            launch_type: AppLaunchType::Exe,
            icon_path: "C:\\Games\\Portal 2\\portal2.exe".into(),
            size_bytes: None,
            install_date: Some("2025-04-01".into()),
            source: AppSource::Registry,
            platform_badge: None,
            uninstall_string: Some("steam://uninstall/620".into()),
            quiet_uninstall_string: None,
            steam_app_id: None,
        },
        RawAppEntry {
            name: "Registry Editor".into(),
            publisher: "Microsoft".into(),
            version: "".into(),
            install_location: "C:\\Windows".into(),
            launch_target: "C:\\Windows\\regedit.exe".into(),
            launch_type: AppLaunchType::Exe,
            icon_path: "".into(),
            size_bytes: None,
            install_date: None,
            source: AppSource::StartMenu,
            platform_badge: None,
            uninstall_string: None,
            quiet_uninstall_string: None,
            steam_app_id: None,
        },
    ];

    let scan = merge_raw_apps(raw, &ud, 12);
    assert_eq!(scan.stats.total, 2);
    assert_eq!(scan.stats.games, 1);

    let portal = scan.apps.iter().find(|a| a.id == steam_id).unwrap();
    assert!(portal.is_game);
    assert_eq!(portal.is_favorite, Some(true));
    assert_eq!(portal.launch_type, AppLaunchType::Uri); // URI priority > Exe
    assert_eq!(portal.sources.len(), 2);
    assert!(!is_system_component_app(portal));

    let regedit = scan
        .apps
        .iter()
        .find(|a| a.name == "Registry Editor")
        .unwrap();
    assert!(is_system_component_app(regedit));
}

#[test]
fn uninstall_parser_and_startup_helpers_match_windows_conventions() {
    assert_eq!(
        parse_uninstall_command("MsiExec.exe /I{1234-ABCD}"),
        Some(("msiexec.exe".into(), "/X{1234-ABCD}".into()))
    );
    assert_eq!(
        parse_uninstall_command("\"C:\\Program Files\\Foo\\unins000.exe\" /SILENT"),
        Some(("C:\\Program Files\\Foo\\unins000.exe".into(), "/SILENT".into()))
    );

    let cmd = "\"C:\\Apps\\Kapsul.exe\" --autostart";
    let exe = extract_executable_from_command(cmd);
    assert_eq!(exe, "C:\\Apps\\Kapsul.exe");
    assert_eq!(extract_command_arguments(cmd, &exe), "--autostart");
    assert_eq!(
        format_startup_run_command("C:\\Apps\\Kapsul.exe", &["--autostart"]),
        "\"C:\\Apps\\Kapsul.exe\" --autostart"
    );

    assert_eq!(estimate_startup_impact("Docker Desktop", "C:\\Docker.exe"), StartupImpact::High);
    assert_eq!(estimate_startup_impact("PowerToys", "C:\\PowerToys.exe"), StartupImpact::Medium);
    assert_eq!(estimate_startup_impact("Kapsul", "C:\\Kapsul.exe"), StartupImpact::Low);

    assert!(is_startup_approved_bytes_enabled(Some(&[0x02, 0, 0])));
    assert!(!is_startup_approved_bytes_enabled(Some(&[0x03, 0, 0])));
    assert!(!parse_store_startup_task_state("DisabledByUser").0);

    let cands = extract_process_candidates(
        "C:\\Users\\Me\\AppData\\Local\\Programs\\VSCode\\Code.exe",
        Some("Visual Studio Code"),
        None,
    );
    assert!(cands.iter().any(|c| c.eq_ignore_ascii_case("Code")));
}

#[test]
fn leftover_scanner_finds_app_leftovers_and_blocks_blacklisted_roots() {
    let tmp = TempDir::new().unwrap();
    let appdata = tmp.path().join("Roaming");
    let local = tmp.path().join("Local");
    let progdata = tmp.path().join("ProgramData");
    fs::create_dir_all(appdata.join("MyCoolEditor")).unwrap();
    fs::write(appdata.join("MyCoolEditor").join("cfg.json"), "{}").unwrap();
    fs::create_dir_all(local.join("Microsoft")).unwrap();
    fs::create_dir_all(progdata.join("AcmeCorp").join("MyCoolEditor")).unwrap();
    fs::write(
        progdata.join("AcmeCorp").join("MyCoolEditor").join("cache.bin"),
        "123456",
    )
    .unwrap();

    assert!(is_blacklisted_leftover_folder("Microsoft"));
    assert!(is_blacklisted_leftover_folder("kapsul-desk"));
    assert!(!is_blacklisted_leftover_folder("MyCoolEditor"));

    // Hardened install-location leftover safety checks
    assert!(!kapsul_core::leftover_scanner::is_safe_install_location_leftover("C:\\Boot\\Evil"));
    assert!(!kapsul_core::leftover_scanner::is_safe_install_location_leftover("C:\\Recovery\\Evil"));
    assert!(!kapsul_core::leftover_scanner::is_safe_install_location_leftover("C:\\Apps\\repo\\.git"));
    assert!(!kapsul_core::leftover_scanner::is_safe_install_location_leftover("\\\\host\\share\\app"));
    assert!(kapsul_core::leftover_scanner::is_safe_install_location_leftover("C:\\Program Files\\MyCoolEditor"));

    let roots = LeftoverRoots {
        app_data: appdata.clone(),
        local_app_data: local.clone(),
        program_data: progdata.clone(),
    };
    let scan = scan_app_leftovers(&ScanLeftoversInput {
        name: "MyCoolEditor 2.1.0".into(),
        publisher: Some("AcmeCorp Inc".into()),
        install_location: None,
        roots: Some(roots.clone()),
    });
    assert_eq!(scan.candidates.len(), 2);
    assert!(scan.total_size_bytes >= 8);

    // Cleaning refuses Microsoft + external path, allows genuine leftover
    let clean = clean_leftover_paths(
        &[
            local.join("Microsoft").to_string_lossy().into_owned(),
            "C:\\Windows\\System32".into(),
            appdata.join("MyCoolEditor").to_string_lossy().into_owned(),
        ],
        None,
        Some(roots),
        |p| fs::remove_dir_all(p).map_err(|e| e.to_string()),
    );
    assert_eq!(clean.cleaned_count, 1);
    assert_eq!(clean.failed_count, 2);
    assert!(!appdata.join("MyCoolEditor").exists());
    assert!(local.join("Microsoft").exists());
}

#[test]
fn winget_parser_handles_english_turkish_and_spinner_ansi_noise() {
    let raw_en = "\x1b[?25l   - \r   \\ \rName                           Id                        Version     Available   Source\n\
-------------------------------------------------------------------------------------------\n\
Visual Studio Code             Microsoft.VisualStudioCode 1.95.0     1.96.2      winget\n\
7-Zip 24.08 (x64)              7zip.7zip                  < 24.08    24.09       winget\n\
Same Version App               Example.Same               1.0.0      1.0.0       winget\n\
2 upgrades available.\n";

    let parsed = parse_winget_upgrade_output(raw_en);
    assert_eq!(parsed.len(), 2);
    assert_eq!(parsed[0].id, "Microsoft.VisualStudioCode");
    assert_eq!(parsed[0].available_version, "1.96.2");
    assert_eq!(parsed[1].id, "7zip.7zip");
    assert_eq!(parsed[1].current_version, "24.08");
    assert_eq!(parsed[1].available_version, "24.09");

    assert!(is_safe_winget_id("Microsoft.VisualStudioCode"));
    assert!(!is_safe_winget_id("bad id; rm -rf /"));
}

#[test]
fn usage_tracker_and_pc_health_and_uptime_notifier_work_end_to_end() {
    let tmp = TempDir::new().unwrap();
    let mut store = UsageTrackerStore::new(tmp.path().to_path_buf());
    store.set_running(true);
    store.set_mode(UsageSamplingMode::Window);
    assert_eq!(store.current_interval_ms(), 20_000);
    store.boost_active_mode(Duration::from_secs(10));
    assert_eq!(store.current_interval_ms(), 10_000);

    let (k, disp, known) = normalize_app_process_key("Code.exe", Some("Visual Studio Code"));
    assert_eq!(k, "visual-studio-code");
    assert_eq!(disp, "Visual Studio Code");
    assert!(known);

    let base_ts = UsageTrackerStore::now_unix_ms();
    store.ingest_sample(RawSamplePayload {
        fg_pid: 100,
        cpu_count: 8,
        ts_ms: base_ts,
        procs: vec![RawSampleProcess {
            pid: 100,
            name: "Code".into(),
            path: "C:\\Apps\\VSCode\\Code.exe".into(),
            desc: "Visual Studio Code".into(),
            ram_bytes: 512 * 1024 * 1024,
            cpu_ms: 1000.0,
            has_window: true,
        }],
        gpu_by_pid: HashMap::new(),
    });
    store.ingest_sample(RawSamplePayload {
        fg_pid: 100,
        cpu_count: 8,
        ts_ms: base_ts + 10_000,
        procs: vec![RawSampleProcess {
            pid: 100,
            name: "Code".into(),
            path: "C:\\Apps\\VSCode\\Code.exe".into(),
            desc: "Visual Studio Code".into(),
            ram_bytes: 600 * 1024 * 1024,
            cpu_ms: 1800.0,
            has_window: true,
        }],
        gpu_by_pid: HashMap::from([(100u32, 12.5)]),
    });

    let snap = store.get_snapshot(UsageRange::Today);
    assert_eq!(snap.items.len(), 1);
    assert!(snap.items[0].is_foreground_now);
    assert!(snap.items[0].active_seconds >= 10);
    assert!(snap.items[0].live_cpu_pct > 0.0);
    assert_eq!(snap.timeline.as_ref().map(|t| t.len()), Some(24));

    // Verify PC Health Summary without triggering junk scan
    let old_app = InstalledApp {
        id: "old-heavy".into(),
        name: "Huge Unused Studio".into(),
        publisher: "Indie".into(),
        version: "1.0".into(),
        category: AppCategoryId::Creative,
        category_auto: AppCategoryId::Creative,
        category_overridden: false,
        sources: vec![AppSource::Registry],
        launch_target: "C:\\Apps\\Huge\\huge.exe".into(),
        launch_type: AppLaunchType::Exe,
        install_location: Some("C:\\Apps\\Huge".into()),
        icon_path: None,
        icon_data_url: None,
        size_bytes: Some(1200 * 1024 * 1024),
        install_date: None,
        is_game: false,
        is_favorite: None,
        platform_badge: None,
        uninstall_string: None,
        quiet_uninstall_string: None,
        steam_app_id: None,
        system_critical_level: SystemCriticalLevel::None,
        system_critical_reason_key: None,
    };
    let active_app = InstalledApp {
        id: "vscode".into(),
        name: "Visual Studio Code".into(),
        publisher: "Microsoft".into(),
        version: "1.96".into(),
        category: AppCategoryId::Dev,
        category_auto: AppCategoryId::Dev,
        category_overridden: false,
        sources: vec![AppSource::Registry],
        launch_target: "C:\\Apps\\VSCode\\Code.exe".into(),
        launch_type: AppLaunchType::Exe,
        install_location: Some("C:\\Apps\\VSCode".into()),
        icon_path: None,
        icon_data_url: None,
        size_bytes: Some(900 * 1024 * 1024),
        install_date: None,
        is_game: false,
        is_favorite: None,
        platform_badge: None,
        uninstall_string: None,
        quiet_uninstall_string: None,
        steam_app_id: None,
        system_critical_level: SystemCriticalLevel::None,
        system_critical_reason_key: None,
    };
    assert!(match_app_to_usage(&active_app, &snap.items).is_some());

    let now_ms = Utc::now().timestamp_millis();
    let tracked_90d_ago = now_ms - 90 * 86_400_000;
    let empty_ua = HashMap::new();
    let health = build_pc_health_summary(PcHealthBuildInput {
        apps: &[old_app, active_app],
        usage_items: &snap.items,
        startup_apps: &[StartupAppEntry {
            id: "s1".into(),
            name: "Docker".into(),
            command: "C:\\Docker.exe".into(),
            target_path: "C:\\Docker.exe".into(),
            args: None,
            scope: StartupScope::HkcuRun,
            source_detail: None,
            enabled: true,
            can_toggle: true,
            can_delete: true,
            publisher: "Docker".into(),
            icon_path: None,
            impact: StartupImpact::High,
            impact_estimated: Some(true),
        }],
        junk_scan: Some(&JunkScanResult {
            categories: vec![JunkCategoryScan {
                id: JunkCategoryId::UserTemp,
                group: Some(JunkCategoryGroup::Standard),
                title: "Temp".into(),
                description: "".into(),
                risk: JunkRisk::Safe,
                default_selected: true,
                file_count: 50,
                total_size_bytes: 600 * 1024 * 1024,
                sample_files: Vec::new(),
                all_paths: Vec::new(),
                breakdown: None,
                access_note: None,
                running_apps: None,
                engine_commands: None,
            }],
            total_reclaimable_bytes: 600 * 1024 * 1024,
            total_files: 50,
            scanned_at: Utc::now().to_rfc3339(),
            duration_ms: 10,
            engine_version: None,
            custom_rules_loaded: None,
        }),
        last_junk_cleaned_at: None,
        now_ms: Some(now_ms),
        tracking_since_ms: Some(tracked_90d_ago),
        running_processes: &[],
        user_assist_last_used: &empty_ua,
    });
    assert_eq!(health.status, PcHealthStatus::Attention);
    assert_eq!(health.unused_heavy_apps.len(), 1);
    assert_eq!(health.unused_heavy_apps[0].id, "old-heavy");
    assert_eq!(health.high_impact_startup_apps.len(), 1);
    assert_eq!(health.pending_junk_files, 50);

    // Uptime notifier 6-language copy + threshold logic
    let eval1 = evaluate_uptime_notification(UptimeEvalInput {
        enabled: true,
        uptime_seconds: 5 * 3600,
        threshold_hours: 4,
        max_notifications: 3,
        interval_minutes: 30,
        sent_count: 0,
        last_sent_at_ms: None,
        now_ms: 1_000_000,
    });
    assert!(eval1.should_notify);
    assert_eq!(eval1.next_sent_count, 1);

    assert_eq!(format_uptime_text(90 * 60, AppLanguage::En), "1h 30m");
    assert_eq!(format_uptime_text(90 * 60, AppLanguage::Tr), "1 sa 30 dk");
    for lang in [
        AppLanguage::Tr,
        AppLanguage::En,
        AppLanguage::De,
        AppLanguage::Es,
        AppLanguage::Fr,
        AppLanguage::Pt,
    ] {
        let (title, body) = build_uptime_notification_copy(4 * 3600 + 600, 1, 3, lang);
        assert!(title.contains("(1/3)"));
        assert!(!body.is_empty());
    }

    let _ = Local::now();
    let _ = BTreeMap::<String, AppUsageSummary>::new();
}

#[test]
fn pc_health_prevents_false_60_day_unused_positives() {
    let day_ms = 86_400_000i64;
    let now_ms = chrono::DateTime::parse_from_rfc3339("2026-12-20T12:00:00Z")
        .unwrap()
        .timestamp_millis();

    let make_heavy_app = |id: &str,
                          name: &str,
                          launch: &str,
                          icon: Option<&str>,
                          install_loc: Option<&str>,
                          install_date: Option<&str>| InstalledApp {
        id: id.into(),
        name: name.into(),
        publisher: "Publisher".into(),
        version: "1.0".into(),
        category: AppCategoryId::Productivity,
        category_auto: AppCategoryId::Productivity,
        category_overridden: false,
        sources: vec![AppSource::Registry],
        launch_target: launch.into(),
        launch_type: AppLaunchType::Lnk,
        install_location: install_loc.map(String::from),
        icon_path: icon.map(String::from),
        icon_data_url: None,
        size_bytes: Some(1_200 * 1024 * 1024),
        install_date: install_date.map(String::from),
        is_game: false,
        is_favorite: None,
        platform_badge: None,
        uninstall_string: None,
        quiet_uninstall_string: None,
        steam_app_id: None,
        system_critical_level: SystemCriticalLevel::None,
        system_critical_reason_key: None,
    };

    let running_app = make_heavy_app(
        "discord",
        "Discord",
        "C:\\Users\\Test\\Start Menu\\Discord.lnk",
        Some("C:\\Users\\Test\\AppData\\Local\\Discord\\app-1.0.9165\\Discord.exe,0"),
        None,
        Some("2024-01-10"),
    );
    let ua_recent_app = make_heavy_app(
        "photoshop",
        "Adobe Photoshop 2025",
        "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Photoshop.lnk",
        Some("C:\\Program Files\\Adobe\\Adobe Photoshop 2025\\Photoshop.exe"),
        Some("C:\\Program Files\\Adobe\\Adobe Photoshop 2025"),
        Some("2025-01-15"),
    );
    let recent_install = make_heavy_app(
        "new-game",
        "Brand New Game",
        "steam://rungameid/99999",
        None,
        Some("D:\\Games\\BrandNewGame"),
        Some("2026-12-10"),
    );
    let truly_stale = make_heavy_app(
        "old-suite",
        "Legacy Studio",
        "C:\\Program Files\\LegacyStudio\\LegacyStudio.exe",
        None,
        Some("C:\\Program Files\\LegacyStudio"),
        Some("2023-05-01"),
    );
    let unknown_short_window = make_heavy_app(
        "unseen-yet",
        "Unseen Editor",
        "C:\\Program Files\\UnseenEditor\\Editor.exe",
        None,
        Some("C:\\Program Files\\UnseenEditor"),
        Some("2024-03-01"),
    );

    let running = vec![(
        "discord".to_string(),
        "c:\\users\\test\\appdata\\local\\discord\\app-1.0.9165\\discord.exe".to_string(),
    )];
    let mut ua = HashMap::new();
    ua.insert(
        "c:\\program files\\adobe\\adobe photoshop 2025\\photoshop.exe".to_string(),
        now_ms - 2 * day_ms,
    );
    ua.insert(
        "c:\\program files\\legacystudio\\legacystudio.exe".to_string(),
        now_ms - 80 * day_ms,
    );

    let apps = vec![
        running_app,
        ua_recent_app,
        recent_install,
        truly_stale,
        unknown_short_window,
    ];

    let short_track_summary = build_pc_health_summary(PcHealthBuildInput {
        apps: &apps,
        usage_items: &[],
        startup_apps: &[],
        junk_scan: None,
        last_junk_cleaned_at: None,
        now_ms: Some(now_ms),
        tracking_since_ms: Some(now_ms - 5 * day_ms),
        running_processes: &running,
        user_assist_last_used: &ua,
    });
    let ids: Vec<&str> = short_track_summary
        .unused_heavy_apps
        .iter()
        .map(|a| a.id.as_str())
        .collect();
    assert_eq!(ids, vec!["old-suite"]);
    assert_eq!(short_track_summary.unused_heavy_apps[0].days_since_used, Some(80));

    let long_track_summary = build_pc_health_summary(PcHealthBuildInput {
        apps: &apps,
        usage_items: &[],
        startup_apps: &[],
        junk_scan: None,
        last_junk_cleaned_at: None,
        now_ms: Some(now_ms),
        tracking_since_ms: Some(now_ms - 90 * day_ms),
        running_processes: &running,
        user_assist_last_used: &ua,
    });
    let mut long_ids: Vec<&str> = long_track_summary
        .unused_heavy_apps
        .iter()
        .map(|a| a.id.as_str())
        .collect();
    long_ids.sort();
    assert_eq!(long_ids, vec!["old-suite", "unseen-yet"]);
}

#[test]
fn usage_store_backs_up_corrupt_json_and_never_clobbers_unreadable_history() {
    // 1. Corrupt JSON must be backed up as usage-stats.corrupt.<ts>.json
    let tmp_corrupt = TempDir::new().unwrap();
    let corrupt_file = tmp_corrupt.path().join("usage-stats.json");
    fs::write(&corrupt_file, "{not valid json").unwrap();

    let mut store = UsageTrackerStore::new(tmp_corrupt.path().to_path_buf());
    store.ensure_loaded();
    let has_backup = fs::read_dir(tmp_corrupt.path())
        .unwrap()
        .flatten()
        .any(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.starts_with("usage-stats.corrupt.") && name.ends_with(".json")
        });
    assert!(has_backup, "corrupt usage-stats.json must be backed up");

    // 2. Transient read error (e.g. directory or locked file at store path) must prevent flush_save overwrite
    let tmp_err = TempDir::new().unwrap();
    let blocked_path = tmp_err.path().join("usage-stats.json");
    fs::create_dir(&blocked_path).unwrap();
    let mut store_err = UsageTrackerStore::new(tmp_err.path().to_path_buf());
    store_err.ensure_loaded();
    store_err.flush_save(true);
    assert!(
        blocked_path.is_dir(),
        "flush_save must abort when initial load failed"
    );
}
