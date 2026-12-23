use std::collections::{BTreeMap, HashSet};

use serde_json::{Map, Value};

use crate::storage::{is_valid_hex_color, now_iso};
use crate::types::{
    AppCategoryId, AppLanguage, AppSettings, AppTheme, CustomFolderRule, DefaultCleanMode,
    DesktopGroupAppearanceFields, DesktopGroupKind, DesktopGroupProfileSlot, DesktopWeatherConfig,
    DesktopWeatherMode, DesktopWeatherUnit, DesktopZoneDef, FolderAutoWatchMode,
    KapsulBackupPayload, NamedDesktopGroupProfile, NamedZoneProfile, PersistedUserData,
    PortableAppSettings, SemanticDesktopGroup, ZonePatternId, ZoneVisualStyle, ZoneWallpaperTheme,
};

fn is_forbidden_object_key(key: &str) -> bool {
    matches!(key, "__proto__" | "constructor" | "prototype")
}

fn is_windows_drive_path(key: &str) -> bool {
    let bytes = key.as_bytes();
    bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\'
}

fn sanitize_style_for_export(style: &ZoneVisualStyle) -> ZoneVisualStyle {
    let theme = if style.theme == ZoneWallpaperTheme::CustomImage {
        ZoneWallpaperTheme::CurrentWallpaper
    } else {
        style.theme
    };
    let panel_opacity = if style.panel_opacity.is_finite() {
        style.panel_opacity.clamp(0.35, 0.92)
    } else {
        0.72
    };
    ZoneVisualStyle {
        theme,
        custom_image_path: None,
        panel_opacity,
        show_subtitles: style.show_subtitles,
        show_grid_overlay: style.show_grid_overlay,
        apply_wallpaper: style.apply_wallpaper,
        apply_icon_positions: style.apply_icon_positions,
    }
}

/// Builds a machine-portable JSON backup payload matching `electron/services/backupService.ts`.
pub fn build_portable_backup(data: &PersistedUserData, app_version: &str) -> KapsulBackupPayload {
    let s = &data.settings;
    let portable_settings = PortableAppSettings {
        language: s.language,
        theme: s.theme,
        auto_watch_desktop: s.auto_watch_desktop,
        auto_watch_delay_ms: s.auto_watch_delay_ms.clamp(800, 8000),
        auto_watch_folder: s.auto_watch_folder,
        auto_watch_folder_mode: s.auto_watch_folder_mode,
        auto_watch_folder_prefix_numbers: s.auto_watch_folder_prefix_numbers,
        anti_scramble_desktop: s.anti_scramble_desktop,
        minimize_to_tray: s.minimize_to_tray,
        launch_at_startup: s.launch_at_startup,
        default_clean_mode: s.default_clean_mode,
        auto_check_updates: s.auto_check_updates,
        global_palette_shortcut: Some(s.global_palette_shortcut.unwrap_or(false)),
        uptime_alerts_enabled: Some(s.uptime_alerts_enabled),
        uptime_threshold_hours: Some(s.uptime_threshold_hours.clamp(1, 48)),
        uptime_max_notifications: Some(s.uptime_max_notifications.clamp(1, 20)),
        uptime_interval_minutes: Some(s.uptime_interval_minutes.clamp(5, 240)),
    };

    let custom_folder_rules = data
        .custom_folder_rules
        .iter()
        .map(|r| CustomFolderRule {
            id: r.id.clone(),
            folder_name: r.folder_name.clone(),
            extensions: r.extensions.clone(),
            name_pattern: r
                .name_pattern
                .as_deref()
                .map(|p| p.trim().chars().take(120).collect::<String>())
                .filter(|p| !p.is_empty()),
            min_age_days: r
                .min_age_days
                .filter(|&d| d > 0)
                .map(|d| d.min(36500)),
            min_size_mb: r
                .min_size_mb
                .filter(|&m| m.is_finite() && m > 0.0)
                .map(|m| (m * 100.0).round() / 100.0)
                .map(|m| m.min(1_048_576.0)),
            enabled: r.enabled,
        })
        .collect();

    let mut fav_seen = HashSet::new();
    let favorites = data
        .favorites
        .iter()
        .filter(|f| fav_seen.insert((*f).clone()))
        .cloned()
        .collect();

    let palette_pinned_apps = Some(data.palette_pinned_apps.as_ref().map(|ids| {
        let mut seen = HashSet::new();
        ids.iter()
            .filter(|id| !id.trim().is_empty() && seen.insert((*id).clone()))
            .take(24)
            .cloned()
            .collect()
    }));

    let saved_zone_profiles = data
        .saved_zone_profiles
        .iter()
        .map(|p| {
            let manual_overrides = p
                .manual_overrides
                .iter()
                .filter(|(k, _)| !is_windows_drive_path(k) && !is_forbidden_object_key(k))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            NamedZoneProfile {
                id: p.id.clone(),
                name: p.name.clone(),
                pattern_id: p.pattern_id,
                zones: p.zones.clone(),
                style: sanitize_style_for_export(&p.style),
                manual_overrides,
                created_at: p.created_at.clone(),
                updated_at: p.updated_at.clone(),
            }
        })
        .collect();

    let saved_group_profiles = Some(data.saved_group_profiles.clone());

    KapsulBackupPayload {
        schema_version: 1,
        app_version: app_version.to_string(),
        exported_at: now_iso(),
        settings: portable_settings,
        custom_folder_rules,
        category_overrides: data.category_overrides.clone(),
        favorites,
        palette_pinned_apps,
        saved_zone_profiles,
        saved_group_profiles,
    }
}

