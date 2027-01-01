use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use regex::Regex;

use crate::group_layout::{
    LayoutWorkArea, classify_desktop_icon, get_group_template_slots, resolve_desktop_group_reflow,
};
use crate::storage::now_iso;
use crate::types::{
    AppLanguage, DesktopGroupAppearanceFields, DesktopGroupKind, DesktopGroupTemplateId,
    DesktopGroupWindow, DesktopTodoItem, DesktopWeatherConfig, DesktopWeatherConfigPatch,
    DesktopWeatherMode, DesktopWeatherUnit, NamedDesktopGroupProfile, SemanticDesktopGroup,
    SystemDesktopIconId, WorkAreaRect,
};

use super::DesktopGroupManager;
use super::helpers::{
    GroupApplyResult, MAX_DESKTOP_GROUPS, MAX_TODO_GROUPS, MAX_WEATHER_GROUPS, PopulateSlotMeta,
    is_fallback_group_title, is_ignored_desktop_entry_name, is_widget_group, normalize_path_key,
    random_hex, system_icon_id_slug, title_matcher_score,
};

impl DesktopGroupManager {
    pub fn todo_add(
        &self,
        group_id: &str,
        text: &str,
        due_date: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let clean_text: String = text.trim().chars().take(140).collect();
        if clean_text.is_empty() {
            return Ok(self.list_groups());
        }
        let date_re = Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap();
        let valid_due = if date_re.is_match(due_date) {
            due_date.to_string()
        } else {
            Utc::now().format("%Y-%m-%d").to_string()
        };

        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    let item = DesktopTodoItem {
                        id: format!("todo-{}-{}", Utc::now().timestamp_millis(), random_hex(2)),
                        text: clean_text.clone(),
                        completed: false,
                        due_date: valid_due.clone(),
                        created_at: now_iso(),
                    };
                    let list = g.todo_items.get_or_insert_with(Vec::new);
                    list.insert(0, item);
                    list.truncate(120);
                    g.collapsed = false;
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn todo_toggle(
        &self,
        group_id: &str,
        todo_id: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    if let Some(list) = g.todo_items.as_mut() {
                        for t in list.iter_mut() {
                            if t.id == todo_id {
                                t.completed = !t.completed;
                            }
                        }
                    }
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn todo_delete(
        &self,
        group_id: &str,
        todo_id: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    if let Some(list) = g.todo_items.as_mut() {
                        list.retain(|t| t.id != todo_id);
                    }
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn weather_update_config(
        &self,
        group_id: &str,
        patch: DesktopWeatherConfigPatch,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Weather) {
                        continue;
                    }
                    let current = g.weather_config.clone().unwrap_or(DesktopWeatherConfig {
                        mode: DesktopWeatherMode::Manual,
                        auto_location_consent: Some(false),
                        city: String::new(),
                        country: None,
                        latitude: None,
                        longitude: None,
                        unit: DesktopWeatherUnit::C,
                    });
                    let next_consent = if patch.mode == Some(DesktopWeatherMode::Manual) {
                        false
                    } else if let Some(c) = patch.auto_location_consent {
                        c
                    } else {
                        current.auto_location_consent.unwrap_or(false)
                    };
                    let requested = patch.mode.unwrap_or(current.mode);
                    let resolved_mode = if requested == DesktopWeatherMode::Auto && next_consent {
                        DesktopWeatherMode::Auto
                    } else {
                        DesktopWeatherMode::Manual
                    };

                    let mut next = DesktopWeatherConfig {
                        mode: resolved_mode,
                        auto_location_consent: Some(resolved_mode == DesktopWeatherMode::Auto),
                        city: patch
                            .city
                            .as_deref()
                            .map(|s| s.trim().chars().take(80).collect())
                            .unwrap_or(current.city),
                        country: patch
                            .country
                            .as_deref()
                            .map(|s| s.trim().chars().take(60).collect())
                            .or(current.country),
                        latitude: patch
                            .latitude
                            .filter(|v| v.is_finite())
                            .or(current.latitude),
                        longitude: patch
                            .longitude
                            .filter(|v| v.is_finite())
                            .or(current.longitude),
                        unit: patch.unit.unwrap_or(current.unit),
                    };
                    if resolved_mode == DesktopWeatherMode::Auto {
                        next.latitude = None;
                        next.longitude = None;
                    }
                    g.weather_config = Some(next);
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_template<F>(
        &self,
        template_id: DesktopGroupTemplateId,
        work_area: WorkAreaRect,
        lang: AppLanguage,
        auto_populate: bool,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<GroupApplyResult, String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        let restore_out = self.restore_all(true, true, user_desktop)?;
        let restored_sys = restore_out.restored_system_ids;

        let preserved_private: Vec<DesktopGroupWindow> = self
            .list_groups()
            .into_iter()
            .filter(|g| g.password_protected.unwrap_or(false))
            .collect();
        let preserved_file_count = preserved_private
            .iter()
            .filter(|g| !is_widget_group(g))
            .count();
        let allowed_new = MAX_DESKTOP_GROUPS.saturating_sub(preserved_file_count);

        let now = now_iso();
        let specs = get_group_template_slots(template_id, lang);
        let mut created_groups = Vec::new();
        let mut slot_meta: Vec<PopulateSlotMeta> = Vec::new();

        for (idx, s) in specs.into_iter().take(allowed_new).enumerate() {
            let gx = ((s.x_pct / 100.0) * f64::from(work_area.width)).round();
            let gy = ((s.y_pct / 100.0) * f64::from(work_area.height)).round();
            let gw = ((s.w_pct / 100.0) * f64::from(work_area.width))
                .round()
                .max(220.0);
            let gh = ((s.h_pct / 100.0) * f64::from(work_area.height))
                .round()
                .max(160.0);
            let id = format!("dgrp-{}-{idx}-{}", Utc::now().timestamp_millis(), random_hex(2));
            let group = DesktopGroupWindow {
                id: id.clone(),
                title: s.title.clone(),
                kind: Some(DesktopGroupKind::Files),
                x: gx,
                y: gy,
                anchor_x: Some(gx),
                anchor_y: Some(gy),
                width: gw,
                height: gh,
                color: s.color.to_string(),
                bg_opacity: s.bg_opacity,
                locked: false,
                collapsed: false,
                appearance: DesktopGroupAppearanceFields {
                    blur_enabled: Some(true),
                    ..Default::default()
                },
                match_groups: Some(s.match_groups.clone()),
                is_fallback: s.is_fallback.then_some(true),
                items: Vec::new(),
                todo_items: None,
                weather_config: None,
                password_protected: None,
                password_hash: None,
                password_salt: None,
                recovery_key_hash: None,
                recovery_key_salt: None,
                security_question: None,
                security_answer_hash: None,
                security_answer_salt: None,
                has_recovery: None,
                is_password_locked: None,
                hidden_item_count: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            };
            slot_meta.push(PopulateSlotMeta {
                id,
                title: s.title,
                match_groups: s.match_groups,
                is_fallback: s.is_fallback,
                pinned_item_keys: Vec::new(),
            });
            created_groups.push(group);
        }

        let mut combined = preserved_private;
        combined.extend(created_groups);
        let reflowed = resolve_desktop_group_reflow(
            &combined,
            LayoutWorkArea {
                width: f64::from(work_area.width),
                height: f64::from(work_area.height),
            },
            None,
        );
        self.storage
            .save_desktop_groups(reflowed)
            .map_err(|e| e.to_string())?;

        let (populated_count, hidden_sys) =
            if auto_populate && template_id != DesktopGroupTemplateId::BlankStarter && !slot_meta.is_empty() {
                self.populate_desktop_items(
                    &slot_meta,
                    lang,
                    user_desktop,
                    public_desktop,
                    visible_system_icons,
                    resolve_targets,
                )?
            } else {
                (0, Vec::new())
            };

        Ok((self.list_groups(), populated_count, restored_sys, hidden_sys))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_profile<F>(
        &self,
        profile: &NamedDesktopGroupProfile,
        work_area: WorkAreaRect,
        lang: AppLanguage,
        auto_populate: bool,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<GroupApplyResult, String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        let restore_out = self.restore_all(true, true, user_desktop)?;
        let restored_sys = restore_out.restored_system_ids;

        let preserved_private: Vec<DesktopGroupWindow> = self
            .list_groups()
            .into_iter()
            .filter(|g| g.password_protected.unwrap_or(false))
            .collect();
        let mut file_used = preserved_private
            .iter()
            .filter(|g| !is_widget_group(g))
            .count();
        let mut todo_used = preserved_private
            .iter()
            .filter(|g| g.kind == Some(DesktopGroupKind::Todo))
            .count();
        let mut weather_used = preserved_private
            .iter()
            .filter(|g| g.kind == Some(DesktopGroupKind::Weather))
            .count();

        let now = now_iso();
        let mut created_groups = Vec::new();
        let mut slot_meta: Vec<PopulateSlotMeta> = Vec::new();

        for (idx, slot) in profile.groups.iter().enumerate() {
            let kind = slot.kind.unwrap_or(DesktopGroupKind::Files);
            match kind {
                DesktopGroupKind::Todo => {
                    if todo_used >= MAX_TODO_GROUPS {
                        continue;
                    }
                    todo_used += 1;
                }
                DesktopGroupKind::Weather => {
                    if weather_used >= MAX_WEATHER_GROUPS {
                        continue;
                    }
                    weather_used += 1;
                }
                DesktopGroupKind::Files => {
                    if file_used >= MAX_DESKTOP_GROUPS {
                        continue;
                    }
                    file_used += 1;
                }
            }

            let gx = ((slot.x_pct / 100.0) * f64::from(work_area.width)).round();
            let gy = ((slot.y_pct / 100.0) * f64::from(work_area.height)).round();
            let gw = ((slot.w_pct / 100.0) * f64::from(work_area.width))
                .round()
                .max(220.0);
            let gh = ((slot.h_pct / 100.0) * f64::from(work_area.height))
                .round()
                .max(160.0);
            let id = format!("dgrp-{}-{idx}-{}", Utc::now().timestamp_millis(), random_hex(2));
            let mut app = slot.appearance.sanitize();
            if app.blur_enabled.is_none() {
                app.blur_enabled = Some(true);
            }

            let weather_config = if kind == DesktopGroupKind::Weather {
                Some(match &slot.weather_config {
                    Some(wc) => {
                        let consent = wc.mode == DesktopWeatherMode::Auto
                            && wc.auto_location_consent.unwrap_or(false);
                        DesktopWeatherConfig {
                            mode: if consent {
                                DesktopWeatherMode::Auto
                            } else {
                                DesktopWeatherMode::Manual
                            },
                            auto_location_consent: Some(consent),
                            city: wc.city.clone(),
                            country: wc.country.clone(),
                            latitude: wc.latitude,
                            longitude: wc.longitude,
                            unit: wc.unit,
                        }
                    }
                    None => DesktopWeatherConfig {
                        mode: DesktopWeatherMode::Manual,
                        auto_location_consent: Some(false),
                        city: String::new(),
                        country: None,
                        latitude: None,
                        longitude: None,
                        unit: DesktopWeatherUnit::C,
                    },
                })
            } else {
                None
            };

            let group = DesktopGroupWindow {
                id: id.clone(),
                title: slot.title.clone(),
                kind: Some(kind),
                x: gx,
                y: gy,
                anchor_x: Some(gx),
                anchor_y: Some(gy),
                width: gw,
                height: gh,
                color: slot.color.clone(),
                bg_opacity: slot.bg_opacity,
                locked: slot.locked.unwrap_or(false),
                collapsed: slot.collapsed.unwrap_or(false),
                appearance: app,
                match_groups: (kind == DesktopGroupKind::Files).then(|| slot.match_groups.clone()),
                is_fallback: (kind == DesktopGroupKind::Files && slot.is_fallback.unwrap_or(false))
                    .then_some(true),
                items: Vec::new(),
                todo_items: (kind == DesktopGroupKind::Todo).then(Vec::new),
                weather_config,
                password_protected: None,
                password_hash: None,
                password_salt: None,
                recovery_key_hash: None,
                recovery_key_salt: None,
                security_question: None,
                security_answer_hash: None,
                security_answer_salt: None,
                has_recovery: None,
                is_password_locked: None,
                hidden_item_count: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            };

            if kind == DesktopGroupKind::Files {
                slot_meta.push(PopulateSlotMeta {
                    id,
                    title: slot.title.clone(),
                    match_groups: slot.match_groups.clone(),
                    is_fallback: slot.is_fallback.unwrap_or(false),
                    pinned_item_keys: slot.pinned_item_keys.clone().unwrap_or_default(),
                });
            }
            created_groups.push(group);
        }

        let mut combined = preserved_private;
        combined.extend(created_groups);
        let reflowed = resolve_desktop_group_reflow(
            &combined,
            LayoutWorkArea {
                width: f64::from(work_area.width),
                height: f64::from(work_area.height),
            },
            None,
        );
        self.storage
            .save_desktop_groups(reflowed)
            .map_err(|e| e.to_string())?;

        let (populated_count, hidden_sys) = if auto_populate && !slot_meta.is_empty() {
            self.populate_desktop_items(
                &slot_meta,
                lang,
                user_desktop,
                public_desktop,
                visible_system_icons,
                resolve_targets,
            )?
        } else {
            (0, Vec::new())
        };

        Ok((self.list_groups(), populated_count, restored_sys, hidden_sys))
    }

    fn populate_desktop_items<F>(
        &self,
        slots: &[PopulateSlotMeta],
        lang: AppLanguage,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<(usize, Vec<SystemDesktopIconId>), String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        if slots.is_empty() {
            return Ok((0, Vec::new()));
        }

        let stored = self.storage.load_user_data();
        let category_overrides = &stored.category_overrides;

        let mut pinned_by_key: HashMap<String, &str> = HashMap::new();
        for s in slots {
            for raw_k in &s.pinned_item_keys {
                let k = raw_k.trim().to_ascii_lowercase();
                if !k.is_empty() {
                    pinned_by_key.entry(k).or_insert(s.id.as_str());
                }
            }
        }

        let mut scan_dirs = vec![user_desktop.to_path_buf()];
        if let Some(pub_d) = public_desktop {
            if normalize_path_key(pub_d) != normalize_path_key(user_desktop) {
                scan_dirs.push(pub_d.to_path_buf());
            }
        }

        let mut raw_entries: Vec<(String, PathBuf, bool)> = Vec::new();
        let mut shortcut_paths = Vec::new();

        for dir in &scan_dirs {
            let Ok(read_dir) = fs::read_dir(dir) else {
                continue;
            };
            for ent in read_dir.flatten() {
                let name = ent.file_name().to_string_lossy().into_owned();
                if is_ignored_desktop_entry_name(&name) {
                    continue;
                }
                let full_path = ent.path();
                let is_dir = fs::metadata(&full_path)
                    .map(|m| m.is_dir())
                    .unwrap_or_else(|_| ent.file_type().map(|t| t.is_dir()).unwrap_or(false));
                if !is_dir {
                    let ext = full_path
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if ext == "lnk" || ext == "url" {
                        shortcut_paths.push(full_path.to_string_lossy().into_owned());
                    }
                }
                raw_entries.push((name, full_path, is_dir));
            }
        }

        let targets = if shortcut_paths.is_empty() {
            BTreeMap::new()
        } else {
            resolve_targets(&shortcut_paths)
        };

        let fallback_id = slots
            .iter()
            .find(|s| s.is_fallback)
            .or_else(|| slots.iter().find(|s| is_fallback_group_title(&s.title)))
            .or_else(|| slots.last())
            .map(|s| s.id.as_str())
            .unwrap();
        let app_fallback_id = slots
            .iter()
            .find(|s| {
                s.match_groups.contains(&SemanticDesktopGroup::Other)
                    || s.match_groups.contains(&SemanticDesktopGroup::Utilities)
                    || s.match_groups.contains(&SemanticDesktopGroup::Browsers)
            })
            .map(|s| s.id.as_str())
            .unwrap_or(fallback_id);

        let mut buckets: HashMap<String, Vec<String>> = HashMap::new();
        for (name, full_path, is_dir) in raw_entries {
            let full_str = full_path.to_string_lossy().into_owned();
            let target_group_id = if let Some(&gid) = pinned_by_key.get(&name.to_ascii_lowercase())
            {
                gid
            } else {
                let sem = classify_desktop_icon(
                    &name,
                    &full_str,
                    is_dir,
                    targets.get(&full_str).map(String::as_str),
                    Some(category_overrides),
                );
                if let Some(s) = slots.iter().find(|s| s.match_groups.contains(&sem)) {
                    s.id.as_str()
                } else if let Some(s) = slots
                    .iter()
                    .max_by_key(|s| title_matcher_score(&s.title, sem))
                    .filter(|s| title_matcher_score(&s.title, sem) > 0)
                {
                    s.id.as_str()
                } else if sem == SemanticDesktopGroup::Other {
                    app_fallback_id
                } else {
                    fallback_id
                }
            };
            buckets
                .entry(target_group_id.to_string())
                .or_default()
                .push(full_str);
        }

        let mut populated_count = 0usize;
        for (gid, paths) in buckets {
            let res = self.add_items(&gid, &paths, user_desktop, public_desktop, false, false)?;
            populated_count += res.added_count;
        }

        let mut hidden_sys = Vec::new();
        if !visible_system_icons.is_empty() {
            let default_sys_id = slots
                .iter()
                .find(|s| s.match_groups.contains(&SemanticDesktopGroup::System))
                .map(|s| s.id.as_str())
                .unwrap_or(fallback_id);
            let mut sys_by_group: HashMap<String, Vec<SystemDesktopIconId>> = HashMap::new();
            for &sid in visible_system_icons {
                let key = format!("system:{}", system_icon_id_slug(sid));
                let gid = pinned_by_key.get(&key).copied().unwrap_or(default_sys_id);
                sys_by_group.entry(gid.to_string()).or_default().push(sid);
            }
            for (gid, ids) in sys_by_group {
                let res = self.add_system_icons(&gid, &ids, lang, false, false)?;
                populated_count += res.added_count;
                hidden_sys.extend(res.added_ids);
            }
        }

        Ok((populated_count, hidden_sys))
    }
}

