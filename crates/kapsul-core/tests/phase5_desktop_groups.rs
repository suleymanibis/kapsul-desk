use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::sync::Arc;

use kapsul_core::{
    AppLanguage, CreateDesktopGroupParams, DesktopGroupAppearanceFields, DesktopGroupKind,
    DesktopGroupManager, DesktopGroupTemplateId, DesktopGroupUpdatePatch, DesktopItem,
    DesktopPatternId, DesktopWeatherConfigPatch, DesktopWeatherMode, DesktopWeatherUnit, GroupBox,
    IconSpacing, LayoutWorkArea, LiveDesktopIcon, MAX_DESKTOP_GROUPS, OrganizePlanOptions,
    SaveGroupProfileInput, SemanticDesktopGroup, StorageManager, SystemDesktopIconId, WorkAreaRect,
    ZonePatternId, boxes_overlap, build_desktop_plan, build_group_profile_slots_from_groups,
    classify_desktop_icon, compute_zone_layout_plan, default_zones_for_pattern,
    find_free_slot_in_zone, get_group_template_slots, is_icon_inside_zone,
    pick_desktop_group_for_item, resolve_desktop_group_reflow, resolve_group_drag_position,
    resolve_group_resize, resolve_visible_system_icon_ids, snap_coordinate_to_grid,
};
use tempfile::tempdir;

fn default_work_area() -> WorkAreaRect {
    WorkAreaRect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
    }
}

#[test]
fn group_creation_enforces_file_todo_and_weather_limits() {
    let dir = tempdir().unwrap();
    let storage = Arc::new(StorageManager::new(dir.path().to_path_buf()));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    for i in 0..MAX_DESKTOP_GROUPS {
        let out = mgr
            .create_group(
                CreateDesktopGroupParams {
                    title: Some(format!("Group {}", i + 1)),
                    ..Default::default()
                },
                wa,
                AppLanguage::En,
            )
            .expect("create file group within limit");
        assert_eq!(out.group.kind, Some(DesktopGroupKind::Files));
    }

    let overflow = mgr.create_group(
        CreateDesktopGroupParams {
            title: Some("Sixth Group".into()),
            ..Default::default()
        },
        wa,
        AppLanguage::En,
    );
    assert!(overflow.is_err());

    let todo1 = mgr
        .create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Todo),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .expect("create first todo widget");
    assert_eq!(todo1.group.kind, Some(DesktopGroupKind::Todo));
    assert!(
        mgr.create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Todo),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .is_err()
    );

    let weather1 = mgr
        .create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Weather),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .expect("create first weather widget");
    assert_eq!(weather1.group.kind, Some(DesktopGroupKind::Weather));
    assert!(
        mgr.create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Weather),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .is_err()
    );

    // All 7 created windows (5 file + 1 todo + 1 weather) must be non-overlapping
    let groups = mgr.list_groups();
    assert_eq!(groups.len(), 7);
    for i in 0..groups.len() {
        for j in (i + 1)..groups.len() {
            let a = GroupBox {
                id: groups[i].id.clone(),
                x: groups[i].x,
                y: groups[i].y,
                width: groups[i].width,
                height: groups[i].height,
            };
            let b = GroupBox {
                id: groups[j].id.clone(),
                x: groups[j].x,
                y: groups[j].y,
                width: groups[j].width,
                height: groups[j].height,
            };
            assert!(
                !boxes_overlap(&a, &b, 0.0),
                "Groups {} and {} overlapped: {:?} vs {:?}",
                groups[i].title,
                groups[j].title,
                a,
                b
            );
        }
    }
}

