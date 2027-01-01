use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use kapsul_core::{
    AppLanguage, ApplyMovesParams, DesktopGroupManager, HistoryMove, HistoryTransaction,
    HistoryTransactionKind, MoveFsOps, PlannedMove, RealMoveFs, StorageManager, UndoRedoManager,
    UndoRedoOperation, apply_planned_moves, apply_planned_moves_with_ops, normalize_recovery_secret,
    normalize_security_answer, now_iso, redo_history_transaction, undo_history_transaction,
    undo_history_transaction_with_ops, verify_group_password,
};
use tempfile::tempdir;

fn mk_move(id: &str, src: &Path, dst_dir: &Path, name: &str, is_dir: bool) -> PlannedMove {
    PlannedMove {
        id: id.into(),
        source_path: src.to_string_lossy().into_owned(),
        target_dir: dst_dir.to_string_lossy().into_owned(),
        target_path: dst_dir.join(name).to_string_lossy().into_owned(),
        file_name: name.into(),
        bucket: dst_dir
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default(),
        size_bytes: 16,
        is_directory: is_dir,
        reason: "test".into(),
        enabled: true,
        collision_rename: None,
    }
}

#[test]
fn move_executor_partial_apply_locked_file_then_clean_undo_and_redo() {
    let root = tempdir().unwrap();
    let storage = StorageManager::new(root.path().join("_state"));

    let f1 = root.path().join("doc1.txt");
    let f2 = root.path().join("locked.txt");
    let f3 = root.path().join("pic1.png");
    fs::write(&f1, "DOC_ONE").unwrap();
    fs::write(&f2, "LOCKED_TWO").unwrap();
    fs::write(&f3, "PIC_THREE").unwrap();

    let docs_nested = root.path().join("Docs").join("2026");
    let imgs_nested = root.path().join("Images").join("Raw");

    // Simulate OS lock on f2 during apply (cross-platform deterministic + real Win32 lock)
    struct LockedFileOps {
        locked_name: String,
    }
    impl MoveFsOps for LockedFileOps {
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if from.file_name().and_then(|n| n.to_str()) == Some(self.locked_name.as_str()) {
                return Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "SHARING_VIOLATION",
                ));
            }
            RealMoveFs.rename(from, to)
        }
        fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()> {
            RealMoveFs.copy_recursive(from, to)
        }
        fn remove_all(&self, path: &Path) -> io::Result<()> {
            RealMoveFs.remove_all(path)
        }
    }

    let applied = apply_planned_moves_with_ops(
        &storage,
        ApplyMovesParams {
            kind: HistoryTransactionKind::Folder,
            label: "Partial Apply".into(),
            root_path: root.path().to_path_buf(),
            moves: vec![
                mk_move("m1", &f1, &docs_nested, "doc1.txt", false),
                mk_move("m2", &f2, &docs_nested, "locked.txt", false),
                mk_move("m3", &f3, &imgs_nested, "pic1.png", false),
            ],
        },
        &LockedFileOps {
            locked_name: "locked.txt".into(),
        },
    )
    .unwrap();

    assert_eq!(applied.moved_count, 2);
    assert_eq!(applied.failed_count, 1);
    assert!(docs_nested.join("doc1.txt").exists());
    assert!(imgs_nested.join("pic1.png").exists());
    assert!(f2.exists(), "locked file must remain at original location");
    assert!(!docs_nested.join("locked.txt").exists());

    // Undo restores the 2 moved files and removes ALL newly created nested directories
    let undone = undo_history_transaction(&storage, &applied.transaction_id).unwrap();
    assert_eq!(undone.restored_count, 2);
    assert_eq!(undone.failed_count, 0);
    assert_eq!(fs::read_to_string(&f1).unwrap(), "DOC_ONE");
    assert_eq!(fs::read_to_string(&f2).unwrap(), "LOCKED_TWO");
    assert_eq!(fs::read_to_string(&f3).unwrap(), "PIC_THREE");
    assert!(!root.path().join("Docs").exists());
    assert!(!root.path().join("Images").exists());

    // Redo re-applies the 2 recorded moves cleanly
    let redone = redo_history_transaction(&storage, &applied.transaction_id).unwrap();
    assert_eq!(redone.reapplied_count, 2);
    assert_eq!(redone.failed_count, 0);
    assert_eq!(
        fs::read_to_string(docs_nested.join("doc1.txt")).unwrap(),
        "DOC_ONE"
    );
    assert_eq!(
        fs::read_to_string(imgs_nested.join("pic1.png")).unwrap(),
        "PIC_THREE"
    );
}

