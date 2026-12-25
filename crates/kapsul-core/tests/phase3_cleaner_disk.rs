use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use kapsul_core::{
    CleanerActionSpec, CleanerEnvPaths, CleanerExecutionOptions, CleanerHost,
    CleanerRuleDefinition, CleanerSearchMode, CleanerWorker, DiskAnalyzeOptions,
    JunkActionCommandKind, JunkCategoryGroup, JunkCategoryId, JunkCleanMode, JunkRisk,
    JunkScanOptions, ONE_HOUR_MS, RecycleBinInfo, StaleNodeModulesOptions, WinregKeyInfo,
    analyze_duplicates_and_large_files, build_cleaner_definitions,
    build_cleaner_definitions_with_options, clean_stale_node_modules, discover_action_commands,
    execute_ini_prune, execute_json_prune, execute_shred_file, execute_sqlite_vacuum,
    execute_truncate_file, inspect_sqlite_free_space, is_allowed_windows_walk_root,
    is_protected_path, is_protected_registry_path, is_safe_regex_pattern,
    is_safe_steam_redist_path, is_symlink_or_reparse_point, load_custom_cleaner_rules,
    matches_whitelist, prune_ini_content, scan_stale_node_modules, trash_analyzed_files,
};
use regex::Regex;
use rusqlite::Connection;
use tempfile::TempDir;

struct MockCleanerHost {
    running: HashSet<String>,
    trashed: Mutex<Vec<String>>,
    reboot_queued: Mutex<Vec<String>>,
    reg_deleted: Mutex<Vec<String>>,
    reg_count: usize,
}

impl Default for MockCleanerHost {
    fn default() -> Self {
        Self {
            running: HashSet::new(),
            trashed: Mutex::new(Vec::new()),
            reboot_queued: Mutex::new(Vec::new()),
            reg_deleted: Mutex::new(Vec::new()),
            reg_count: 2,
        }
    }
}

impl CleanerHost for MockCleanerHost {
    fn detect_running_processes(&self) -> HashSet<String> {
        self.running.clone()
    }

    fn scan_recycle_bin(&self) -> RecycleBinInfo {
        RecycleBinInfo::default()
    }

    fn empty_recycle_bin(&self) -> Result<(), String> {
        Ok(())
    }

    fn trash_paths_batch(&self, paths: &[String]) -> bool {
        let mut guard = self.trashed.lock().unwrap();
        for p in paths {
            if fs::remove_file(p).is_ok() || fs::remove_dir(p).is_ok() {
                guard.push(p.clone());
            }
        }
        true
    }

    fn trash_single_path(&self, path: &str) -> Result<(), String> {
        if fs::remove_file(path).is_ok() || fs::remove_dir(path).is_ok() {
            self.trashed.lock().unwrap().push(path.to_string());
            Ok(())
        } else {
            Err("failed".into())
        }
    }

    fn schedule_delete_on_reboot(&self, paths: &[String]) -> usize {
        let mut g = self.reboot_queued.lock().unwrap();
        g.extend(paths.iter().cloned());
        paths.len()
    }

    fn inspect_winreg_key(&self, reg_path: &str, _value_name: Option<&str>) -> WinregKeyInfo {
        if is_protected_registry_path(reg_path) {
            return WinregKeyInfo::default();
        }
        WinregKeyInfo {
            exists: self.reg_count > 0,
            value_count: self.reg_count,
        }
    }

    fn delete_winreg(&self, reg_path: &str, _value_name: Option<&str>) -> Result<(), String> {
        if is_protected_registry_path(reg_path) {
            return Err("Protected registry path blocked.".into());
        }
        self.reg_deleted.lock().unwrap().push(reg_path.to_string());
        Ok(())
    }
}

fn mock_env_paths(root: &std::path::Path) -> CleanerEnvPaths {
    CleanerEnvPaths {
        home: root.join("home"),
        local_app_data: root.join("local"),
        local_low: root.join("locallow"),
        app_data: root.join("roaming"),
        user_temp: root.join("temp"),
        extra_user_temp_dirs: Vec::new(),
        win_root: PathBuf::from("C:\\Windows"),
        downloads: root.join("downloads"),
        desktop: root.join("desktop"),
        cleaners_dir: root.join("cleaners"),
        program_files: PathBuf::from("C:\\Program Files"),
        program_files_x86: PathBuf::from("C:\\Program Files (x86)"),
    }
}

#[test]
fn registry_allowlist_and_steam_redist_and_whitelist_guards() {
    assert!(is_protected_registry_path(
        "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run"
    ));
    assert!(is_protected_registry_path(
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU\\..\\..\\Run"
    ));
    assert!(is_protected_registry_path(
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
    ));
    assert!(!is_protected_registry_path(
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU"
    ));
    assert!(!is_protected_registry_path(
        "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths"
    ));

    assert!(is_safe_steam_redist_path(
        "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Portal\\_CommonRedist\\DirectX\\setup.cab"
    ));
    assert!(!is_safe_steam_redist_path(
        "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Portal\\portal.exe"
    ));

    assert!(matches_whitelist(
        "C:\\Temp\\foo.log",
        &["C:\\Temp\\*****foo*.log".into()]
    ));
    assert!(!matches_whitelist(
        "C:\\Temp\\foo.log",
        &["\0bad".into(), "*".repeat(300)]
    ));
}

#[test]
fn direct_executors_block_protected_paths() {
    assert!(!execute_shred_file(std::path::Path::new("\\\\?\\C:\\Windows\\System32\\cmd.exe")).ok);
    assert!(!execute_truncate_file(std::path::Path::new("C:\\Windows\\explorer.exe")).ok);
    assert!(
        !execute_json_prune(
            std::path::Path::new("C:\\Windows\\System32\\config.json"),
            &["a".into()]
        )
        .ok
    );
    assert!(!execute_ini_prune(std::path::Path::new("C:\\Windows\\win.ini"), "fonts", None).ok);
    assert!(
        !execute_sqlite_vacuum(std::path::Path::new("C:\\Windows\\System32\\test.sqlite")).ok
    );
}

