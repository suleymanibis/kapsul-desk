use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::{DateTime, Utc};
use kapsul_core::{
    ActiveWallpaperInfo, ActiveZoneProfile, AntiScrambleStatus, ApplyPlanResult,
    ApplyZoneLayoutResult, AutoWatchStatus, CategorizeInput, CreateDesktopGroupParams,
    DesktopAnalyzeResult, DesktopGroupProfileSlot, DesktopGroupRect, DesktopGroupTemplateId,
    DesktopGroupUpdatePatch, DesktopGroupWindow, DesktopGroupsState, DesktopItem,
    DesktopPatternId, DesktopWeatherConfig, DesktopWeatherConfigPatch, DesktopZoneDef,
    DesktopZoneRestoreResult, DesktopZoneSnapshot, DesktopZoneSnapshotIcon, HistoryTransactionKind,
    IconSpacing, LayoutWorkArea, LiveDesktopIcon, LiveDesktopState, NamedDesktopGroupProfile,
    NamedZoneProfile, OrganizePlan, OrganizePlanOptions, PlannedMove, PositionIconTarget,
    SaveGroupProfileInput, SaveZoneProfileInput, SystemDesktopIconId, UndoRedoOperation,
    WeatherCityMatch, WeatherData, WorkAreaRect, ZoneLayoutPlan, ZonePatternId, ZoneVisualStyle,
    ZoneWallpaperTheme, apply_planned_moves, build_desktop_plan,
    build_group_profile_slots_from_groups, categorize_app, classify_desktop_icon,
    compute_zone_layout_plan, is_ignored_desktop_entry_name, now_iso,
    redo_history_transaction, undo_history_transaction,
};
use kapsul_win32::overlay_bridge::get_primary_monitor_work_area;
use kapsul_win32::paths::get_known_windows_paths;
use kapsul_win32::shell_links::{read_url_shortcut_target, resolve_shortcut_targets_batch};
use kapsul_win32::system_icons::{
    launch_system_desktop_icon, read_visible_system_desktop_icons, set_system_desktop_icons_hidden,
    show_item_in_explorer,
};
use kapsul_win32::wallpaper::{
    ZoneWallpaperRectSpec, encode_image_file_to_data_url, get_active_wallpaper_info,
    read_wallpaper_style_and_tile, render_zone_wallpaper_png, set_desktop_wallpaper,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;
use crate::tray::refresh_tray_menu;
use crate::windows::{
    OVERLAY_WINDOW_LABEL, ensure_overlay_window, open_main_window_for_group_customize,
    sync_overlay_visibility,
};

fn get_desktop_dirs() -> (PathBuf, PathBuf) {
    let user = PathBuf::from(get_known_windows_paths().desktop);
    let pub_root = std::env::var("PUBLIC").unwrap_or_else(|_| r"C:\Users\Public".into());
    let public = PathBuf::from(pub_root).join("Desktop");
    (user, public)
}

pub fn get_primary_work_area_dips(_state: &AppState) -> WorkAreaRect {
    let work = get_primary_monitor_work_area();
    let scale = work.scale();
    WorkAreaRect {
        x: (f64::from(work.work_x) / scale).round() as i32,
        y: (f64::from(work.work_y) / scale).round() as i32,
        width: ((f64::from(work.work_width) / scale).round() as i32).max(640),
        height: ((f64::from(work.work_height) / scale).round() as i32).max(400),
    }
}

pub fn build_groups_state(state: &AppState) -> DesktopGroupsState {
    let data = state.storage.load_user_data();
    DesktopGroupsState {
        enabled: data.settings.desktop_groups_enabled,
        context_menu_enabled: data.settings.desktop_context_menu_enabled,
        groups: state.groups.list_groups_sanitized(),
        work_area: Some(get_primary_work_area_dips(state)),
    }
}

pub fn broadcast_groups_changed(app: &AppHandle, state: &AppState) {
    let gs = build_groups_state(state);
    let _ = app.emit("groups:changed", &gs);
    sync_overlay_visibility(app, state);
}

fn broadcast_actions_status(app: &AppHandle, state: &AppState) {
    let status = state.undo_redo.get_status();
    let _ = app.emit("actions:status-changed", &status);
}

fn resolve_shortcuts_for_paths(paths: &[String]) -> BTreeMap<String, String> {
    let mut lnks = Vec::new();
    let mut out = BTreeMap::new();
    for p in paths {
        let path = Path::new(p);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "lnk" {
            lnks.push(p.clone());
        } else if ext == "url" {
            let u = read_url_shortcut_target(path);
            if !u.is_empty() {
                out.insert(p.clone(), u);
            }
        }
    }
    if !lnks.is_empty() {
        for (k, v) in resolve_shortcut_targets_batch(&lnks) {
            if !v.is_empty() {
                out.insert(k, v);
            }
        }
    }
    out
}

// ============================================================================
// Desktop Organizer Commands (`desktop:*`)
// ============================================================================

fn read_desktop_items_dir(dir: &Path, is_public: bool) -> Vec<DesktopItem> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    let mut lnk_paths = Vec::new();

    for ent in entries.flatten() {
        let name = ent.file_name().to_string_lossy().into_owned();
        if is_ignored_desktop_entry_name(&name) {
            continue;
        }
        let full = ent.path();
        let Ok(meta) = fs::metadata(&full) else {
            continue;
        };
        let is_dir = meta.is_dir();
        let ext = if is_dir {
            String::new()
        } else {
            full.extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
        };
        let is_shortcut = !is_dir && matches!(ext.as_str(), "lnk" | "url" | "appref-ms");
        let full_str = full.to_string_lossy().into_owned();
        if ext == "lnk" {
            lnk_paths.push(full_str.clone());
        }
        let modified_at = meta
            .modified()
            .ok()
            .map(|t| DateTime::<Utc>::from(t).to_rfc3339())
            .unwrap_or_else(now_iso);

        items.push(DesktopItem {
            name,
            full_path: full_str,
            is_directory: is_dir,
            is_shortcut,
            is_public_desktop: is_public,
            extension: ext,
            size_bytes: if is_dir { 0 } else { meta.len() },
            modified_at,
            shortcut_target: None,
            detected_app_category: None,
        });
    }

    let lnk_targets = resolve_shortcut_targets_batch(&lnk_paths);
    for item in &mut items {
        if item.extension == "lnk" {
            item.shortcut_target = lnk_targets.get(&item.full_path).cloned();
        } else if item.extension == "url" {
            let t = read_url_shortcut_target(Path::new(&item.full_path));
            if !t.is_empty() {
                item.shortcut_target = Some(t);
            }
        }
        if item.is_shortcut {
            let base = Path::new(&item.name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&item.name);
            let target_lower = item
                .shortcut_target
                .as_deref()
                .unwrap_or("")
                .to_ascii_lowercase();
            let sources = if target_lower.starts_with("steam://") {
                [kapsul_core::AppSource::Steam]
            } else if target_lower.starts_with("com.epicgames.launcher://") {
                [kapsul_core::AppSource::Epic]
            } else {
                [kapsul_core::AppSource::Desktop]
            };
            let cat = categorize_app(&CategorizeInput {
                name: base.to_string(),
                publisher: None,
                install_location: None,
                launch_target: item.shortcut_target.clone(),
                sources: sources.to_vec(),
            });
            item.detected_app_category = Some(cat.category);
        }
    }

    items
}

