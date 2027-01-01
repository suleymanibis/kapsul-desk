mod helpers;
mod profiles;
mod security;

pub use helpers::{
    GroupAddItemsOutcome, GroupAddSystemIconsOutcome, GroupApplyResult, GroupCreateOutcome,
    GroupDeleteOutcome, GroupEmergencyResetOutcome, GroupPasswordOutcome,
    GroupRemoveItemOutcome, GroupRestoreAllOutcome, GroupStyleApplyOutcome,
    MAX_DESKTOP_GROUPS, MAX_TODO_GROUPS, MAX_WEATHER_GROUPS, SYSTEM_DESKTOP_ICONS,
    SystemIconMeta, build_desktop_item_profile_key, build_group_profile_slots_from_groups,
    get_system_icon_label, is_direct_child_of_dir, is_ignored_desktop_entry_name,
    is_widget_group, pick_desktop_group_for_item, resolve_visible_system_icon_ids,
    system_icon_id_slug, system_icon_meta,
};

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;

use crate::crypto::{generate_recovery_key, hash_group_password, normalize_recovery_secret, normalize_security_answer};
use crate::group_layout::{
    DESKTOP_GROUP_COLORS, LayoutWorkArea, apply_appearance_patch,
    pick_non_overlapping_group_coords, resolve_desktop_group_reflow, resolve_group_appearance,
    resolve_group_drag_position, resolve_group_resize,
};
use crate::storage::{StorageManager, now_iso};
use crate::types::{
    AppLanguage, CreateDesktopGroupParams, DesktopGroupAppearanceFields, DesktopGroupItem,
    DesktopGroupItemStorageMode, DesktopGroupKind, DesktopGroupSortOrder,
    DesktopGroupUpdatePatch, DesktopGroupWindow, DesktopWeatherConfig, DesktopWeatherMode,
    DesktopWeatherUnit, SystemDesktopIconId, WorkAreaRect,
};

use helpers::{
    IGNORED_DESKTOP_NAMES, default_group_title, err_strings, is_valid_hex_color,
    move_entry_safely, normalize_path_key, random_hex, resolve_non_colliding_path,
    restore_vaulted_item_to_desktop,
};

/// widgets (To-Do & Weather), templates, and custom profiles.
pub struct DesktopGroupManager {
    storage: Arc<StorageManager>,
    unlocked_ids: Mutex<HashSet<String>>,
}

impl DesktopGroupManager {
    pub fn new(storage: Arc<StorageManager>) -> Self {
        Self {
            storage,
            unlocked_ids: Mutex::new(HashSet::new()),
        }
    }

    pub fn vault_dir(&self) -> PathBuf {
        self.storage.data_dir().join("desktop-vault")
    }