#[test]
fn sqlite_vacuum_json_prune_ini_prune_truncate_and_shred_work_end_to_end() {
    let tmp = TempDir::new().unwrap();
    let dir = tmp.path();

    // 1. SQLite VACUUM real freelist compaction
    let db_path = dir.join("browser_history.sqlite");
    {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, body TEXT);
             BEGIN;",
        )
        .unwrap();
        let big = "x".repeat(4096);
        for i in 0..80 {
            conn.execute("INSERT INTO urls VALUES (?1, ?2, ?3)", (i, "https://example.com", &big))
                .unwrap();
        }
        conn.execute_batch("COMMIT; DELETE FROM urls;").unwrap();
    }
    let info = inspect_sqlite_free_space(&db_path);
    assert!(info.is_valid_sqlite);
    assert!(info.freelist_pages > 0);
    assert!(info.reclaimable_bytes >= 4096);

    let vac = execute_sqlite_vacuum(&db_path);
    assert!(vac.ok);
    assert!(vac.freed_bytes > 0);
    let after_info = inspect_sqlite_free_space(&db_path);
    assert_eq!(after_info.freelist_pages, 0);

    // 2. JSON prune + prototype-pollution rejection
    let json_path = dir.join("prefs.json");
    fs::write(
        &json_path,
        r#"{"keep":1,"nested":{"recent":["a","b"],"safe":true}}"#,
    )
    .unwrap();
    let proto = execute_json_prune(&json_path, &["__proto__.polluted".into(), "constructor".into()]);
    assert!(proto.ok);
    assert_eq!(proto.freed_bytes, 0);

    let pruned = execute_json_prune(&json_path, &["nested.recent".into()]);
    assert!(pruned.ok);
    let text = fs::read_to_string(&json_path).unwrap();
    assert!(!text.contains("recent"));
    assert!(text.contains("\"safe\": true"));

    // 3. INI prune preserving CRLF and sibling keys
    let ini_raw = "[General]\r\nkeep=1\r\n[Recent]\r\nfile1=a\r\nfile2=b\r\n[Other]\r\nx=2\r\n";
    let key_pruned = prune_ini_content(ini_raw, "Recent", Some("file1"));
    assert!(key_pruned.changed);
    assert!(!key_pruned.content.contains("file1"));
    assert!(key_pruned.content.contains("file2=b"));
    assert!(key_pruned.content.contains("\r\n"));

    let ini_path = dir.join("app.ini");
    fs::write(&ini_path, ini_raw).unwrap();
    let ini_exec = execute_ini_prune(&ini_path, "Recent", None);
    assert!(ini_exec.ok);
    assert!(ini_exec.freed_bytes > 0);
    let ini_after = fs::read_to_string(&ini_path).unwrap();
    assert!(!ini_after.contains("[Recent]"));
    assert!(ini_after.contains("[Other]"));

    // 4. Truncate in-place
    let log_path = dir.join("app.log");
    fs::write(&log_path, "LINE1\nLINE2\nLINE3\n").unwrap();
    let trunc = execute_truncate_file(&log_path);
    assert!(trunc.ok);
    assert_eq!(trunc.freed_bytes, 18);
    assert_eq!(fs::metadata(&log_path).unwrap().len(), 0);

    // 5. Cryptographic Shred
    let secret_path = dir.join("secret.tmp");
    fs::write(&secret_path, vec![0xABu8; 8192]).unwrap();
    let shred = execute_shred_file(&secret_path);
    assert!(shred.ok);
    assert_eq!(shred.freed_bytes, 8192);
    assert!(!secret_path.exists());
    // Zero leftover .kshred temp files
    let leftover: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains(".kshred-"))
        .collect();
    assert!(leftover.is_empty());
}

#[test]
fn custom_cleaner_rules_reject_malformed_redos_protected_and_keep_valid() {
    let tmp = TempDir::new().unwrap();
    let rule_dir = tmp.path().join("sandbox");
    let custom_dir = tmp.path().join("cleaners");
    fs::create_dir_all(&rule_dir).unwrap();
    fs::create_dir_all(&custom_dir).unwrap();

    fs::write(custom_dir.join("broken.json"), "{ invalid json !!!").unwrap();
    fs::write(custom_dir.join("primitive.json"), "\"just-a-string\"").unwrap();
    fs::write(
        custom_dir.join("mixed.json"),
        serde_json::json!([
            { "label": "UnknownEnv", "search": "walk.files", "command": "delete", "path": "%NONEXISTENT_VAR_999%\\cache" },
            { "label": "RelativePath", "search": "walk.files", "command": "delete", "path": "relative\\folder" },
            { "label": "ExtendedSys32", "search": "walk.files", "command": "delete", "path": "\\\\?\\C:\\Windows\\System32" },
            { "label": "WinIni", "search": "file", "command": "delete", "path": "C:\\Windows\\win.ini" },
            { "label": "ReDoSRule", "search": "walk.files", "command": "delete", "path": rule_dir.to_string_lossy(), "regex": "(a+)+$" },
            { "label": "BadRegex", "search": "walk.files", "command": "delete", "path": rule_dir.to_string_lossy(), "regex": "[unclosed" },
            { "label": "BadGlob", "search": "glob", "command": "delete", "path": rule_dir.to_string_lossy(), "globPattern": "..\\*.txt" },
            { "label": "BadSearch", "search": "unknown", "command": "delete", "path": rule_dir.to_string_lossy() },
            {
                "targetCategoryId": "app-caches",
                "label": "ValidJsonPrune",
                "search": "file",
                "command": "json-prune",
                "path": rule_dir.join("prefs.json").to_string_lossy(),
                "jsonKeys": ["__proto__.polluted", "constructor.prototype.x", "recentFiles"]
            }
        ])
        .to_string(),
    )
    .unwrap();

    let env = mock_env_paths(tmp.path());
    let (by_cat, count) = load_custom_cleaner_rules(&custom_dir, &env);
    assert_eq!(count, 1);
    let list = by_cat.get(&JunkCategoryId::AppCaches).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].label.as_deref(), Some("ValidJsonPrune"));
    assert_eq!(list[0].json_keys.as_deref(), Some(&["recentFiles".to_string()][..]));

    // Verify sqlite-vacuum is in Advanced group and disabled by default
    let (defs, _) = build_cleaner_definitions(&env);
    assert_eq!(defs.len(), 14);
    let vac_def = defs.iter().find(|d| d.id == JunkCategoryId::SqliteVacuum).unwrap();
    assert_eq!(vac_def.group, JunkCategoryGroup::Advanced);
    assert!(!vac_def.default_selected);
}

