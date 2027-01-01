use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime};

use chrono::{SecondsFormat, Utc};
use crate::crypto::fill_os_random;
use serde_json::Value;
use thiserror::Error;

use crate::crypto::turkish_lowercase;
use crate::types::{
    ActiveZoneProfile, AppCategoryId, AppSettings, AppSettingsPatch, AutoWatchEvent,
    CustomFolderRule, DesktopGroupKind, DesktopGroupProfileSlot, DesktopGroupWindow,
    DesktopWeatherConfig, DesktopWeatherMode, DesktopWeatherUnit, DesktopZoneDef,
    DesktopZoneSnapshot, FolderAutoWatchEvent, HistoryMove, HistoryTransaction,
    KapsulBackupPayload, NamedDesktopGroupProfile, NamedZoneProfile, PersistedUserData,
    ZonePatternId, ZoneVisualStyle, default_custom_folder_rules,
};

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("I/O error while accessing state.json: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("validation error: {0}")]
    Validation(String),
    #[error("state lock poisoned")]
    LockPoisoned,
}

#[derive(Debug, Clone)]
pub struct SaveZoneProfileInput {
    pub id: Option<String>,
    pub name: String,
    pub pattern_id: ZonePatternId,
    pub zones: Vec<DesktopZoneDef>,
    pub style: ZoneVisualStyle,
    pub manual_overrides: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct SaveGroupProfileInput {
    pub id: Option<String>,
    pub name: String,
    pub groups: Vec<DesktopGroupProfileSlot>,
}

/// Thread-safe, atomic JSON storage manager with metadata-validated in-memory cache and AV-lock resilience.
struct CachedState {
    data: PersistedUserData,
    fingerprint: Option<(u64, Option<SystemTime>)>,
}

pub struct StorageManager {
    data_dir: PathBuf,
    cache: Mutex<Option<CachedState>>,
}

impl StorageManager {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            cache: Mutex::new(None),
        }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    pub fn state_file_path(&self) -> PathBuf {
        self.data_dir.join("state.json")
    }

    fn file_fingerprint(&self) -> Option<(u64, Option<SystemTime>)> {
        let meta = fs::metadata(self.state_file_path()).ok()?;
        Some((meta.len(), meta.modified().ok()))
    }

    /// Loads `state.json` from the in-memory cache (validated against file metadata) or disk,
    /// stripping UTF-8 BOM and applying field-level resilient fallbacks so existing `v1.9.x`
    /// state files never lose data.
    pub fn load_user_data(&self) -> PersistedUserData {
        let mut guard = self.cache.lock().unwrap_or_else(|e| e.into_inner());
        let fp = self.file_fingerprint();
        if let Some(cached) = guard.as_ref().filter(|c| c.fingerprint == fp) {
            return cached.data.clone();
        }
        match self.load_from_disk_resilient() {
            Ok(data) => {
                let after_fp = self.file_fingerprint();
                *guard = Some(CachedState {
                    data: data.clone(),
                    fingerprint: after_fp,
                });
                data
            }
            Err(_) => PersistedUserData::default(),
        }
    }

    /// Atomically persists `state.json` via `state.<rand>.tmp` -> `sync_all()` -> rename.
    pub fn save_user_data(&self, data: &PersistedUserData) -> Result<(), StorageError> {
        let mut guard = self.cache.lock().map_err(|_| StorageError::LockPoisoned)?;
        self.save_unlocked(data)?;
        let fp = self.file_fingerprint();
        *guard = Some(CachedState {
            data: data.clone(),
            fingerprint: fp,
        });
        Ok(())
    }