fn validate_zone_def(raw: &Value) -> Option<DesktopZoneDef> {
    let obj = raw.as_object()?;
    let id = obj.get("id").and_then(Value::as_str)?.trim();
    if id.is_empty() {
        return None;
    }
    let title = obj.get("title").and_then(Value::as_str)?;
    let x_pct = obj.get("xPct").and_then(Value::as_f64)?;
    let y_pct = obj.get("yPct").and_then(Value::as_f64)?;
    let w_pct = obj.get("wPct").and_then(Value::as_f64)?;
    let h_pct = obj.get("hPct").and_then(Value::as_f64)?;
    if !x_pct.is_finite()
        || !y_pct.is_finite()
        || !w_pct.is_finite()
        || !h_pct.is_finite()
        || x_pct < 0.0
        || y_pct < 0.0
        || w_pct <= 0.0
        || h_pct <= 0.0
        || x_pct + w_pct > 105.0
        || y_pct + h_pct > 105.0
    {
        return None;
    }

    let match_groups = obj
        .get("matchGroups")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .filter_map(SemanticDesktopGroup::from_str_opt)
                .collect()
        })
        .unwrap_or_default();

    let accent = obj
        .get("accent")
        .and_then(Value::as_str)
        .filter(|s| is_valid_hex_color(s))
        .unwrap_or("#38bdf8")
        .to_string();

    Some(DesktopZoneDef {
        id: id.chars().take(64).collect(),
        title: title.chars().take(64).collect(),
        subtitle: obj
            .get("subtitle")
            .and_then(Value::as_str)
            .map(|s| s.chars().take(120).collect())
            .unwrap_or_default(),
        accent,
        x_pct,
        y_pct,
        w_pct,
        h_pct,
        match_groups,
        is_fallback: obj
            .get("isFallback")
            .and_then(Value::as_bool)
            .filter(|&b| b),
    })
}

fn parse_bool_or(obj: &Map<String, Value>, key: &str, default: bool) -> bool {
    obj.get(key).and_then(Value::as_bool).unwrap_or(default)
}

fn parse_clamped_u32(obj: &Map<String, Value>, key: &str, min: u32, max: u32, default: u32) -> u32 {
    obj.get(key)
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite())
        .map(|v| (v.round() as i64).clamp(i64::from(min), i64::from(max)) as u32)
        .unwrap_or(default)
}