#[test]
fn cleaner_worker_handles_exclusive_locked_files_and_reboot_deferral() {
    let tmp = TempDir::new().unwrap();
    let sandbox = tmp.path().join("locked-sandbox");
    fs::create_dir_all(&sandbox).unwrap();

    let locked_file = sandbox.join("in-use.tmp");
    let free_file = sandbox.join("free.tmp");
    fs::write(&locked_file, "LOCKED_CONTENT_1234").unwrap();
    fs::write(&free_file, "FREE_CONTENT_5678").unwrap();

    // Hold a genuine Windows exclusive file lock (share_mode = 0)
    #[cfg(windows)]
    let _exclusive_handle = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&locked_file)
            .unwrap()
    };

    let host = MockCleanerHost::default();
    let worker = CleanerWorker::new();
    let env = mock_env_paths(tmp.path());

    let def = CleanerRuleDefinition {
        id: JunkCategoryId::UserTemp,
        group: JunkCategoryGroup::Standard,
        title: "Locked Test".into(),
        description: "Locked Test".into(),
        risk: JunkRisk::Safe,
        default_selected: true,
        running_processes: Vec::new(),
        actions: vec![CleanerActionSpec {
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![sandbox.to_string_lossy().into_owned()],
            regex: Some(Regex::new(r"(?i)\.tmp$").unwrap()),
            ..Default::default()
        }],
        custom_rule_source: None,
    };

    let scan = worker.preview_all(&host, &env, &[], Some(vec![def]));
    assert_eq!(scan.total_files, 2);

    let res = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Permanent,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: true,
            },
            None,
        )
        .unwrap();

    assert_eq!(res.cleaned_files, 1);
    assert!(!free_file.exists());
    #[cfg(windows)]
    {
        assert_eq!(res.failed_files, 1);
        assert_eq!(res.deferred_to_reboot, Some(1));
        assert!(locked_file.exists());
        assert!(!execute_shred_file(&locked_file).ok);
        assert!(!execute_truncate_file(&locked_file).ok);
    }
}

#[test]
fn handles_very_long_paths_without_crashing() {
    let tmp = TempDir::new().unwrap();
    let base = tmp.path().join("longpath-root");
    fs::create_dir_all(&base).unwrap();
    let sibling = base.join("normal-sibling.tmp");
    fs::write(&sibling, "NORMAL").unwrap();

    let seg = format!("segment_{}", "x".repeat(45));
    let deep = base.join(&seg).join(&seg).join(&seg).join(&seg).join(&seg);
    assert!(deep.to_string_lossy().len() > 260);
    let ext_deep = PathBuf::from(format!("\\\\?\\{}", deep.display()));
    let _ = fs::create_dir_all(&ext_deep);
    let _ = fs::write(ext_deep.join("deep.tmp"), "DEEP");

    let host = MockCleanerHost::default();
    let (cmds, _) = discover_action_commands(
        JunkCategoryId::UserTemp,
        &CleanerActionSpec {
            search: CleanerSearchMode::WalkAll,
            command: JunkActionCommandKind::Delete,
            paths: vec![base.to_string_lossy().into_owned()],
            max_depth: Some(12),
            ..Default::default()
        },
        &host,
    );
    assert!(cmds.iter().any(|c| c.name == "normal-sibling.tmp"));
    assert!(
        cmds.iter().any(|c| c.name == "deep.tmp"),
        "deep >260 char file should be discovered cleanly"
    );

    let worker = CleanerWorker::new();
    let env = mock_env_paths(tmp.path());
    let def = CleanerRuleDefinition {
        id: JunkCategoryId::UserTemp,
        group: JunkCategoryGroup::Standard,
        title: "Long Path Test".into(),
        description: "Long Path Test".into(),
        risk: JunkRisk::Safe,
        default_selected: true,
        running_processes: Vec::new(),
        actions: vec![CleanerActionSpec {
            search: CleanerSearchMode::WalkAll,
            command: JunkActionCommandKind::Delete,
            paths: vec![base.to_string_lossy().into_owned()],
            max_depth: Some(12),
            ..Default::default()
        }],
        custom_rule_source: None,
    };
    let _ = worker.preview_all(&host, &env, &[], Some(vec![def]));
    let res = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Permanent,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: false,
            },
            None,
        )
        .unwrap();
    assert_eq!(res.failed_files, 0);
    assert!(!sibling.exists());
    assert!(!ext_deep.join("deep.tmp").exists());
    assert!(!ext_deep.exists());
}

#[test]
fn disk_analyzer_3_stage_duplicates_large_files_and_stale_node_modules() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path().join("disk-root");
    let sub = root.join("sub");
    fs::create_dir_all(&sub).unwrap();

    // Two identical 200 KB files (>128 KB so Stage 3 full SHA-256 executes)
    let mut payload = vec![0x42u8; 200 * 1024];
    payload[100_000] = 0x99;
    let f1 = root.join("orig.bin");
    let f2 = sub.join("copy.bin");
    let mut f3_payload = payload.clone();
    f3_payload[100_000] = 0x77; // Same head & tail 64 KB, different middle byte!
    let f3 = root.join("different-mid.bin");

    let mut file1 = File::create(&f1).unwrap();
    file1.write_all(&payload).unwrap();
    drop(file1);
    fs::write(&f2, &payload).unwrap();
    fs::write(&f3, &f3_payload).unwrap();

    let analysis = analyze_duplicates_and_large_files(&DiskAnalyzeOptions {
        roots: vec![root.to_string_lossy().into_owned()],
        min_duplicate_bytes: Some(1024),
        min_large_file_bytes: Some(150 * 1024),
        max_large_files: Some(10),
        max_depth: Some(4),
    });

    assert_eq!(analysis.total_scanned_files, 3);
    assert_eq!(analysis.stage1_candidates, 3);
    assert_eq!(analysis.stage2_candidates, 3); // Head+tail matched all 3!
    // Stage 3 full SHA-256 distinguishes f3 from f1/f2
    assert_eq!(analysis.duplicate_groups.len(), 1);
    assert_eq!(analysis.duplicate_groups[0].files.len(), 2);
    assert!(analysis.duplicate_groups[0].files[0].is_original);
    assert!(!analysis.duplicate_groups[0].files[1].is_original);
    assert_eq!(analysis.large_files.len(), 3);

    // Trash protected path blocked, safe copy trashed
    let trash_res = trash_analyzed_files(
        &[
            "C:\\Windows\\System32\\cmd.exe".into(),
            f2.to_string_lossy().into_owned(),
        ],
        |p| fs::remove_file(p).map_err(|e| e.to_string()),
    );
    assert_eq!(trash_res.cleaned_count, 1);
    assert_eq!(trash_res.failed_count, 1);
    assert!(!f2.exists());

    // Stale node_modules scanner & cleaner
    let proj = tmp.path().join("projects").join("old-web");
    let nm = proj.join("node_modules");
    fs::create_dir_all(nm.join("pkg")).unwrap();
    fs::write(nm.join("pkg").join("index.js"), "module.exports = 1;").unwrap();

    let nm_scan = scan_stale_node_modules(&StaleNodeModulesOptions {
        root_path: tmp.path().join("projects").to_string_lossy().into_owned(),
        min_days: Some(0),
        max_depth: Some(4),
    });
    assert_eq!(nm_scan.entries.len(), 1);
    assert_eq!(nm_scan.entries[0].project_name, "old-web");
    assert!(nm_scan.entries[0].size_bytes > 0);

    // Non-node_modules path refused by clean_stale_node_modules
    let clean_nm = clean_stale_node_modules(
        &[
            proj.to_string_lossy().into_owned(),
            nm.to_string_lossy().into_owned(),
        ],
        true,
        |_| Ok(()),
    );
    assert_eq!(clean_nm.failed_count, 1);
    assert_eq!(clean_nm.cleaned_count, 1);
    assert!(!nm.exists());
    assert!(proj.exists());
}