#[test]
fn layout_engine_grid_snap_drag_resize_and_elastic_reflow() {
    assert_eq!(snap_coordinate_to_grid(25.0, 24.0, 12.0), 36.0);
    assert_eq!(snap_coordinate_to_grid(20.0, 24.0, 12.0), 12.0);

    let dir = tempdir().unwrap();
    let storage = Arc::new(StorageManager::new(dir.path().to_path_buf()));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let g1 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Alpha".into()),
                x: Some(12.0),
                y: Some(12.0),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;
    let g2 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Beta".into()),
                x: Some(400.0),
                y: Some(12.0),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;

    let lwa = LayoutWorkArea {
        width: f64::from(wa.width),
        height: f64::from(wa.height),
    };
    let all = vec![g1.clone(), g2.clone()];
    let (dx, dy) =
        resolve_group_drag_position(&all, &g2.id, g1.x, g1.y, lwa, g2.x, g2.y, true);
    let b1 = GroupBox {
        id: g1.id.clone(),
        x: g1.x,
        y: g1.y,
        width: g1.width,
        height: g1.height,
    };
    let b2 = GroupBox {
        id: g2.id.clone(),
        x: dx,
        y: dy,
        width: g2.width,
        height: g2.height,
    };
    assert!(!boxes_overlap(&b1, &b2, 0.0));

    let (rw, rh, resized_all) = resolve_group_resize(&all, &g1.id, 900.0, 500.0, lwa, true);
    assert!(rw >= 220.0 && rh >= 160.0);
    assert_eq!(resized_all.len(), 2);

    let reflowed = resolve_desktop_group_reflow(&all, lwa, None);
    assert_eq!(reflowed.len(), 2);
}

#[test]
fn real_fs_vault_move_remove_delete_and_restore_all() {
    let dir = tempdir().unwrap();
    let data_dir = dir.path().join("data");
    let desktop_dir = dir.path().join("Desktop");
    fs::create_dir_all(&desktop_dir).unwrap();

    let note_path = desktop_dir.join("notes.txt");
    let project_dir = desktop_dir.join("ProjectAlpha");
    fs::write(&note_path, b"hello kapsul vault").unwrap();
    fs::create_dir_all(&project_dir).unwrap();
    fs::write(project_dir.join("readme.md"), b"# alpha").unwrap();

    let storage = Arc::new(StorageManager::new(data_dir));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let created = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Work".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap();
    let gid = created.group.id;

    let add_out = mgr
        .add_items(
            &gid,
            &[
                note_path.to_string_lossy().into_owned(),
                project_dir.to_string_lossy().into_owned(),
            ],
            &desktop_dir,
            None,
            true,
            true,
        )
        .unwrap();
    assert_eq!(add_out.added_count, 2);
    assert!(!note_path.exists(), "file should be moved into vault");
    assert!(!project_dir.exists(), "folder should be moved into vault");

    let item_id = add_out.added_items[0].id.clone();
    let rem_out = mgr.remove_item(&gid, &item_id, &desktop_dir).unwrap();
    assert!(rem_out.restored_to_desktop);
    assert!(note_path.exists());
    assert_eq!(fs::read(&note_path).unwrap(), b"hello kapsul vault");

    // Delete remaining group -> restores ProjectAlpha back to desktop
    let del_out = mgr.delete_group(&gid, &desktop_dir, AppLanguage::En).unwrap();
    assert_eq!(del_out.restored_count, 1);
    assert!(project_dir.join("readme.md").exists());
    assert!(mgr.list_groups().is_empty());
}

