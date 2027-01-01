mod ipc;
mod services;
mod state;
mod tray;
mod windows;

use std::sync::Arc;

use kapsul_core::{
    AppSettingsPatch, CreateDesktopGroupParams, DesktopGroupKind, DesktopGroupRect,
    PositionIconTarget,
};
use kapsul_win32::shell_links::{reconcile_start_menu_aumid, register_windows_aumid_registry};
use kapsul_win32::store_identity::ProcessIdentity;
use tauri::{AppHandle, Emitter, Manager, RunEvent};

use crate::ipc::desktop::{broadcast_groups_changed, get_primary_work_area_dips};
use crate::services::folder_watcher::FolderWatcherConfig;
use crate::services::uptime_service::UptimeConfig;
use crate::state::AppState;
use crate::tray::ensure_tray;
use crate::windows::{
    create_or_show_main_window, ensure_overlay_window, sync_overlay_bounds, sync_overlay_visibility,
};

fn handle_context_menu_cli_action(app: &AppHandle, state: &AppState, argv: &[String]) -> bool {
    let kind = if argv.iter().any(|a| a == "--new-todo-group") {
        Some(DesktopGroupKind::Todo)
    } else if argv.iter().any(|a| a == "--new-weather-group") {
        Some(DesktopGroupKind::Weather)
    } else if argv.iter().any(|a| a == "--new-desktop-group") {
        Some(DesktopGroupKind::Files)
    } else {
        None
    };

    let Some(kind) = kind else {
        return false;
    };

    let _ = state.storage.update_app_settings(AppSettingsPatch {
        desktop_groups_enabled: Some(true),
        ..Default::default()
    });
    let wa = get_primary_work_area_dips(state);
    let lang = state.current_language();
    let _ = state.groups.create_group(
        CreateDesktopGroupParams {
            kind: Some(kind),
            ..Default::default()
        },
        wa,
        lang,
    );
    broadcast_groups_changed(app, state);
    true
}