#[test]
fn fuzz_malformed_regex_and_globs_stay_fast() {
    let samples = [
        "(a+)+$",
        "([a-z]+)*$",
        "(.+)+b",
        "a++",
        r"(a)\1+",
        "[unclosed",
        "*****a*****b*****",
        "\0bad",
    ];
    let start = std::time::Instant::now();
    for s in samples {
        let _ = is_safe_regex_pattern(s, 160);
        let _ = matches_whitelist("C:\\Temp\\sample_a_b.log", &[s.to_string()]);
    }
    assert!(start.elapsed().as_millis() < 200);
    assert!(is_protected_path("C:\\Windows\\win.ini"));
    assert!(!is_protected_path("C:\\Windows\\Temp\\cache.tmp"));
}

/// Simulates real Windows `SHFileOperationW` semantics: processes a batch sequentially and
/// ABORTS immediately on the first locked/readonly/failing path, returning `false`.
struct AbortingBatchHost {
    batch_calls: std::sync::atomic::AtomicUsize,
    single_calls: std::sync::atomic::AtomicUsize,
}

impl Default for AbortingBatchHost {
    fn default() -> Self {
        Self {
            batch_calls: std::sync::atomic::AtomicUsize::new(0),
            single_calls: std::sync::atomic::AtomicUsize::new(0),
        }
    }
}

impl CleanerHost for AbortingBatchHost {
    fn detect_running_processes(&self) -> HashSet<String> {
        HashSet::new()
    }

    fn scan_recycle_bin(&self) -> RecycleBinInfo {
        RecycleBinInfo::default()
    }

    fn empty_recycle_bin(&self) -> Result<(), String> {
        Ok(())
    }

    fn trash_paths_batch(&self, paths: &[String]) -> bool {
        self.batch_calls
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        for p in paths {
            let path = std::path::Path::new(p);
            let Ok(meta) = fs::symlink_metadata(path) else {
                continue;
            };
            let res = if meta.is_dir() {
                fs::remove_dir(path)
            } else {
                fs::remove_file(path)
            };
            if res.is_err() {
                // Mirror SHFileOperationW aborting the rest of the batch on first failure
                return false;
            }
        }
        true
    }

    fn trash_single_path(&self, path: &str) -> Result<(), String> {
        self.single_calls
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let p = std::path::Path::new(path);
        let Ok(meta) = fs::symlink_metadata(p) else {
            return Ok(());
        };
        let res = if meta.is_dir() {
            fs::remove_dir(p)
        } else {
            fs::remove_file(p)
        };
        res.map_err(|e| e.to_string())
    }

    fn schedule_delete_on_reboot(&self, _paths: &[String]) -> usize {
        0
    }

    fn inspect_winreg_key(&self, _reg_path: &str, _value_name: Option<&str>) -> WinregKeyInfo {
        WinregKeyInfo::default()
    }

    fn delete_winreg(&self, _reg_path: &str, _value_name: Option<&str>) -> Result<(), String> {
        Ok(())
    }
}