/// Strictly validates and sanitizes an untrusted JSON backup file.
/// Mirrors `parseAndValidateBackup` in `electron/services/backupService.ts`.
pub fn parse_and_validate_backup(raw_json: &str) -> Result<KapsulBackupPayload, String> {
    let cleaned = raw_json.strip_prefix('\u{FEFF}').unwrap_or(raw_json);
    let parsed: Value = serde_json::from_str(cleaned).map_err(|_| "Geçersiz JSON dosyası.".to_string())?;
    let root = parsed
        .as_object()
        .ok_or_else(|| "Yedek dosyası geçerli bir nesne değil.".to_string())?;

    let schema_ver = root.get("schemaVersion").and_then(Value::as_u64);
    if schema_ver != Some(1) {
        let repr = root
            .get("schemaVersion")
            .map(ToString::to_string)
            .unwrap_or_else(|| "yok".to_string());
        return Err(format!("Desteklenmeyen yedek şema sürümü: {repr}."));
    }

    let rs = root
        .get("settings")
        .and_then(Value::as_object)
        .ok_or_else(|| "Yedek dosyasında settings alanı eksik veya geçersiz.".to_string())?;

    let defaults = AppSettings::default();
    let settings = PortableAppSettings {
        language: rs
            .get("language")
            .and_then(Value::as_str)
            .and_then(AppLanguage::from_str_opt)
            .unwrap_or(AppLanguage::Tr),
        theme: rs
            .get("theme")
            .and_then(Value::as_str)
            .and_then(AppTheme::from_str_opt)
            .unwrap_or(defaults.theme),
        auto_watch_desktop: parse_bool_or(rs, "autoWatchDesktop", defaults.auto_watch_desktop),
        auto_watch_delay_ms: parse_clamped_u32(
            rs,
            "autoWatchDelayMs",
            800,
            8000,
            defaults.auto_watch_delay_ms,
        ),
        auto_watch_folder: parse_bool_or(rs, "autoWatchFolder", defaults.auto_watch_folder),
        auto_watch_folder_mode: rs
            .get("autoWatchFolderMode")
            .and_then(Value::as_str)
            .and_then(FolderAutoWatchMode::from_str_opt)
            .unwrap_or(defaults.auto_watch_folder_mode),
        auto_watch_folder_prefix_numbers: parse_bool_or(
            rs,
            "autoWatchFolderPrefixNumbers",
            defaults.auto_watch_folder_prefix_numbers,
        ),
        anti_scramble_desktop: parse_bool_or(
            rs,
            "antiScrambleDesktop",
            defaults.anti_scramble_desktop,
        ),
        minimize_to_tray: parse_bool_or(rs, "minimizeToTray", defaults.minimize_to_tray),
        launch_at_startup: parse_bool_or(rs, "launchAtStartup", defaults.launch_at_startup),
        default_clean_mode: match rs.get("defaultCleanMode").and_then(Value::as_str) {
            Some("permanent") => DefaultCleanMode::Permanent,
            _ => DefaultCleanMode::Trash,
        },
        auto_check_updates: parse_bool_or(rs, "autoCheckUpdates", defaults.auto_check_updates),
        global_palette_shortcut: Some(parse_bool_or(
            rs,
            "globalPaletteShortcut",
            defaults.global_palette_shortcut.unwrap_or(false),
        )),
        uptime_alerts_enabled: Some(parse_bool_or(
            rs,
            "uptimeAlertsEnabled",
            defaults.uptime_alerts_enabled,
        )),
        uptime_threshold_hours: Some(parse_clamped_u32(
            rs,
            "uptimeThresholdHours",
            1,
            48,
            defaults.uptime_threshold_hours,
        )),
        uptime_max_notifications: Some(parse_clamped_u32(
            rs,
            "uptimeMaxNotifications",
            1,
            20,
            defaults.uptime_max_notifications,
        )),
        uptime_interval_minutes: Some(parse_clamped_u32(
            rs,
            "uptimeIntervalMinutes",
            5,
            240,
            defaults.uptime_interval_minutes,
        )),
    };

    let raw_rules = root
        .get("customFolderRules")
        .and_then(Value::as_array)
        .ok_or_else(|| "customFolderRules alanı dizi olmalıdır.".to_string())?;

    let mut custom_folder_rules = Vec::new();
    for raw_rule in raw_rules.iter().take(100) {
        let Some(obj) = raw_rule.as_object() else {
            continue;
        };
        let folder_name: String = obj
            .get("folderName")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(80).collect())
            .unwrap_or_default();
        if folder_name.is_empty() {
            continue;
        }
        let id = obj
            .get("id")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| format!("rule-{}", custom_folder_rules.len() + 1));

        let mut ext_seen = HashSet::new();
        let extensions: Vec<String> = obj
            .get("extensions")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(|e| e.trim().to_lowercase().trim_start_matches('.').to_string())
                    .filter(|e| !e.is_empty() && e.len() <= 20 && ext_seen.insert(e.clone()))
                    .collect()
            })
            .unwrap_or_default();

        let name_pattern = obj
            .get("namePattern")
            .and_then(Value::as_str)
            .map(|s| s.trim().chars().take(120).collect::<String>())
            .filter(|s| !s.is_empty());

        let min_age_days = obj
            .get("minAgeDays")
            .and_then(Value::as_f64)
            .filter(|&v| v.is_finite() && v > 0.0)
            .map(|v| (v.round() as u32).min(36500));

        let min_size_mb = obj
            .get("minSizeMb")
            .and_then(Value::as_f64)
            .filter(|&v| v.is_finite() && v > 0.0)
            .map(|v| ((v * 100.0).round() / 100.0).min(1_048_576.0));

        custom_folder_rules.push(CustomFolderRule {
            id,
            folder_name,
            extensions,
            name_pattern,
            min_age_days,
            min_size_mb,
            enabled: parse_bool_or(obj, "enabled", true),
        });
    }

    let raw_overrides = root
        .get("categoryOverrides")
        .and_then(Value::as_object)
        .ok_or_else(|| "categoryOverrides alanı nesne olmalıdır.".to_string())?;
    let mut category_overrides = BTreeMap::new();
    for (k, v) in raw_overrides {
        if is_forbidden_object_key(k) {
            continue;
        }
        if let Some(cat) = v.as_str().and_then(AppCategoryId::from_str_opt) {
            category_overrides.insert(k.clone(), cat);
        }
    }

    let raw_favs = root
        .get("favorites")
        .and_then(Value::as_array)
        .ok_or_else(|| "favorites alanı dizi olmalıdır.".to_string())?;
    let mut fav_seen = HashSet::new();
    let favorites: Vec<String> = raw_favs
        .iter()
        .filter_map(Value::as_str)
        .filter(|s| !s.trim().is_empty() && fav_seen.insert((*s).to_string()))
        .take(500)
        .map(String::from)
        .collect();

    let palette_pinned_apps = match root.get("palettePinnedApps") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::Array(arr)) => {
            let mut seen = HashSet::new();
            let list: Vec<String> = arr
                .iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.trim().is_empty() && seen.insert((*s).to_string()))
                .take(24)
                .map(String::from)
                .collect();
            Some(Some(list))
        }
        Some(_) => None,
    };

    if let Some(v) = root.get("savedZoneProfiles") {
        if !v.is_array() {
            return Err("savedZoneProfiles alanı dizi olmalıdır.".to_string());
        }
    }

    let now = now_iso();
    let mut saved_zone_profiles = Vec::new();
    if let Some(arr) = root.get("savedZoneProfiles").and_then(Value::as_array) {
        for raw_prof in arr.iter().take(20) {
            let Some(obj) = raw_prof.as_object() else {
                continue;
            };
            let name: String = obj
                .get("name")
                .and_then(Value::as_str)
                .map(|s| s.trim().chars().take(48).collect())
                .unwrap_or_default();
            let Some(pattern_id) = obj
                .get("patternId")
                .and_then(Value::as_str)
                .and_then(ZonePatternId::from_str_opt)
            else {
                continue;
            };
            let Some(raw_zones) = obj.get("zones").and_then(Value::as_array) else {
                continue;
            };
            if name.is_empty() {
                continue;
            }
            let zones: Vec<DesktopZoneDef> = raw_zones.iter().filter_map(validate_zone_def).collect();
            if zones.is_empty() {
                continue;
            }

            let raw_style = obj.get("style").and_then(Value::as_object);
            let theme = raw_style
                .and_then(|s| s.get("theme"))
                .and_then(Value::as_str)
                .and_then(ZoneWallpaperTheme::from_str_opt)
                .unwrap_or(ZoneWallpaperTheme::CurrentWallpaper);
            let style = sanitize_style_for_export(&ZoneVisualStyle {
                theme,
                custom_image_path: None,
                panel_opacity: raw_style
                    .and_then(|s| s.get("panelOpacity"))
                    .and_then(Value::as_f64)
                    .unwrap_or(0.72),
                show_subtitles: raw_style
                    .map(|s| parse_bool_or(s, "showSubtitles", true))
                    .unwrap_or(true),
                show_grid_overlay: raw_style
                    .map(|s| parse_bool_or(s, "showGridOverlay", true))
                    .unwrap_or(true),
                apply_wallpaper: raw_style
                    .map(|s| parse_bool_or(s, "applyWallpaper", true))
                    .unwrap_or(true),
                apply_icon_positions: raw_style
                    .map(|s| parse_bool_or(s, "applyIconPositions", true))
                    .unwrap_or(true),
            });

            let valid_zone_ids: HashSet<&str> = zones.iter().map(|z| z.id.as_str()).collect();
            let mut manual_overrides = BTreeMap::new();
            if let Some(ov) = obj.get("manualOverrides").and_then(Value::as_object) {
                for (k, v) in ov {
                    if is_forbidden_object_key(k) || is_windows_drive_path(k) {
                        continue;
                    }
                    if let Some(zone_id) = v.as_str() {
                        if valid_zone_ids.contains(zone_id) {
                            manual_overrides.insert(k.clone(), zone_id.to_string());
                        }
                    }
                }
            }

            let id = obj
                .get("id")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(64).collect())
                .unwrap_or_else(|| format!("zprof-imp-{}", saved_zone_profiles.len() + 1));

            saved_zone_profiles.push(NamedZoneProfile {
                id,
                name,
                pattern_id,
                zones,
                style,
                manual_overrides,
                created_at: obj
                    .get("createdAt")
                    .and_then(Value::as_str)
                    .map(String::from)
                    .unwrap_or_else(|| now.clone()),
                updated_at: obj
                    .get("updatedAt")
                    .and_then(Value::as_str)
                    .map(String::from)
                    .unwrap_or_else(|| now.clone()),
            });
        }
    }

    let mut saved_group_profiles = Vec::new();
    if let Some(arr) = root.get("savedGroupProfiles").and_then(Value::as_array) {
        for raw_prof in arr.iter().take(20) {
            let Some(obj) = raw_prof.as_object() else {
                continue;
            };
            let name: String = obj
                .get("name")
                .and_then(Value::as_str)
                .map(|s| s.trim().chars().take(48).collect())
                .unwrap_or_default();
            let Some(raw_groups) = obj.get("groups").and_then(Value::as_array) else {
                continue;
            };
            if name.is_empty() {
                continue;
            }
            let mut slots = Vec::new();
            for raw_slot in raw_groups.iter().take(7) {
                let Some(sobj) = raw_slot.as_object() else {
                    continue;
                };
                let title: String = sobj
                    .get("title")
                    .and_then(Value::as_str)
                    .map(|s| s.trim().chars().take(48).collect())
                    .unwrap_or_default();
                if title.is_empty() {
                    continue;
                }
                let kind = match sobj.get("kind").and_then(Value::as_str) {
                    Some("todo") => DesktopGroupKind::Todo,
                    Some("weather") => DesktopGroupKind::Weather,
                    _ => DesktopGroupKind::Files,
                };
                let match_groups: Vec<SemanticDesktopGroup> = sobj
                    .get("matchGroups")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(Value::as_str)
                            .filter_map(SemanticDesktopGroup::from_str_opt)
                            .collect()
                    })
                    .unwrap_or_default();

                let pinned_item_keys = sobj
                    .get("pinnedItemKeys")
                    .and_then(Value::as_array)
                    .and_then(|a| {
                        let mut seen = HashSet::new();
                        let keys: Vec<String> = a
                            .iter()
                            .filter_map(Value::as_str)
                            .map(|s| s.trim().to_lowercase())
                            .filter(|s| !s.is_empty() && seen.insert(s.clone()))
                            .take(200)
                            .collect();
                        if keys.is_empty() { None } else { Some(keys) }
                    });

                let weather_config = if kind == DesktopGroupKind::Weather {
                    sobj.get("weatherConfig").and_then(Value::as_object).map(|rw| {
                        let consent = rw.get("autoLocationConsent").and_then(Value::as_bool) == Some(true);
                        let mode = if rw.get("mode").and_then(Value::as_str) == Some("auto") && consent {
                            DesktopWeatherMode::Auto
                        } else {
                            DesktopWeatherMode::Manual
                        };
                        DesktopWeatherConfig {
                            mode,
                            auto_location_consent: Some(consent),
                            city: rw
                                .get("city")
                                .and_then(Value::as_str)
                                .map(|s| s.trim().chars().take(80).collect())
                                .unwrap_or_default(),
                            country: rw
                                .get("country")
                                .and_then(Value::as_str)
                                .map(|s| s.trim().chars().take(60).collect::<String>())
                                .filter(|s| !s.is_empty()),
                            latitude: rw.get("latitude").and_then(Value::as_f64).filter(|v| v.is_finite()),
                            longitude: rw.get("longitude").and_then(Value::as_f64).filter(|v| v.is_finite()),
                            unit: match rw.get("unit").and_then(Value::as_str) {
                                Some("f") => DesktopWeatherUnit::F,
                                _ => DesktopWeatherUnit::C,
                            },
                        }
                    })
                } else {
                    None
                };

                let color = sobj
                    .get("color")
                    .and_then(Value::as_str)
                    .filter(|s| is_valid_hex_color(s))
                    .unwrap_or("#6b8cae")
                    .to_string();

                let bg_opacity = sobj
                    .get("bgOpacity")
                    .and_then(Value::as_f64)
                    .filter(|v| v.is_finite())
                    .map(|v| v.clamp(0.15, 0.95))
                    .unwrap_or(0.72);

                slots.push(DesktopGroupProfileSlot {
                    title,
                    kind: Some(kind),
                    color,
                    bg_opacity,
                    appearance: DesktopGroupAppearanceFields::from_untrusted_json(sobj),
                    locked: sobj.get("locked").and_then(Value::as_bool).filter(|&b| b),
                    collapsed: sobj.get("collapsed").and_then(Value::as_bool).filter(|&b| b),
                    x_pct: sobj
                        .get("xPct")
                        .and_then(Value::as_f64)
                        .filter(|v| v.is_finite())
                        .map(|v| v.clamp(0.0, 92.0))
                        .unwrap_or(2.0),
                    y_pct: sobj
                        .get("yPct")
                        .and_then(Value::as_f64)
                        .filter(|v| v.is_finite())
                        .map(|v| v.clamp(0.0, 92.0))
                        .unwrap_or(3.0),
                    w_pct: sobj
                        .get("wPct")
                        .and_then(Value::as_f64)
                        .filter(|v| v.is_finite())
                        .map(|v| v.clamp(12.0, 96.0))
                        .unwrap_or(28.0),
                    h_pct: sobj
                        .get("hPct")
                        .and_then(Value::as_f64)
                        .filter(|v| v.is_finite())
                        .map(|v| v.clamp(14.0, 96.0))
                        .unwrap_or(40.0),
                    match_groups,
                    is_fallback: sobj.get("isFallback").and_then(Value::as_bool).filter(|&b| b),
                    pinned_item_keys,
                    weather_config,
                });
            }
            if slots.is_empty() {
                continue;
            }
            let id = obj
                .get("id")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(64).collect())
                .unwrap_or_else(|| format!("gprof-imp-{}", saved_group_profiles.len() + 1));

            saved_group_profiles.push(NamedDesktopGroupProfile {
                id,
                name,
                groups: slots,
                created_at: obj
                    .get("createdAt")
                    .and_then(Value::as_str)
                    .map(String::from)
                    .unwrap_or_else(|| now.clone()),
                updated_at: obj
                    .get("updatedAt")
                    .and_then(Value::as_str)
                    .map(String::from)
                    .unwrap_or_else(|| now.clone()),
            });
        }
    }

    Ok(KapsulBackupPayload {
        schema_version: 1,
        app_version: root
            .get("appVersion")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string(),
        exported_at: root
            .get("exportedAt")
            .and_then(Value::as_str)
            .map(String::from)
            .unwrap_or_else(now_iso),
        settings,
        custom_folder_rules,
        category_overrides,
        favorites,
        palette_pinned_apps,
        saved_zone_profiles,
        saved_group_profiles: if saved_group_profiles.is_empty() {
            None
        } else {
            Some(saved_group_profiles)
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_export_import_round_trip_and_sanitization() {
        let mut data = PersistedUserData::default();
        data.settings.language = AppLanguage::De;
        data.settings.auto_watch_delay_ms = 99_999; // should clamp to 8000
        data.category_overrides.insert("vscode".into(), AppCategoryId::Dev);
        data.favorites = vec!["vscode".into(), "vscode".into()];

        let exported = build_portable_backup(&data, "2.0.0-alpha");
        assert_eq!(exported.schema_version, 1);
        assert_eq!(exported.settings.auto_watch_delay_ms, 8000);
        assert_eq!(exported.favorites.len(), 1);

        let json = serde_json::to_string_pretty(&exported).unwrap();
        let reimported = parse_and_validate_backup(&json).expect("valid backup");
        assert_eq!(reimported.settings.language, AppLanguage::De);
        assert_eq!(reimported.category_overrides.get("vscode"), Some(&AppCategoryId::Dev));
    }

    #[test]
    fn rejects_invalid_schema_and_strips_prototype_pollution_keys() {
        assert!(parse_and_validate_backup("not json").is_err());
        assert!(parse_and_validate_backup(r#"{"schemaVersion": 2}"#).is_err());

        let malicious = r#"{
            "schemaVersion": 1,
            "settings": { "language": "en", "autoWatchDelayMs": 100 },
            "customFolderRules": [],
            "categoryOverrides": { "__proto__": "dev", "constructor": "games", "ok-app": "utilities" },
            "favorites": [],
            "savedGroupProfiles": [{
                "name": "WeatherTest",
                "groups": [{
                    "title": "Hava",
                    "kind": "weather",
                    "color": "not-a-color",
                    "bgOpacity": 5.0,
                    "xPct": 0, "yPct": 0, "wPct": 30, "hPct": 30,
                    "matchGroups": [],
                    "weatherConfig": { "mode": "auto", "autoLocationConsent": false, "city": "Ankara", "unit": "c" }
                }]
            }]
        }"#;
        let parsed = parse_and_validate_backup(malicious).expect("sanitized");
        assert_eq!(parsed.settings.auto_watch_delay_ms, 800);
        assert!(!parsed.category_overrides.contains_key("__proto__"));
        assert!(!parsed.category_overrides.contains_key("constructor"));
        assert_eq!(parsed.category_overrides.get("ok-app"), Some(&AppCategoryId::Utilities));

        let gprof = &parsed.saved_group_profiles.unwrap()[0];
        let weather = gprof.groups[0].weather_config.as_ref().unwrap();
        // autoLocationConsent: false MUST force manual mode!
        assert_eq!(weather.mode, DesktopWeatherMode::Manual);
        assert_eq!(gprof.groups[0].color, "#6b8cae");
        assert_eq!(gprof.groups[0].bg_opacity, 0.95);
    }
}