#[test]
fn password_scrypt_sanitization_recovery_key_rotation_and_security_question() {
    let dir = tempdir().unwrap();
    let desktop_dir = dir.path().join("Desktop");
    fs::create_dir_all(&desktop_dir).unwrap();
    let secret_file = desktop_dir.join("secret.pdf");
    fs::write(&secret_file, b"classified").unwrap();

    let storage = Arc::new(StorageManager::new(dir.path().join("data")));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let created = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Vault".into()),
                password: Some("init123".into()),
                security_question: Some("İlk evcil hayvan?".into()),
                security_answer: Some("KÖPÜK".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap();
    let gid = created.group.id.clone();
    let first_recovery_key = created
        .recovery_key
        .clone()
        .expect("recovery key generated on protected group creation");

    let added = mgr
        .add_items(
            &gid,
            &[secret_file.to_string_lossy().into_owned()],
            &desktop_dir,
            None,
            true,
            true,
        )
        .unwrap();
    assert_eq!(added.added_count, 1);
    let vaulted_path = added.added_items[0].current_path.clone();

    // Lock group -> renderer must receive 0 hashes, 0 items, hidden_item_count == 1
    mgr.lock(&gid);
    assert!(mgr.is_path_inside_locked_group(&vaulted_path));
    let sanitized = mgr.list_groups_sanitized();
    assert_eq!(sanitized.len(), 1);
    let g_view = &sanitized[0];
    assert_eq!(g_view.password_protected, Some(true));
    assert_eq!(g_view.is_password_locked, Some(true));
    assert_eq!(g_view.hidden_item_count, Some(1));
    assert!(g_view.items.is_empty());
    assert!(g_view.password_hash.is_none());
    assert!(g_view.password_salt.is_none());
    assert!(g_view.recovery_key_hash.is_none());
    assert!(g_view.security_answer_hash.is_none());

    // Cannot delete while locked
    assert!(mgr.delete_group(&gid, &desktop_dir, AppLanguage::En).is_err());

    // Wrong password fails, correct unlocks
    assert!(!mgr.unlock(&gid, "wrong", AppLanguage::En).ok);
    assert!(mgr.unlock(&gid, "init123", AppLanguage::En).ok);
    assert!(!mgr.is_path_inside_locked_group(&vaulted_path));

    // Recovery key rotates key and sets new password
    mgr.lock(&gid);
    let rec = mgr.recover_password(
        &gid,
        "recovery-key",
        &first_recovery_key,
        "newpass456",
        AppLanguage::En,
    );
    assert!(rec.ok, "recovery key should succeed: {:?}", rec.error);
    let second_recovery_key = rec.recovery_key.expect("recovery key must rotate");
    assert_ne!(second_recovery_key, first_recovery_key);

    // Old recovery key must no longer work
    let old_try = mgr.recover_password(
        &gid,
        "recovery-key",
        &first_recovery_key,
        "fail789",
        AppLanguage::En,
    );
    assert!(!old_try.ok);

    // Turkish case-insensitive security question recovery works
    let sq_rec = mgr.recover_password(
        &gid,
        "security-question",
        "  köpük ",
        "final999",
        AppLanguage::Tr,
    );
    assert!(sq_rec.ok, "turkish security answer should match: {:?}", sq_rec.error);

    mgr.lock(&gid);
    assert!(mgr.unlock(&gid, "final999", AppLanguage::Tr).ok);

    // Remove password works
    let rem_pwd = mgr.remove_password(&gid, "final999", AppLanguage::En);
    assert!(rem_pwd.ok);
    assert_ne!(mgr.list_groups()[0].password_protected, Some(true));
}

#[test]
fn style_apply_to_all_and_batch_restore_plus_widgets_and_weather_consent() {
    let dir = tempdir().unwrap();
    let storage = Arc::new(StorageManager::new(dir.path().to_path_buf()));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let g1 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Source".into()),
                color: Some("#ef4444".into()),
                bg_opacity: Some(0.9),
                appearance: DesktopGroupAppearanceFields {
                    corner_radius: Some(22),
                    blur_enabled: Some(false),
                    ..Default::default()
                },
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;
    let g2 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Target".into()),
                color: Some("#3b82f6".into()),
                bg_opacity: Some(0.55),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;

    let applied = mgr.apply_style_to_all(&g1.id).unwrap();
    assert_eq!(applied.updated_count, 1);
    let g2_after = applied.groups.iter().find(|g| g.id == g2.id).unwrap();
    assert!((g2_after.bg_opacity - 0.9).abs() < 1e-6);
    assert_eq!(g2_after.appearance.corner_radius, Some(22));
    assert_eq!(g2_after.color, "#3b82f6", "per-group accent color stays preserved");

    let restored = mgr
        .restore_styles_batch(&applied.previous_by_group_id)
        .unwrap();
    let g2_back = restored.iter().find(|g| g.id == g2.id).unwrap();
    assert!((g2_back.bg_opacity - 0.55).abs() < 1e-6);

    // To-Do CRUD
    let todo_g = mgr
        .create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Todo),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;
    let list1 = mgr
        .todo_add(&todo_g.id, "Ship v2.0.0-alpha", "2026-12-23")
        .unwrap();
    let item_id = list1
        .iter()
        .find(|g| g.id == todo_g.id)
        .unwrap()
        .todo_items
        .as_ref()
        .unwrap()[0]
        .id
        .clone();
    let list2 = mgr.todo_toggle(&todo_g.id, &item_id).unwrap();
    assert!(
        list2
            .iter()
            .find(|g| g.id == todo_g.id)
            .unwrap()
            .todo_items
            .as_ref()
            .unwrap()[0]
            .completed
    );
    let list3 = mgr.todo_delete(&todo_g.id, &item_id).unwrap();
    assert!(
        list3
            .iter()
            .find(|g| g.id == todo_g.id)
            .unwrap()
            .todo_items
            .as_ref()
            .unwrap()
            .is_empty()
    );

    // Weather strict autoLocationConsent enforcement
    let wg = mgr
        .create_group(
            CreateDesktopGroupParams {
                kind: Some(DesktopGroupKind::Weather),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;

    let after_no_consent = mgr
        .weather_update_config(
            &wg.id,
            DesktopWeatherConfigPatch {
                mode: Some(DesktopWeatherMode::Auto),
                auto_location_consent: Some(false),
                city: Some("Istanbul".into()),
                country: Some("Turkey".into()),
                latitude: Some(41.0),
                longitude: Some(28.97),
                unit: Some(DesktopWeatherUnit::C),
            },
        )
        .unwrap();
    let wcfg1 = after_no_consent
        .iter()
        .find(|g| g.id == wg.id)
        .unwrap()
        .weather_config
        .as_ref()
        .unwrap();
    assert_eq!(wcfg1.mode, DesktopWeatherMode::Manual);
    assert_eq!(wcfg1.auto_location_consent, Some(false));

    let after_consent = mgr
        .weather_update_config(
            &wg.id,
            DesktopWeatherConfigPatch {
                mode: Some(DesktopWeatherMode::Auto),
                auto_location_consent: Some(true),
                city: None,
                country: None,
                latitude: None,
                longitude: None,
                unit: Some(DesktopWeatherUnit::F),
            },
        )
        .unwrap();
    let wcfg2 = after_consent
        .iter()
        .find(|g| g.id == wg.id)
        .unwrap()
        .weather_config
        .as_ref()
        .unwrap();
    assert_eq!(wcfg2.mode, DesktopWeatherMode::Auto);
    assert_eq!(wcfg2.auto_location_consent, Some(true));
    assert_eq!(wcfg2.unit, DesktopWeatherUnit::F);
}

#[test]
fn templates_profiles_preserve_private_groups_and_auto_populate() {
    let dir = tempdir().unwrap();
    let desktop_dir = dir.path().join("Desktop");
    fs::create_dir_all(&desktop_dir).unwrap();
    fs::write(desktop_dir.join("report.pdf"), b"pdf").unwrap();
    fs::write(desktop_dir.join("VS Code.lnk"), b"lnk").unwrap();

    let storage = Arc::new(StorageManager::new(dir.path().join("data")));
    let mgr = DesktopGroupManager::new(Arc::clone(&storage));
    let wa = default_work_area();

    let priv_g = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Private".into()),
                password: Some("vault123".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;

    let (groups, populated, _restored_sys, _hidden_sys) = mgr
        .apply_template(
            DesktopGroupTemplateId::CommandQuad,
            wa,
            AppLanguage::En,
            true,
            &desktop_dir,
            None,
            &[],
            |_| BTreeMap::new(),
        )
        .unwrap();
    assert!(groups.iter().any(|g| g.id == priv_g.id));
    assert!(groups.len() <= MAX_DESKTOP_GROUPS);
    assert_eq!(populated, 2);

    let lwa = LayoutWorkArea {
        width: f64::from(wa.width),
        height: f64::from(wa.height),
    };
    let slots = build_group_profile_slots_from_groups(&groups, lwa);
    let (saved_profile, _) = storage
        .save_named_group_profile(SaveGroupProfileInput {
            id: None,
            name: "Daily Setup".into(),
            groups: slots,
        })
        .unwrap();
    let (reapplied, _pop2, _, _) = mgr
        .apply_profile(
            &saved_profile,
            wa,
            AppLanguage::En,
            true,
            &desktop_dir,
            None,
            &[],
            |_| BTreeMap::new(),
        )
        .unwrap();
    assert!(reapplied.iter().any(|g| g.id == priv_g.id));

    let picked = pick_desktop_group_for_item(
        "doc.pdf",
        r"C:\Users\u\Desktop\doc.pdf",
        false,
        None,
        &reapplied,
        None,
    );
    assert!(picked.is_some());
    assert!(!picked.unwrap().password_protected.unwrap_or(false));

    for tid in [
        DesktopGroupTemplateId::CommandQuad,
        DesktopGroupTemplateId::DevWorkbench,
        DesktopGroupTemplateId::MinimalRails,
        DesktopGroupTemplateId::GamerArena,
        DesktopGroupTemplateId::BlankStarter,
    ] {
        let s = get_group_template_slots(tid, AppLanguage::De);
        assert!(!s.is_empty());
    }
}

#[test]
fn zones_planner_desktop_organizer_and_system_icon_visibility() {
    let wa = default_work_area();
    let zones = default_zones_for_pattern(ZonePatternId::CommandQuad);
    assert_eq!(zones.len(), 4);

    let icons = vec![
        LiveDesktopIcon {
            index: 0,
            name: "Visual Studio Code".into(),
            parsing_path: r"C:\Users\u\Desktop\Visual Studio Code.lnk".into(),
            x: 10,
            y: 10,
            is_directory: false,
            is_shortcut: true,
            is_system_icon: false,
            semantic_group: classify_desktop_icon(
                "Visual Studio Code",
                r"C:\Users\u\Desktop\Visual Studio Code.lnk",
                false,
                Some(r"C:\Apps\VSCode\Code.exe"),
                None,
            ),
        },
        LiveDesktopIcon {
            index: 1,
            name: "Budget.xlsx".into(),
            parsing_path: r"C:\Users\u\Desktop\Budget.xlsx".into(),
            x: 10,
            y: 120,
            is_directory: false,
            is_shortcut: false,
            is_system_icon: false,
            semantic_group: SemanticDesktopGroup::Documents,
        },
    ];

    let plan = compute_zone_layout_plan(
        wa,
        96,
        IconSpacing { x: 86, y: 102 },
        &icons,
        &zones,
        &BTreeMap::new(),
    );
    assert_eq!(plan.placements.len(), 2);
    assert_eq!(plan.zones.len(), 4);

    let occupied: Vec<(i32, i32, String)> = plan
        .placements
        .iter()
        .map(|p| (p.x, p.y, p.parsing_path.clone()))
        .collect();
    let (fx, fy) = find_free_slot_in_zone(
        wa,
        96,
        IconSpacing { x: 86, y: 102 },
        &zones[0],
        &occupied,
        None,
    );
    assert!(is_icon_inside_zone(fx, fy, wa, 96, &zones[0]));

    let items = vec![
        DesktopItem {
            name: "Report.pdf".into(),
            full_path: r"C:\Users\u\Desktop\Report.pdf".into(),
            extension: ".pdf".into(),
            is_directory: false,
            is_shortcut: false,
            is_public_desktop: false,
            shortcut_target: None,
            size_bytes: 1024,
            modified_at: "2026-12-23T12:00:00Z".into(),
            detected_app_category: None,
        },
        DesktopItem {
            name: "PublicApp.lnk".into(),
            full_path: r"C:\Users\Public\Desktop\PublicApp.lnk".into(),
            extension: ".lnk".into(),
            is_directory: false,
            is_shortcut: true,
            is_public_desktop: true,
            shortcut_target: None,
            size_bytes: 512,
            modified_at: "2026-12-23T12:00:00Z".into(),
            detected_app_category: None,
        },
    ];
    for pat in [
        DesktopPatternId::SmartCategories,
        DesktopPatternId::DeveloperStudio,
        DesktopPatternId::GamerCockpit,
        DesktopPatternId::MinimalistZen,
        DesktopPatternId::ByFileType,
        DesktopPatternId::Chronological,
    ] {
        let p = build_desktop_plan(
            &items,
            r"C:\Users\u\Desktop",
            pat,
            &OrganizePlanOptions {
                keep_shortcuts_loose: false,
                include_existing_folders: false,
                prefix_numbers: true,
            },
        );
        assert_eq!(p.skipped.len(), 1, "Public Desktop shortcut must always be skipped");
        assert_eq!(p.moves.len(), 1);
    }

    let mut reg = HashMap::new();
    reg.insert("{20D04FE0-3AEA-1069-A2D8-08002B30309D}".to_string(), 0u32);
    let visible = resolve_visible_system_icon_ids(&reg);
    assert!(visible.contains(&SystemDesktopIconId::ThisPc));
    assert!(visible.contains(&SystemDesktopIconId::RecycleBin));
    assert!(!visible.contains(&SystemDesktopIconId::ControlPanel));

    let patch = DesktopGroupUpdatePatch {
        appearance: DesktopGroupAppearanceFields {
            blur_enabled: Some(false),
            ..Default::default()
        },
        ..Default::default()
    };
    assert_eq!(patch.appearance.blur_enabled, Some(false));
}

#[test]
fn desktop_drop_add_items_and_cross_group_and_same_group_move_item() {
    let dir = tempdir().unwrap();
    let desktop_dir = dir.path().join("Desktop");
    let other_dir = dir.path().join("Documents");
    fs::create_dir_all(&desktop_dir).unwrap();
    fs::create_dir_all(&other_dir).unwrap();

    let code_file = desktop_dir.join("main.rs");
    let tool_file = desktop_dir.join("tool.txt");
    let ref_file = other_dir.join("spec.pdf");
    fs::write(&code_file, b"fn main() {}").unwrap();
    fs::write(&tool_file, b"tool").unwrap();
    fs::write(&ref_file, b"%PDF").unwrap();

    let storage = Arc::new(StorageManager::new(dir.path().to_path_buf()));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let g_code = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Kodlama".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap()
        .group;
    let g_other = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Araçlar".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap()
        .group;

    // Collapse target group to verify dropping/moving into it expands it
    let _ = mgr
        .update_group(
            &g_other.id,
            DesktopGroupUpdatePatch {
                collapsed: Some(true),
                ..Default::default()
            },
            None,
        )
        .unwrap();

    // 1. Add items from Desktop (vaulted) and Documents (reference) into Kodlama
    let add_out = mgr
        .add_items(
            &g_code.id,
            &[
                code_file.to_string_lossy().into_owned(),
                tool_file.to_string_lossy().into_owned(),
                ref_file.to_string_lossy().into_owned(),
            ],
            &desktop_dir,
            None,
            true,
            true,
        )
        .unwrap();
    assert_eq!(add_out.added_count, 3);
    assert!(!code_file.exists(), "desktop file vaulted into Kodlama");
    assert!(ref_file.exists(), "non-desktop file stays as reference");

    let code_item_id = add_out
        .added_items
        .iter()
        .find(|i| i.name == "main.rs")
        .unwrap()
        .id
        .clone();
    let ref_item_id = add_out
        .added_items
        .iter()
        .find(|i| i.name == "spec.pdf")
        .unwrap()
        .id
        .clone();

    // 2. Move vaulted item from Kodlama -> Araçlar (cross-group drag-and-drop)
    let after_cross = mgr
        .move_item(&g_code.id, &g_other.id, &code_item_id, Some(0))
        .unwrap();
    let src_after = after_cross.iter().find(|g| g.id == g_code.id).unwrap();
    let dst_after = after_cross.iter().find(|g| g.id == g_other.id).unwrap();
    assert_eq!(src_after.items.len(), 2);
    assert_eq!(dst_after.items.len(), 1);
    assert!(!dst_after.collapsed, "target group expands on cross-group drop");
    assert_eq!(dst_after.items[0].id, code_item_id);
    assert!(
        dst_after.items[0].current_path.contains(&g_other.id),
        "vaulted file physically moved to target group's vault folder"
    );
    assert!(std::path::Path::new(&dst_after.items[0].current_path).exists());

    // 3. Move reference item from Kodlama -> Araçlar at slot 1
    let after_ref_cross = mgr
        .move_item(&g_code.id, &g_other.id, &ref_item_id, Some(1))
        .unwrap();
    let dst_after2 = after_ref_cross.iter().find(|g| g.id == g_other.id).unwrap();
    assert_eq!(dst_after2.items.len(), 2);
    assert_eq!(dst_after2.items[0].id, code_item_id);
    assert_eq!(dst_after2.items[1].id, ref_item_id);

    // 4. Same-group reorder inside Araçlar: move spec.pdf (idx 1) to idx 0
    let after_reorder = mgr
        .move_item(&g_other.id, &g_other.id, &ref_item_id, Some(0))
        .unwrap();
    let dst_reordered = after_reorder.iter().find(|g| g.id == g_other.id).unwrap();
    assert_eq!(dst_reordered.items[0].id, ref_item_id);
    assert_eq!(dst_reordered.items[1].id, code_item_id);
}

#[test]
fn pull_system_icons_relocates_unlocked_and_respects_locked_vaults() {
    let dir = tempdir().unwrap();
    let storage = Arc::new(StorageManager::new(dir.path().to_path_buf()));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let g1 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Sık Kullandıklarım".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap()
        .group;
    let g2 = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Sistem & Klasörler".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap()
        .group;
    let g_locked = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Gizli Kasa".into()),
                password: Some("secret123".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::Tr,
        )
        .unwrap()
        .group;

    // Seed g1 with ThisPc + RecycleBin, and g_locked with ControlPanel, then lock g_locked
    let _ = mgr
        .add_system_icons(
            &g1.id,
            &[SystemDesktopIconId::ThisPc, SystemDesktopIconId::RecycleBin],
            AppLanguage::Tr,
            true,
            true,
        )
        .unwrap();
    let _ = mgr
        .add_system_icons(
            &g_locked.id,
            &[SystemDesktopIconId::ControlPanel],
            AppLanguage::Tr,
            true,
            true,
        )
        .unwrap();
    let _ = mgr.lock(&g_locked.id);

    // 1. Pull into g2 when desktop reports 0 visible icons (all hidden in Registry):
    // must relocate ThisPc + RecycleBin from unlocked g1 into g2, while NEVER stealing ControlPanel from locked g_locked.
    let pulled = mgr
        .pull_system_icons(&g2.id, None, &[], AppLanguage::Tr, true, true)
        .unwrap();
    assert_eq!(pulled.added_count, 2);
    assert!(pulled.added_ids.contains(&SystemDesktopIconId::ThisPc));
    assert!(pulled.added_ids.contains(&SystemDesktopIconId::RecycleBin));
    assert!(!pulled.added_ids.contains(&SystemDesktopIconId::ControlPanel));

    let g1_after = pulled.groups.iter().find(|g| g.id == g1.id).unwrap();
    let g2_after = pulled.groups.iter().find(|g| g.id == g2.id).unwrap();
    let gl_after = pulled.groups.iter().find(|g| g.id == g_locked.id).unwrap();
    assert!(g1_after.items.is_empty(), "relocated system icons removed from g1");
    assert_eq!(g2_after.items.len(), 2, "g2 received relocated system icons");
    assert_eq!(gl_after.items.len(), 1, "locked vault system icon untouched");

    // 2. Pulling again on g2 when desktop & other unlocked groups have none adds remaining unlocked standard icons (UserFiles + Network)
    let pulled_rest = mgr
        .pull_system_icons(&g2.id, None, &[], AppLanguage::Tr, true, true)
        .unwrap();
    assert_eq!(pulled_rest.added_count, 2);
    assert!(pulled_rest.added_ids.contains(&SystemDesktopIconId::UserFiles));
    assert!(pulled_rest.added_ids.contains(&SystemDesktopIconId::Network));

    // 3. Explicit pull of ThisPc into g1 relocates just ThisPc back from g2 to g1
    let pulled_one = mgr
        .pull_system_icons(
            &g1.id,
            Some(&[SystemDesktopIconId::ThisPc]),
            &[],
            AppLanguage::Tr,
            true,
            true,
        )
        .unwrap();
    assert_eq!(pulled_one.added_count, 1);
    assert_eq!(
        pulled_one.groups.iter().find(|g| g.id == g1.id).unwrap().items.len(),
        1
    );
    assert_eq!(
        pulled_one.groups.iter().find(|g| g.id == g2.id).unwrap().items.len(),
        3
    );
}

#[test]
fn locked_vault_canonical_path_guards_and_unlocked_item_membership() {
    let dir = tempdir().unwrap();
    let desktop_dir = dir.path().join("Desktop");
    fs::create_dir_all(&desktop_dir).unwrap();
    let locked_src = desktop_dir.join("vault-secret.txt");
    let unlocked_src = desktop_dir.join("open-note.txt");
    let external_file = dir.path().join("untracked.txt");
    fs::write(&locked_src, b"secret").unwrap();
    fs::write(&unlocked_src, b"public").unwrap();
    fs::write(&external_file, b"outside").unwrap();

    let storage = Arc::new(StorageManager::new(dir.path().join("data")));
    let mgr = DesktopGroupManager::new(storage);
    let wa = default_work_area();

    let locked_group = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Locked Vault".into()),
                password: Some("vaultPass123".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;
    let unlocked_group = mgr
        .create_group(
            CreateDesktopGroupParams {
                title: Some("Open Group".into()),
                ..Default::default()
            },
            wa,
            AppLanguage::En,
        )
        .unwrap()
        .group;

    let locked_path = mgr
        .add_items(
            &locked_group.id,
            &[locked_src.to_string_lossy().into_owned()],
            &desktop_dir,
            None,
            true,
            true,
        )
        .unwrap()
        .added_items[0]
        .current_path
        .clone();
    let unlocked_path = mgr
        .add_items(
            &unlocked_group.id,
            &[unlocked_src.to_string_lossy().into_owned()],
            &desktop_dir,
            None,
            true,
            true,
        )
        .unwrap()
        .added_items[0]
        .current_path
        .clone();

    mgr.lock(&locked_group.id);

    // Locked vault path must be blocked across slash, dot-dot, and extended-prefix variants
    let forward_slash_variant = locked_path.replace('\\', "/");
    let parent_dir = std::path::Path::new(&locked_path).parent().unwrap();
    let file_name = std::path::Path::new(&locked_path)
        .file_name()
        .unwrap()
        .to_string_lossy();
    let dotdot_variant = format!(
        "{}\\..\\{}\\{}",
        parent_dir.display(),
        parent_dir.file_name().unwrap().to_string_lossy(),
        file_name
    );
    let extended_variant = format!("\\\\?\\{}", locked_path);

    assert!(mgr.is_path_inside_locked_group(&locked_path));
    assert!(mgr.is_path_inside_locked_group(&forward_slash_variant));
    assert!(mgr.is_path_inside_locked_group(&dotdot_variant));
    assert!(mgr.is_path_inside_locked_group(&extended_variant));

    // Membership check must allow only unlocked group items, rejecting locked or arbitrary external paths
    assert!(mgr.has_unlocked_item_path(&unlocked_path));
    assert!(mgr.has_unlocked_item_path(&unlocked_path.replace('\\', "/")));
    assert!(!mgr.has_unlocked_item_path(&locked_path));
    assert!(!mgr.has_unlocked_item_path(&external_file.to_string_lossy()));
}