#[test]
fn user_temp_cleans_recent_deep_readonly_logs_extra_dirs_and_locked_siblings_in_trash_mode() {
    let tmp = TempDir::new().unwrap();
    let mut env = mock_env_paths(tmp.path());
    let alt_temp = tmp.path().join("alt_tmp");
    env.extra_user_temp_dirs = vec![alt_temp.clone()];
    fs::create_dir_all(&env.user_temp).unwrap();
    fs::create_dir_all(&alt_temp).unwrap();

    // 1. Recent (0s old) deeply nested installer tree (depth 12, like VS Setup Service)
    let mut deep_dir = env.user_temp.join("cvixvdf5.0r4");
    for seg in [
        "resources",
        "app",
        "ServiceHub",
        "Services",
        "Setup",
        "VsixInstaller",
        "runtimes",
        "win-arm64",
        "native",
        "level10",
        "level11",
    ] {
        deep_dir = deep_dir.join(seg);
    }
    fs::create_dir_all(&deep_dir).unwrap();
    let deep_file = deep_dir.join("msalruntime_arm64.dll");
    fs::write(&deep_file, vec![0x11u8; 4096]).unwrap();

    // 2. Temp .log file (previously excluded from UserTemp & only truncated by WindowsLogs)
    let temp_log = env.user_temp.join("dd_BackgroundDownload.log");
    fs::write(&temp_log, vec![0x22u8; 2048]).unwrap();

    // 3. Readonly file inside a nested temp subdir
    let ro_dir = env.user_temp.join("readonly_pack");
    fs::create_dir_all(&ro_dir).unwrap();
    let ro_file = ro_dir.join("package.vsix");
    fs::write(&ro_file, vec![0x33u8; 1024]).unwrap();
    let mut ro_perms = fs::metadata(&ro_file).unwrap().permissions();
    ro_perms.set_readonly(true);
    fs::set_permissions(&ro_file, ro_perms).unwrap();

    // 4. Nested directory with BOTH unlocked siblings AND one locked sibling file + unlocked sub-branch
    let mixed_dir = env.user_temp.join("mixed_installer");
    let unlocked_branch = mixed_dir.join("unlocked_sub");
    let locked_branch = mixed_dir.join("locked_sub");
    fs::create_dir_all(&unlocked_branch).unwrap();
    fs::create_dir_all(&locked_branch).unwrap();
    let unlocked_sibling = locked_branch.join("big_unlocked.tmp");
    let unlocked_branch_file = unlocked_branch.join("clean_me.tmp");
    let locked_sibling = locked_branch.join("active.lock");
    fs::write(&unlocked_sibling, vec![0x44u8; 8192]).unwrap();
    fs::write(&unlocked_branch_file, vec![0x55u8; 3072]).unwrap();
    fs::write(&locked_sibling, vec![0x66u8; 512]).unwrap();

    // 5. High file count across >2 batches (450 files) to verify bisection on aborting batches
    let bulk_dir = env.user_temp.join("bulk_cache");
    fs::create_dir_all(&bulk_dir).unwrap();
    for i in 0..450 {
        fs::write(bulk_dir.join(format!("item_{i:04}.tmp")), b"0123456789").unwrap();
    }

    // 6. Extra temp root (simulating %TMP% != %TEMP%)
    let alt_file = alt_temp.join("from_tmp_env.tmp");
    fs::write(&alt_file, vec![0x77u8; 1536]).unwrap();

    // 7. Protected .git directory inside %TEMP% MUST be preserved
    let git_dir = env.user_temp.join("cloned_repo").join(".git");
    fs::create_dir_all(&git_dir).unwrap();
    let git_config = git_dir.join("config");
    fs::write(&git_config, "[core]\n").unwrap();

    // Hold genuine Windows exclusive lock on locked_sibling
    #[cfg(windows)]
    let _lock_guard = {
        use std::os::windows::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&locked_sibling)
            .unwrap()
    };

    let host = AbortingBatchHost::default();
    let worker = CleanerWorker::new();

    // Use real production definitions with opt-in aggressive recent temp mode
    let scan = worker.preview_all_with_options(
        &host,
        &env,
        &JunkScanOptions {
            whitelist_patterns: Vec::new(),
            include_recent_temp: true,
        },
        None,
    );
    let user_temp_cat = scan
        .categories
        .iter()
        .find(|c| c.id == JunkCategoryId::UserTemp)
        .unwrap();

    let expected_unlocked_bytes: u64 = 4096 + 2048 + 1024 + 8192 + 3072 + (450 * 10) + 1536;
    assert_eq!(
        user_temp_cat.total_size_bytes,
        expected_unlocked_bytes + 512,
        "preview must discover all recent, deep, log, readonly, bulk, and alt-temp files (excluding .git)"
    );

    let res = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Trash,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: false,
            },
            None,
        )
        .unwrap();

    // All unlocked files and emptied directories must be gone!
    assert!(!deep_file.exists());
    assert!(!env.user_temp.join("cvixvdf5.0r4").exists());
    assert!(!temp_log.exists());
    assert!(!ro_file.exists());
    assert!(!ro_dir.exists());
    assert!(!unlocked_sibling.exists());
    assert!(!unlocked_branch_file.exists());
    assert!(!unlocked_branch.exists());
    assert!(!bulk_dir.exists());
    assert!(!alt_file.exists());

    // Protected .git must remain untouched
    assert!(git_config.exists());

    #[cfg(windows)]
    {
        // Locked sibling & its non-empty parent dirs remain; unlocked siblings & freed_bytes accurate
        assert!(locked_sibling.exists());
        assert!(locked_branch.exists());
        assert!(mixed_dir.exists());
        assert_eq!(res.freed_bytes, expected_unlocked_bytes);
        assert_eq!(res.failed_files, 1);
        // Bisection must keep single-item fallback calls tiny (far below 450)
        assert!(
            host.single_calls.load(std::sync::atomic::Ordering::SeqCst) < 25,
            "bisection should isolate locked/readonly items without O(N) single-item calls"
        );
    }
}

#[test]
fn permanent_and_shred_modes_clear_readonly_and_remove_nested_empty_dirs_cleanly() {
    let tmp = TempDir::new().unwrap();
    let host = MockCleanerHost::default();
    let worker = CleanerWorker::new();
    let env = mock_env_paths(tmp.path());

    for mode in [JunkCleanMode::Permanent, JunkCleanMode::Shred] {
        let root = tmp.path().join(format!("mode_{mode:?}"));
        let nested = root.join("a").join("b").join("c");
        let locked_dir = root.join("keep_parent").join("locked_child");
        fs::create_dir_all(&nested).unwrap();
        fs::create_dir_all(&locked_dir).unwrap();

        let ro_file = nested.join("readonly.bin");
        fs::write(&ro_file, vec![0xAAu8; 4096]).unwrap();
        let mut perms = fs::metadata(&ro_file).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&ro_file, perms).unwrap();

        let unlocked_sib = locked_dir.join("unlocked.bin");
        let locked_sib = locked_dir.join("locked.bin");
        fs::write(&unlocked_sib, vec![0xBBu8; 2048]).unwrap();
        fs::write(&locked_sib, vec![0xCCu8; 1024]).unwrap();

        #[cfg(windows)]
        let _lock = {
            use std::os::windows::fs::OpenOptionsExt;
            fs::OpenOptions::new()
                .read(true)
                .write(true)
                .share_mode(0)
                .open(&locked_sib)
                .unwrap()
        };

        let def = CleanerRuleDefinition {
            id: JunkCategoryId::UserTemp,
            group: JunkCategoryGroup::Standard,
            title: "Readonly & Nested Test".into(),
            description: "Readonly & Nested Test".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkAll,
                command: JunkActionCommandKind::Delete,
                paths: vec![root.to_string_lossy().into_owned()],
                max_depth: Some(16),
                ..Default::default()
            }],
            custom_rule_source: None,
        };

        let _ = worker.preview_all(&host, &env, &[], Some(vec![def]));
        let res = worker
            .execute_selection(
                &host,
                CleanerExecutionOptions {
                    category_ids: vec![JunkCategoryId::UserTemp],
                    mode,
                    excluded_paths: Vec::new(),
                    whitelist_patterns: Vec::new(),
                    defer_locked_to_reboot: false,
                },
                None,
            )
            .unwrap();

        assert!(!ro_file.exists());
        assert!(!root.join("a").exists(), "emptied nested dirs should be removed bottom-up");
        assert!(!unlocked_sib.exists());
        #[cfg(windows)]
        {
            assert!(locked_sib.exists());
            assert_eq!(res.freed_bytes, 4096 + 2048);
            assert_eq!(res.failed_files, 1);
        }
    }
}