#[tauri::command]
pub async fn desktop_analyze() -> Result<DesktopAnalyzeResult, String> {
    tokio::task::spawn_blocking(|| {
        let (user_dir, pub_dir) = get_desktop_dirs();
        let user_items = read_desktop_items_dir(&user_dir, false);
        let pub_items = read_desktop_items_dir(&pub_dir, true);
        let user_count = user_items.len();
        let pub_count = pub_items.len();
        let mut items = user_items;
        items.extend(pub_items);
        items.sort_by(|a, b| {
            b.is_directory
                .cmp(&a.is_directory)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        let total_size_bytes = items.iter().map(|i| i.size_bytes).sum();
        DesktopAnalyzeResult {
            desktop_path: user_dir.to_string_lossy().into_owned(),
            public_desktop_path: pub_dir.to_string_lossy().into_owned(),
            items,
            total_size_bytes,
            user_item_count: user_count,
            public_item_count: pub_count,
        }
    })
    .await
    .map_err(|e| format!("desktop analyze failed: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPlanPayload {
    pub items: Vec<DesktopItem>,
    pub root_path: String,
    pub pattern_id: DesktopPatternId,
    pub options: OrganizePlanOptions,
}

#[tauri::command]
pub fn desktop_plan(payload: DesktopPlanPayload) -> OrganizePlan {
    build_desktop_plan(
        &payload.items,
        &payload.root_path,
        payload.pattern_id,
        &payload.options,
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopApplyPayload {
    pub label: String,
    pub root_path: String,
    pub moves: Vec<PlannedMove>,
}

#[tauri::command]
pub async fn desktop_apply(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: DesktopApplyPayload,
) -> Result<ApplyPlanResult, String> {
    let storage = Arc::clone(&state.storage);
    let label = payload.label.clone();
    let res = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        tokio::task::spawn_blocking(move || {
            apply_planned_moves(
                &storage,
                kapsul_core::ApplyMovesParams {
                    kind: HistoryTransactionKind::Desktop,
                    label: payload.label,
                    root_path: payload.root_path.into(),
                    moves: payload.moves,
                },
            )
            .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("desktop apply failed: {e}"))
        .and_then(|inner| inner)
    };

    let res = res?;
    if res.moved_count > 0 && !res.transaction_id.is_empty() {
        let tx_id = res.transaction_id.clone();
        let st_undo = Arc::clone(&state.storage);
        let st_redo = Arc::clone(&state.storage);
        let tx_u = tx_id.clone();
        let tx_r = tx_id.clone();
        state.undo_redo.push(UndoRedoOperation {
            id: tx_id,
            label,
            undo: Arc::new(move || {
                let s = Arc::clone(&st_undo);
                let id = tx_u.clone();
                Box::pin(async move {
                    tokio::task::spawn_blocking(move || {
                        let r = undo_history_transaction(&s, &id)?;
                        if r.failed_count > 0 && r.restored_count == 0 {
                            Err("Desktop undo failed".into())
                        } else {
                            Ok(())
                        }
                    })
                    .await
                    .map_err(|e| e.to_string())?
                })
            }),
            redo: Arc::new(move || {
                let s = Arc::clone(&st_redo);
                let id = tx_r.clone();
                Box::pin(async move {
                    tokio::task::spawn_blocking(move || {
                        let r = redo_history_transaction(&s, &id)?;
                        if r.failed_count > 0 && r.reapplied_count == 0 {
                            Err("Desktop redo failed".into())
                        } else {
                            Ok(())
                        }
                    })
                    .await
                    .map_err(|e| e.to_string())?
                })
            }),
        });
        broadcast_actions_status(&app, &state);
    }

    Ok(res)
}

// ============================================================================
// Desktop Zones Commands (`zones:*`)
// ============================================================================

fn read_live_desktop_state_inner(
    storage: &kapsul_core::StorageManager,
    desktop_icons: &kapsul_win32::desktop_icons::DesktopIconService,
) -> Result<LiveDesktopState, String> {
    let snap = desktop_icons
        .read_state()
        .map_err(|e| format!("IFolderView2 read failed: {e}"))?;
    let data = storage.load_user_data();

    let mut lnk_paths = Vec::new();
    for ic in &snap.icons {
        if !ic.parsing_path.starts_with("::")
            && Path::new(&ic.parsing_path)
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
        {
            lnk_paths.push(ic.parsing_path.clone());
        }
    }
    let lnk_targets = resolve_shortcut_targets_batch(&lnk_paths);

    let icons: Vec<LiveDesktopIcon> = snap
        .icons
        .into_iter()
        .map(|ic| {
            let is_sys = ic.parsing_path.starts_with("::");
            let p = Path::new(&ic.parsing_path);
            let is_dir = !is_sys && p.is_dir();
            let ext = if is_dir {
                String::new()
            } else {
                p.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase()
            };
            let is_shortcut = !is_dir && matches!(ext.as_str(), "lnk" | "url" | "appref-ms");
            let target = lnk_targets.get(&ic.parsing_path).cloned().or_else(|| {
                (ext == "url")
                    .then(|| read_url_shortcut_target(p))
                    .filter(|s| !s.is_empty())
            });
            let sem = classify_desktop_icon(
                &ic.name,
                &ic.parsing_path,
                is_dir,
                target.as_deref(),
                Some(&data.category_overrides),
            );
            LiveDesktopIcon {
                index: ic.index,
                name: ic.name,
                parsing_path: ic.parsing_path,
                x: ic.x,
                y: ic.y,
                is_system_icon: is_sys,
                is_directory: is_dir,
                is_shortcut,
                semantic_group: sem,
            }
        })
        .collect();

    let (wp_style, tile_wp) = read_wallpaper_style_and_tile();
    let wp_preview = get_active_wallpaper_info(false).data_url;
    let auto_arrange = (snap.folder_flags & 0x0000_0001) != 0;
    let snap_to_grid = (snap.folder_flags & 0x0008_0000) != 0;

    Ok(LiveDesktopState {
        screen_width: snap.screen_width,
        screen_height: snap.screen_height,
        work_area: WorkAreaRect {
            x: snap.work_x,
            y: snap.work_y,
            width: snap.work_width,
            height: snap.work_height,
        },
        dpi: snap.dpi,
        spacing: IconSpacing {
            x: snap.spacing_x,
            y: snap.spacing_y,
        },
        folder_flags: snap.folder_flags,
        auto_arrange,
        snap_to_grid,
        current_wallpaper_path: snap.wallpaper_path,
        wallpaper_style: Some(wp_style),
        tile_wallpaper: Some(tile_wp),
        wallpaper_preview_data_url: wp_preview,
        icons,
    })
}

#[tauri::command]
pub async fn zones_read_state(state: State<'_, AppState>) -> Result<LiveDesktopState, String> {
    let storage = Arc::clone(&state.storage);
    let desktop_icons = Arc::clone(&state.desktop_icons);
    tokio::task::spawn_blocking(move || read_live_desktop_state_inner(&storage, &desktop_icons))
        .await
        .map_err(|e| format!("zones_read_state task failed: {e}"))?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZonesPlanStateInput {
    pub work_area: WorkAreaRect,
    pub dpi: u32,
    pub spacing: IconSpacing,
    pub icons: Vec<LiveDesktopIcon>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZonesPlanPayload {
    pub state: ZonesPlanStateInput,
    pub zones: Vec<DesktopZoneDef>,
    #[serde(default)]
    pub manual_overrides: BTreeMap<String, String>,
}

#[tauri::command]
pub fn zones_plan(payload: ZonesPlanPayload) -> ZoneLayoutPlan {
    compute_zone_layout_plan(
        payload.state.work_area,
        payload.state.dpi,
        payload.state.spacing,
        &payload.state.icons,
        &payload.zones,
        &payload.manual_overrides,
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZonesApplyPayload {
    pub label: String,
    #[serde(default)]
    pub profile_id: Option<String>,
    #[serde(default)]
    pub profile_name: Option<String>,
    #[serde(default)]
    pub pattern_id: Option<ZonePatternId>,
    pub zones: Vec<DesktopZoneDef>,
    pub style: ZoneVisualStyle,
    #[serde(default)]
    pub manual_overrides: BTreeMap<String, String>,
}

fn apply_zone_layout_inner(
    storage: &kapsul_core::StorageManager,
    desktop_icons: &kapsul_win32::desktop_icons::DesktopIconService,
    anti_scramble: &crate::services::anti_scramble::AntiScrambleService,
    payload: ZonesApplyPayload,
) -> Result<ApplyZoneLayoutResult, String> {
    let live = read_live_desktop_state_inner(storage, desktop_icons)?;
    let plan = compute_zone_layout_plan(
        live.work_area,
        live.dpi,
        live.spacing,
        &live.icons,
        &payload.zones,
        &payload.manual_overrides,
    );

    let snapshot_id = format!("zsnap-{}", Utc::now().timestamp_millis());
    let snap = DesktopZoneSnapshot {
        id: snapshot_id.clone(),
        created_at: now_iso(),
        label: payload.label,
        original_wallpaper_path: live.current_wallpaper_path.clone(),
        original_wallpaper_style: live.wallpaper_style.unwrap_or_else(|| "10".into()),
        original_tile_wallpaper: live.tile_wallpaper.unwrap_or_else(|| "0".into()),
        original_folder_flags: live.folder_flags,
        icons: live
            .icons
            .iter()
            .map(|i| DesktopZoneSnapshotIcon {
                name: i.name.clone(),
                parsing_path: i.parsing_path.clone(),
                x: i.x,
                y: i.y,
            })
            .collect(),
        restored: false,
    };
    let _ = storage.append_zone_snapshot(snap);

    let mut generated_wp: Option<String> = None;
    if payload.style.apply_wallpaper {
        let custom_applied = if payload.style.theme == ZoneWallpaperTheme::CustomImage {
            payload
                .style
                .custom_image_path
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty() && !p.starts_with("\\\\") && !p.contains('\0'))
                .and_then(|p| {
                    let pb = Path::new(p);
                    if pb.is_file() && set_desktop_wallpaper(pb, Some("10"), Some("0")) {
                        Some(p.to_string())
                    } else {
                        None
                    }
                })
        } else {
            None
        };

        if let Some(applied_path) = custom_applied {
            generated_wp = Some(applied_path);
        } else {
            let wp_dir = storage.data_dir().join("wallpapers");
            let _ = fs::create_dir_all(&wp_dir);
            let out_path = wp_dir.join(format!("kapsul-zones-{}.png", Utc::now().timestamp_millis()));
            let zone_rects: Vec<ZoneWallpaperRectSpec> = plan
                .zones
                .iter()
                .map(|z| ZoneWallpaperRectSpec {
                    x: z.px_rect.x,
                    y: z.px_rect.y,
                    width: z.px_rect.width,
                    height: z.px_rect.height,
                    accent_hex: z.zone.accent.clone(),
                })
                .collect();
            if render_zone_wallpaper_png(
                live.screen_width.max(640) as u32,
                live.screen_height.max(400) as u32,
                payload.style.theme,
                payload.style.panel_opacity,
                payload.style.show_grid_overlay,
                &zone_rects,
                &out_path,
            )
            .is_ok()
                && set_desktop_wallpaper(&out_path, Some("10"), Some("0"))
            {
                generated_wp = Some(out_path.to_string_lossy().into_owned());
            }
        }
    }

    let mut positioned_count = 0usize;
    if payload.style.apply_icon_positions && !plan.placements.is_empty() {
        let targets: Vec<PositionIconTarget> = plan
            .placements
            .iter()
            .map(|p| PositionIconTarget {
                parsing_path: p.parsing_path.clone(),
                name: p.name.clone(),
                x: p.x,
                y: p.y,
            })
            .collect();
        positioned_count = desktop_icons
            .position_icons(targets, true, false, 0)
            .map(|r| r.positioned)
            .unwrap_or(0);
    }

    let _ = storage.save_active_zone_profile(ActiveZoneProfile {
        profile_id: payload.profile_id,
        profile_name: payload.profile_name,
        pattern_id: payload.pattern_id.unwrap_or(ZonePatternId::CommandQuad),
        zones: payload.zones,
        style: Some(payload.style),
        manual_overrides: payload.manual_overrides,
        screen_width: Some(live.screen_width.max(0) as u32),
        screen_height: Some(live.screen_height.max(0) as u32),
        updated_at: now_iso(),
    });
    anti_scramble.set_expected_resolution(live.screen_width, live.screen_height);

    Ok(ApplyZoneLayoutResult {
        snapshot_id,
        positioned_count,
        total_icons: plan.placements.len(),
        wallpaper_path: generated_wp,
    })
}

#[tauri::command]
pub async fn zones_apply(
    state: State<'_, AppState>,
    payload: ZonesApplyPayload,
) -> Result<ApplyZoneLayoutResult, String> {
    let storage = Arc::clone(&state.storage);
    let desktop_icons = Arc::clone(&state.desktop_icons);
    let anti_scramble = Arc::clone(&state.anti_scramble);
    tokio::task::spawn_blocking(move || {
        apply_zone_layout_inner(&storage, &desktop_icons, &anti_scramble, payload)
    })
    .await
    .map_err(|e| format!("zones_apply task failed: {e}"))?
}

#[tauri::command]
pub fn zones_snapshots(state: State<'_, AppState>) -> Vec<DesktopZoneSnapshot> {
    state.storage.load_user_data().zone_snapshots
}

#[tauri::command]
pub fn zones_get_active_profile(state: State<'_, AppState>) -> Option<ActiveZoneProfile> {
    state.storage.load_user_data().active_zone_profile
}

#[tauri::command]
pub fn zones_list_profiles(state: State<'_, AppState>) -> Vec<NamedZoneProfile> {
    state.storage.load_user_data().saved_zone_profiles
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveZoneProfilePayload {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    pub pattern_id: ZonePatternId,
    pub zones: Vec<DesktopZoneDef>,
    pub style: ZoneVisualStyle,
    #[serde(default)]
    pub manual_overrides: BTreeMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveZoneProfileResponse {
    pub profile: NamedZoneProfile,
    pub profiles: Vec<NamedZoneProfile>,
}

#[tauri::command]
pub fn zones_save_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveZoneProfilePayload,
) -> Result<SaveZoneProfileResponse, String> {
    let (profile, profiles) = state
        .storage
        .save_named_zone_profile(SaveZoneProfileInput {
            id: input.id,
            name: input.name,
            pattern_id: input.pattern_id,
            zones: input.zones,
            style: input.style,
            manual_overrides: input.manual_overrides,
        })
        .map_err(|e| e.to_string())?;
    refresh_tray_menu(&app);
    Ok(SaveZoneProfileResponse { profile, profiles })
}

#[tauri::command]
pub fn zones_delete_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Vec<NamedZoneProfile>, String> {
    let list = state
        .storage
        .delete_named_zone_profile(&profile_id)
        .map_err(|e| e.to_string())?;
    refresh_tray_menu(&app);
    Ok(list)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyZoneProfileResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positioned_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSwitchedEvent {
    pub profile_id: Option<String>,
    pub profile_name: Option<String>,
    pub positioned_count: Option<usize>,
}

pub fn apply_zone_profile_by_id_blocking(
    app: &AppHandle,
    storage: &kapsul_core::StorageManager,
    desktop_icons: &kapsul_win32::desktop_icons::DesktopIconService,
    anti_scramble: &crate::services::anti_scramble::AntiScrambleService,
    profile_id: &str,
) -> ApplyZoneProfileResponse {
    let data = storage.load_user_data();
    let Some(prof) = data
        .saved_zone_profiles
        .into_iter()
        .find(|p| p.id == profile_id)
    else {
        return ApplyZoneProfileResponse {
            ok: false,
            profile_name: None,
            positioned_count: None,
            error: Some("Zone profile not found.".into()),
        };
    };
    let name = prof.name.clone();
    match apply_zone_layout_inner(
        storage,
        desktop_icons,
        anti_scramble,
        ZonesApplyPayload {
            label: format!("Profil: {name}"),
            profile_id: Some(prof.id.clone()),
            profile_name: Some(name.clone()),
            pattern_id: Some(prof.pattern_id),
            zones: prof.zones,
            style: prof.style,
            manual_overrides: prof.manual_overrides,
        },
    ) {
        Ok(res) => {
            let _ = app.emit(
                "zones:profile-switched",
                ProfileSwitchedEvent {
                    profile_id: Some(prof.id),
                    profile_name: Some(name.clone()),
                    positioned_count: Some(res.positioned_count),
                },
            );
            ApplyZoneProfileResponse {
                ok: true,
                profile_name: Some(name),
                positioned_count: Some(res.positioned_count),
                error: None,
            }
        }
        Err(err) => ApplyZoneProfileResponse {
            ok: false,
            profile_name: Some(name),
            positioned_count: None,
            error: Some(err),
        },
    }
}

#[tauri::command]
pub async fn zones_apply_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<ApplyZoneProfileResponse, String> {
    let storage = Arc::clone(&state.storage);
    let desktop_icons = Arc::clone(&state.desktop_icons);
    let anti_scramble = Arc::clone(&state.anti_scramble);
    tokio::task::spawn_blocking(move || {
        apply_zone_profile_by_id_blocking(&app, &storage, &desktop_icons, &anti_scramble, &profile_id)
    })
    .await
    .map_err(|e| format!("zones_apply_profile task failed: {e}"))
}

#[tauri::command]
pub async fn zones_restore(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<DesktopZoneRestoreResult, String> {
    let storage = Arc::clone(&state.storage);
    let desktop_icons = Arc::clone(&state.desktop_icons);
    tokio::task::spawn_blocking(move || {
        let data = storage.load_user_data();
        let Some(snap) = data
            .zone_snapshots
            .into_iter()
            .find(|s| s.id == snapshot_id)
        else {
            return Err("Geri yüklenecek masaüstü kaydı bulunamadı.".into());
        };

        let mut restored_wp = false;
        let mut wp_warning = None;
        if !snap.original_wallpaper_path.is_empty() {
            let wp_path = Path::new(&snap.original_wallpaper_path);
            if wp_path.exists() {
                restored_wp = set_desktop_wallpaper(
                    wp_path,
                    Some(&snap.original_wallpaper_style),
                    Some(&snap.original_tile_wallpaper),
                );
                if !restored_wp {
                    wp_warning = Some("Wallpaper could not be applied by Windows.".into());
                }
            } else {
                wp_warning = Some(format!(
                    "Original wallpaper file not found: {}",
                    snap.original_wallpaper_path
                ));
            }
        }

        let total_snapshot_icons = snap.icons.len();
        let targets: Vec<PositionIconTarget> = snap
            .icons
            .into_iter()
            .map(|ic| PositionIconTarget {
                parsing_path: ic.parsing_path,
                name: ic.name,
                x: ic.x,
                y: ic.y,
            })
            .collect();

        let (restored_icons, unplaced_icons) = if targets.is_empty() {
            (0, Vec::new())
        } else {
            match desktop_icons.position_icons(targets, true, true, snap.original_folder_flags) {
                Ok(r) => (r.positioned, r.unplaced),
                Err(_) => (0, Vec::new()),
            }
        };

        let _ = storage.mark_zone_snapshot_restored(&snapshot_id);
        Ok(DesktopZoneRestoreResult {
            restored_icons,
            total_snapshot_icons,
            unplaced_icons,
            restored_wallpaper: restored_wp,
            wallpaper_warning: wp_warning,
        })
    })
    .await
    .map_err(|e| format!("zones_restore task failed: {e}"))?
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedImageResult {
    pub path: String,
    pub preview_data_url: Option<String>,
}

#[tauri::command]
pub async fn zones_pick_image(app: AppHandle) -> Result<Option<PickedImageResult>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("Images", &["png", "jpg", "jpeg", "webp", "bmp"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });
    let Some(fp) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let Ok(path_buf) = fp.into_path() else {
        return Ok(None);
    };
    let preview = tokio::task::spawn_blocking({
        let p = path_buf.clone();
        move || encode_image_file_to_data_url(&p)
    })
    .await
    .ok()
    .flatten();
    Ok(Some(PickedImageResult {
        path: path_buf.to_string_lossy().into_owned(),
        preview_data_url: preview,
    }))
}

// ============================================================================
// Desktop Groups Commands (`groups:*`)
// ============================================================================

#[tauri::command]
pub fn groups_get_state(state: State<'_, AppState>) -> DesktopGroupsState {
    build_groups_state(&state)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupsCreateResponse {
    pub group: DesktopGroupWindow,
    pub groups: Vec<DesktopGroupWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recovery_key: Option<String>,
}

#[tauri::command]
pub fn groups_create(
    app: AppHandle,
    state: State<'_, AppState>,
    params: Option<CreateDesktopGroupParams>,
) -> Result<GroupsCreateResponse, String> {
    let work_area = get_primary_work_area_dips(&state);
    let lang = state.current_language();
    let out = state
        .groups
        .create_group(params.unwrap_or_default(), work_area, lang)?;
    let safe_groups = state.groups.sanitize_for_renderer(&out.groups);
    let safe_group = safe_groups
        .iter()
        .find(|g| g.id == out.group.id)
        .cloned()
        .unwrap_or_else(|| out.group.sanitized_for_renderer(true));
    broadcast_groups_changed(&app, &state);
    Ok(GroupsCreateResponse {
        group: safe_group,
        groups: safe_groups,
        recovery_key: out.recovery_key,
    })
}

#[tauri::command]
pub fn groups_update(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    patch: DesktopGroupUpdatePatch,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let wa = get_primary_work_area_dips(&state);
    let raw = state.groups.update_group(
        &group_id,
        patch,
        Some(LayoutWorkArea {
            width: f64::from(wa.width),
            height: f64::from(wa.height),
        }),
    )?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyStyleToAllResponse {
    pub updated_count: usize,
    pub groups: Vec<DesktopGroupWindow>,
}

#[tauri::command]
pub fn groups_apply_style_to_all(
    app: AppHandle,
    state: State<'_, AppState>,
    source_group_id: String,
) -> Result<ApplyStyleToAllResponse, String> {
    let out = state.groups.apply_style_to_all(&source_group_id)?;
    if out.updated_count > 0 {
        let prev_map = out.previous_by_group_id.clone();
        let next_map: std::collections::HashMap<String, DesktopGroupUpdatePatch> = prev_map
            .keys()
            .map(|id| (id.clone(), out.applied_patch.clone()))
            .collect();
        let gm_u = Arc::clone(&state.groups);
        let gm_r = Arc::clone(&state.groups);
        let app_u = app.clone();
        let app_r = app.clone();

        state.undo_redo.push(UndoRedoOperation {
            id: format!("gstyle-{}", Utc::now().timestamp_millis()),
            label: "Stili Tüm Gruplara Uygula".into(),
            undo: Arc::new(move || {
                let gm = Arc::clone(&gm_u);
                let map = prev_map.clone();
                let a = app_u.clone();
                Box::pin(async move {
                    gm.restore_styles_batch(&map)?;
                    if let Some(st) = a.try_state::<AppState>() {
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
            redo: Arc::new(move || {
                let gm = Arc::clone(&gm_r);
                let map = next_map.clone();
                let a = app_r.clone();
                Box::pin(async move {
                    gm.restore_styles_batch(&map)?;
                    if let Some(st) = a.try_state::<AppState>() {
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
        });
        broadcast_actions_status(&app, &state);
    }

    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(&app, &state);
    Ok(ApplyStyleToAllResponse {
        updated_count: out.updated_count,
        groups: safe,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddItemsResponse {
    pub added_count: usize,
    pub skipped_count: usize,
    pub groups: Vec<DesktopGroupWindow>,
}

#[tauri::command]
pub fn groups_add_items(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    file_paths: Vec<String>,
) -> Result<AddItemsResponse, String> {
    let (user_d, pub_d) = get_desktop_dirs();
    let out = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        state
            .groups
            .add_items(&group_id, &file_paths, &user_d, Some(&pub_d), true, true)
    }?;

    if out.added_count > 0 {
        let added_ids: Vec<String> = out.added_items.iter().map(|i| i.id.clone()).collect();
        let orig_paths: Vec<String> = out
            .added_items
            .iter()
            .map(|i| i.original_path.clone())
            .collect();
        let gid_u = group_id.clone();
        let gid_r = group_id.clone();
        let gm_u = Arc::clone(&state.groups);
        let gm_r = Arc::clone(&state.groups);
        let app_u = app.clone();
        let app_r = app.clone();

        state.undo_redo.push(UndoRedoOperation {
            id: format!("gadd-{}", Utc::now().timestamp_millis()),
            label: format!("Gruba {} öğe eklendi", out.added_count),
            undo: Arc::new(move || {
                let gm = Arc::clone(&gm_u);
                let ids = added_ids.clone();
                let gid = gid_u.clone();
                let a = app_u.clone();
                Box::pin(async move {
                    let (ud, _) = get_desktop_dirs();
                    if let Some(st) = a.try_state::<AppState>() {
                        {
                            let _watch_guard = st.desktop_watcher.suspend_guard();
                            for id in &ids {
                                if let Ok(rem) = gm.remove_item(&gid, id, &ud) {
                                    if let Some(rp) = rem.restored_path {
                                        st.desktop_watcher.mark_known_path(&rp);
                                    }
                                }
                            }
                        }
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
            redo: Arc::new(move || {
                let gm = Arc::clone(&gm_r);
                let paths = orig_paths.clone();
                let gid = gid_r.clone();
                let a = app_r.clone();
                Box::pin(async move {
                    let (ud, pd) = get_desktop_dirs();
                    if let Some(st) = a.try_state::<AppState>() {
                        {
                            let _watch_guard = st.desktop_watcher.suspend_guard();
                            let _ = gm.add_items(&gid, &paths, &ud, Some(&pd), true, true);
                        }
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
        });
        broadcast_actions_status(&app, &state);
    }

    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(&app, &state);
    Ok(AddItemsResponse {
        added_count: out.added_count,
        skipped_count: out.skipped_count,
        groups: safe,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddSystemIconsResponse {
    pub added_count: usize,
    pub groups: Vec<DesktopGroupWindow>,
}

fn detect_live_visible_system_desktop_icons(state: &AppState) -> Vec<SystemDesktopIconId> {
    let mut visible = read_visible_system_desktop_icons();
    if let Ok(snap) = state.desktop_icons.read_state() {
        for ic in &snap.icons {
            let Some(clsid_part) = ic.parsing_path.strip_prefix("::") else {
                continue;
            };
            for meta in &kapsul_core::SYSTEM_DESKTOP_ICONS {
                if clsid_part.eq_ignore_ascii_case(meta.clsid) && !visible.contains(&meta.id) {
                    visible.push(meta.id);
                }
            }
        }
    }
    visible
}

#[tauri::command]
pub fn groups_add_system_icons(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    icon_ids: Option<Vec<SystemDesktopIconId>>,
) -> Result<AddSystemIconsResponse, String> {
    let desktop_visible = if icon_ids.is_none() {
        detect_live_visible_system_desktop_icons(&state)
    } else {
        Vec::new()
    };
    let lang = state.current_language();
    let out = state.groups.pull_system_icons(
        &group_id,
        icon_ids.as_deref(),
        &desktop_visible,
        lang,
        true,
        true,
    )?;
    if !out.added_ids.is_empty() {
        let _ = set_system_desktop_icons_hidden(&out.added_ids, true);
    }
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(&app, &state);
    Ok(AddSystemIconsResponse {
        added_count: out.added_count,
        groups: safe,
    })
}

#[tauri::command]
pub fn groups_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state.groups.refresh_groups()?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveItemResponse {
    pub restored_to_desktop: bool,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropOutResponse {
    pub dropped_to_desktop: bool,
    pub restored_to_desktop: bool,
    pub groups: Vec<DesktopGroupWindow>,
}

fn remove_item_with_undo(
    app: &AppHandle,
    state: &AppState,
    group_id: &str,
    item_id: &str,
) -> Result<(bool, Vec<DesktopGroupWindow>), String> {
    let (user_d, _) = get_desktop_dirs();
    let out = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        let out = state.groups.remove_item(group_id, item_id, &user_d)?;
        if let Some(ref rp) = out.restored_path {
            state.desktop_watcher.mark_known_path(rp);
        }
        out
    };
    if let Some(sid) = out.restored_system_id {
        let _ = set_system_desktop_icons_hidden(&[sid], false);
    }

    if let Some(removed) = out.removed_item.clone() {
        if !out.failed {
            let gid_u = group_id.to_string();
            let gid_r = group_id.to_string();
            let restored_path = out
                .restored_path
                .clone()
                .unwrap_or_else(|| removed.original_path.clone());
            let removed_sys = removed.system_icon_id;
            let item_name = removed.name.clone();
            let gm_u = Arc::clone(&state.groups);
            let gm_r = Arc::clone(&state.groups);
            let app_u = app.clone();
            let app_r = app.clone();

            state.undo_redo.push(UndoRedoOperation {
                id: format!("grem-{}", Utc::now().timestamp_millis()),
                label: format!("Gruptan çıkarıldı: {item_name}"),
                undo: Arc::new(move || {
                    let gm = Arc::clone(&gm_u);
                    let gid = gid_u.clone();
                    let rp = restored_path.clone();
                    let a = app_u.clone();
                    Box::pin(async move {
                        if let Some(st) = a.try_state::<AppState>() {
                            if let Some(sid) = removed_sys {
                                let lang = st.current_language();
                                let res = gm.add_system_icons(&gid, &[sid], lang, true, true)?;
                                if !res.added_ids.is_empty() {
                                    let _ = set_system_desktop_icons_hidden(&res.added_ids, true);
                                }
                            } else {
                                let (ud, pd) = get_desktop_dirs();
                                let _watch_guard = st.desktop_watcher.suspend_guard();
                                let _ = gm.add_items(&gid, &[rp], &ud, Some(&pd), true, true);
                            }
                            broadcast_groups_changed(&a, &st);
                        }
                        Ok(())
                    })
                }),
                redo: Arc::new(move || {
                    let gm = Arc::clone(&gm_r);
                    let gid = gid_r.clone();
                    let name_ref = item_name.clone();
                    let a = app_r.clone();
                    Box::pin(async move {
                        if let Some(st) = a.try_state::<AppState>() {
                            let target_item_id = gm
                                .list_groups()
                                .into_iter()
                                .find(|g| g.id == gid)
                                .and_then(|g| {
                                    g.items
                                        .into_iter()
                                        .find(|i| i.name == name_ref)
                                        .map(|i| i.id)
                                });
                            if let Some(tid) = target_item_id {
                                let (ud, _) = get_desktop_dirs();
                                {
                                    let _watch_guard = st.desktop_watcher.suspend_guard();
                                    if let Ok(r) = gm.remove_item(&gid, &tid, &ud) {
                                        if let Some(rp) = r.restored_path {
                                            st.desktop_watcher.mark_known_path(&rp);
                                        }
                                        if let Some(sid) = r.restored_system_id {
                                            let _ = set_system_desktop_icons_hidden(&[sid], false);
                                        }
                                    }
                                }
                                broadcast_groups_changed(&a, &st);
                            }
                        }
                        Ok(())
                    })
                }),
            });
            broadcast_actions_status(app, state);
        }
    }

    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(app, state);
    Ok((out.restored_to_desktop, safe))
}

#[tauri::command]
pub fn groups_remove_item(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    item_id: String,
) -> Result<RemoveItemResponse, String> {
    let (restored, groups) = remove_item_with_undo(&app, &state, &group_id, &item_id)?;
    Ok(RemoveItemResponse {
        restored_to_desktop: restored,
        groups,
    })
}

#[tauri::command]
pub fn groups_drop_out_to_desktop(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    item_id: String,
) -> Result<DropOutResponse, String> {
    let (restored, groups) = remove_item_with_undo(&app, &state, &group_id, &item_id)?;
    Ok(DropOutResponse {
        dropped_to_desktop: restored,
        restored_to_desktop: restored,
        groups,
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveItemPayload {
    pub from_group_id: String,
    pub to_group_id: String,
    pub item_id: String,
    #[serde(default)]
    pub target_index: Option<usize>,
}

#[tauri::command]
pub fn groups_move_item(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: MoveItemPayload,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state.groups.move_item(
        &payload.from_group_id,
        &payload.to_group_id,
        &payload.item_id,
        payload.target_index,
    )?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupRestoreCountResponse {
    pub restored_count: usize,
    pub groups: Vec<DesktopGroupWindow>,
}

#[tauri::command]
pub fn groups_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
) -> Result<GroupRestoreCountResponse, String> {
    let (user_d, _) = get_desktop_dirs();
    let lang = state.current_language();
    let out = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        let out = state.groups.delete_group(&group_id, &user_d, lang)?;
        for (_, rp) in &out.restored_entries {
            if let Some(p) = rp {
                state.desktop_watcher.mark_known_path(p);
            }
        }
        out
    };
    if !out.restored_system_ids.is_empty() {
        let _ = set_system_desktop_icons_hidden(&out.restored_system_ids, false);
    }

    if let Some(deleted) = out.deleted_group.clone() {
        let restored_paths: Vec<String> = out
            .restored_entries
            .iter()
            .filter_map(|(_, rp)| rp.clone())
            .collect();
        let restored_sys = out.restored_system_ids.clone();
        let del_id = deleted.id.clone();
        let del_title = deleted.title.clone();
        let gm_u = Arc::clone(&state.groups);
        let gm_r = Arc::clone(&state.groups);
        let app_u = app.clone();
        let app_r = app.clone();

        state.undo_redo.push(UndoRedoOperation {
            id: format!("gdel-{}", Utc::now().timestamp_millis()),
            label: format!("Grup silindi: {del_title}"),
            undo: Arc::new(move || {
                let gm = Arc::clone(&gm_u);
                let snap = deleted.clone();
                let paths = restored_paths.clone();
                let sys = restored_sys.clone();
                let a = app_u.clone();
                Box::pin(async move {
                    let gid = snap.id.clone();
                    gm.restore_deleted_group_snapshot(snap)?;
                    if let Some(st) = a.try_state::<AppState>() {
                        let (ud, pd) = get_desktop_dirs();
                        {
                            let _watch_guard = st.desktop_watcher.suspend_guard();
                            if !paths.is_empty() {
                                let _ = gm.add_items(&gid, &paths, &ud, Some(&pd), false, false);
                            }
                            if !sys.is_empty() {
                                let lang = st.current_language();
                                let r = gm.add_system_icons(&gid, &sys, lang, false, false)?;
                                if !r.added_ids.is_empty() {
                                    let _ = set_system_desktop_icons_hidden(&r.added_ids, true);
                                }
                            }
                        }
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
            redo: Arc::new(move || {
                let gm = Arc::clone(&gm_r);
                let gid = del_id.clone();
                let a = app_r.clone();
                Box::pin(async move {
                    if let Some(st) = a.try_state::<AppState>() {
                        let (ud, _) = get_desktop_dirs();
                        let lang = st.current_language();
                        {
                            let _watch_guard = st.desktop_watcher.suspend_guard();
                            if let Ok(res) = gm.delete_group(&gid, &ud, lang) {
                                for (_, rp) in &res.restored_entries {
                                    if let Some(p) = rp {
                                        st.desktop_watcher.mark_known_path(p);
                                    }
                                }
                                if !res.restored_system_ids.is_empty() {
                                    let _ = set_system_desktop_icons_hidden(
                                        &res.restored_system_ids,
                                        false,
                                    );
                                }
                            }
                        }
                        broadcast_groups_changed(&a, &st);
                    }
                    Ok(())
                })
            }),
        });
        broadcast_actions_status(&app, &state);
    }

    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(&app, &state);
    Ok(GroupRestoreCountResponse {
        restored_count: out.restored_count,
        groups: safe,
    })
}

#[tauri::command]
pub fn groups_restore_all(
    app: AppHandle,
    state: State<'_, AppState>,
    clear_groups: Option<bool>,
) -> Result<GroupRestoreCountResponse, String> {
    let clear = clear_groups.unwrap_or(false);
    let (user_d, _) = get_desktop_dirs();
    let out = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        let out = state.groups.restore_all(clear, false, &user_d)?;
        for (_, _, rp) in &out.restored_entries {
            if let Some(p) = rp {
                state.desktop_watcher.mark_known_path(p);
            }
        }
        out
    };
    if !out.restored_system_ids.is_empty() {
        let _ = set_system_desktop_icons_hidden(&out.restored_system_ids, false);
    }

    let safe = state.groups.sanitize_for_renderer(&out.groups);
    broadcast_groups_changed(&app, &state);
    Ok(GroupRestoreCountResponse {
        restored_count: out.restored_count,
        groups: safe,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupPasswordResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recovery_key: Option<String>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupRecoverResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub new_recovery_key: Option<String>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupEmergencyResetResponse {
    pub ok: bool,
    pub restored_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[tauri::command]
pub fn groups_set_password(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    new_password: String,
    current_password: Option<String>,
    security_question: Option<String>,
    security_answer: Option<String>,
) -> GroupPasswordResponse {
    let lang = state.current_language();
    let out = state.groups.set_password(
        &group_id,
        &new_password,
        current_password.as_deref(),
        security_question.as_deref(),
        security_answer.as_deref(),
        lang,
    );
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    if out.ok {
        broadcast_groups_changed(&app, &state);
    }
    GroupPasswordResponse {
        ok: out.ok,
        error: out.error,
        recovery_key: out.recovery_key,
        groups: safe,
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverPasswordPayload {
    pub group_id: String,
    pub method: String,
    pub secret: String,
    pub new_password: String,
}

#[tauri::command]
pub fn groups_recover_password(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: RecoverPasswordPayload,
) -> GroupRecoverResponse {
    let lang = state.current_language();
    let out = state.groups.recover_password(
        &payload.group_id,
        &payload.method,
        &payload.secret,
        &payload.new_password,
        lang,
    );
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    if out.ok {
        broadcast_groups_changed(&app, &state);
    }
    GroupRecoverResponse {
        ok: out.ok,
        error: out.error,
        new_recovery_key: out.recovery_key,
        groups: safe,
    }
}

#[tauri::command]
pub fn groups_emergency_reset_legacy(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    confirm_title: String,
) -> GroupEmergencyResetResponse {
    let (user_d, _) = get_desktop_dirs();
    let lang = state.current_language();
    let out = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        state
            .groups
            .emergency_reset_legacy(&group_id, &confirm_title, &user_d, lang)
    };
    if !out.restored_system_ids.is_empty() {
        let _ = set_system_desktop_icons_hidden(&out.restored_system_ids, false);
    }
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    if out.ok {
        broadcast_groups_changed(&app, &state);
    }
    GroupEmergencyResetResponse {
        ok: out.ok,
        restored_count: out.restored_count,
        error: out.error,
        groups: safe,
    }
}

#[tauri::command]
pub fn groups_remove_password(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    current_password: String,
) -> GroupPasswordResponse {
    let lang = state.current_language();
    let out = state
        .groups
        .remove_password(&group_id, &current_password, lang);
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    if out.ok {
        broadcast_groups_changed(&app, &state);
    }
    GroupPasswordResponse {
        ok: out.ok,
        error: out.error,
        recovery_key: None,
        groups: safe,
    }
}

#[tauri::command]
pub fn groups_unlock(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    password: String,
) -> GroupPasswordResponse {
    let lang = state.current_language();
    let out = state.groups.unlock(&group_id, &password, lang);
    let safe = state.groups.sanitize_for_renderer(&out.groups);
    if out.ok {
        broadcast_groups_changed(&app, &state);
    }
    GroupPasswordResponse {
        ok: out.ok,
        error: out.error,
        recovery_key: None,
        groups: safe,
    }
}

#[tauri::command]
pub fn groups_lock(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
) -> Vec<DesktopGroupWindow> {
    let raw = state.groups.lock(&group_id);
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    safe
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyTemplateResponse {
    pub groups: Vec<DesktopGroupWindow>,
    pub populated_count: usize,
}

#[tauri::command]
pub fn groups_apply_template(
    app: AppHandle,
    state: State<'_, AppState>,
    template_id: DesktopGroupTemplateId,
    auto_populate_desktop: Option<bool>,
) -> Result<ApplyTemplateResponse, String> {
    let work_area = get_primary_work_area_dips(&state);
    let lang = state.current_language();
    let (user_d, pub_d) = get_desktop_dirs();
    let auto_pop = auto_populate_desktop.unwrap_or(false);

    let (raw, populated_count, restored_sys, hidden_sys) = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        let vis_sys = if auto_pop {
            read_visible_system_desktop_icons()
        } else {
            Vec::new()
        };
        state.groups.apply_template(
            template_id,
            work_area,
            lang,
            auto_pop,
            &user_d,
            Some(&pub_d),
            &vis_sys,
            resolve_shortcuts_for_paths,
        )
    }?;
    if !restored_sys.is_empty() {
        let _ = set_system_desktop_icons_hidden(&restored_sys, false);
    }
    if !hidden_sys.is_empty() {
        let _ = set_system_desktop_icons_hidden(&hidden_sys, true);
    }
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(ApplyTemplateResponse {
        groups: safe,
        populated_count,
    })
}

#[tauri::command]
pub fn groups_list_profiles(state: State<'_, AppState>) -> Vec<NamedDesktopGroupProfile> {
    state.storage.load_user_data().saved_group_profiles
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveGroupProfilePayload {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub groups: Option<Vec<DesktopGroupProfileSlot>>,
    #[serde(default)]
    pub capture_current: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveGroupProfileResponse {
    pub profile: NamedDesktopGroupProfile,
    pub profiles: Vec<NamedDesktopGroupProfile>,
}

#[tauri::command]
pub fn groups_save_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SaveGroupProfilePayload,
) -> Result<SaveGroupProfileResponse, String> {
    let slots = if input.capture_current.unwrap_or(false) || input.groups.is_none() {
        let wa = get_primary_work_area_dips(&state);
        build_group_profile_slots_from_groups(
            &state.groups.list_groups(),
            LayoutWorkArea {
                width: f64::from(wa.width),
                height: f64::from(wa.height),
            },
        )
    } else {
        input.groups.unwrap_or_default()
    };

    let (profile, profiles) = state
        .storage
        .save_named_group_profile(SaveGroupProfileInput {
            id: input.id,
            name: input.name,
            groups: slots,
        })
        .map_err(|e| e.to_string())?;
    refresh_tray_menu(&app);
    Ok(SaveGroupProfileResponse { profile, profiles })
}

#[tauri::command]
pub fn groups_delete_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Vec<NamedDesktopGroupProfile>, String> {
    let list = state
        .storage
        .delete_named_group_profile(&profile_id)
        .map_err(|e| e.to_string())?;
    refresh_tray_menu(&app);
    Ok(list)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyGroupProfileResponse {
    pub groups: Vec<DesktopGroupWindow>,
    pub populated_count: usize,
    pub profile_name: String,
}

pub fn apply_group_profile_by_id(
    app: &AppHandle,
    state: &AppState,
    profile_id: &str,
    auto_populate: bool,
) -> Result<ApplyGroupProfileResponse, String> {
    let data = state.storage.load_user_data();
    let Some(profile) = data
        .saved_group_profiles
        .into_iter()
        .find(|p| p.id == profile_id)
    else {
        return Err("Group profile not found.".into());
    };
    let work_area = get_primary_work_area_dips(state);
    let lang = state.current_language();
    let (user_d, pub_d) = get_desktop_dirs();

    let (raw, populated_count, restored_sys, hidden_sys) = {
        let _watch_guard = state.desktop_watcher.suspend_guard();
        let vis_sys = if auto_populate {
            read_visible_system_desktop_icons()
        } else {
            Vec::new()
        };
        state.groups.apply_profile(
            &profile,
            work_area,
            lang,
            auto_populate,
            &user_d,
            Some(&pub_d),
            &vis_sys,
            resolve_shortcuts_for_paths,
        )
    }?;
    if !restored_sys.is_empty() {
        let _ = set_system_desktop_icons_hidden(&restored_sys, false);
    }
    if !hidden_sys.is_empty() {
        let _ = set_system_desktop_icons_hidden(&hidden_sys, true);
    }
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(app, state);
    Ok(ApplyGroupProfileResponse {
        groups: safe,
        populated_count,
        profile_name: profile.name,
    })
}

#[tauri::command]
pub fn groups_apply_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    auto_populate_desktop: Option<bool>,
) -> Result<ApplyGroupProfileResponse, String> {
    apply_group_profile_by_id(
        &app,
        &state,
        &profile_id,
        auto_populate_desktop.unwrap_or(true),
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoAddInput {
    pub text: String,
    pub due_date: String,
}

#[tauri::command]
pub fn groups_todo_add(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    input: TodoAddInput,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state
        .groups
        .todo_add(&group_id, &input.text, &input.due_date)?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[tauri::command]
pub fn groups_todo_toggle(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    todo_id: String,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state.groups.todo_toggle(&group_id, &todo_id)?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[tauri::command]
pub fn groups_todo_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    todo_id: String,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state.groups.todo_delete(&group_id, &todo_id)?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[tauri::command]
pub fn groups_weather_update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    group_id: String,
    patch: DesktopWeatherConfigPatch,
) -> Result<Vec<DesktopGroupWindow>, String> {
    let raw = state.groups.weather_update_config(&group_id, patch)?;
    let safe = state.groups.sanitize_for_renderer(&raw);
    broadcast_groups_changed(&app, &state);
    Ok(safe)
}

#[tauri::command]
pub async fn groups_weather_fetch(
    state: State<'_, AppState>,
    config: DesktopWeatherConfig,
    force_refresh: Option<bool>,
) -> Result<WeatherData, String> {
    let lang = state.current_language();
    state
        .weather
        .fetch_weather(&config, force_refresh.unwrap_or(false), lang)
        .await
}

#[tauri::command]
pub async fn groups_weather_search_cities(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<WeatherCityMatch>, String> {
    let lang = state.current_language();
    Ok(state.weather.search_cities(&query, lang).await)
}

#[tauri::command]
pub async fn groups_get_wallpaper(force: Option<bool>) -> Result<Option<String>, String> {
    let f = force.unwrap_or(false);
    tokio::task::spawn_blocking(move || get_active_wallpaper_info(f).data_url)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn groups_get_wallpaper_info(force: Option<bool>) -> Result<ActiveWallpaperInfo, String> {
    let f = force.unwrap_or(false);
    tokio::task::spawn_blocking(move || get_active_wallpaper_info(f))
        .await
        .map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenItemResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[tauri::command]
pub fn groups_open_item(
    app: AppHandle,
    state: State<'_, AppState>,
    item_path: String,
) -> OpenItemResult {
    let trimmed = item_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.starts_with("\\\\") {
        return OpenItemResult {
            ok: false,
            error: Some("Invalid or unsupported item path.".into()),
        };
    }
    if state.groups.is_path_inside_locked_group(trimmed) {
        return OpenItemResult {
            ok: false,
            error: Some("Group is password locked.".into()),
        };
    }
    if let Some(slug) = trimmed.strip_prefix("system://") {
        let id = match slug {
            "this-pc" => Some(SystemDesktopIconId::ThisPc),
            "recycle-bin" => Some(SystemDesktopIconId::RecycleBin),
            "control-panel" => Some(SystemDesktopIconId::ControlPanel),
            "user-files" => Some(SystemDesktopIconId::UserFiles),
            "network" => Some(SystemDesktopIconId::Network),
            _ => None,
        };
        if let Some(sys_id) = id {
            return match launch_system_desktop_icon(sys_id) {
                Ok(()) => OpenItemResult {
                    ok: true,
                    error: None,
                },
                Err(e) => OpenItemResult {
                    ok: false,
                    error: Some(e),
                },
            };
        }
        return OpenItemResult {
            ok: false,
            error: Some("Unknown system icon target.".into()),
        };
    }

    if !state.groups.has_unlocked_item_path(trimmed) {
        return OpenItemResult {
            ok: false,
            error: Some("Item path does not belong to an unlocked desktop group.".into()),
        };
    }

    match app.opener().open_path(trimmed, None::<&str>) {
        Ok(()) => OpenItemResult {
            ok: true,
            error: None,
        },
        Err(e) => OpenItemResult {
            ok: false,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub fn groups_show_item_in_folder(
    state: State<'_, AppState>,
    item_path: String,
) -> Result<(), String> {
    let trimmed = item_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.starts_with("\\\\") {
        return Err("Invalid or unsupported item path.".into());
    }
    if state.groups.is_path_inside_locked_group(trimmed) {
        return Err("Group is password locked.".into());
    }
    if trimmed.starts_with("system://") {
        return Ok(());
    }
    if !state.groups.has_unlocked_item_path(trimmed) {
        return Err("Item path does not belong to an unlocked desktop group.".into());
    }
    show_item_in_explorer(trimmed)
}

#[tauri::command]
pub fn groups_sync_regions(
    app: AppHandle,
    state: State<'_, AppState>,
    rects: Vec<DesktopGroupRect>,
) -> Result<(), String> {
    let data = state.storage.load_user_data();
    if !data.settings.desktop_groups_enabled {
        return Ok(());
    }
    if app.get_webview_window(OVERLAY_WINDOW_LABEL).is_none() {
        let _ = ensure_overlay_window(&app, &state)?;
    }
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_regions(&rects, None).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn groups_open_customize(app: AppHandle, group_id: String) -> Result<(), String> {
    open_main_window_for_group_customize(&app, group_id)
}

#[tauri::command]
pub fn groups_take_pending_customize(state: State<'_, AppState>) -> Option<String> {
    state
        .runtime
        .lock()
        .ok()
        .and_then(|mut rt| rt.pending_customize_group_id.take())
}

#[tauri::command]
pub async fn groups_pick_files(app: AppHandle) -> Result<Vec<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_files(move |picked| {
        let _ = tx.send(picked);
    });
    let paths = rx
        .await
        .ok()
        .flatten()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|fp| fp.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    Ok(paths)
}

#[tauri::command]
pub fn groups_set_interactive_mode(state: State<'_, AppState>, full: bool) -> Result<(), String> {
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    if full {
        bridge.set_full_interactive().map_err(|e| e.to_string())
    } else {
        bridge.send_to_bottom().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn groups_set_focusable(state: State<'_, AppState>, focusable: bool) -> Result<(), String> {
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_focusable(focusable).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn groups_send_to_bottom(state: State<'_, AppState>) -> Result<(), String> {
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.send_to_bottom().map_err(|e| e.to_string())
}

// ============================================================================
// AutoWatch & AntiScramble Commands (`autowatch:*`, `antiscramble:*`)
// ============================================================================

#[tauri::command]
pub fn autowatch_status(state: State<'_, AppState>) -> AutoWatchStatus {
    state.desktop_watcher.get_status(&state.storage)
}

#[tauri::command]
pub fn antiscramble_status(state: State<'_, AppState>) -> AntiScrambleStatus {
    state.anti_scramble.get_status()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntiScrambleRestoreResponse {
    pub restored_icons: usize,
}

#[tauri::command]
pub async fn antiscramble_restore_now(
    state: State<'_, AppState>,
) -> Result<AntiScrambleRestoreResponse, String> {
    let anti_scramble = Arc::clone(&state.anti_scramble);
    let storage = Arc::clone(&state.storage);
    let desktop_icons = Arc::clone(&state.desktop_icons);
    let restored = tokio::task::spawn_blocking(move || {
        anti_scramble.trigger_restore(&storage, &desktop_icons)
    })
    .await
    .map_err(|e| format!("antiscramble_restore_now task failed: {e}"))?;
    Ok(AntiScrambleRestoreResponse {
        restored_icons: restored,
    })
}