    pub fn create_group(
        &self,
        params: CreateDesktopGroupParams,
        work_area: WorkAreaRect,
        lang: AppLanguage,
    ) -> Result<GroupCreateOutcome, String> {
        let msgs = err_strings(lang);
        let kind = params.kind.unwrap_or(DesktopGroupKind::Files);
        let clean_pwd = if kind == DesktopGroupKind::Files {
            params.password.as_deref().unwrap_or("").trim().to_string()
        } else {
            String::new()
        };
        if !clean_pwd.is_empty() && (clean_pwd.chars().count() < 3 || clean_pwd.chars().count() > 64)
        {
            return Err(msgs.pwd_length.to_string());
        }

        let mut created_out: Option<DesktopGroupWindow> = None;
        let mut recovery_key_out: Option<String> = None;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let prev = &data.desktop_groups;
                match kind {
                    DesktopGroupKind::Todo => {
                        if prev.iter().filter(|g| g.kind == Some(DesktopGroupKind::Todo)).count()
                            >= MAX_TODO_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_todo_groups.into(),
                            ));
                        }
                    }
                    DesktopGroupKind::Weather => {
                        if prev
                            .iter()
                            .filter(|g| g.kind == Some(DesktopGroupKind::Weather))
                            .count()
                            >= MAX_WEATHER_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_weather_groups.into(),
                            ));
                        }
                    }
                    DesktopGroupKind::Files => {
                        if prev.iter().filter(|g| !is_widget_group(g)).count() >= MAX_DESKTOP_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_file_groups.into(),
                            ));
                        }
                    }
                }

                let default_w = match kind {
                    DesktopGroupKind::Todo => Some(304.0),
                    DesktopGroupKind::Weather => Some(286.0),
                    DesktopGroupKind::Files => None,
                };
                let default_h = match kind {
                    DesktopGroupKind::Todo => Some(344.0),
                    DesktopGroupKind::Weather => Some(236.0),
                    DesktopGroupKind::Files => None,
                };

                let pref_x = params.x.map(|v| {
                    if params.is_screen_point.unwrap_or(false) {
                        (v - f64::from(work_area.x) - 24.0).round()
                    } else {
                        v.round()
                    }
                });
                let pref_y = params.y.map(|v| {
                    if params.is_screen_point.unwrap_or(false) {
                        (v - f64::from(work_area.y) - 18.0).round()
                    } else {
                        v.round()
                    }
                });

                let (x, y, width, height) = pick_non_overlapping_group_coords(
                    prev,
                    LayoutWorkArea {
                        width: f64::from(work_area.width),
                        height: f64::from(work_area.height),
                    },
                    pref_x,
                    pref_y,
                    params.width.or(default_w),
                    params.height.or(default_h),
                );

                let color = params
                    .color
                    .as_deref()
                    .filter(|c| is_valid_hex_color(c))
                    .map(String::from)
                    .unwrap_or_else(|| match kind {
                        DesktopGroupKind::Todo => "#5f9a82".to_string(),
                        DesktopGroupKind::Weather => "#6b8cae".to_string(),
                        DesktopGroupKind::Files => {
                            DESKTOP_GROUP_COLORS[prev.len() % DESKTOP_GROUP_COLORS.len()].to_string()
                        }
                    });

                let now = now_iso();
                let file_num = prev.iter().filter(|g| !is_widget_group(g)).count() + 1;
                let default_title =
                    default_group_title(kind, !clean_pwd.is_empty(), file_num, lang);
                let title: String = params
                    .title
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&default_title)
                    .chars()
                    .take(48)
                    .collect();

                let mut appearance = params.appearance.sanitize();
                if appearance.blur_enabled.is_none() {
                    appearance.blur_enabled = Some(true);
                }

                let (
                    password_protected,
                    password_hash,
                    password_salt,
                    recovery_key_hash,
                    recovery_key_salt,
                    security_question,
                    security_answer_hash,
                    security_answer_salt,
                ) = if !clean_pwd.is_empty() {
                    let pair = hash_group_password(&clean_pwd, None)
                        .map_err(|e| crate::storage::StorageError::Validation(e.to_string()))?;
                    let rec_key = generate_recovery_key();
                    let rec_pair = hash_group_password(&normalize_recovery_secret(&rec_key), None)
                        .map_err(|e| crate::storage::StorageError::Validation(e.to_string()))?;
                    recovery_key_out = Some(rec_key);

                    let clean_q: String = params
                        .security_question
                        .as_deref()
                        .unwrap_or("")
                        .trim()
                        .chars()
                        .take(120)
                        .collect();
                    let clean_a =
                        normalize_security_answer(params.security_answer.as_deref().unwrap_or(""));
                    let (sq, sah, sas) = if !clean_q.is_empty() && !clean_a.is_empty() {
                        let ans = hash_group_password(&clean_a, None).map_err(|e| {
                            crate::storage::StorageError::Validation(e.to_string())
                        })?;
                        (Some(clean_q), Some(ans.hash), Some(ans.salt))
                    } else {
                        (None, None, None)
                    };
                    (
                        Some(true),
                        Some(pair.hash),
                        Some(pair.salt),
                        Some(rec_pair.hash),
                        Some(rec_pair.salt),
                        sq,
                        sah,
                        sas,
                    )
                } else {
                    (None, None, None, None, None, None, None, None)
                };

                let created = DesktopGroupWindow {
                    id: format!("dgrp-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                    title,
                    kind: Some(kind),
                    x,
                    y,
                    anchor_x: Some(x),
                    anchor_y: Some(y),
                    width,
                    height,
                    color,
                    bg_opacity: params.bg_opacity.unwrap_or(0.72).clamp(0.15, 0.95),
                    locked: false,
                    collapsed: false,
                    appearance,
                    match_groups: params.match_groups.filter(|m| !m.is_empty()),
                    is_fallback: None,
                    items: Vec::new(),
                    todo_items: (kind == DesktopGroupKind::Todo).then(Vec::new),
                    weather_config: (kind == DesktopGroupKind::Weather).then(|| {
                        DesktopWeatherConfig {
                            mode: DesktopWeatherMode::Manual,
                            auto_location_consent: Some(false),
                            city: String::new(),
                            country: None,
                            latitude: None,
                            longitude: None,
                            unit: DesktopWeatherUnit::C,
                        }
                    }),
                    password_protected,
                    password_hash,
                    password_salt,
                    recovery_key_hash,
                    recovery_key_salt,
                    security_question,
                    security_answer_hash,
                    security_answer_salt,
                    has_recovery: None,
                    is_password_locked: None,
                    hidden_item_count: None,
                    created_at: now.clone(),
                    updated_at: now,
                };

                if created.password_protected.unwrap_or(false) {
                    if let Ok(mut set) = self.unlocked_ids.lock() {
                        set.insert(created.id.clone());
                    }
                }
                created_out = Some(created.clone());
                data.desktop_groups.push(created);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupCreateOutcome {
            group: created_out.expect("created group must exist"),
            groups,
            recovery_key: recovery_key_out,
        })
    }

    pub fn update_group(
        &self,
        group_id: &str,
        patch: DesktopGroupUpdatePatch,
        work_area: Option<LayoutWorkArea>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let bounds = LayoutWorkArea {
            width: work_area.map(|w| w.width).unwrap_or(1920.0).max(400.0),
            height: work_area.map(|w| w.height).unwrap_or(1032.0).max(300.0),
        };

        self.storage
            .mutate_user_data(|data| {
                let Some(orig) = data.desktop_groups.iter().find(|g| g.id == group_id).cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };

                let is_move = patch.x.is_some() || patch.y.is_some();
                let is_resize = patch.width.is_some() || patch.height.is_some();
                let is_collapse_toggle = patch.collapsed.is_some_and(|c| c != orig.collapsed);
                let now = now_iso();

                let mut next_list: Vec<DesktopGroupWindow> = data
                    .desktop_groups
                    .iter()
                    .map(|g| {
                        if g.id != group_id {
                            return g.clone();
                        }
                        let mut u = g.clone();
                        if let Some(ref title) = patch.title {
                            let clean: String = title.trim().chars().take(48).collect();
                            if !clean.is_empty() {
                                u.title = clean;
                            }
                        }
                        if let Some(ref color) = patch.color {
                            if is_valid_hex_color(color) {
                                u.color = color.clone();
                            }
                        }
                        if let Some(op) = patch.bg_opacity {
                            if op.is_finite() {
                                u.bg_opacity = op.clamp(0.15, 0.95);
                            }
                        }
                        apply_appearance_patch(&mut u.appearance, &patch.appearance);
                        if let Some(ref mg) = patch.match_groups {
                            u.match_groups = Some(mg.clone());
                        }
                        if let Some(locked) = patch.locked {
                            u.locked = locked;
                        }
                        if let Some(collapsed) = patch.collapsed {
                            u.collapsed = collapsed;
                        }
                        u.updated_at = now.clone();
                        u
                    })
                    .collect();

                if is_move {
                    let desired_x = patch
                        .x
                        .filter(|v| v.is_finite())
                        .map(f64::round)
                        .unwrap_or(orig.x);
                    let desired_y = patch
                        .y
                        .filter(|v| v.is_finite())
                        .map(f64::round)
                        .unwrap_or(orig.y);
                    let (rx, ry) = resolve_group_drag_position(
                        &next_list,
                        group_id,
                        desired_x,
                        desired_y,
                        bounds,
                        orig.x,
                        orig.y,
                        false,
                    );
                    if let Some(g) = next_list.iter_mut().find(|g| g.id == group_id) {
                        g.x = rx;
                        g.y = ry;
                        g.anchor_x = Some(rx);
                        g.anchor_y = Some(ry);
                    }
                }

                if is_resize {
                    let desired_w = patch
                        .width
                        .filter(|v| v.is_finite())
                        .map(|v| v.round().max(220.0))
                        .unwrap_or(orig.width);
                    let desired_h = patch
                        .height
                        .filter(|v| v.is_finite())
                        .map(|v| v.round().max(150.0))
                        .unwrap_or(orig.height);
                    let (_, _, resized_groups) =
                        resolve_group_resize(&next_list, group_id, desired_w, desired_h, bounds, false);
                    next_list = resized_groups;
                } else if is_collapse_toggle {
                    next_list = resolve_desktop_group_reflow(&next_list, bounds, Some(group_id));
                }

                data.desktop_groups = next_list;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn apply_style_to_all(
        &self,
        source_group_id: &str,
    ) -> Result<GroupStyleApplyOutcome, String> {
        let mut previous_by_group_id = HashMap::new();
        let mut applied_patch = DesktopGroupUpdatePatch::default();
        let mut updated_count = 0usize;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(source) = data
                    .desktop_groups
                    .iter()
                    .find(|g| g.id == source_group_id)
                    .cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };
                let resolved = resolve_group_appearance(&source.appearance);
                let shared_appearance = DesktopGroupAppearanceFields {
                    surface_theme: Some(resolved.surface_theme),
                    blur_enabled: Some(resolved.blur_enabled),
                    blur_strength: Some(resolved.blur_strength),
                    corner_radius: Some(resolved.corner_radius),
                    border_style: Some(resolved.border_style),
                    shadow_style: Some(resolved.shadow_style),
                    header_style: Some(resolved.header_style),
                    title_align: Some(resolved.title_align),
                    header_icon: None,
                    show_item_count: Some(resolved.show_item_count),
                    view_mode: Some(resolved.view_mode),
                    icon_size: Some(resolved.icon_size),
                    label_lines: Some(resolved.label_lines),
                    sort_order: Some(resolved.sort_order),
                };
                applied_patch = DesktopGroupUpdatePatch {
                    bg_opacity: Some(source.bg_opacity),
                    appearance: shared_appearance.clone(),
                    ..Default::default()
                };
                let now = now_iso();

                for g in &mut data.desktop_groups {
                    if g.id == source_group_id {
                        continue;
                    }
                    let before_res = resolve_group_appearance(&g.appearance);
                    let before_app = DesktopGroupAppearanceFields {
                        surface_theme: Some(before_res.surface_theme),
                        blur_enabled: Some(before_res.blur_enabled),
                        blur_strength: Some(before_res.blur_strength),
                        corner_radius: Some(before_res.corner_radius),
                        border_style: Some(before_res.border_style),
                        shadow_style: Some(before_res.shadow_style),
                        header_style: Some(before_res.header_style),
                        title_align: Some(before_res.title_align),
                        header_icon: None,
                        show_item_count: Some(before_res.show_item_count),
                        view_mode: Some(before_res.view_mode),
                        icon_size: Some(before_res.icon_size),
                        label_lines: Some(before_res.label_lines),
                        sort_order: Some(before_res.sort_order),
                    };
                    if (g.bg_opacity - source.bg_opacity).abs() < f64::EPSILON
                        && before_app == shared_appearance
                    {
                        continue;
                    }
                    previous_by_group_id.insert(
                        g.id.clone(),
                        DesktopGroupUpdatePatch {
                            bg_opacity: Some(g.bg_opacity),
                            appearance: before_app,
                            ..Default::default()
                        },
                    );
                    g.bg_opacity = source.bg_opacity;
                    apply_appearance_patch(&mut g.appearance, &shared_appearance);
                    g.updated_at = now.clone();
                    updated_count += 1;
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupStyleApplyOutcome {
            groups,
            updated_count,
            previous_by_group_id,
            applied_patch,
        })
    }

    pub fn restore_styles_batch(
        &self,
        patches_by_group_id: &HashMap<String, DesktopGroupUpdatePatch>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let now = now_iso();
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if let Some(patch) = patches_by_group_id.get(&g.id) {
                        if let Some(op) = patch.bg_opacity {
                            if op.is_finite() {
                                g.bg_opacity = op.clamp(0.15, 0.95);
                            }
                        }
                        apply_appearance_patch(&mut g.appearance, &patch.appearance);
                        g.updated_at = now.clone();
                    }
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_items(
        &self,
        group_id: &str,
        file_paths: &[String],
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddItemsOutcome, String> {
        let vault_root = self.vault_dir().join(group_id);
        let mut added_count = 0usize;
        let mut skipped_count = 0usize;
        let mut added_items = Vec::new();
        let mut vaulted_moves: Vec<(PathBuf, PathBuf)> = Vec::new();

        let mutate_res = self.storage.mutate_user_data(|data| {
            let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
            else {
                return Ok(data.desktop_groups.clone());
            };
            if self.is_group_locked(&data.desktop_groups[target_idx])
                || is_widget_group(&data.desktop_groups[target_idx])
            {
                return Ok(data.desktop_groups.clone());
            }

            let mut existing_keys = HashSet::new();
            for g in &data.desktop_groups {
                for it in &g.items {
                    if !it.current_path.is_empty() {
                        existing_keys.insert(normalize_path_key(Path::new(&it.current_path)));
                    }
                    if it.storage_mode == DesktopGroupItemStorageMode::Reference
                        && !it.original_path.is_empty()
                    {
                        existing_keys.insert(normalize_path_key(Path::new(&it.original_path)));
                    }
                }
            }

            let mut newly_added = Vec::new();
            for raw in file_paths {
                let clean = raw.trim();
                if clean.is_empty() {
                    continue;
                }
                let resolved = PathBuf::from(clean);
                let base_name = resolved
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string();
                if base_name.is_empty()
                    || IGNORED_DESKTOP_NAMES.contains(&base_name.to_ascii_lowercase().as_str())
                {
                    skipped_count += 1;
                    continue;
                }

                let norm_key = normalize_path_key(&resolved);
                if existing_keys.contains(&norm_key) {
                    skipped_count += 1;
                    continue;
                }

                let meta = match fs::symlink_metadata(&resolved) {
                    Ok(m) => m,
                    Err(_) => {
                        skipped_count += 1;
                        continue;
                    }
                };

                let is_symlink =
                    meta.file_type().is_symlink() || crate::safety::is_symlink_or_reparse_point(&resolved);
                let is_dir = if is_symlink {
                    fs::metadata(&resolved).map(|m| m.is_dir()).unwrap_or(false)
                } else {
                    meta.is_dir()
                };
                let ext = if is_dir {
                    String::new()
                } else {
                    resolved
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase()
                };
                let display_name = if !is_dir && matches!(ext.as_str(), "lnk" | "url" | "appref-ms")
                {
                    resolved
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&base_name)
                        .to_string()
                } else {
                    base_name.clone()
                };

                let mut current_path = resolved.clone();
                let mut storage_mode = DesktopGroupItemStorageMode::Reference;
                let is_user_desktop = is_direct_child_of_dir(&resolved, user_desktop);
                let is_pub_desktop =
                    public_desktop.is_some_and(|pub_d| is_direct_child_of_dir(&resolved, pub_d));

                // Never vault directory symlinks/NTFS junctions (keep as reference so targets aren't copied/moved)
                if (is_user_desktop || is_pub_desktop) && !(is_dir && is_symlink) {
                    let _ = fs::create_dir_all(&vault_root);
                    let dest = resolve_non_colliding_path(&vault_root, &base_name, is_dir);
                    if move_entry_safely(&resolved, &dest).is_ok() {
                        vaulted_moves.push((resolved.clone(), dest.clone()));
                        current_path = dest;
                        storage_mode = DesktopGroupItemStorageMode::Vaulted;
                    }
                }

                let new_item = DesktopGroupItem {
                    id: format!("ditem-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                    name: display_name,
                    current_path: current_path.to_string_lossy().into_owned(),
                    original_path: resolved.to_string_lossy().into_owned(),
                    storage_mode,
                    system_icon_id: None,
                    is_directory: is_dir,
                    extension: ext,
                    added_at: now_iso(),
                };

                existing_keys.insert(norm_key);
                existing_keys.insert(normalize_path_key(&current_path));
                newly_added.push(new_item);
                added_count += 1;
            }

            if newly_added.is_empty() {
                return Ok(data.desktop_groups.clone());
            }

            added_items = newly_added.clone();
            let target = &mut data.desktop_groups[target_idx];
            if insert_at_start {
                let mut combined = newly_added;
                combined.append(&mut target.items);
                target.items = combined;
            } else {
                target.items.extend(newly_added);
            }
            if expand_on_add {
                target.collapsed = false;
            }
            target.updated_at = now_iso();
            Ok(data.desktop_groups.clone())
        });

        let groups = match mutate_res {
            Ok(g) => g,
            Err(err) => {
                // Roll back vaulted desktop files so a state.json write failure never strands user files
                for (orig, vaulted) in vaulted_moves.into_iter().rev() {
                    let _ = move_entry_safely(&vaulted, &orig);
                }
                return Err(err.to_string());
            }
        };

        Ok(GroupAddItemsOutcome {
            added_count,
            skipped_count,
            added_items,
            groups,
        })
    }

    pub fn add_system_icons(
        &self,
        group_id: &str,
        icon_ids: &[SystemDesktopIconId],
        lang: AppLanguage,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddSystemIconsOutcome, String> {
        let mut added_ids = Vec::new();
        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[target_idx])
                    || is_widget_group(&data.desktop_groups[target_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }

                let mut existing_sys = HashSet::new();
                for g in &data.desktop_groups {
                    for it in &g.items {
                        if it.storage_mode == DesktopGroupItemStorageMode::System {
                            if let Some(sid) = it.system_icon_id {
                                existing_sys.insert(sid);
                            }
                        }
                    }
                }

                let mut newly_added = Vec::new();
                for &id in icon_ids {
                    if !existing_sys.insert(id) {
                        continue;
                    }
                    let meta = system_icon_meta(id);
                    let slug = system_icon_id_slug(id);
                    added_ids.push(id);
                    newly_added.push(DesktopGroupItem {
                        id: format!("dsys-{slug}-{}", random_hex(2)),
                        name: get_system_icon_label(id, lang).to_string(),
                        current_path: format!("system://{slug}"),
                        original_path: format!("::{}", meta.clsid),
                        storage_mode: DesktopGroupItemStorageMode::System,
                        system_icon_id: Some(id),
                        is_directory: false,
                        extension: String::new(),
                        added_at: now_iso(),
                    });
                }

                if newly_added.is_empty() {
                    return Ok(data.desktop_groups.clone());
                }

                let target = &mut data.desktop_groups[target_idx];
                if insert_at_start {
                    let mut combined = newly_added;
                    combined.append(&mut target.items);
                    target.items = combined;
                } else {
                    target.items.extend(newly_added);
                }
                if expand_on_add {
                    target.collapsed = false;
                }
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupAddSystemIconsOutcome {
            added_count: added_ids.len(),
            added_ids,
            groups,
        })
    }

    /// Pulls system desktop icons into `group_id`.
    /// - When `requested_ids` is `Some` and non-empty, pulls those specific icons (relocating any
    ///   that currently live in other *unlocked* groups, never touching password-locked vaults).
    /// - When `requested_ids` is `None` ("Pull System Icons Here"), pulls:
    ///   1. all `desktop_visible_ids` currently shown on the Windows desktop, AND
    ///   2. any system icons currently held in other *unlocked* Kapsül groups (moving them here).
    ///   3. If neither (1) nor (2) yields any icons (e.g. Windows hid them in Settings), adds any
    ///      standard Windows system icons not yet in `group_id` or a locked group.
    pub fn pull_system_icons(
        &self,
        group_id: &str,
        requested_ids: Option<&[SystemDesktopIconId]>,
        desktop_visible_ids: &[SystemDesktopIconId],
        lang: AppLanguage,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddSystemIconsOutcome, String> {
        let mut added_ids = Vec::new();
        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[target_idx])
                    || is_widget_group(&data.desktop_groups[target_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }

                let mut locked_sys = HashSet::new();
                let mut target_sys = HashSet::new();
                let mut other_unlocked_sys = Vec::new();

                for (idx, g) in data.desktop_groups.iter().enumerate() {
                    let is_locked = self.is_group_locked(g);
                    for it in &g.items {
                        if it.storage_mode == DesktopGroupItemStorageMode::System {
                            if let Some(sid) = it.system_icon_id {
                                if idx == target_idx {
                                    target_sys.insert(sid);
                                } else if is_locked {
                                    locked_sys.insert(sid);
                                } else if !other_unlocked_sys.contains(&sid) {
                                    other_unlocked_sys.push(sid);
                                }
                            }
                        }
                    }
                }

                let mut candidates: Vec<SystemDesktopIconId> = Vec::new();
                let push_unique = |list: &mut Vec<SystemDesktopIconId>, id: SystemDesktopIconId| {
                    if !locked_sys.contains(&id)
                        && !target_sys.contains(&id)
                        && !list.contains(&id)
                    {
                        list.push(id);
                    }
                };

                if let Some(explicit) = requested_ids.filter(|ids| !ids.is_empty()) {
                    for &id in explicit {
                        push_unique(&mut candidates, id);
                    }
                } else {
                    for &id in desktop_visible_ids {
                        push_unique(&mut candidates, id);
                    }
                    for &id in &other_unlocked_sys {
                        push_unique(&mut candidates, id);
                    }
                    if candidates.is_empty() {
                        for meta in &SYSTEM_DESKTOP_ICONS {
                            push_unique(&mut candidates, meta.id);
                        }
                    }
                }

                if candidates.is_empty() {
                    return Ok(data.desktop_groups.clone());
                }

                let now = now_iso();
                let candidate_set: HashSet<SystemDesktopIconId> =
                    candidates.iter().copied().collect();

                // Remove any relocated system icons from other unlocked groups
                for (idx, g) in data.desktop_groups.iter_mut().enumerate() {
                    if idx == target_idx || self.is_group_locked(g) {
                        continue;
                    }
                    let before = g.items.len();
                    g.items.retain(|it| {
                        !(it.storage_mode == DesktopGroupItemStorageMode::System
                            && it
                                .system_icon_id
                                .is_some_and(|sid| candidate_set.contains(&sid)))
                    });
                    if g.items.len() != before {
                        g.updated_at = now.clone();
                    }
                }

                let mut newly_added = Vec::new();
                for id in candidates {
                    let meta = system_icon_meta(id);
                    let slug = system_icon_id_slug(id);
                    added_ids.push(id);
                    newly_added.push(DesktopGroupItem {
                        id: format!("dsys-{slug}-{}", random_hex(2)),
                        name: get_system_icon_label(id, lang).to_string(),
                        current_path: format!("system://{slug}"),
                        original_path: format!("::{}", meta.clsid),
                        storage_mode: DesktopGroupItemStorageMode::System,
                        system_icon_id: Some(id),
                        is_directory: false,
                        extension: String::new(),
                        added_at: now.clone(),
                    });
                }

                let target = &mut data.desktop_groups[target_idx];
                if insert_at_start {
                    let mut combined = newly_added;
                    combined.append(&mut target.items);
                    target.items = combined;
                } else {
                    target.items.extend(newly_added);
                }
                if expand_on_add {
                    target.collapsed = false;
                }
                target.updated_at = now;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupAddSystemIconsOutcome {
            added_count: added_ids.len(),
            added_ids,
            groups,
        })
    }

    pub fn refresh_groups(&self) -> Result<Vec<DesktopGroupWindow>, String> {
        let current = self.list_groups();
        let mut dead_by_group: HashMap<String, HashSet<String>> = HashMap::new();
        for g in &current {
            for item in &g.items {
                if matches!(
                    item.storage_mode,
                    DesktopGroupItemStorageMode::System | DesktopGroupItemStorageMode::Vaulted
                ) {
                    continue;
                }
                if !Path::new(&item.current_path).exists() {
                    dead_by_group
                        .entry(g.id.clone())
                        .or_default()
                        .insert(item.id.clone());
                }
            }
        }
        if dead_by_group.is_empty() {
            return Ok(current);
        }

        self.storage
            .mutate_user_data(|data| {
                let now = now_iso();
                for g in &mut data.desktop_groups {
                    if let Some(dead) = dead_by_group.get(&g.id) {
                        let before = g.items.len();
                        g.items.retain(|it| !dead.contains(&it.id));
                        if g.items.len() != before {
                            g.updated_at = now.clone();
                        }
                    }
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn remove_item(
        &self,
        group_id: &str,
        item_id: &str,
        user_desktop: &Path,
    ) -> Result<GroupRemoveItemOutcome, String> {
        let mut restored_to_desktop = false;
        let mut restored_path = None;
        let mut removed_item = None;
        let mut restored_system_id = None;
        let mut failed = false;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(g_idx) = data.desktop_groups.iter().position(|g| g.id == group_id) else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[g_idx]) {
                    return Ok(data.desktop_groups.clone());
                }
                let Some(item) = data.desktop_groups[g_idx]
                    .items
                    .iter()
                    .find(|i| i.id == item_id)
                    .cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };

                match item.storage_mode {
                    DesktopGroupItemStorageMode::Vaulted => {
                        match restore_vaulted_item_to_desktop(&item, user_desktop) {
                            Ok(Some(dest)) => {
                                restored_to_desktop = true;
                                restored_path = Some(dest.to_string_lossy().into_owned());
                            }
                            Ok(None) => {
                                restored_to_desktop = false;
                            }
                            Err(_) => {
                                restored_to_desktop = false;
                            }
                        }
                        if !restored_to_desktop && Path::new(&item.current_path).exists() {
                            failed = true;
                            return Ok(data.desktop_groups.clone());
                        }
                    }
                    DesktopGroupItemStorageMode::System => {
                        restored_system_id = item.system_icon_id;
                        restored_to_desktop = true;
                    }
                    DesktopGroupItemStorageMode::Reference => {
                        restored_path = Some(item.current_path.clone());
                    }
                }

                removed_item = Some(item);
                let target = &mut data.desktop_groups[g_idx];
                target.items.retain(|i| i.id != item_id);
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupRemoveItemOutcome {
            restored_to_desktop,
            restored_path,
            removed_item,
            restored_system_id,
            failed,
            groups,
        })
    }

    pub fn move_item(
        &self,
        from_group_id: &str,
        to_group_id: &str,
        item_id: &str,
        target_index: Option<usize>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let vault_root = self.vault_dir();
        let mut physical_vault_move: Option<(PathBuf, PathBuf)> = None;
        let mut move_err: Option<String> = None;

        let mutate_res = self.storage.mutate_user_data(|data| {
            let Some(src_idx) = data.desktop_groups.iter().position(|g| g.id == from_group_id)
            else {
                return Ok(data.desktop_groups.clone());
            };
            let Some(dst_idx) = data.desktop_groups.iter().position(|g| g.id == to_group_id)
            else {
                return Ok(data.desktop_groups.clone());
            };
            if self.is_group_locked(&data.desktop_groups[src_idx])
                || self.is_group_locked(&data.desktop_groups[dst_idx])
                || is_widget_group(&data.desktop_groups[src_idx])
                || is_widget_group(&data.desktop_groups[dst_idx])
            {
                return Ok(data.desktop_groups.clone());
            }
            let Some(item_pos) = data.desktop_groups[src_idx]
                .items
                .iter()
                .position(|i| i.id == item_id)
            else {
                return Ok(data.desktop_groups.clone());
            };

            let mut moved_item = data.desktop_groups[src_idx].items.remove(item_pos);
            if from_group_id != to_group_id
                && moved_item.storage_mode == DesktopGroupItemStorageMode::Vaulted
            {
                let dst_vault = vault_root.join(to_group_id);
                let src_path = PathBuf::from(&moved_item.current_path);
                let file_name = src_path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&moved_item.name);
                let dest =
                    resolve_non_colliding_path(&dst_vault, file_name, moved_item.is_directory);
                if src_path.exists() {
                    match move_entry_safely(&src_path, &dest) {
                        Ok(()) => {
                            physical_vault_move = Some((src_path, dest.clone()));
                            moved_item.current_path = dest.to_string_lossy().into_owned();
                            let _ = fs::remove_dir(vault_root.join(from_group_id));
                        }
                        Err(err) => {
                            // Restore item to original group rather than desynchronizing vault metadata
                            data.desktop_groups[src_idx]
                                .items
                                .insert(item_pos, moved_item);
                            move_err = Some(format!(
                                "Failed to move vaulted item between groups: {err}"
                            ));
                            return Ok(data.desktop_groups.clone());
                        }
                    }
                }
            }

            let now = now_iso();
            if from_group_id == to_group_id {
                let g = &mut data.desktop_groups[src_idx];
                let idx = target_index.unwrap_or(0).min(g.items.len());
                g.items.insert(idx, moved_item);
                if g.appearance
                    .sort_order
                    .is_some_and(|s| s != DesktopGroupSortOrder::Manual)
                {
                    g.appearance.sort_order = Some(DesktopGroupSortOrder::Manual);
                }
                g.updated_at = now;
            } else {
                data.desktop_groups[src_idx].updated_at = now.clone();
                let dst = &mut data.desktop_groups[dst_idx];
                let idx = target_index.unwrap_or(0).min(dst.items.len());
                dst.items.insert(idx, moved_item);
                dst.collapsed = false;
                dst.updated_at = now;
            }
            Ok(data.desktop_groups.clone())
        });

        match mutate_res {
            Ok(groups) => {
                if let Some(err) = move_err {
                    Err(err)
                } else {
                    Ok(groups)
                }
            }
            Err(err) => {
                if let Some((src_path, dest_path)) = physical_vault_move {
                    let _ = move_entry_safely(&dest_path, &src_path);
                }
                Err(err.to_string())
            }
        }
    }

    pub fn restore_deleted_group_snapshot(
        &self,
        mut snapshot: DesktopGroupWindow,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                if data.desktop_groups.iter().any(|g| g.id == snapshot.id) {
                    return Ok(data.desktop_groups.clone());
                }
                if snapshot.password_protected.unwrap_or(false) {
                    if let Ok(mut set) = self.unlocked_ids.lock() {
                        set.insert(snapshot.id.clone());
                    }
                }
                snapshot.items.clear();
                snapshot.updated_at = now_iso();
                data.desktop_groups.push(snapshot);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn delete_group(
        &self,
        group_id: &str,
        user_desktop: &Path,
        lang: AppLanguage,
    ) -> Result<GroupDeleteOutcome, String> {
        let msgs = err_strings(lang);
        let vault_root = self.vault_dir();
        let mut restored_count = 0usize;
        let mut failed_count = 0usize;
        let mut restored_entries = Vec::new();
        let mut deleted_group = None;
        let mut restored_system_ids = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(idx) = data.desktop_groups.iter().position(|g| g.id == group_id) else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[idx]) {
                    return Err(crate::storage::StorageError::Validation(
                        msgs.cannot_delete_locked.into(),
                    ));
                }

                let target = data.desktop_groups[idx].clone();
                let mut stranded = Vec::new();

                for item in &target.items {
                    match item.storage_mode {
                        DesktopGroupItemStorageMode::Vaulted => {
                            if let Ok(Some(dest)) =
                                restore_vaulted_item_to_desktop(item, user_desktop)
                            {
                                restored_count += 1;
                                restored_entries.push((
                                    item.clone(),
                                    Some(dest.to_string_lossy().into_owned()),
                                ));
                                continue;
                            }
                            if Path::new(&item.current_path).exists() {
                                failed_count += 1;
                                stranded.push(item.clone());
                            }
                        }
                        DesktopGroupItemStorageMode::System => {
                            if let Some(sid) = item.system_icon_id {
                                restored_system_ids.push(sid);
                                restored_count += 1;
                                restored_entries.push((item.clone(), None));
                            }
                        }
                        DesktopGroupItemStorageMode::Reference => {
                            restored_entries
                                .push((item.clone(), Some(item.current_path.clone())));
                        }
                    }
                }

                if !stranded.is_empty() {
                    data.desktop_groups[idx].items = stranded;
                    data.desktop_groups[idx].updated_at = now_iso();
                    return Ok(data.desktop_groups.clone());
                }

                deleted_group = Some(target);
                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.remove(group_id);
                }
                let _ = fs::remove_dir(vault_root.join(group_id));
                data.desktop_groups.remove(idx);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupDeleteOutcome {
            restored_count,
            failed_count,
            restored_entries,
            deleted_group,
            restored_system_ids,
            groups,
        })
    }

    pub fn restore_all(
        &self,
        clear_groups: bool,
        preserve_private_groups: bool,
        user_desktop: &Path,
    ) -> Result<GroupRestoreAllOutcome, String> {
        let vault_root = self.vault_dir();
        let mut restored_count = 0usize;
        let mut failed_count = 0usize;
        let mut restored_entries = Vec::new();
        let mut cleared_groups = Vec::new();
        let mut restored_system_ids = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let mut next_groups = Vec::new();
                for g in &data.desktop_groups {
                    if self.is_group_locked(g)
                        || (preserve_private_groups && g.password_protected.unwrap_or(false))
                    {
                        next_groups.push(g.clone());
                        continue;
                    }

                    let mut remaining = Vec::new();
                    for item in &g.items {
                        match item.storage_mode {
                            DesktopGroupItemStorageMode::Vaulted => {
                                if let Ok(Some(dest)) =
                                    restore_vaulted_item_to_desktop(item, user_desktop)
                                {
                                    restored_count += 1;
                                    restored_entries.push((
                                        g.id.clone(),
                                        item.clone(),
                                        Some(dest.to_string_lossy().into_owned()),
                                    ));
                                    continue;
                                }
                                if Path::new(&item.current_path).exists() {
                                    failed_count += 1;
                                    remaining.push(item.clone());
                                }
                            }
                            DesktopGroupItemStorageMode::System => {
                                if let Some(sid) = item.system_icon_id {
                                    restored_system_ids.push(sid);
                                    restored_count += 1;
                                    restored_entries.push((g.id.clone(), item.clone(), None));
                                }
                            }
                            DesktopGroupItemStorageMode::Reference => {
                                if clear_groups {
                                    restored_entries.push((
                                        g.id.clone(),
                                        item.clone(),
                                        Some(item.current_path.clone()),
                                    ));
                                } else {
                                    remaining.push(item.clone());
                                }
                            }
                        }
                    }

                    let _ = fs::remove_dir(vault_root.join(&g.id));
                    if clear_groups && remaining.is_empty() {
                        cleared_groups.push(g.clone());
                    } else {
                        let mut updated = g.clone();
                        updated.items = remaining;
                        updated.updated_at = now_iso();
                        next_groups.push(updated);
                    }
                }
                data.desktop_groups = next_groups;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupRestoreAllOutcome {
            restored_count,
            failed_count,
            restored_entries,
            cleared_groups,
            restored_system_ids,
            groups,
        })
    }

}