    pub fn mutate_user_data<T, F>(&self, mutator: F) -> Result<T, StorageError>
    where
        F: FnOnce(&mut PersistedUserData) -> Result<T, StorageError>,
    {
        let mut guard = self.cache.lock().map_err(|_| StorageError::LockPoisoned)?;
        let fp = self.file_fingerprint();
        let mut data = match guard.as_ref() {
            Some(cached) if cached.fingerprint == fp => cached.data.clone(),
            _ => self.load_from_disk_resilient()?,
        };
        let result = mutator(&mut data)?;
        self.save_unlocked(&data)?;
        let after_fp = self.file_fingerprint();
        *guard = Some(CachedState {
            data,
            fingerprint: after_fp,
        });
        Ok(result)
    }

    pub fn update_app_settings(&self, patch: AppSettingsPatch) -> Result<AppSettings, StorageError> {
        self.mutate_user_data(|data| {
            data.settings.apply_patch(patch);
            Ok(data.settings.clone())
        })
    }

    pub fn set_app_category_override(
        &self,
        app_id: &str,
        category: Option<AppCategoryId>,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            match category {
                None => {
                    data.category_overrides.remove(app_id);
                }
                Some(cat) => {
                    data.category_overrides.insert(app_id.to_string(), cat);
                }
            }
            Ok(data.clone())
        })
    }

    pub fn toggle_app_favorite(&self, app_id: &str) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            if let Some(idx) = data.favorites.iter().position(|id| id == app_id) {
                data.favorites.remove(idx);
            } else {
                data.favorites.push(app_id.to_string());
            }
            Ok(data.clone())
        })
    }

    pub fn save_custom_folder_rules(
        &self,
        rules: Vec<CustomFolderRule>,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            data.custom_folder_rules = rules;
            Ok(data.clone())
        })
    }

    pub fn append_history_transaction(
        &self,
        tx: HistoryTransaction,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            data.history.insert(0, tx);
            data.history.truncate(50);
            Ok(data.clone())
        })
    }

    pub fn update_history_transaction_state(
        &self,
        transaction_id: &str,
        undone: bool,
        updated_moves: Option<Vec<HistoryMove>>,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            if let Some(target) = data.history.iter_mut().find(|t| t.id == transaction_id) {
                target.undone = undone;
                if let Some(moves) = updated_moves {
                    target.moves = moves;
                }
            }
            Ok(data.clone())
        })
    }

    pub fn append_zone_snapshot(
        &self,
        snapshot: DesktopZoneSnapshot,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            data.zone_snapshots.insert(0, snapshot);
            data.zone_snapshots.truncate(20);
            Ok(data.clone())
        })
    }

    pub fn mark_zone_snapshot_restored(
        &self,
        snapshot_id: &str,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            if let Some(target) = data.zone_snapshots.iter_mut().find(|s| s.id == snapshot_id) {
                target.restored = true;
            }
            Ok(data.clone())
        })
    }

    pub fn save_active_zone_profile(&self, profile: ActiveZoneProfile) -> Result<(), StorageError> {
        self.mutate_user_data(|data| {
            data.active_zone_profile = Some(profile);
            Ok(())
        })
    }

    pub fn save_named_zone_profile(
        &self,
        input: SaveZoneProfileInput,
    ) -> Result<(NamedZoneProfile, Vec<NamedZoneProfile>), StorageError> {
        let clean_name: String = input.name.trim().chars().take(48).collect();
        if clean_name.is_empty() {
            return Err(StorageError::Validation("Profil adı boş olamaz.".into()));
        }

        self.mutate_user_data(|data| {
            let now = now_iso();
            let target_norm = turkish_lowercase(&clean_name);

            let idx = input
                .id
                .as_deref()
                .and_then(|id| data.saved_zone_profiles.iter().position(|p| p.id == id))
                .or_else(|| {
                    data.saved_zone_profiles
                        .iter()
                        .position(|p| turkish_lowercase(&p.name) == target_norm)
                });

            if let Some(i) = idx {
                let target = &mut data.saved_zone_profiles[i];
                target.name = clean_name;
                target.pattern_id = input.pattern_id;
                target.zones = input.zones;
                target.style = input.style;
                target.manual_overrides = input.manual_overrides;
                target.updated_at = now;
                let profile = target.clone();
                return Ok((profile, data.saved_zone_profiles.clone()));
            }

            let created = NamedZoneProfile {
                id: format!("zprof-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                name: clean_name,
                pattern_id: input.pattern_id,
                zones: input.zones,
                style: input.style,
                manual_overrides: input.manual_overrides,
                created_at: now.clone(),
                updated_at: now,
            };
            data.saved_zone_profiles.insert(0, created.clone());
            data.saved_zone_profiles.truncate(20);
            Ok((created, data.saved_zone_profiles.clone()))
        })
    }

    pub fn delete_named_zone_profile(
        &self,
        profile_id: &str,
    ) -> Result<Vec<NamedZoneProfile>, StorageError> {
        self.mutate_user_data(|data| {
            data.saved_zone_profiles.retain(|p| p.id != profile_id);
            if let Some(active) = data.active_zone_profile.as_mut() {
                if active.profile_id.as_deref() == Some(profile_id) {
                    active.profile_id = None;
                    active.profile_name = None;
                }
            }
            Ok(data.saved_zone_profiles.clone())
        })
    }

    pub fn save_named_group_profile(
        &self,
        input: SaveGroupProfileInput,
    ) -> Result<(NamedDesktopGroupProfile, Vec<NamedDesktopGroupProfile>), StorageError> {
        let clean_name: String = input.name.trim().chars().take(48).collect();
        if clean_name.is_empty() {
            return Err(StorageError::Validation("Profil adı boş olamaz.".into()));
        }
        if input.groups.is_empty() {
            return Err(StorageError::Validation(
                "Profilde en az bir grup bulunmalıdır.".into(),
            ));
        }

        let sanitized_groups: Vec<DesktopGroupProfileSlot> = input
            .groups
            .into_iter()
            .take(7)
            .map(sanitize_group_profile_slot)
            .collect();

        self.mutate_user_data(|data| {
            let now = now_iso();
            let target_norm = turkish_lowercase(&clean_name);

            let idx = input
                .id
                .as_deref()
                .and_then(|id| data.saved_group_profiles.iter().position(|p| p.id == id))
                .or_else(|| {
                    data.saved_group_profiles
                        .iter()
                        .position(|p| turkish_lowercase(&p.name) == target_norm)
                });

            if let Some(i) = idx {
                let target = &mut data.saved_group_profiles[i];
                target.name = clean_name;
                target.groups = sanitized_groups;
                target.updated_at = now;
                let profile = target.clone();
                return Ok((profile, data.saved_group_profiles.clone()));
            }

            let created = NamedDesktopGroupProfile {
                id: format!("gprof-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                name: clean_name,
                groups: sanitized_groups,
                created_at: now.clone(),
                updated_at: now,
            };
            data.saved_group_profiles.insert(0, created.clone());
            data.saved_group_profiles.truncate(20);
            Ok((created, data.saved_group_profiles.clone()))
        })
    }

    pub fn delete_named_group_profile(
        &self,
        profile_id: &str,
    ) -> Result<Vec<NamedDesktopGroupProfile>, StorageError> {
        self.mutate_user_data(|data| {
            data.saved_group_profiles.retain(|p| p.id != profile_id);
            Ok(data.saved_group_profiles.clone())
        })
    }

    pub fn save_desktop_groups(
        &self,
        groups: Vec<DesktopGroupWindow>,
    ) -> Result<Vec<DesktopGroupWindow>, StorageError> {
        self.mutate_user_data(|data| {
            data.desktop_groups = groups;
            Ok(data.desktop_groups.clone())
        })
    }

    pub fn append_auto_watch_events_batch(
        &self,
        events: Vec<AutoWatchEvent>,
    ) -> Result<Vec<AutoWatchEvent>, StorageError> {
        if events.is_empty() {
            return Ok(self.load_user_data().auto_watch_events);
        }
        self.mutate_user_data(|data| {
            let mut next: Vec<AutoWatchEvent> = events.into_iter().rev().collect();
            next.append(&mut data.auto_watch_events);
            next.truncate(30);
            data.auto_watch_events = next;
            Ok(data.auto_watch_events.clone())
        })
    }

    pub fn append_folder_watch_events_batch(
        &self,
        events: Vec<FolderAutoWatchEvent>,
    ) -> Result<Vec<FolderAutoWatchEvent>, StorageError> {
        if events.is_empty() {
            return Ok(self.load_user_data().folder_watch_events);
        }
        self.mutate_user_data(|data| {
            let mut next: Vec<FolderAutoWatchEvent> = events.into_iter().rev().collect();
            next.append(&mut data.folder_watch_events);
            next.truncate(30);
            data.folder_watch_events = next;
            Ok(data.folder_watch_events.clone())
        })
    }

    pub fn reset_category_overrides(&self) -> Result<(), StorageError> {
        self.mutate_user_data(|data| {
            data.category_overrides.clear();
            Ok(())
        })
    }

    pub fn clear_history_log(&self) -> Result<(), StorageError> {
        self.mutate_user_data(|data| {
            data.history.clear();
            Ok(())
        })
    }

    pub fn record_last_junk_cleaned_at(&self, iso: Option<&str>) -> Result<(), StorageError> {
        let ts = iso
            .map(str::trim)
            .filter(|s| !s.is_empty() && chrono::DateTime::parse_from_rfc3339(s).is_ok())
            .map(String::from)
            .unwrap_or_else(now_iso);
        self.mutate_user_data(|data| {
            data.last_junk_cleaned_at = Some(ts);
            Ok(())
        })
    }

    pub fn save_palette_pinned_apps(
        &self,
        app_ids: Option<Vec<String>>,
    ) -> Result<Option<Vec<String>>, StorageError> {
        self.mutate_user_data(|data| {
            let cleaned = app_ids.map(|ids| dedupe_non_empty(ids, 24));
            data.palette_pinned_apps = cleaned.clone();
            Ok(cleaned)
        })
    }

    /// Mirrors `applyImportedBackup` in `storageService.ts`:
    /// keeps machine-specific settings (`autoWatchFolderPath`, `skippedUpdateVersion`) intact.
    pub fn apply_imported_backup(
        &self,
        payload: &KapsulBackupPayload,
    ) -> Result<PersistedUserData, StorageError> {
        self.mutate_user_data(|data| {
            let prev_folder_path = data.settings.auto_watch_folder_path.clone();
            let prev_skipped_ver = data.settings.skipped_update_version.clone();

            data.settings.language = payload.settings.language;
            data.settings.theme = payload.settings.theme;
            data.settings.auto_watch_desktop = payload.settings.auto_watch_desktop;
            data.settings.auto_watch_delay_ms = payload.settings.auto_watch_delay_ms;
            data.settings.auto_watch_folder = payload.settings.auto_watch_folder;
            data.settings.auto_watch_folder_mode = payload.settings.auto_watch_folder_mode;
            data.settings.auto_watch_folder_prefix_numbers =
                payload.settings.auto_watch_folder_prefix_numbers;
            data.settings.anti_scramble_desktop = payload.settings.anti_scramble_desktop;
            data.settings.minimize_to_tray = payload.settings.minimize_to_tray;
            data.settings.launch_at_startup = payload.settings.launch_at_startup;
            data.settings.default_clean_mode = payload.settings.default_clean_mode;
            data.settings.auto_check_updates = payload.settings.auto_check_updates;
            if let Some(v) = payload.settings.global_palette_shortcut {
                data.settings.global_palette_shortcut = Some(v);
            }
            if let Some(v) = payload.settings.uptime_alerts_enabled {
                data.settings.uptime_alerts_enabled = v;
            }
            if let Some(v) = payload.settings.uptime_threshold_hours {
                data.settings.uptime_threshold_hours = v;
            }
            if let Some(v) = payload.settings.uptime_max_notifications {
                data.settings.uptime_max_notifications = v;
            }
            if let Some(v) = payload.settings.uptime_interval_minutes {
                data.settings.uptime_interval_minutes = v;
            }
            data.settings.auto_watch_folder_path = prev_folder_path;
            data.settings.skipped_update_version = prev_skipped_ver;

            data.custom_folder_rules = payload.custom_folder_rules.clone();
            data.category_overrides = payload.category_overrides.clone();
            data.favorites = payload.favorites.clone();
            if let Some(pinned) = &payload.palette_pinned_apps {
                data.palette_pinned_apps = pinned.clone().map(|ids| dedupe_non_empty(ids, 24));
            }
            data.saved_zone_profiles = payload.saved_zone_profiles.clone();
            if let Some(group_profiles) = &payload.saved_group_profiles {
                data.saved_group_profiles = group_profiles.clone();
            }

            Ok(data.clone())
        })
    }

    fn load_from_disk_resilient(&self) -> Result<PersistedUserData, StorageError> {
        let path = self.state_file_path();
        let mut last_err: Option<std::io::Error> = None;
        let mut raw_opt: Option<String> = None;
        for attempt in 0..4 {
            match fs::read_to_string(&path) {
                Ok(raw) => {
                    raw_opt = Some(raw);
                    break;
                }
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    return Ok(PersistedUserData::default());
                }
                Err(err) => {
                    last_err = Some(err);
                    if attempt < 3 {
                        thread::sleep(Duration::from_millis(25 * (attempt as u64 + 1)));
                    }
                }
            }
        }
        let raw = match raw_opt {
            Some(r) => r,
            None => return Err(StorageError::Io(last_err.unwrap())),
        };

        let cleaned = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);
        let Ok(Value::Object(mut map)) = serde_json::from_str::<Value>(cleaned) else {
            // Preserve corrupted state.json instead of silently overwriting user data.
            let backup_name = format!(
                "state.json.corrupt.{}",
                Utc::now().timestamp()
            );
            let _ = fs::copy(&path, self.data_dir.join(backup_name));
            return Ok(PersistedUserData::default());
        };

        let mut out = PersistedUserData::default();

        if let Some(v) = map.remove("categoryOverrides") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.category_overrides = parsed;
            }
        }
        if let Some(v) = map.remove("favorites") {
            if let Ok(parsed) = serde_json::from_value::<Vec<String>>(v) {
                out.favorites = parsed;
            }
        }
        if let Some(v) = map.remove("palettePinnedApps") {
            if v.is_null() {
                out.palette_pinned_apps = None;
            } else if let Ok(parsed) = serde_json::from_value::<Vec<String>>(v) {
                out.palette_pinned_apps = Some(dedupe_non_empty(parsed, 24));
            }
        }
        if let Some(v) = map.remove("customFolderRules") {
            if let Ok(parsed) = serde_json::from_value::<Vec<CustomFolderRule>>(v) {
                out.custom_folder_rules = parsed;
            } else {
                out.custom_folder_rules = default_custom_folder_rules();
            }
        }
        if let Some(v) = map.remove("history") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.history = parsed;
            }
        }
        if let Some(v) = map.remove("zoneSnapshots") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.zone_snapshots = parsed;
            }
        }
        if let Some(settings_val) = map.remove("settings") {
            let has_explicit_prompted = settings_val
                .as_object()
                .and_then(|obj| obj.get("updateCheckPrompted"))
                .and_then(Value::as_bool);
            if let Ok(mut parsed) = serde_json::from_value::<AppSettings>(settings_val) {
                parsed.update_check_prompted =
                    Some(has_explicit_prompted.unwrap_or(parsed.onboarding_completed == Some(true)));
                out.settings = parsed;
            }
        }
        if let Some(v) = map.remove("activeZoneProfile") {
            if !v.is_null() {
                if let Ok(parsed) = serde_json::from_value(v) {
                    out.active_zone_profile = Some(parsed);
                }
            }
        }
        if let Some(v) = map.remove("savedZoneProfiles") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.saved_zone_profiles = parsed;
            }
        }
        if let Some(v) = map.remove("savedGroupProfiles") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.saved_group_profiles = parsed;
            }
        }
        if let Some(v) = map.remove("desktopGroups") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.desktop_groups = parsed;
            }
        }
        if let Some(v) = map.remove("autoWatchEvents") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.auto_watch_events = parsed;
            }
        }
        if let Some(v) = map.remove("folderWatchEvents") {
            if let Ok(parsed) = serde_json::from_value(v) {
                out.folder_watch_events = parsed;
            }
        }
        if let Some(v) = map.remove("lastJunkCleanedAt") {
            if let Some(s) = v.as_str() {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    out.last_junk_cleaned_at = Some(trimmed.to_string());
                }
            }
        }

        Ok(out)
    }

    fn save_unlocked(&self, data: &PersistedUserData) -> Result<(), StorageError> {
        fs::create_dir_all(&self.data_dir)?;
        let target = self.state_file_path();
        let temp_path = self
            .data_dir
            .join(format!("state.{}.tmp", random_hex(4)));

        let payload = serde_json::to_string_pretty(data)?;
        let write_result = (|| -> Result<(), StorageError> {
            {
                let mut file = File::create(&temp_path)?;
                file.write_all(payload.as_bytes())?;
                file.sync_all()?;
            }

            // Retry rename briefly in case AV / indexer transiently touches target on Windows.
            let mut last_err = None;
            for attempt in 0..3 {
                match fs::rename(&temp_path, &target) {
                    Ok(()) => return Ok(()),
                    Err(err) => {
                        last_err = Some(err);
                        if attempt < 2 {
                            thread::sleep(Duration::from_millis(15));
                        }
                    }
                }
            }
            Err(StorageError::Io(last_err.expect("rename error")))
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(&temp_path);
        }
        write_result
    }
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn random_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    fill_os_random(&mut buf);
    hex::encode(buf)
}

