use std::fs;
use std::path::PathBuf;

use kapsul_core::{
    CleanerEnvPaths, glob_to_regex, is_allowed_windows_walk_root, is_protected_path,
    is_protected_registry_path, is_safe_regex_pattern, load_custom_cleaner_rules,
    matches_whitelist, normalize_for_protection_check,
};
use proptest::prelude::*;
use tempfile::TempDir;

fn mock_env(root: &std::path::Path) -> CleanerEnvPaths {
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

fn randomize_case(input: &str, mask: u64) -> String {
    input
        .chars()
        .enumerate()
        .map(|(i, ch)| {
            if ch.is_ascii_alphabetic() && ((mask >> (i % 64)) & 1 == 1) {
                ch.to_ascii_uppercase()
            } else {
                ch.to_ascii_lowercase()
            }
        })
        .collect()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(128))]

    #[test]
    fn arbitrary_strings_never_panic_in_safety_and_pattern_helpers(
        raw in "\\PC{0,180}",
        pat in "\\PC{0,180}",
    ) {
        let _ = normalize_for_protection_check(&raw);
        let _ = is_protected_path(&raw);
        let _ = is_allowed_windows_walk_root(&raw);
        let _ = is_protected_registry_path(&raw);
        let _ = is_safe_regex_pattern(&pat, 160);
        let _ = glob_to_regex(&pat);
        let _ = matches_whitelist(&raw, std::slice::from_ref(&pat));
    }

    #[test]
    fn protected_system_roots_cannot_be_bypassed_by_prefixes_slashes_case_or_trailing_dots(
        root_idx in 0usize..10,
        prefix_kind in 0u8..3,
        use_forward_slash in any::<bool>(),
        case_mask in any::<u64>(),
        trailing_dots in "[. ]{0,4}",
        child_segs in prop::collection::vec("[A-Za-z0-9_-]{1,12}", 0..4),
    ) {
        let roots = [
            "C:\\Windows\\System32",
            "C:\\Windows\\SysWOW64",
            "C:\\Windows\\WinSxS",
            "C:\\Program Files",
            "C:\\Program Files (x86)",
            "C:\\Boot",
            "C:\\Recovery",
            "C:\\Windows\\SoftwareDistribution\\Download",
            "C:\\Windows\\Minidump",
            "C:\\Windows\\Prefetch",
        ];
        let base = roots[root_idx];
        let mut full = format!("{base}{trailing_dots}");
        for seg in &child_segs {
            full.push('\\');
            full.push_str(seg);
        }
        let cased = randomize_case(&full, case_mask);
        let slashed = if use_forward_slash {
            cased.replace('\\', "/")
        } else {
            cased
        };
        let prefixed = match prefix_kind {
            0 => slashed,
            1 => format!("\\\\?\\{slashed}"),
            _ => format!("\\\\.\\{slashed}"),
        };

        prop_assert!(
            is_protected_path(&prefixed),
            "system root path was bypassed: {prefixed}"
        );
        prop_assert!(
            !is_allowed_windows_walk_root(&prefixed),
            "system root path must never be an allowed walk root: {prefixed}"
        );
    }

    #[test]
    fn dot_git_directories_cannot_be_bypassed(
        drive in prop::sample::select(vec!['C', 'D', 'E']),
        repo in "[A-Za-z0-9_-]{1,12}",
        child in "[A-Za-z0-9_-][A-Za-z0-9._-]{0,11}",
        use_forward_slash in any::<bool>(),
        case_mask in any::<u64>(),
    ) {
        let raw = format!("{drive}:\\projects\\{repo}\\.git\\{child}");
        let mut mutated = randomize_case(&raw, case_mask);
        if use_forward_slash {
            mutated = mutated.replace('\\', "/");
        }
        prop_assert!(
            is_protected_path(&mutated),
            ".git path was bypassed: {mutated}"
        );
    }

    #[test]
    fn non_allowlisted_registry_keys_and_traversals_are_always_blocked(
        hive in prop::sample::select(vec!["HKLM", "HKCR", "HKU", "HKCC", "HKCU"]),
        sub in "[A-Za-z0-9_\\\\]{1,40}",
        traversal_tail in "[A-Za-z0-9_]{1,12}",
    ) {
        let non_mru = format!("{hive}\\Software\\Vendor_{sub}");
        prop_assert!(is_protected_registry_path(&non_mru));

        let traversal = format!(
            "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU\\..\\{traversal_tail}"
        );
        prop_assert!(is_protected_registry_path(&traversal));
    }

    #[test]
    fn arbitrary_custom_json_rules_never_panic_and_enforce_safety_invariants(
        raw_json in "\\PC{0,300}",
        bad_path in prop::sample::select(vec![
            "C:\\Windows\\System32\\cmd.exe",
            "C:\\Program Files\\App\\x.dll",
            "C:\\PROGRA~1\\NonExistent\\x.tmp",
            "C:\\Windows\\SoftwareDistribution\\Download\\a.cab",
            "relative\\dir",
            "%UNKNOWN_ENV_ZZZ%\\cache",
        ]),
        bad_glob in "[\\\\/.a-zA-Z0-9*?]{0,30}",
        bad_regex in "\\PC{0,80}",
    ) {
        let tmp = TempDir::new().unwrap();
        let env = mock_env(tmp.path());
        fs::create_dir_all(&env.cleaners_dir).unwrap();

        // 1. Raw fuzzed JSON payload
        fs::write(env.cleaners_dir.join("fuzz_raw.json"), &raw_json).unwrap();

        // 2. Structured adversarial JSON payload
        let structured = serde_json::json!([
            {
                "label": "FuzzBlockedPath",
                "search": "walk.files",
                "command": "delete",
                "path": bad_path,
                "globPattern": bad_glob,
                "regex": bad_regex,
            },
            {
                "label": "FuzzProto",
                "search": "file",
                "command": "json-prune",
                "path": tmp.path().join("ok.json").to_string_lossy(),
                "jsonKeys": ["__proto__.x", "constructor.prototype.y"],
            }
        ]);
        fs::write(
            env.cleaners_dir.join("fuzz_structured.json"),
            structured.to_string(),
        )
        .unwrap();

        let (by_cat, _count) = load_custom_cleaner_rules(&env.cleaners_dir, &env);
        for specs in by_cat.values() {
            for spec in specs {
                for p in &spec.paths {
                    prop_assert!(
                        !is_protected_path(p),
                        "loaded custom rule targeted protected path: {p}"
                    );
                }
                if let Some(ref g) = spec.glob_pattern {
                    prop_assert!(!g.contains('\\') && !g.contains('/') && !g.contains('\0'));
                }
                if let Some(ref keys) = spec.json_keys {
                    for k in keys {
                        prop_assert!(
                            !k.split('.').any(|s| matches!(s, "__proto__" | "constructor" | "prototype"))
                        );
                    }
                }
            }
        }
    }
}