#[test]
fn move_executor_multi_dir_persistence_failure_rolls_back_all_moves_and_nested_dirs() {
    let root = tempdir().unwrap();
    // Block StorageManager by creating a regular file where state dir should be
    let bad_state_dir = root.path().join("blocked_state_dir");
    fs::write(&bad_state_dir, "not a directory").unwrap();
    let bad_storage = StorageManager::new(bad_state_dir);

    let f1 = root.path().join("alpha.pdf");
    let f2 = root.path().join("beta.png");
    let f3 = root.path().join("gamma.zip");
    fs::write(&f1, "ALPHA_DATA").unwrap();
    fs::write(&f2, "BETA_DATA").unwrap();
    fs::write(&f3, "GAMMA_DATA").unwrap();

    let d1 = root.path().join("Docs").join("PDF");
    let d2 = root.path().join("Media").join("Images");
    let d3 = root.path().join("Archives");

    let err = apply_planned_moves(
        &bad_storage,
        ApplyMovesParams {
            kind: HistoryTransactionKind::Folder,
            label: "Rollback All".into(),
            root_path: root.path().to_path_buf(),
            moves: vec![
                mk_move("r1", &f1, &d1, "alpha.pdf", false),
                mk_move("r2", &f2, &d2, "beta.png", false),
                mk_move("r3", &f3, &d3, "gamma.zip", false),
            ],
        },
    );
    assert!(err.is_err(), "persistence failure must return Err");

    // Every file must be rolled back to its exact original path and all created dirs removed
    assert_eq!(fs::read_to_string(&f1).unwrap(), "ALPHA_DATA");
    assert_eq!(fs::read_to_string(&f2).unwrap(), "BETA_DATA");
    assert_eq!(fs::read_to_string(&f3).unwrap(), "GAMMA_DATA");
    assert!(!root.path().join("Docs").exists());
    assert!(!root.path().join("Media").exists());
    assert!(!root.path().join("Archives").exists());
}