fn run_automated_spike_verification(app: &AppHandle, state: &AppState) -> Result<(), String> {
    // 1. Verify STA COM IFolderView2 read + safe no-op round-trip reposition.
    let snapshot = state
        .desktop_icons
        .read_state()
        .map_err(|e| format!("IFolderView2 read failed: {e}"))?;

    if snapshot.screen_width <= 0 || snapshot.screen_height <= 0 || snapshot.dpi < 96 {
        return Err(format!(
            "invalid desktop metrics: {}x{} dpi={}",
            snapshot.screen_width, snapshot.screen_height, snapshot.dpi
        ));
    }

    let mut reposition_verified = "no-icons-on-desktop";
    if let Some(first) = snapshot.icons.first() {
        let res = state
            .desktop_icons
            .position_icons(
                vec![PositionIconTarget {
                    parsing_path: first.parsing_path.clone(),
                    name: first.name.clone(),
                    x: first.x,
                    y: first.y,
                }],
                false,
                false,
                snapshot.folder_flags,
            )
            .map_err(|e| format!("IFolderView2 position_icons failed: {e}"))?;
        if res.positioned != 1 || !res.unplaced.is_empty() {
            return Err(format!(
                "IFolderView2 round-trip mismatch: positioned={} unplaced={:?}",
                res.positioned, res.unplaced
            ));
        }
        reposition_verified = "1-icon-roundtrip-ok";
    }

    // 2. Verify transparent #overlay WebView2 + Win32 SetWindowRgn + HWND_BOTTOM + DPI scaling.
    let hwnd = ensure_overlay_window(app, state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;

    let sample_rects = vec![
        DesktopGroupRect {
            id: Some("spike-1".into()),
            x: 48.0,
            y: 48.0,
            width: 320.0,
            height: 220.0,
            radius: Some(16.0),
        },
        DesktopGroupRect {
            id: Some("spike-2".into()),
            x: 400.0,
            y: 48.0,
            width: 280.0,
            height: 200.0,
            radius: Some(12.0),
        },
    ];
    bridge
        .set_regions(&sample_rects, None)
        .map_err(|e| format!("set_regions failed: {e}"))?;

    let diag = bridge
        .diagnostics()
        .ok_or_else(|| "overlay diagnostics unavailable".to_string())?;
    if !diag.is_valid || !diag.is_tool_window || diag.is_topmost || !diag.is_no_activate {
        return Err(format!("unexpected overlay Win32 styles: {diag:?}"));
    }
    let Some((left, top, right, bottom)) = diag.region_box else {
        return Err("SetWindowRgn did not produce an active region box".into());
    };
    if right <= left || bottom <= top {
        return Err(format!(
            "degenerate overlay region box: ({left},{top})-({right},{bottom})"
        ));
    }

    bridge
        .set_full_interactive()
        .map_err(|e| format!("set_full_interactive failed: {e}"))?;
    bridge
        .set_focusable(true)
        .map_err(|e| format!("set_focusable(true) failed: {e}"))?;
    bridge
        .set_focusable(false)
        .map_err(|e| format!("set_focusable(false) failed: {e}"))?;
    bridge
        .set_regions(&[], None)
        .map_err(|e| format!("empty click-through region failed: {e}"))?;
    bridge
        .send_to_bottom()
        .map_err(|e| format!("send_to_bottom failed: {e}"))?;

    let drop_targets = kapsul_win32::overlay_bridge::inspect_overlay_drop_targets(hwnd);
    let has_render_drop_target = drop_targets
        .iter()
        .any(|(cls, _, has_dt)| cls == "Chrome_RenderWidgetHostHWND" && *has_dt);
    if !has_render_drop_target {
        return Err(format!(
            "overlay missing OLE IDropTarget on Chrome_RenderWidgetHostHWND: {drop_targets:?}"
        ));
    }
    println!(
        "KAPSUL_SPIKE_OK hwnd={} dpi={} screen={}x{} work={}x{} icons={} reposition={} rgn=({},{},{},{}) drop_targets={:?}",
        hwnd,
        diag.dpi,
        snapshot.screen_width,
        snapshot.screen_height,
        snapshot.work_width,
        snapshot.work_height,
        snapshot.icons.len(),
        reposition_verified,
        left,
        top,
        right,
        bottom,
        drop_targets
    );
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run(identity: ProcessIdentity) {
    let args: Vec<String> = std::env::args().collect();
    let spike_mode = args.iter().any(|a| a == "--spike")
        || std::env::var("KAPSUL_SPIKE_TEST").ok().as_deref() == Some("1");
    let is_autostart = args.iter().any(|a| a == "--autostart");
    let is_smoke = std::env::var("KAPSUL_SMOKE_TEST").ok().as_deref() == Some("1");

    let app_state = AppState::initialize(identity).expect("failed to initialize Kapsul AppState");

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());

    // Register single-instance lock for normal runs (skipped during isolated --spike runs).
    if !spike_mode {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(state) = app.try_state::<AppState>() {
                if handle_context_menu_cli_action(app, &state, &argv) {
                    return;
                }
            }
            let open_palette = argv.iter().any(|a| a == "--palette");
            let _ = create_or_show_main_window(app, open_palette);
        }));
    }

    let startup_args = args.clone();

    macro_rules! register_kapsul_handlers {
        ($builder:expr $(, $extra:path)* $(,)?) => {
            $builder.invoke_handler(tauri::generate_handler![
                ipc::window_minimize,
                ipc::window_maximize,
                ipc::window_close,
                ipc::window_is_maximized,
                ipc::system_get_telemetry,
                ipc::system_open_external,
                ipc::settings_get,
                ipc::settings_update,
                ipc::settings_get_auto_launch_status,
                ipc::settings_open_data_dir,
                ipc::settings_reset_overrides,
                ipc::settings_clear_history,
                ipc::palette_get_pinned_apps,
                ipc::palette_save_pinned_apps,
                ipc::palette_take_pending_open,
                ipc::actions_status,
                ipc::actions_undo,
                ipc::actions_redo,
                ipc::backup_export,
                ipc::backup_import,
                ipc::about_get_info,
                ipc::about_export_diagnostics,
                ipc::folder_pick,
                ipc::folder_stats,
                ipc::folder_plan,
                ipc::folder_apply,
                ipc::folder_get_rules,
                ipc::folder_save_rules,
                ipc::folder_open_path,
                ipc::subfolder_list,
                ipc::subfolder_preview_bulk_rename,
                ipc::subfolder_rename_batch,
                ipc::subfolder_create,
                ipc::subfolder_move,
                ipc::subfolder_auto_group_plan,
                ipc::history_list,
                ipc::history_undo,
                ipc::history_redo,
                ipc::folderwatch_status,
                ipc::junk_scan,
                ipc::junk_cancel,
                ipc::junk_clean,
                ipc::disk_analyze,
                ipc::disk_trash_files,
                ipc::disk_scan_node_modules,
                ipc::disk_clean_node_modules,
                ipc::apps_scan,
                ipc::apps_get_icons,
                ipc::apps_launch,
                ipc::apps_open_folder,
                ipc::apps_set_category,
                ipc::apps_toggle_favorite,
                ipc::apps_uninstall,
                ipc::apps_scan_leftovers,
                ipc::apps_clean_leftovers,
                ipc::winget_availability,
                ipc::winget_check,
                ipc::winget_upgrade,
                ipc::winget_upgrade_all,
                ipc::winget_cancel,
                ipc::startup_list,
                ipc::startup_toggle,
                ipc::startup_add,
                ipc::startup_remove,
                ipc::startup_pick_exe,
                ipc::usage_snapshot,
                ipc::usage_sample_now,
                ipc::usage_reset,
                ipc::health_get_summary,
                ipc::uptime_status,
                ipc::uptime_test,
                ipc::desktop_analyze,
                ipc::desktop_plan,
                ipc::desktop_apply,
                ipc::zones_read_state,
                ipc::zones_plan,
                ipc::zones_apply,
                ipc::zones_snapshots,
                ipc::zones_get_active_profile,
                ipc::zones_list_profiles,
                ipc::zones_save_profile,
                ipc::zones_delete_profile,
                ipc::zones_apply_profile,
                ipc::zones_restore,
                ipc::zones_pick_image,
                ipc::groups_get_state,
                ipc::groups_create,
                ipc::groups_update,
                ipc::groups_apply_style_to_all,
                ipc::groups_add_items,
                ipc::groups_add_system_icons,
                ipc::groups_refresh,
                ipc::groups_remove_item,
                ipc::groups_drop_out_to_desktop,
                ipc::groups_move_item,
                ipc::groups_delete,
                ipc::groups_restore_all,
                ipc::groups_set_password,
                ipc::groups_recover_password,
                ipc::groups_emergency_reset_legacy,
                ipc::groups_remove_password,
                ipc::groups_unlock,
                ipc::groups_lock,
                ipc::groups_apply_template,
                ipc::groups_list_profiles,
                ipc::groups_save_profile,
                ipc::groups_delete_profile,
                ipc::groups_apply_profile,
                ipc::groups_todo_add,
                ipc::groups_todo_toggle,
                ipc::groups_todo_delete,
                ipc::groups_weather_update_config,
                ipc::groups_weather_fetch,
                ipc::groups_weather_search_cities,
                ipc::groups_get_wallpaper,
                ipc::groups_get_wallpaper_info,
                ipc::groups_open_item,
                ipc::groups_show_item_in_folder,
                ipc::groups_sync_regions,
                ipc::groups_open_customize,
                ipc::groups_take_pending_customize,
                ipc::groups_pick_files,
                ipc::groups_set_interactive_mode,
                ipc::groups_set_focusable,
                ipc::groups_send_to_bottom,
                ipc::autowatch_status,
                ipc::antiscramble_status,
                ipc::antiscramble_restore_now,
                ipc::updater_get_state,
                ipc::updater_check,
                ipc::updater_download,
                ipc::updater_cancel,
                ipc::updater_install,
                ipc::updater_skip,
                $($extra,)*
            ])
        };
    }

    let builder = builder.manage(app_state);
    #[cfg(debug_assertions)]
    let builder = register_kapsul_handlers!(
        builder,
        ipc::spike_overlay_sync_regions,
        ipc::spike_overlay_set_interactive,
        ipc::spike_overlay_set_focusable,
        ipc::spike_overlay_send_to_bottom,
        ipc::spike_desktop_read_icons,
        ipc::spike_desktop_position_icons,
    );
    #[cfg(not(debug_assertions))]
    let builder = register_kapsul_handlers!(builder);

    let app = builder
        .setup(move |app| {
            let handle = app.handle().clone();
            let state = handle.state::<AppState>();

            if spike_mode {
                if let Ok(mut rt) = state.runtime.lock() {
                    rt.is_quitting = true;
                }
                match run_automated_spike_verification(&handle, &state) {
                    Ok(()) => {
                        if let Ok(mut bridge) = state.overlay.lock() {
                            bridge.detach();
                        }
                        handle.exit(0);
                    }
                    Err(err) => {
                        eprintln!("KAPSUL_SPIKE_FAIL: {err}");
                        if let Ok(mut bridge) = state.overlay.lock() {
                            bridge.detach();
                        }
                        handle.exit(1);
                    }
                }
                return Ok(());
            }

            let keep_tray = state.should_keep_tray();
            if keep_tray && !ensure_tray(&handle) {
                // During Windows login (--autostart), Explorer's taskbar/tray may not be ready yet.
                // Retry cleanly in the background until Shell_TrayWnd accepts our icon.
                let h_tray = handle.clone();
                tauri::async_runtime::spawn(async move {
                    for _ in 0..15 {
                        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                        let still_wants_tray = h_tray
                            .try_state::<AppState>()
                            .map(|s| !s.is_quitting() && s.should_keep_tray())
                            .unwrap_or(false);
                        if !still_wants_tray || ensure_tray(&h_tray) {
                            break;
                        }
                    }
                });
            }

            ipc::seed_history_undo_stack(&state);
            ipc::wire_folder_watcher_events(handle.clone(), &state);
            state.uptime.attach_app(handle.clone());
            state.updater.attach_app(handle.clone());

            // Wire Desktop Watcher & Anti-Scramble event broadcasters
            {
                let h_ev = handle.clone();
                let h_grp = handle.clone();
                state.desktop_watcher.set_callbacks(
                    Arc::new(move |ev| {
                        let _ = h_ev.emit("autowatch:event", &ev);
                    }),
                    Arc::new(move || {
                        if let Some(st) = h_grp.try_state::<AppState>() {
                            broadcast_groups_changed(&h_grp, &st);
                        }
                    }),
                );

                let h_as = handle.clone();
                state.anti_scramble.set_on_restored(Arc::new(move |payload| {
                    let _ = h_as.emit("antiscramble:restored", &payload);
                }));
            }

            if !is_smoke {
                // Reconcile Start Menu Kapsul.lnk AUMID + HKCU AppUserModelId registry in background
                let id_copy = state.identity.clone();
                std::thread::spawn(move || {
                    if let Ok(exe) = std::env::current_exe() {
                        let exe_str = exe.to_string_lossy().into_owned();
                        if let Some(aumid) = id_copy.aumid.as_deref() {
                            register_windows_aumid_registry(
                                aumid,
                                "Kapsül",
                                &exe_str,
                                id_copy.is_store_package,
                            );
                            let _ = reconcile_start_menu_aumid(
                                aumid,
                                &exe_str,
                                &exe_str,
                                "Kapsül",
                                id_copy.is_store_package,
                                !cfg!(debug_assertions),
                            );
                        }
                    }
                });

                let data = state.storage.load_user_data();

                // Reconcile Windows startup registration on boot/launch so upgrading or moving
                // the executable never leaves `launchAtStartup: true` pointing at a stale/missing path.
                if data.settings.launch_at_startup {
                    let is_store = state.identity.is_store_package;
                    std::thread::spawn(move || {
                        let _ = kapsul_win32::startup::reconcile_auto_launch_on_startup_win32(
                            true, is_store,
                        );
                    });
                }

                state.usage.start();
                state.uptime.configure(UptimeConfig {
                    enabled: data.settings.uptime_alerts_enabled,
                    threshold_hours: data.settings.uptime_threshold_hours,
                    max_notifications: data.settings.uptime_max_notifications,
                    interval_minutes: data.settings.uptime_interval_minutes,
                    lang: data.settings.language,
                });

                if data.settings.auto_watch_folder {
                    state.folder_watcher.configure(
                        Arc::clone(&state.storage),
                        FolderWatcherConfig {
                            enabled: true,
                            target_path: Some(data.settings.auto_watch_folder_path.clone()),
                            target_paths: data.settings.auto_watch_folder_paths.clone(),
                            mode: data.settings.auto_watch_folder_mode,
                            prefix_numbers: data.settings.auto_watch_folder_prefix_numbers,
                            delay_ms: Some(data.settings.auto_watch_delay_ms),
                            stability_check_ms: None,
                        },
                    );
                }

                if data.settings.auto_watch_desktop {
                    state
                        .desktop_watcher
                        .set_delay_ms(data.settings.auto_watch_delay_ms);
                    state.desktop_watcher.start(
                        Arc::clone(&state.storage),
                        Arc::clone(&state.groups),
                        Arc::clone(&state.desktop_icons),
                    );
                }

                if data.settings.anti_scramble_desktop {
                    state.anti_scramble.configure(
                        true,
                        Arc::clone(&state.storage),
                        Arc::clone(&state.desktop_icons),
                    );
                }

                // Register system-wide Alt+Space Command Palette hotkey ONLY when explicitly enabled
                if data.settings.global_palette_shortcut.unwrap_or(false) {
                    if let Ok(mut hk) = state.global_hotkey.lock() {
                        let h_hk = handle.clone();
                        *hk = kapsul_win32::power_events::GlobalHotkeyListener::start_alt_space(
                            move || {
                                let _ = create_or_show_main_window(&h_hk, true);
                            },
                        );
                    }
                }

                // Always listen to WM_DISPLAYCHANGE / WM_DPICHANGED / SPI_SETWORKAREA so
                // the #overlay window dynamically resizes to any new resolution/DPI/taskbar.
                {
                    let h_disp = handle.clone();
                    let disp_gen = Arc::new(std::sync::atomic::AtomicU64::new(0));
                    if let Ok(mut dl) = state.display_listener.lock() {
                        *dl = kapsul_win32::power_events::DisplayChangeListener::start(move |_w, _h| {
                            let next = disp_gen.fetch_add(1, std::sync::atomic::Ordering::AcqRel) + 1;
                            let g_ref = Arc::clone(&disp_gen);
                            let h_inner = h_disp.clone();
                            tauri::async_runtime::spawn(async move {
                                tokio::time::sleep(std::time::Duration::from_millis(180)).await;
                                if g_ref.load(std::sync::atomic::Ordering::Acquire) != next {
                                    return;
                                }
                                if let Some(st) = h_inner.try_state::<AppState>() {
                                    if st.is_quitting() {
                                        return;
                                    }
                                    sync_overlay_bounds(&h_inner, &st);
                                    broadcast_groups_changed(&h_inner, &st);
                                }
                            });
                        });
                    }
                }

                // Start native wallpaper watcher when Desktop Groups overlay is enabled
                if data.settings.desktop_groups_enabled {
                    if let Ok(mut ww) = state.wallpaper_watcher.lock() {
                        let h_wp = handle.clone();
                        ww.start(move |info| {
                            let _ = h_wp.emit("groups:wallpaper-changed", &info.data_url);
                            let _ = h_wp.emit("groups:wallpaper-info-changed", &info);
                        });
                    }
                    sync_overlay_visibility(&handle, &state);
                    // On Windows boot (--autostart), Explorer desktop / Progman may not be ready at t=0.
                    if is_autostart
                        && !data.desktop_groups.is_empty()
                        && handle.get_webview_window(crate::windows::OVERLAY_WINDOW_LABEL).is_none()
                    {
                        let h_ov = handle.clone();
                        tauri::async_runtime::spawn(async move {
                            for _ in 0..12 {
                                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                                let Some(st) = h_ov.try_state::<AppState>() else {
                                    break;
                                };
                                if st.is_quitting() {
                                    break;
                                }
                                sync_overlay_visibility(&h_ov, &st);
                                if h_ov
                                    .get_webview_window(crate::windows::OVERLAY_WINDOW_LABEL)
                                    .is_some()
                                {
                                    break;
                                }
                            }
                        });
                    }
                }

                // Startup update check runs ONLY if user explicitly opted in (`autoCheckUpdates: true`)
                if data.settings.auto_check_updates {
                    let updater = Arc::clone(&state.updater);
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_secs(6)).await;
                        let _ = updater.check_for_updates(true).await;
                    });
                }

                let _ = handle_context_menu_cli_action(&handle, &state, &startup_args);
            }

            // On --autostart in tray mode, never create the main WebView2 (~5–10 MB RAM).
            let start_silent_in_tray = is_autostart && keep_tray && !is_smoke;
            if !start_silent_in_tray {
                create_or_show_main_window(&handle, false)
                    .map_err(std::io::Error::other)?;
            }

            if is_smoke {
                let smoke_handle = handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                    if let Some(st) = smoke_handle.try_state::<AppState>() {
                        if let Ok(mut rt) = st.runtime.lock() {
                            rt.is_quitting = true;
                        }
                    }
                    smoke_handle.exit(0);
                });
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Kapsul Tauri host");

    app.run(move |app_handle, event| match event {
        RunEvent::ExitRequested { api, .. } => {
            if !spike_mode && !is_smoke {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    if !state.is_quitting() && state.should_keep_tray() {
                        // Keep Rust core + Tray alive even after the main WebView2 is destroyed at 30s idle.
                        api.prevent_exit();
                    }
                }
            }
        }
        RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.folder_watcher.stop();
                state.desktop_watcher.stop();
                state.anti_scramble.stop();
                state.usage.stop();
                state.uptime.stop();
                state.winget.cancel_batch();
                if let Ok(mut ww) = state.wallpaper_watcher.lock() {
                    ww.stop();
                }
                if let Ok(mut dl) = state.display_listener.lock() {
                    *dl = None;
                }
                if let Ok(mut hk) = state.global_hotkey.lock() {
                    *hk = None;
                }
                if let Ok(mut bridge) = state.overlay.lock() {
                    bridge.detach();
                }
            }
        }
        _ => {}
    });
}