pub fn is_valid_hex_color(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

fn dedupe_non_empty(items: Vec<String>, limit: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        if item.trim().is_empty() {
            continue;
        }
        if seen.insert(item.clone()) {
            out.push(item);
            if out.len() >= limit {
                break;
            }
        }
    }
    out
}

fn sanitize_group_profile_slot(slot: DesktopGroupProfileSlot) -> DesktopGroupProfileSlot {
    let kind = slot.kind.unwrap_or(DesktopGroupKind::Files);
    let title: String = {
        let trimmed: String = slot.title.trim().chars().take(48).collect();
        if trimmed.is_empty() {
            "Grup".to_string()
        } else {
            trimmed
        }
    };
    let color = if is_valid_hex_color(&slot.color) {
        slot.color
    } else {
        "#6b8cae".to_string()
    };
    let bg_opacity = if slot.bg_opacity.is_finite() {
        slot.bg_opacity.clamp(0.15, 0.95)
    } else {
        0.72
    };
    let pinned_item_keys = slot.pinned_item_keys.and_then(|keys| {
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for key in keys {
            let norm = key.trim().to_lowercase();
            if !norm.is_empty() && seen.insert(norm.clone()) {
                out.push(norm);
                if out.len() >= 200 {
                    break;
                }
            }
        }
        if out.is_empty() { None } else { Some(out) }
    });
    let weather_config = if kind == DesktopGroupKind::Weather {
        slot.weather_config.map(|w| {
            let consent = w.auto_location_consent == Some(true);
            let mode = if w.mode == DesktopWeatherMode::Auto && consent {
                DesktopWeatherMode::Auto
            } else {
                DesktopWeatherMode::Manual
            };
            DesktopWeatherConfig {
                mode,
                auto_location_consent: Some(consent),
                city: w.city.trim().chars().take(80).collect(),
                country: w
                    .country
                    .map(|c| c.trim().chars().take(60).collect::<String>())
                    .filter(|c| !c.is_empty()),
                latitude: w.latitude.filter(|v| v.is_finite()),
                longitude: w.longitude.filter(|v| v.is_finite()),
                unit: match w.unit {
                    DesktopWeatherUnit::F => DesktopWeatherUnit::F,
                    DesktopWeatherUnit::C => DesktopWeatherUnit::C,
                },
            }
        })
    } else {
        None
    };

    DesktopGroupProfileSlot {
        title,
        kind: Some(kind),
        color,
        bg_opacity,
        appearance: slot.appearance.sanitize(),
        locked: slot.locked.filter(|&v| v),
        collapsed: slot.collapsed.filter(|&v| v),
        x_pct: if slot.x_pct.is_finite() {
            slot.x_pct.clamp(0.0, 92.0)
        } else {
            2.0
        },
        y_pct: if slot.y_pct.is_finite() {
            slot.y_pct.clamp(0.0, 92.0)
        } else {
            3.0
        },
        w_pct: if slot.w_pct.is_finite() {
            slot.w_pct.clamp(12.0, 96.0)
        } else {
            28.0
        },
        h_pct: if slot.h_pct.is_finite() {
            slot.h_pct.clamp(14.0, 96.0)
        } else {
            40.0
        },
        match_groups: slot.match_groups,
        is_fallback: slot.is_fallback.filter(|&v| v),
        pinned_item_keys,
        weather_config,
    }
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use crate::types::{AppLanguage, AppTheme};

    #[test]
    fn atomic_save_and_reload_round_trips_with_bom_support() {
        let dir = tempdir().expect("tempdir");
        let mgr = StorageManager::new(dir.path().to_path_buf());

        // Missing file -> defaults
        let initial = mgr.load_user_data();
        assert_eq!(initial.settings.language, AppLanguage::En);
        assert!(!initial.settings.auto_check_updates);
        assert_eq!(initial.custom_folder_rules.len(), 4);

        // Mutate settings + palette + overrides
        let updated = mgr
            .update_app_settings(AppSettingsPatch {
                language: Some(AppLanguage::Tr),
                theme: Some(AppTheme::Light),
                onboarding_completed: Some(true),
                ..Default::default()
            })
            .expect("update settings");
        assert_eq!(updated.language, AppLanguage::Tr);
        assert_eq!(updated.theme, AppTheme::Light);

        let pinned = mgr
            .save_palette_pinned_apps(Some(vec!["app-1".into(), "app-1".into(), " ".into(), "app-2".into()]))
            .expect("save pinned");
        assert_eq!(pinned, Some(vec!["app-1".into(), "app-2".into()]));

        // Verify no leftover .tmp files exist
        let leftover_tmps: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftover_tmps.is_empty());

        // Prepend UTF-8 BOM and verify resilient reload + Electron migration rule
        let raw = fs::read_to_string(mgr.state_file_path()).unwrap();
        let mut parsed: Value = serde_json::from_str(&raw).unwrap();
        parsed["settings"].as_object_mut().unwrap().remove("updateCheckPrompted");
        fs::write(
            mgr.state_file_path(),
            format!("\u{FEFF}{}", serde_json::to_string_pretty(&parsed).unwrap()),
        )
        .unwrap();

        let reloaded = mgr.load_user_data();
        assert_eq!(reloaded.settings.language, AppLanguage::Tr);
        assert_eq!(reloaded.settings.update_check_prompted, Some(true));
        assert_eq!(
            reloaded.palette_pinned_apps,
            Some(vec!["app-1".into(), "app-2".into()])
        );
    }

    #[test]
    fn loads_real_electron_v1_9_18_state_json_fixture() {
        let dir = tempdir().expect("tempdir");
        let electron_fixture = r##"{
  "categoryOverrides": { "vscode": "dev" },
  "favorites": ["vscode"],
  "palettePinnedApps": ["vscode", "chrome"],
  "customFolderRules": [
    { "id": "r1", "folderName": "Invoices", "extensions": ["pdf"], "namePattern": "Fatura*", "minAgeDays": 30, "minSizeMb": 1.5, "enabled": true }
  ],
  "history": [
    {
      "id": "tx-1",
      "kind": "folder",
      "label": "Organize",
      "rootPath": "C:\\Users\\Test\\Downloads",
      "createdAt": "2026-04-01T10:00:00.000Z",
      "undone": false,
      "moves": [{ "from": "C:\\a.pdf", "to": "C:\\Invoices\\a.pdf" }],
      "createdDirs": ["C:\\Invoices"]
    }
  ],
  "zoneSnapshots": [],
  "settings": {
    "language": "tr",
    "theme": "dark",
    "autoWatchDesktop": false,
    "autoWatchDelayMs": 2000,
    "autoWatchFolder": true,
    "autoWatchFolderPath": "C:\\Users\\Test\\Downloads",
    "autoWatchFolderPaths": ["C:\\Users\\Test\\Downloads"],
    "autoWatchFolderMode": "smart-category",
    "autoWatchFolderPrefixNumbers": false,
    "antiScrambleDesktop": false,
    "desktopGroupsEnabled": true,
    "desktopGroupsGridSnap": true,
    "desktopContextMenuEnabled": true,
    "minimizeToTray": true,
    "launchAtStartup": false,
    "defaultCleanMode": "trash",
    "autoCheckUpdates": false,
    "updateCheckPrompted": true,
    "skippedUpdateVersion": null,
    "globalPaletteShortcut": true,
    "uptimeAlertsEnabled": true,
    "uptimeThresholdHours": 4,
    "uptimeMaxNotifications": 3,
    "uptimeIntervalMinutes": 30,
    "onboardingCompleted": true
  },
  "activeZoneProfile": null,
  "savedZoneProfiles": [],
  "savedGroupProfiles": [],
  "desktopGroups": [
    {
      "id": "grp-vault",
      "title": "Kasa",
      "kind": "files",
      "x": 48,
      "y": 48,
      "width": 320,
      "height": 260,
      "color": "#6b8cae",
      "bgOpacity": 0.72,
      "locked": false,
      "collapsed": false,
      "surfaceTheme": "dark",
      "blurEnabled": true,
      "blurStrength": 20,
      "cornerRadius": 14,
      "borderStyle": "subtle",
      "shadowStyle": "soft",
      "headerStyle": "bar",
      "titleAlign": "left",
      "headerIcon": "shield",
      "showItemCount": true,
      "viewMode": "grid",
      "iconSize": "md",
      "labelLines": 2,
      "sortOrder": "manual",
      "items": [],
      "passwordProtected": true,
      "passwordHash": "adc5010e087f548f339d088567e44bce910a436f02a07205624fb707b76d10c2",
      "passwordSalt": "0123456789abcdef0123456789abcdef",
      "createdAt": "2026-04-01T10:00:00.000Z",
      "updatedAt": "2026-04-01T10:00:00.000Z"
    }
  ],
  "autoWatchEvents": [],
  "folderWatchEvents": [],
  "lastJunkCleanedAt": "2026-04-01T12:00:00.000Z"
}"##;
        fs::write(dir.path().join("state.json"), electron_fixture).unwrap();

        let mgr = StorageManager::new(dir.path().to_path_buf());
        let data = mgr.load_user_data();
        assert_eq!(data.category_overrides.get("vscode"), Some(&AppCategoryId::Dev));
        assert_eq!(data.desktop_groups.len(), 1);
        assert_eq!(data.desktop_groups[0].appearance.label_lines, Some(2));
        assert_eq!(data.desktop_groups[0].appearance.corner_radius, Some(14));
        assert!(crate::crypto::verify_group_password(
            "test-password-123",
            data.desktop_groups[0].password_hash.as_deref().unwrap(),
            data.desktop_groups[0].password_salt.as_deref().unwrap(),
        ));
    }
}
