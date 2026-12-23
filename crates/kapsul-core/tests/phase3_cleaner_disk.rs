use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use kapsul_core::{
    CleanerActionSpec, CleanerEnvPaths, CleanerExecutionOptions, CleanerHost,
    CleanerRuleDefinition, CleanerSearchMode, CleanerWorker, DiskAnalyzeOptions,
    JunkActionCommandKind, JunkCategoryGroup, JunkCategoryId, JunkCleanMode, JunkRisk,
    RecycleBinInfo, StaleNodeModulesOptions, WinregKeyInfo, analyze_duplicates_and_large_files,
    build_cleaner_definitions, clean_stale_node_modules, discover_action_commands,
    execute_ini_prune, execute_json_prune, execute_shred_file, execute_sqlite_vacuum,
    execute_truncate_file, inspect_sqlite_free_space, is_protected_path,
    is_protected_registry_path, is_safe_regex_pattern, is_safe_steam_redist_path,
    load_custom_cleaner_rules, matches_whitelist, prune_ini_content, scan_stale_node_modules,
    trash_analyzed_files,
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
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: vec![base.to_string_lossy().into_owned()],
            max_depth: Some(6),
            ..Default::default()
        },
        &host,
    );
    assert!(cmds.iter().any(|c| c.name == "normal-sibling.tmp"));
    let _ = fs::remove_dir_all(&ext_deep);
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