#[tokio::test]
async fn move_executor_locked_undo_recovery_and_global_undo_redo_manager_integration() {
    let root = tempdir().unwrap();
    let storage = Arc::new(StorageManager::new(root.path().join("_state")));

    let f1 = root.path().join("first.txt");
    let f2 = root.path().join("second.txt");
    let f3 = root.path().join("third.txt");
    fs::write(&f1, "ONE").unwrap();
    fs::write(&f2, "TWO").unwrap();
    fs::write(&f3, "THREE").unwrap();

    let dest = root.path().join("Sorted");
    let applied = apply_planned_moves(
        &storage,
        ApplyMovesParams {
            kind: HistoryTransactionKind::Folder,
            label: "Sort Three".into(),
            root_path: root.path().to_path_buf(),
            moves: vec![
                mk_move("u1", &f1, &dest, "first.txt", false),
                mk_move("u2", &f2, &dest, "second.txt", false),
                mk_move("u3", &f3, &dest, "third.txt", false),
            ],
        },
    )
    .unwrap();
    assert_eq!(applied.moved_count, 3);

    // Lock second.txt during undo via deterministic MoveFsOps (and real Win32 handle on Windows)
    #[cfg(windows)]
    let win_lock = {
        use std::os::windows::fs::OpenOptionsExt;
        Some(
            fs::OpenOptions::new()
                .read(true)
                .write(true)
                .share_mode(0)
                .open(dest.join("second.txt"))
                .unwrap(),
        )
    };
    #[cfg(not(windows))]
    let win_lock: Option<()> = None;

    let fail_second = Arc::new(AtomicBool::new(true));
    struct ToggleLockOps {
        fail_second: Arc<AtomicBool>,
    }
    impl MoveFsOps for ToggleLockOps {
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if self.fail_second.load(Ordering::SeqCst)
                && from.file_name().and_then(|n| n.to_str()) == Some("second.txt")
            {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "LOCKED"));
            }
            RealMoveFs.rename(from, to)
        }
        fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()> {
            RealMoveFs.copy_recursive(from, to)
        }
        fn remove_all(&self, path: &Path) -> io::Result<()> {
            RealMoveFs.remove_all(path)
        }
    }

    let partial = undo_history_transaction_with_ops(
        &storage,
        &applied.transaction_id,
        &ToggleLockOps {
            fail_second: Arc::clone(&fail_second),
        },
    )
    .unwrap();
    assert_eq!(partial.restored_count, 2);
    assert_eq!(partial.failed_count, 1);

    // Transaction MUST remain undone=false so user can retry once file lock releases
    let mid_tx = storage
        .load_user_data()
        .history
        .into_iter()
        .find(|t| t.id == applied.transaction_id)
        .unwrap();
    assert!(!mid_tx.undone);

    // Release lock and retry via global UndoRedoManager
    drop(win_lock);
    fail_second.store(false, Ordering::SeqCst);

    let undo_mgr = UndoRedoManager::new();
    let s1 = Arc::clone(&storage);
    let tx_id1 = applied.transaction_id.clone();
    let s2 = Arc::clone(&storage);
    let tx_id2 = applied.transaction_id.clone();

    undo_mgr.push(UndoRedoOperation {
        id: applied.transaction_id.clone(),
        label: "Sort Three".into(),
        undo: Arc::new(move || {
            let s = Arc::clone(&s1);
            let id = tx_id1.clone();
            Box::pin(async move {
                let res = undo_history_transaction(&s, &id)?;
                if res.failed_count > 0 {
                    Err("partial failure".into())
                } else {
                    Ok(())
                }
            })
        }),
        redo: Arc::new(move || {
            let s = Arc::clone(&s2);
            let id = tx_id2.clone();
            Box::pin(async move {
                let res = redo_history_transaction(&s, &id)?;
                if res.failed_count > 0 {
                    Err("partial failure".into())
                } else {
                    Ok(())
                }
            })
        }),
    });

    let u_res = undo_mgr.undo().await;
    assert!(u_res.ok, "retry undo through UndoRedoManager must succeed: {:?}", u_res.error);
    assert!(u_res.status.can_redo);
    assert_eq!(fs::read_to_string(&f1).unwrap(), "ONE");
    assert_eq!(fs::read_to_string(&f2).unwrap(), "TWO");
    assert_eq!(fs::read_to_string(&f3).unwrap(), "THREE");
    assert!(!dest.exists());

    let done_tx = storage
        .load_user_data()
        .history
        .into_iter()
        .find(|t| t.id == applied.transaction_id)
        .unwrap();
    assert!(done_tx.undone);

    // Global redo re-applies all 3 files
    let r_res = undo_mgr.redo().await;
    assert!(r_res.ok, "redo through UndoRedoManager must succeed: {:?}", r_res.error);
    assert_eq!(fs::read_to_string(dest.join("first.txt")).unwrap(), "ONE");
    assert_eq!(fs::read_to_string(dest.join("second.txt")).unwrap(), "TWO");
    assert_eq!(fs::read_to_string(dest.join("third.txt")).unwrap(), "THREE");
}