#[test]
fn min_age_filter_still_protects_recent_files_when_configured() {
    let tmp = TempDir::new().unwrap();
    let dir = tmp.path().join("aged");
    fs::create_dir_all(&dir).unwrap();
    let fresh = dir.join("fresh.exe");
    fs::write(&fresh, b"fresh-installer").unwrap();

    let host = MockCleanerHost::default();
    let (cmds, _) = discover_action_commands(
        JunkCategoryId::OldInstallers,
        &CleanerActionSpec {
            search: CleanerSearchMode::WalkAll,
            command: JunkActionCommandKind::Delete,
            paths: vec![dir.to_string_lossy().into_owned()],
            min_age_ms: Some(24 * 60 * 60 * 1000),
            max_depth: Some(4),
            ..Default::default()
        },
        &host,
    );
    assert!(cmds.is_empty(), "fresh file must be excluded when min_age_ms is set");
}

#[cfg(windows)]
#[test]
fn cleaner_never_follows_ntfs_junction_into_outside_directory() {
    let tmp = TempDir::new().unwrap();
    let temp_root = tmp.path().join("fake_temp");
    let outside_dir = tmp.path().join("outside_secret");
    fs::create_dir_all(&temp_root).unwrap();
    fs::create_dir_all(&outside_dir).unwrap();

    let outside_file = outside_dir.join("precious.txt");
    fs::write(&outside_file, b"DO NOT DELETE").unwrap();
    let normal_file = temp_root.join("normal.tmp");
    fs::write(&normal_file, b"delete me").unwrap();

    let junction_path = temp_root.join("linked_dir");
    let status = std::process::Command::new("cmd")
        .args([
            "/C",
            "mklink",
            "/J",
            &junction_path.to_string_lossy(),
            &outside_dir.to_string_lossy(),
        ])
        .status();
    if status.map(|s| s.success()).unwrap_or(false) {
        let host = MockCleanerHost::default();
        let worker = CleanerWorker::new();
        let mut env = mock_env_paths(tmp.path());
        env.user_temp = temp_root.clone();

        let _ = worker.preview_all_with_options(
            &host,
            &env,
            &JunkScanOptions {
                whitelist_patterns: Vec::new(),
                include_recent_temp: true,
            },
            None,
        );
        let res = worker
            .execute_selection(
                &host,
                CleanerExecutionOptions {
                    category_ids: vec![JunkCategoryId::UserTemp],
                    mode: JunkCleanMode::Permanent,
                    excluded_paths: Vec::new(),
                    whitelist_patterns: Vec::new(),
                    defer_locked_to_reboot: false,
                },
                None,
            )
            .unwrap();

        assert!(!normal_file.exists());
        assert!(
            outside_file.exists(),
            "junction target file outside %TEMP% MUST NEVER be deleted"
        );
        assert_eq!(res.failed_files, 0);
        let _ = fs::remove_dir(&junction_path);
    }
}

#[cfg(windows)]
#[test]
fn allowed_windows_walk_root_traverses_windows_temp_children_without_emitting_root() {
    assert!(is_protected_path("C:\\Windows\\Temp"));
    assert!(is_allowed_windows_walk_root("C:\\Windows\\Temp"));
    assert!(is_allowed_windows_walk_root("C:\\Windows\\Logs\\CBS"));
    assert!(is_allowed_windows_walk_root("C:\\Windows\\Logs\\DISM"));
    assert!(!is_allowed_windows_walk_root("C:\\"));
    assert!(!is_allowed_windows_walk_root("C:\\Windows"));
    assert!(!is_allowed_windows_walk_root("C:\\Windows\\System32"));
    if let Ok(home) = std::env::var("USERPROFILE") {
        assert!(!is_allowed_windows_walk_root(&home));
    }

    // Read-only dry-run discovery on C:\Windows\Temp (NEVER mutates disk!)
    let win_temp = PathBuf::from("C:\\Windows\\Temp");
    if win_temp.is_dir() {
        let host = MockCleanerHost::default();
        for mode in [CleanerSearchMode::WalkAll, CleanerSearchMode::WalkTop] {
            let (cmds, _) = discover_action_commands(
                JunkCategoryId::WindowsTemp,
                &CleanerActionSpec {
                    search: mode,
                    command: JunkActionCommandKind::Delete,
                    paths: vec!["C:\\Windows\\Temp".into()],
                    max_depth: Some(4),
                    ..Default::default()
                },
                &host,
            );
            for cmd in &cmds {
                assert!(
                    !cmd.path.eq_ignore_ascii_case("C:\\Windows\\Temp"),
                    "Windows Temp root directory itself must NEVER be emitted (mode={mode:?})"
                );
                assert!(
                    !is_protected_path(&cmd.path),
                    "every emitted child under Windows Temp must be non-protected: {}",
                    cmd.path
                );
            }
        }
    }
}

#[cfg(windows)]
fn set_dir_modified_time(dir: &std::path::Path, time: SystemTime) {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    const FILE_WRITE_ATTRIBUTES: u32 = 0x0100;
    let handle = fs::OpenOptions::new()
        .access_mode(FILE_WRITE_ATTRIBUTES)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(dir)
        .expect("open directory handle with FILE_WRITE_ATTRIBUTES");
    handle.set_modified(time).expect("set directory mtime");
}

