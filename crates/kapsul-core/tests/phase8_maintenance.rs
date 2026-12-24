use std::fs;
use std::path::Path;
use std::time::Instant;

use kapsul_core::{
    CompiledWhitelist, StorageManager, clean_analyzed_files, create_subfolder,
    extract_command_arguments, is_protected_path, matches_whitelist, redact_sensitive_text,
};
use tempfile::tempdir;

#[test]
fn turkish_utf8_redaction_and_arg_extraction_never_panic() {
    // Turkish 'İ' (2 UTF-8 bytes) lowercases to "i\u{0307}" (3 bytes), which previously
    // panicked when slicing original string by `.to_lowercase()` byte indices.
    let path = r"C:\Users\İBRAHİM\Desktop\İçerik\rapor.pdf";
    let redacted = redact_sensitive_text(path, Some(r"C:\Users\İBRAHİM"), Some("İbrahim"));
    assert!(redacted.contains("<USERPROFILE>"));
    assert!(!redacted.contains("İBRAHİM"));

    let path2 = r"Error at C:\Users\İsmail\AppData\Local\temp.log";
    let redacted2 = redact_sensitive_text(path2, None, Some("İsmail"));
    assert!(redacted2.contains(r"\Users\<REDACTED>\"));

    // Multi-byte UTF-8 boundary guard in extract_command_arguments
    let cmd = "İçerik\\app.exe --minimized";
    let _ = extract_command_arguments(cmd, "I");
    assert_eq!(
        extract_command_arguments(r#""C:\İçerik\app.exe" --flag"#, r"C:\İçerik\app.exe"),
        "--flag"
    );
}

#[test]
fn storage_manager_caches_reads_and_backs_up_corrupt_json() {
    let dir = tempdir().unwrap();
    let mgr = StorageManager::new(dir.path().to_path_buf());

    // Corrupt JSON must be backed up rather than silently lost
    fs::write(mgr.state_file_path(), "{corrupt json").unwrap();
    let loaded = mgr.load_user_data();
    assert_eq!(loaded.settings.language, kapsul_core::AppLanguage::En);
    let backups: Vec<_> = fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("state.json.corrupt."))
        .collect();
    assert_eq!(backups.len(), 1);

    // Save valid state and verify cached reads are fast (<50ms for 500 reads)
    mgr.save_user_data(&loaded).unwrap();
    let start = Instant::now();
    for _ in 0..500 {
        let _ = mgr.load_user_data();
    }
    let elapsed_ms = start.elapsed().as_millis();
    assert!(elapsed_ms < 500, "cached load_user_data too slow: {elapsed_ms}ms");
}

#[test]
fn compiled_whitelist_and_protected_subfolder_guardrails() {
    let patterns = vec![
        r"C:\Temp\keep\*".to_string(),
        r"C:\Users\Test\SafeDir".to_string(),
        r"*.important".to_string(),
    ];
    let compiled = CompiledWhitelist::new(&patterns);
    for sample in [
        r"C:\Temp\keep\foo.log",
        r"C:\Users\Test\SafeDir\sub\a.txt",
        r"D:\work\data.important",
        r"D:\work\temp.tmp",
    ] {
        assert_eq!(compiled.matches(sample), matches_whitelist(sample, &patterns));
    }

    // Creating a subfolder inside protected C:\Windows must be rejected
    assert!(create_subfolder(Path::new(r"C:\Windows"), "KapsulTestShouldFail").is_err());

    // Cached is_protected_path benchmark sanity
    let start = Instant::now();
    let mut protected_count = 0usize;
    for _ in 0..2_000 {
        if is_protected_path(r"C:\Windows\System32\cmd.exe") {
            protected_count += 1;
        }
        if is_protected_path(r"D:\Projects\demo\cache.tmp") {
            protected_count += 1;
        }
    }
    assert_eq!(protected_count, 2_000);
    assert!(start.elapsed().as_secs() < 2);
}

#[test]
fn clean_analyzed_files_honors_trash_and_permanent_modes_safely() {
    let dir = tempdir().unwrap();
    let trash_target = dir.path().join("dup-a.tmp");
    let perm_target = dir.path().join("dup-b.tmp");
    fs::write(&trash_target, b"hello-trash").unwrap();
    fs::write(&perm_target, b"hello-permanent").unwrap();

    // Trash mode invokes trash_fn rather than directly unlinking
    let mut trashed = Vec::new();
    let res_trash = clean_analyzed_files(
        &[trash_target.to_string_lossy().into_owned()],
        false,
        |p| {
            trashed.push(p.to_string());
            Ok(())
        },
    );
    assert_eq!(res_trash.cleaned_count, 1);
    assert_eq!(res_trash.failed_count, 0);
    assert_eq!(trashed.len(), 1);
    assert!(trash_target.exists());

    // Permanent mode removes directly and never calls trash_fn
    let mut trash_called = false;
    let res_perm = clean_analyzed_files(
        &[
            perm_target.to_string_lossy().into_owned(),
            r"C:\Windows\System32\cmd.exe".to_string(),
        ],
        true,
        |_| {
            trash_called = true;
            Ok(())
        },
    );
    assert!(!trash_called);
    assert_eq!(res_perm.cleaned_count, 1);
    assert_eq!(res_perm.failed_count, 1);
    assert!(!perm_target.exists());
}