#[test]
fn move_executor_chained_rename_partial_staging_failure_preserves_files() {
    let root = tempdir().unwrap();
    let storage = StorageManager::new(root.path().join("_state"));

    let p1 = root.path().join("01.txt");
    let p2 = root.path().join("02.txt");
    let p3 = root.path().join("03.txt");
    fs::write(&p1, "CONTENT_1").unwrap();
    fs::write(&p2, "CONTENT_2").unwrap();
    fs::write(&p3, "CONTENT_3").unwrap();

    // Record a 3-way cyclic/chained transaction: 01 -> 02, 02 -> 03, 03 -> 01
    storage
        .append_history_transaction(HistoryTransaction {
            id: "tx-chain-3".into(),
            kind: HistoryTransactionKind::Folder,
            label: "Chain 3".into(),
            root_path: root.path().to_string_lossy().into_owned(),
            created_at: now_iso(),
            undone: false,
            moves: vec![
                HistoryMove {
                    from: p1.to_string_lossy().into_owned(),
                    to: p2.to_string_lossy().into_owned(),
                },
                HistoryMove {
                    from: p2.to_string_lossy().into_owned(),
                    to: p3.to_string_lossy().into_owned(),
                },
                HistoryMove {
                    from: p3.to_string_lossy().into_owned(),
                    to: p1.to_string_lossy().into_owned(),
                },
            ],
            created_dirs: vec![],
        })
        .unwrap();

    // Fail staging ONLY on 02.txt during undo -> must NOT overwrite or lose any file's bytes!
    struct FailOneStageOps {
        blocked: PathBuf,
    }
    impl MoveFsOps for FailOneStageOps {
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            if from == self.blocked {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "BUSY"));
            }
            RealMoveFs.rename(from, to)
        }
        fn copy_recursive(&self, from: &Path, to: &Path) -> io::Result<()> {
            RealMoveFs.copy_recursive(from, to)
        }
        fn remove_all(&self, path: &Path) -> io::Result<()> {
            RealMoveFs.remove_all(path)
        }
    }

    let partial = undo_history_transaction_with_ops(
        &storage,
        "tx-chain-3",
        &FailOneStageOps {
            blocked: p2.clone(),
        },
    )
    .unwrap();
    assert_eq!(partial.failed_count, 1);

    // Verify zero data loss: all 3 original payloads still exist somewhere in root!
    let mut contents: Vec<String> = fs::read_dir(root.path())
        .unwrap()
        .flatten()
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .map(|e| fs::read_to_string(e.path()).unwrap())
        .collect();
    contents.sort();
    assert_eq!(contents, vec!["CONTENT_1", "CONTENT_2", "CONTENT_3"]);
}