#[test]
fn user_temp_and_windows_temp_default_1h_age_buffer_and_aggressive_opt_in() {
    let tmp = TempDir::new().unwrap();
    let env = mock_env_paths(tmp.path());
    fs::create_dir_all(&env.user_temp).unwrap();

    // 1. Verify JunkScanOptions serde contract matches frontend `{ includeRecentTemp?, whitelistPatterns? }`
    let default_opts: JunkScanOptions = serde_json::from_str("{}").unwrap();
    assert!(!default_opts.include_recent_temp);
    assert!(default_opts.whitelist_patterns.is_empty());

    let aggr_opts: JunkScanOptions =
        serde_json::from_str(r#"{"includeRecentTemp":true,"whitelistPatterns":["*.keep"]}"#)
            .unwrap();
    assert!(aggr_opts.include_recent_temp);
    assert_eq!(aggr_opts.whitelist_patterns, vec!["*.keep".to_string()]);

    // 2. Verify definitions default to Some(ONE_HOUR_MS) and switch to None when include_recent_temp=true
    let (default_defs, _) = build_cleaner_definitions(&env);
    for cat in [JunkCategoryId::UserTemp, JunkCategoryId::WindowsTemp] {
        let def = default_defs.iter().find(|d| d.id == cat).unwrap();
        assert_eq!(def.actions[0].min_age_ms, Some(ONE_HOUR_MS));
    }
    let (aggr_defs, _) = build_cleaner_definitions_with_options(&env, true);
    for cat in [JunkCategoryId::UserTemp, JunkCategoryId::WindowsTemp] {
        let def = aggr_defs.iter().find(|d| d.id == cat).unwrap();
        assert_eq!(def.actions[0].min_age_ms, None);
    }

    // 3. Create fresh (<1h) and old (>2h) files & empty subdirs inside user_temp
    let two_hours_ago = SystemTime::now() - Duration::from_secs(2 * 60 * 60);

    let fresh_file = env.user_temp.join("fresh_installer.tmp");
    fs::write(&fresh_file, vec![0x11u8; 2048]).unwrap();

    let old_file = env.user_temp.join("old_cache.tmp");
    {
        let mut f = File::create(&old_file).unwrap();
        f.write_all(&vec![0x22u8; 4096]).unwrap();
        f.set_modified(two_hours_ago).unwrap();
    }

    let fresh_empty_dir = env.user_temp.join("fresh_empty_dir");
    fs::create_dir_all(&fresh_empty_dir).unwrap();

    let fresh_parent_only_fresh = env.user_temp.join("fresh_parent_only_fresh");
    fs::create_dir_all(&fresh_parent_only_fresh).unwrap();
    let nested_fresh = fresh_parent_only_fresh.join("active.tmp");
    fs::write(&nested_fresh, vec![0x33u8; 512]).unwrap();

    let parent_with_old = env.user_temp.join("parent_with_old_child");
    fs::create_dir_all(&parent_with_old).unwrap();
    let nested_old = parent_with_old.join("stale.tmp");
    {
        let mut f = File::create(&nested_old).unwrap();
        f.write_all(&vec![0x44u8; 1024]).unwrap();
        f.set_modified(two_hours_ago).unwrap();
    }

    #[cfg(windows)]
    let old_empty_dir = {
        let d = env.user_temp.join("old_empty_dir");
        fs::create_dir_all(&d).unwrap();
        set_dir_modified_time(&d, two_hours_ago);
        d
    };

    let host = MockCleanerHost::default();
    let worker = CleanerWorker::new();

    // Default scan (include_recent_temp: false): ONLY >1h files & eligible dirs included
    let default_scan = worker.preview_all(&host, &env, &[], None);
    let user_temp_default = default_scan
        .categories
        .iter()
        .find(|c| c.id == JunkCategoryId::UserTemp)
        .unwrap();
    assert_eq!(
        user_temp_default.total_size_bytes,
        4096 + 1024,
        "default scan must skip fresh (<1h) temp files and include >1h temp files"
    );
    assert!(
        !user_temp_default
            .all_paths
            .iter()
            .any(|p| p.contains("fresh_empty_dir") || p.contains("fresh_parent_only_fresh")),
        "fresh empty subdirs and dirs containing only fresh files must NOT be emitted in default mode"
    );

    let default_clean = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Permanent,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: false,
            },
            None,
        )
        .unwrap();
    assert_eq!(default_clean.failed_files, 0);
    assert_eq!(default_clean.freed_bytes, 4096 + 1024);
    assert!(!old_file.exists());
    assert!(!nested_old.exists());
    assert!(!parent_with_old.exists(), "parent emptied by old child should be pruned");
    #[cfg(windows)]
    assert!(!old_empty_dir.exists(), "old (>1h) empty subdir should be pruned by default");
    // Fresh files and fresh empty dirs MUST still exist!
    assert!(fresh_file.exists());
    assert!(fresh_empty_dir.exists());
    assert!(nested_fresh.exists());

    // Opt-in aggressive scan (include_recent_temp: true): fresh files and fresh empty dirs ARE cleaned
    let aggr_scan = worker.preview_all_with_options(
        &host,
        &env,
        &JunkScanOptions {
            whitelist_patterns: Vec::new(),
            include_recent_temp: true,
        },
        None,
    );
    let user_temp_aggr = aggr_scan
        .categories
        .iter()
        .find(|c| c.id == JunkCategoryId::UserTemp)
        .unwrap();
    assert_eq!(user_temp_aggr.total_size_bytes, 2048 + 512);

    let aggr_clean = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Permanent,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: false,
            },
            None,
        )
        .unwrap();
    assert_eq!(aggr_clean.failed_files, 0);
    assert_eq!(aggr_clean.freed_bytes, 2048 + 512);
    assert!(!fresh_file.exists());
    assert!(!fresh_empty_dir.exists());
    assert!(!fresh_parent_only_fresh.exists());
}