/// Legacy Kapsül `v1.9.18` (Electron / Node.js `crypto.scryptSync(secret, saltHex, 32)`)
/// `state.json` vault compatibility fixture test.
///
/// Verifies 100% backward compatibility with `1.9.18` Electron vaults:
/// - Deserializing legacy `state.json` with `passwordHash`/`passwordSalt`, `recoveryKeyHash`/`recoveryKeySalt`,
///   and `securityQuestion`/`securityAnswerHash`/`securityAnswerSalt`
/// - Unlocking with UTF-8/Turkish password hashed by Node `crypto.scryptSync`
/// - Recovering via `KPS-XXXX-XXXX-XXXX` recovery key (normalized uppercase/whitespace-stripped)
/// - Recovering via Turkish-normalized security question answer
/// - Stripping all hashes/salts from renderer-facing `list_groups_sanitized()` output
#[test]
fn legacy_v1_9_18_electron_scrypt_vault_password_and_recovery_fixture_compatibility() {
    let dir = tempdir().unwrap();
    let data_dir = dir.path().join("kapsul-data");
    fs::create_dir_all(&data_dir).unwrap();

    let vault_item_path = data_dir.join("desktop-vault").join("grp-legacy-1918").join("tax-2025.pdf");
    fs::create_dir_all(vault_item_path.parent().unwrap()).unwrap();
    fs::write(&vault_item_path, b"LEGACY_VAULT_SECRET_PAYLOAD").unwrap();

    // Exact Node.js 22 `crypto.scryptSync(secret, saltHex, 32).toString('hex')` hashes
    // matching Electron 1.9.18 `electron/services/desktopGroupManager.ts`:
    // - Password:        "Şifre!2026_Kapsül"
    // - Recovery Key:    "KPS-ABCD-2345-WXYZ"
    // - Security Answer: "istanbul kadıköy" (normalized from "  İSTANBUL   KADIKÖY  ")
    let legacy_state_json = serde_json::json!({
        "desktopGroups": [
            {
                "id": "grp-legacy-1918",
                "title": "Gizli Kasa 1.9.18",
                "color": "#ffffff",
                "x": 48,
                "y": 48,
                "width": 340,
                "height": 260,
                "collapsed": false,
                "bgOpacity": 0.72,
                "kind": "files",
                "passwordProtected": true,
                "passwordHash": "b7dbdc45989570add60b079a288d0332930a2b5e78757c2b4901647fea21a00f",
                "passwordSalt": "deadbeefcafebabe0011223344556677",
                "recoveryKeyHash": "3fb955f9d5199a4cf07e10c8cea64ad10ef17d3121ce5066e36bdd0c63ffb009",
                "recoveryKeySalt": "aabbccddeeff00112233445566778899",
                "securityQuestion": "İlk yaşadığınız semt?",
                "securityAnswerHash": "8234f04484770eb59c6c0f4edd8a26182524853939c05270a0d27a68757aec9b",
                "securityAnswerSalt": "11223344556677889900aabbccddeeff",
                "items": [
                    {
                        "id": "item-1918-1",
                        "name": "tax-2025.pdf",
                        "originalPath": "C:\\Users\\Demo\\Desktop\\tax-2025.pdf",
                        "currentPath": vault_item_path.to_string_lossy(),
                        "storageMode": "vaulted",
                        "isDirectory": false,
                        "extension": ".pdf",
                        "addedAt": "2026-01-15T10:30:00.000Z"
                    }
                ],
                "createdAt": "2026-01-15T10:30:00.000Z",
                "updatedAt": "2026-01-15T10:30:00.000Z"
            }
        ]
    });

    // Write with UTF-8 BOM too, matching legacy Windows Electron state.json tolerance
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(legacy_state_json.to_string().as_bytes());
    fs::write(data_dir.join("state.json"), bytes).unwrap();

    // 1. Direct crypto verification against all Node 1.9.18 scrypt golden hashes
    assert!(verify_group_password(
        "Şifre!2026_Kapsül",
        "b7dbdc45989570add60b079a288d0332930a2b5e78757c2b4901647fea21a00f",
        "deadbeefcafebabe0011223344556677"
    ));
    assert!(verify_group_password(
        &normalize_recovery_secret("  kps-ab cd-2345-wxyz "),
        "3fb955f9d5199a4cf07e10c8cea64ad10ef17d3121ce5066e36bdd0c63ffb009",
        "aabbccddeeff00112233445566778899"
    ));
    assert!(verify_group_password(
        &normalize_security_answer("  İSTANBUL   KADIKÖY  "),
        "8234f04484770eb59c6c0f4edd8a26182524853939c05270a0d27a68757aec9b",
        "11223344556677889900aabbccddeeff"
    ));

    // 2. Load legacy state.json through StorageManager + DesktopGroupManager
    let storage = Arc::new(StorageManager::new(data_dir));
    let mgr = DesktopGroupManager::new(storage);

    // Locked by default; renderer view strips all secrets and hides items
    let sanitized = mgr.list_groups_sanitized();
    assert_eq!(sanitized.len(), 1);
    let view = &sanitized[0];
    assert_eq!(view.id, "grp-legacy-1918");
    assert_eq!(view.password_protected, Some(true));
    assert_eq!(view.is_password_locked, Some(true));
    assert_eq!(view.hidden_item_count, Some(1));
    assert!(view.items.is_empty());
    assert!(view.password_hash.is_none());
    assert!(view.password_salt.is_none());
    assert!(view.recovery_key_hash.is_none());
    assert!(view.recovery_key_salt.is_none());
    assert!(view.security_answer_hash.is_none());
    assert!(view.security_answer_salt.is_none());

    // 3. Wrong password rejected; legacy 1.9.18 password unlocks cleanly
    assert!(!mgr.unlock("grp-legacy-1918", "wrong-pass", AppLanguage::Tr).ok);
    let unlocked = mgr.unlock("grp-legacy-1918", "Şifre!2026_Kapsül", AppLanguage::Tr);
    assert!(unlocked.ok, "legacy 1.9.18 scrypt password must unlock: {:?}", unlocked.error);
    let open_view = &mgr.list_groups_sanitized()[0];
    assert_eq!(open_view.is_password_locked, Some(false));
    assert_eq!(open_view.items.len(), 1);
    assert_eq!(open_view.items[0].name, "tax-2025.pdf");

    // 4. Lock and recover via legacy 1.9.18 security question (Turkish İ/I/whitespace)
    mgr.lock("grp-legacy-1918");
    assert!(!mgr
        .recover_password(
            "grp-legacy-1918",
            "security-question",
            "ankara",
            "YeniSifre2026!",
            AppLanguage::Tr,
        )
        .ok);
    let sq_ok = mgr.recover_password(
        "grp-legacy-1918",
        "security-question",
        "  İSTANBUL   KADIKÖY ",
        "YeniSifre2026!",
        AppLanguage::Tr,
    );
    assert!(sq_ok.ok, "legacy 1.9.18 security question recovery failed: {:?}", sq_ok.error);

    // 5. Lock and recover via legacy 1.9.18 recovery key (spaced lowercase input -> rotates key)
    mgr.lock("grp-legacy-1918");
    let rk_ok = mgr.recover_password(
        "grp-legacy-1918",
        "recovery-key",
        "  kps-ab cd-2345-wxyz ",
        "FinalPass#210",
        AppLanguage::En,
    );
    assert!(rk_ok.ok, "legacy 1.9.18 recovery key failed: {:?}", rk_ok.error);
    let rotated = rk_ok.recovery_key.expect("recovery key must rotate");
    assert!(rotated.starts_with("KPS-"));
    assert_ne!(rotated, "KPS-ABCD-2345-WXYZ");

    // Old 1.9.18 recovery key must now be invalidated, and new password must unlock
    mgr.lock("grp-legacy-1918");
    assert!(!mgr
        .recover_password(
            "grp-legacy-1918",
            "recovery-key",
            "KPS-ABCD-2345-WXYZ",
            "ShouldFail99",
            AppLanguage::En,
        )
        .ok);
    assert!(mgr.unlock("grp-legacy-1918", "FinalPass#210", AppLanguage::En).ok);
}