#[cfg(windows)]
#[test]
fn locked_readonly_file_restores_readonly_attribute_in_trash_permanent_shred_and_truncate() {
    use std::os::windows::fs::OpenOptionsExt;

    let tmp = TempDir::new().unwrap();
    let sandbox = tmp.path().join("locked_ro_sandbox");
    fs::create_dir_all(&sandbox).unwrap();

    let locked_ro = sandbox.join("locked_readonly.tmp");
    fs::write(&locked_ro, vec![0x5Au8; 4096]).unwrap();

    // Mark FILE_ATTRIBUTE_READONLY first, then hold a genuine exclusive Windows lock (share_mode=0)
    let mut perms = fs::metadata(&locked_ro).unwrap().permissions();
    perms.set_readonly(true);
    fs::set_permissions(&locked_ro, perms).unwrap();
    assert!(fs::metadata(&locked_ro).unwrap().permissions().readonly());

    let _exclusive_lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&locked_ro)
        .expect("open exclusive read handle on readonly file");

    let host = AbortingBatchHost::default();
    let worker = CleanerWorker::new();
    let env = mock_env_paths(tmp.path());

    for mode in [
        JunkCleanMode::Trash,
        JunkCleanMode::Permanent,
        JunkCleanMode::Shred,
    ] {
        let def = CleanerRuleDefinition {
            id: JunkCategoryId::UserTemp,
            group: JunkCategoryGroup::Standard,
            title: format!("Locked RO {mode:?}"),
            description: "Locked RO test".into(),
            risk: JunkRisk::Safe,
            default_selected: true,
            running_processes: Vec::new(),
            actions: vec![CleanerActionSpec {
                search: CleanerSearchMode::WalkFiles,
                command: JunkActionCommandKind::Delete,
                paths: vec![sandbox.to_string_lossy().into_owned()],
                ..Default::default()
            }],
            custom_rule_source: None,
        };

        let scan = worker.preview_all(&host, &env, &[], Some(vec![def]));
        assert_eq!(scan.total_files, 1);

        let res = worker
            .execute_selection(
                &host,
                CleanerExecutionOptions {
                    category_ids: vec![JunkCategoryId::UserTemp],
                    mode,
                    excluded_paths: Vec::new(),
                    whitelist_patterns: Vec::new(),
                    defer_locked_to_reboot: false,
                },
                None,
            )
            .unwrap();

        assert_eq!(res.cleaned_files, 0, "locked file must not be cleaned in {mode:?}");
        assert_eq!(res.failed_files, 1, "locked file must report failure in {mode:?}");
        assert!(locked_ro.exists(), "locked file must remain on disk in {mode:?}");
        assert!(
            fs::metadata(&locked_ro).unwrap().permissions().readonly(),
            "FILE_ATTRIBUTE_READONLY MUST be restored after failed {mode:?} attempt"
        );
    }

    // Truncate on locked readonly file must also restore FILE_ATTRIBUTE_READONLY
    let trunc = execute_truncate_file(&locked_ro);
    assert!(!trunc.ok);
    assert!(
        fs::metadata(&locked_ro).unwrap().permissions().readonly(),
        "FILE_ATTRIBUTE_READONLY MUST be restored after failed truncate"
    );
}

#[cfg(windows)]
#[test]
fn ntfs_junction_to_system32_inside_temp_is_never_followed_with_zero_errors() {
    let tmp = TempDir::new().unwrap();
    let temp_root = tmp.path().join("fake_temp_root");
    fs::create_dir_all(&temp_root).unwrap();

    let safe_file = temp_root.join("disposable.tmp");
    fs::write(&safe_file, b"safe to remove").unwrap();

    let junction_path = temp_root.join("sys32_junction");
    let status = std::process::Command::new("cmd")
        .args([
            "/C",
            "mklink",
            "/J",
            &junction_path.to_string_lossy(),
            "C:\\Windows\\System32",
        ])
        .status()
        .expect("invoke cmd mklink /J");
    assert!(
        status.success(),
        "mklink /J to C:\\Windows\\System32 must succeed without admin rights"
    );
    assert!(
        is_symlink_or_reparse_point(&junction_path),
        "junction must be detected as reparse point"
    );

    let host = MockCleanerHost::default();
    let worker = CleanerWorker::new();
    let mut env = mock_env_paths(tmp.path());
    env.user_temp = temp_root.clone();

    let scan = worker.preview_all_with_options(
        &host,
        &env,
        &JunkScanOptions {
            whitelist_patterns: Vec::new(),
            include_recent_temp: true,
        },
        None,
    );
    let user_temp = scan
        .categories
        .iter()
        .find(|c| c.id == JunkCategoryId::UserTemp)
        .unwrap();
    assert_eq!(user_temp.file_count, 1);
    assert!(
        !user_temp.all_paths.iter().any(|p| {
            let low = p.to_ascii_lowercase();
            low.contains("\\sys32_junction") || low.contains("system32")
        }),
        "junction to System32 must never be traversed or emitted"
    );

    let res = worker
        .execute_selection(
            &host,
            CleanerExecutionOptions {
                category_ids: vec![JunkCategoryId::UserTemp],
                mode: JunkCleanMode::Permanent,
                excluded_paths: Vec::new(),
                whitelist_patterns: Vec::new(),
                defer_locked_to_reboot: false,
            },
            None,
        )
        .unwrap();

    assert_eq!(res.cleaned_files, 1);
    assert_eq!(res.failed_files, 0);
    assert!(res.errors.is_empty());
    assert!(!safe_file.exists());
    assert!(std::path::Path::new("C:\\Windows\\System32\\cmd.exe").exists());

    // Clean up only the junction reparse point (fs::remove_dir never deletes junction target)
    let _ = fs::remove_dir(&junction_path);
}

#[test]
fn narrowed_windows_subdirs_and_8dot3_short_paths_blocked_in_discovery_and_executors() {
    let host = MockCleanerHost::default();
    let blocked_targets = [
        "C:\\Windows\\SoftwareDistribution\\Download",
        "C:\\Windows\\Minidump",
        "C:\\Windows\\Prefetch",
        #[cfg(windows)]
        "C:\\PROGRA~1",
        #[cfg(windows)]
        "C:\\PROGRA~1\\NonExistentApp",
    ];

    for root in blocked_targets {
        assert!(is_protected_path(root), "must be protected: {root}");
        assert!(
            !is_allowed_windows_walk_root(root),
            "must NOT be an allowed walk root: {root}"
        );
        let (cmds, _) = discover_action_commands(
            JunkCategoryId::WindowsTemp,
            &CleanerActionSpec {
                search: CleanerSearchMode::WalkAll,
                command: JunkActionCommandKind::Delete,
                paths: vec![root.into()],
                max_depth: Some(4),
                ..Default::default()
            },
            &host,
        );
        assert!(
            cmds.is_empty(),
            "discover_action_commands must emit 0 items for blocked root: {root}"
        );
    }

    #[cfg(windows)]
    {
        for short_file in [
            "C:\\PROGRA~1\\SomeApp\\app.exe",
            "C:\\PROGRA~1\\NonExistent\\foo.tmp",
            "C:\\PROGRA~2\\foo.dll",
        ] {
            assert!(is_protected_path(short_file));
            assert!(!execute_shred_file(std::path::Path::new(short_file)).ok);
            assert!(!execute_truncate_file(std::path::Path::new(short_file)).ok);
        }
    }
}