#[test]
fn move_executor_blocks_file_name_traversal_and_root_escape() {
    let root = tempdir().unwrap();
    let outside = tempdir().unwrap();
    let storage = StorageManager::new(root.path().join("_state"));

    let src_inside = root.path().join("doc.txt");
    let src_outside = outside.path().join("external.txt");
    fs::write(&src_inside, "INSIDE").unwrap();
    fs::write(&src_outside, "OUTSIDE").unwrap();

    let safe_dir = root.path().join("Docs");
    let outside_dir = outside.path().join("Escape");

    let moves = vec![
        // 1. file_name path traversal
        mk_move("m1", &src_inside, &safe_dir, "..\\escape.txt", false),
        // 2. file_name absolute path
        mk_move("m2", &src_inside, &safe_dir, "C:\\Windows\\System32\\x.dll", false),
        // 3. target_dir outside root_path
        mk_move("m3", &src_inside, &outside_dir, "doc.txt", false),
        // 4. source_path outside root_path (Folder kind)
        mk_move("m4", &src_outside, &safe_dir, "external.txt", false),
    ];

    let applied = apply_planned_moves(
        &storage,
        ApplyMovesParams {
            kind: HistoryTransactionKind::Folder,
            root_path: root.path().to_path_buf(),
            label: "Security boundary test".into(),
            moves,
        },
    )
    .unwrap();

    assert_eq!(applied.moved_count, 0);
    assert_eq!(applied.failed_count, 4);
    assert!(src_inside.exists());
    assert!(src_outside.exists());
    assert!(!outside_dir.join("doc.txt").exists());
    assert!(!root.path().join("escape.txt").exists());
}
