mod apps;
mod cleaner;
mod desktop;
mod folder;

pub use apps::*;
pub use cleaner::*;
pub use desktop::*;
pub use folder::*;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

// ============================================================================
// App Categories & Language / Theme Enums
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AppCategoryId {
    Dev,
    Browsers,
    Games,
    Creative,
    Communication,
    Productivity,
    Security,
    Utilities,
    Other,
}

impl AppCategoryId {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "dev" => Some(Self::Dev),
            "browsers" => Some(Self::Browsers),
            "games" => Some(Self::Games),
            "creative" => Some(Self::Creative),
            "communication" => Some(Self::Communication),
            "productivity" => Some(Self::Productivity),
            "security" => Some(Self::Security),
            "utilities" => Some(Self::Utilities),
            "other" => Some(Self::Other),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AppLanguage {
    Tr,
    #[default]
    En,
    De,
    Es,
    Fr,
    Pt,
}

impl AppLanguage {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "tr" => Some(Self::Tr),
            "en" => Some(Self::En),
            "de" => Some(Self::De),
            "es" => Some(Self::Es),
            "fr" => Some(Self::Fr),
            "pt" => Some(Self::Pt),
            _ => None,
        }
    }

    pub fn as_code(self) -> &'static str {
        match self {
            Self::Tr => "tr",
            Self::En => "en",
            Self::De => "de",
            Self::Es => "es",
            Self::Fr => "fr",
            Self::Pt => "pt",
        }
    }

    pub fn locale_tag(self) -> &'static str {
        match self {
            Self::Tr => "tr-TR",
            Self::En => "en-US",
            Self::De => "de-DE",
            Self::Es => "es-ES",
            Self::Fr => "fr-FR",
            Self::Pt => "pt-BR",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AppTheme {
    #[default]
    Dark,
    Light,
    System,
}

impl AppTheme {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "dark" => Some(Self::Dark),
            "light" => Some(Self::Light),
            "system" => Some(Self::System),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Dark => "dark",
            Self::Light => "light",
            Self::System => "system",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum FolderAutoWatchMode {
    #[default]
    SmartCategory,
    CustomRules,
    ByExtension,
}

impl FolderAutoWatchMode {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "smart-category" => Some(Self::SmartCategory),
            "custom-rules" => Some(Self::CustomRules),
            "by-extension" => Some(Self::ByExtension),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DefaultCleanMode {
    #[default]
    Trash,
    Permanent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoLaunchMode {
    Store,
    Registry,
    Dev,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AutoLaunchState {
    Enabled,
    Disabled,
    DisabledByUser,
    DisabledByPolicy,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoLaunchStatus {
    pub mode: AutoLaunchMode,
    pub supported: bool,
    pub enabled: bool,
    pub state: AutoLaunchState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registered_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

// ============================================================================
// App Settings (Mirrors `AppSettings` and `DEFAULT_SETTINGS`)
// ============================================================================

fn default_auto_watch_delay_ms() -> u32 {
    2000
}

fn default_true_opt() -> Option<bool> {
    Some(true)
}

fn default_false_opt() -> Option<bool> {
    Some(false)
}

fn default_uptime_threshold_hours() -> u32 {
    4
}

fn default_uptime_max_notifications() -> u32 {
    3
}

fn default_uptime_interval_minutes() -> u32 {
    30
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub language: AppLanguage,
    #[serde(default)]
    pub theme: AppTheme,
    #[serde(default)]
    pub auto_watch_desktop: bool,
    #[serde(default = "default_auto_watch_delay_ms")]
    pub auto_watch_delay_ms: u32,
    #[serde(default)]
    pub auto_watch_folder: bool,
    #[serde(default)]
    pub auto_watch_folder_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_watch_folder_paths: Option<Vec<String>>,
    #[serde(default)]
    pub auto_watch_folder_mode: FolderAutoWatchMode,
    #[serde(default)]
    pub auto_watch_folder_prefix_numbers: bool,
    #[serde(default)]
    pub anti_scramble_desktop: bool,
    #[serde(default)]
    pub desktop_groups_enabled: bool,
    #[serde(default = "default_true_opt", skip_serializing_if = "Option::is_none")]
    pub desktop_groups_grid_snap: Option<bool>,
    #[serde(default)]
    pub desktop_context_menu_enabled: bool,
    #[serde(default)]
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub launch_at_startup: bool,
    #[serde(default)]
    pub default_clean_mode: DefaultCleanMode,
    #[serde(default)]
    pub auto_check_updates: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update_check_prompted: Option<bool>,
    #[serde(default)]
    pub skipped_update_version: Option<String>,
    #[serde(default = "default_false_opt", skip_serializing_if = "Option::is_none")]
    pub global_palette_shortcut: Option<bool>,
    #[serde(default)]
    pub uptime_alerts_enabled: bool,
    #[serde(default = "default_uptime_threshold_hours")]
    pub uptime_threshold_hours: u32,
    #[serde(default = "default_uptime_max_notifications")]
    pub uptime_max_notifications: u32,
    #[serde(default = "default_uptime_interval_minutes")]
    pub uptime_interval_minutes: u32,
    #[serde(default = "default_false_opt", skip_serializing_if = "Option::is_none")]
    pub onboarding_completed: Option<bool>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: AppLanguage::En,
            theme: AppTheme::Dark,
            auto_watch_desktop: false,
            auto_watch_delay_ms: 2000,
            auto_watch_folder: false,
            auto_watch_folder_path: String::new(),
            auto_watch_folder_paths: Some(Vec::new()),
            auto_watch_folder_mode: FolderAutoWatchMode::SmartCategory,
            auto_watch_folder_prefix_numbers: false,
            anti_scramble_desktop: false,
            desktop_groups_enabled: false,
            desktop_groups_grid_snap: Some(true),
            desktop_context_menu_enabled: false,
            minimize_to_tray: false,
            launch_at_startup: false,
            default_clean_mode: DefaultCleanMode::Trash,
            auto_check_updates: false,
            update_check_prompted: Some(false),
            skipped_update_version: None,
            global_palette_shortcut: Some(false),
            uptime_alerts_enabled: false,
            uptime_threshold_hours: 4,
            uptime_max_notifications: 3,
            uptime_interval_minutes: 30,
            onboarding_completed: Some(false),
        }
    }
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

/// Partial update patch sent by `settings:update`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsPatch {
    pub language: Option<AppLanguage>,
    pub theme: Option<AppTheme>,
    pub auto_watch_desktop: Option<bool>,
    pub auto_watch_delay_ms: Option<u32>,
    pub auto_watch_folder: Option<bool>,
    pub auto_watch_folder_path: Option<String>,
    pub auto_watch_folder_paths: Option<Vec<String>>,
    pub auto_watch_folder_mode: Option<FolderAutoWatchMode>,
    pub auto_watch_folder_prefix_numbers: Option<bool>,
    pub anti_scramble_desktop: Option<bool>,
    pub desktop_groups_enabled: Option<bool>,
    pub desktop_groups_grid_snap: Option<bool>,
    pub desktop_context_menu_enabled: Option<bool>,
    pub minimize_to_tray: Option<bool>,
    pub launch_at_startup: Option<bool>,
    pub default_clean_mode: Option<DefaultCleanMode>,
    pub auto_check_updates: Option<bool>,
    pub update_check_prompted: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub skipped_update_version: Option<Option<String>>,
    pub global_palette_shortcut: Option<bool>,
    pub uptime_alerts_enabled: Option<bool>,
    pub uptime_threshold_hours: Option<u32>,
    pub uptime_max_notifications: Option<u32>,
    pub uptime_interval_minutes: Option<u32>,
    pub onboarding_completed: Option<bool>,
}

impl AppSettings {
    pub fn apply_patch(&mut self, patch: AppSettingsPatch) {
        if let Some(v) = patch.language {
            self.language = v;
        }
        if let Some(v) = patch.theme {
            self.theme = v;
        }
        if let Some(v) = patch.auto_watch_desktop {
            self.auto_watch_desktop = v;
        }
        if let Some(v) = patch.auto_watch_delay_ms {
            self.auto_watch_delay_ms = v;
        }
        if let Some(v) = patch.auto_watch_folder {
            self.auto_watch_folder = v;
        }
        if let Some(v) = patch.auto_watch_folder_path {
            self.auto_watch_folder_path = v;
        }
        if let Some(v) = patch.auto_watch_folder_paths {
            self.auto_watch_folder_paths = Some(v);
        }
        if let Some(v) = patch.auto_watch_folder_mode {
            self.auto_watch_folder_mode = v;
        }
        if let Some(v) = patch.auto_watch_folder_prefix_numbers {
            self.auto_watch_folder_prefix_numbers = v;
        }
        if let Some(v) = patch.anti_scramble_desktop {
            self.anti_scramble_desktop = v;
        }
        if let Some(v) = patch.desktop_groups_enabled {
            self.desktop_groups_enabled = v;
        }
        if let Some(v) = patch.desktop_groups_grid_snap {
            self.desktop_groups_grid_snap = Some(v);
        }
        if let Some(v) = patch.desktop_context_menu_enabled {
            self.desktop_context_menu_enabled = v;
        }
        if let Some(v) = patch.minimize_to_tray {
            self.minimize_to_tray = v;
        }
        if let Some(v) = patch.launch_at_startup {
            self.launch_at_startup = v;
        }
        if let Some(v) = patch.default_clean_mode {
            self.default_clean_mode = v;
        }
        if let Some(v) = patch.auto_check_updates {
            self.auto_check_updates = v;
        }
        if let Some(v) = patch.update_check_prompted {
            self.update_check_prompted = Some(v);
        }
        if let Some(v) = patch.skipped_update_version {
            self.skipped_update_version = v;
        }
        if let Some(v) = patch.global_palette_shortcut {
            self.global_palette_shortcut = Some(v);
        }
        if let Some(v) = patch.uptime_alerts_enabled {
            self.uptime_alerts_enabled = v;
        }
        if let Some(v) = patch.uptime_threshold_hours {
            self.uptime_threshold_hours = v;
        }
        if let Some(v) = patch.uptime_max_notifications {
            self.uptime_max_notifications = v;
        }
        if let Some(v) = patch.uptime_interval_minutes {
            self.uptime_interval_minutes = v;
        }
        if let Some(v) = patch.onboarding_completed {
            self.onboarding_completed = Some(v);
        }
    }

    pub fn should_keep_tray(&self) -> bool {
        self.minimize_to_tray
            || self.auto_watch_desktop
            || self.auto_watch_folder
            || self.anti_scramble_desktop
            || self.desktop_groups_enabled
            || self.uptime_alerts_enabled
            || self.global_palette_shortcut.unwrap_or(false)
    }
}


// ============================================================================
// Persisted User Data (`state.json`)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedUserData {
    #[serde(default)]
    pub category_overrides: BTreeMap<String, AppCategoryId>,
    #[serde(default)]
    pub favorites: Vec<String>,
    #[serde(default)]
    pub palette_pinned_apps: Option<Vec<String>>,
    #[serde(default = "default_custom_folder_rules")]
    pub custom_folder_rules: Vec<CustomFolderRule>,
    #[serde(default)]
    pub history: Vec<HistoryTransaction>,
    #[serde(default)]
    pub zone_snapshots: Vec<DesktopZoneSnapshot>,
    #[serde(default)]
    pub settings: AppSettings,
    #[serde(default)]
    pub active_zone_profile: Option<ActiveZoneProfile>,
    #[serde(default)]
    pub saved_zone_profiles: Vec<NamedZoneProfile>,
    #[serde(default)]
    pub saved_group_profiles: Vec<NamedDesktopGroupProfile>,
    #[serde(default)]
    pub desktop_groups: Vec<DesktopGroupWindow>,
    #[serde(default)]
    pub auto_watch_events: Vec<AutoWatchEvent>,
    #[serde(default)]
    pub folder_watch_events: Vec<FolderAutoWatchEvent>,
    #[serde(default)]
    pub last_junk_cleaned_at: Option<String>,
}

pub fn default_custom_folder_rules() -> Vec<CustomFolderRule> {
    vec![
        CustomFolderRule {
            id: "rule-design".into(),
            folder_name: "Tasarim_Kaynaklari".into(),
            extensions: vec![
                "fig", "psd", "ai", "xd", "sketch", "svg", "eps", "blend",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            name_pattern: None,
            min_age_days: None,
            min_size_mb: None,
            enabled: true,
        },
        CustomFolderRule {
            id: "rule-data".into(),
            folder_name: "Veri_ve_Tablolar".into(),
            extensions: vec![
                "csv", "xlsx", "xls", "sql", "sqlite", "db", "parquet", "json",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            name_pattern: None,
            min_age_days: None,
            min_size_mb: None,
            enabled: true,
        },
        CustomFolderRule {
            id: "rule-docs".into(),
            folder_name: "Belgeler_ve_PDF".into(),
            extensions: vec!["pdf", "docx", "doc", "pptx", "txt", "md", "rtf"]
                .into_iter()
                .map(String::from)
                .collect(),
            name_pattern: None,
            min_age_days: None,
            min_size_mb: None,
            enabled: true,
        },
        CustomFolderRule {
            id: "rule-media".into(),
            folder_name: "Medya_Dosyalari".into(),
            extensions: vec![
                "png", "jpg", "jpeg", "webp", "gif", "mp4", "mkv", "mov", "mp3", "wav",
            ]
            .into_iter()
            .map(String::from)
            .collect(),
            name_pattern: None,
            min_age_days: None,
            min_size_mb: None,
            enabled: true,
        },
    ]
}

impl Default for PersistedUserData {
    fn default() -> Self {
        Self {
            category_overrides: BTreeMap::new(),
            favorites: Vec::new(),
            palette_pinned_apps: None,
            custom_folder_rules: default_custom_folder_rules(),
            history: Vec::new(),
            zone_snapshots: Vec::new(),
            settings: AppSettings::default(),
            active_zone_profile: None,
            saved_zone_profiles: Vec::new(),
            saved_group_profiles: Vec::new(),
            desktop_groups: Vec::new(),
            auto_watch_events: Vec::new(),
            folder_watch_events: Vec::new(),
            last_junk_cleaned_at: None,
        }
    }
}

// ============================================================================
// Portable Backup Types
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableAppSettings {
    pub language: AppLanguage,
    pub theme: AppTheme,
    pub auto_watch_desktop: bool,
    pub auto_watch_delay_ms: u32,
    pub auto_watch_folder: bool,
    pub auto_watch_folder_mode: FolderAutoWatchMode,
    pub auto_watch_folder_prefix_numbers: bool,
    pub anti_scramble_desktop: bool,
    pub minimize_to_tray: bool,
    pub launch_at_startup: bool,
    pub default_clean_mode: DefaultCleanMode,
    pub auto_check_updates: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub global_palette_shortcut: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime_alerts_enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime_threshold_hours: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime_max_notifications: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uptime_interval_minutes: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KapsulBackupPayload {
    pub schema_version: u32,
    pub app_version: String,
    pub exported_at: String,
    pub settings: PortableAppSettings,
    pub custom_folder_rules: Vec<CustomFolderRule>,
    pub category_overrides: BTreeMap<String, AppCategoryId>,
    pub favorites: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette_pinned_apps: Option<Option<Vec<String>>>,
    pub saved_zone_profiles: Vec<NamedZoneProfile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_group_profiles: Option<Vec<NamedDesktopGroupProfile>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupExportResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canceled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportSummary {
    pub rules_count: usize,
    pub overrides_count: usize,
    pub favorites_count: usize,
    pub profiles_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canceled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<BackupImportSummary>,
}

// ============================================================================
// System Telemetry, About & Diagnostics, Undo/Redo, Updater State
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SystemDriveType {
    Fixed,
    Removable,
    Network,
    Cdrom,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDriveInfo {
    pub letter: String,
    pub mount: String,
    pub label: String,
    pub drive_type: SystemDriveType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_system: Option<String>,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub used_pct: u8,
    pub is_system: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickPaths {
    pub desktop: String,
    pub downloads: String,
    pub documents: String,
    pub pictures: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemTelemetry {
    pub hostname: String,
    pub username: String,
    pub os_version: String,
    pub uptime_seconds: u64,
    pub total_mem_bytes: u64,
    pub free_mem_bytes: u64,
    pub disk_free_bytes: u64,
    pub disk_total_bytes: u64,
    pub drives: Vec<SystemDriveInfo>,
    pub quick_paths: QuickPaths,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeAboutInfo {
    pub app_version: String,
    pub runtime_engine: String,
    pub backend_engine: String,
    pub webview_engine: String,
    pub data_dir: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsExportResult {
    pub canceled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRedoStatus {
    pub can_undo: bool,
    pub can_redo: bool,
    pub next_undo_label: Option<String>,
    pub next_redo_label: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UndoRedoDirection {
    Undo,
    Redo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRedoActionResult {
    pub ok: bool,
    pub direction: UndoRedoDirection,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub status: UndoRedoStatus,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum UpdateStatus {
    Idle,
    Checking,
    Available,
    UpToDate,
    Downloading,
    Downloaded,
    Installing,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UpdateInstallMode {
    Installer,
    Portable,
    Store,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StoreUpdateAvailability {
    Live,
    PendingCertification,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReleaseInfo {
    pub version: String,
    pub tag_name: String,
    pub name: String,
    pub notes: String,
    pub published_at: String,
    pub release_url: String,
    pub asset_name: Option<String>,
    pub download_url: Option<String>,
    pub asset_size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_sha256: Option<String>,
    pub install_mode: UpdateInstallMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_availability: Option<StoreUpdateAvailability>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_live_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    pub status: UpdateStatus,
    pub current_version: String,
    pub install_mode: UpdateInstallMode,
    pub release: Option<UpdateReleaseInfo>,
    pub skipped_version: Option<String>,
    pub percent: f64,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub bytes_per_sec: u64,
    pub downloaded_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verified_sha256: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending_store_version: Option<String>,
    pub last_checked_at: Option<String>,
    pub error_message: Option<String>,
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_rects_at_100_125_150_dpi() {
        let input = vec![DesktopGroupRect {
            id: Some("g1".into()),
            x: 100.0,
            y: 40.0,
            width: 300.0,
            height: 200.0,
            radius: Some(14.0),
        }];

        let s100 = scale_group_rects_to_physical(&input, 1.0);
        assert_eq!(
            s100,
            vec![PhysicalRegionRect {
                x: 100,
                y: 40,
                width: 300,
                height: 200,
                radius: 14,
            }]
        );

        let s125 = scale_group_rects_to_physical(&input, 1.25);
        assert_eq!(
            s125,
            vec![PhysicalRegionRect {
                x: 125,
                y: 50,
                width: 375,
                height: 250,
                radius: 18,
            }]
        );

        let s150 = scale_group_rects_to_physical(&input, 1.5);
        assert_eq!(
            s150,
            vec![PhysicalRegionRect {
                x: 150,
                y: 60,
                width: 450,
                height: 300,
                radius: 21,
            }]
        );
    }

    #[test]
    fn filters_empty_and_clamps_invalid_values() {
        let input = vec![
            DesktopGroupRect {
                id: None,
                x: -12.0,
                y: 10.0,
                width: 20.0,
                height: 16.0,
                radius: Some(50.0),
            },
            DesktopGroupRect {
                id: None,
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 100.0,
                radius: Some(10.0),
            },
            DesktopGroupRect {
                id: None,
                x: f64::NAN,
                y: 10.0,
                width: 100.0,
                height: 100.0,
                radius: None,
            },
        ];

        let result = scale_group_rects_to_physical(&input, -2.0);
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].x, 0);
        assert_eq!(result[0].y, 10);
        assert_eq!(result[0].width, 20);
        assert_eq!(result[0].height, 16);
        assert_eq!(result[0].radius, 8);
    }

    #[test]
    fn desktop_group_sanitized_strips_secrets_and_hides_locked_items() {
        let group = DesktopGroupWindow {
            id: "grp-1".into(),
            title: "Secret".into(),
            kind: Some(DesktopGroupKind::Files),
            x: 10.0,
            y: 20.0,
            anchor_x: None,
            anchor_y: None,
            width: 300.0,
            height: 240.0,
            color: "#6b8cae".into(),
            bg_opacity: 0.72,
            locked: false,
            collapsed: false,
            appearance: DesktopGroupAppearanceFields::default(),
            match_groups: None,
            is_fallback: None,
            items: vec![DesktopGroupItem {
                id: "i1".into(),
                name: "secret.pdf".into(),
                current_path: "C:\\vault\\secret.pdf".into(),
                original_path: "C:\\Desktop\\secret.pdf".into(),
                storage_mode: DesktopGroupItemStorageMode::Vaulted,
                system_icon_id: None,
                is_directory: false,
                extension: ".pdf".into(),
                added_at: "2026-01-01T00:00:00.000Z".into(),
            }],
            todo_items: None,
            weather_config: None,
            password_protected: Some(true),
            password_hash: Some("deadbeef".into()),
            password_salt: Some("cafebabe".into()),
            recovery_key_hash: Some("112233".into()),
            recovery_key_salt: Some("445566".into()),
            security_question: Some("City?".into()),
            security_answer_hash: Some("778899".into()),
            security_answer_salt: Some("aabbcc".into()),
            has_recovery: None,
            is_password_locked: None,
            hidden_item_count: None,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            updated_at: "2026-01-01T00:00:00.000Z".into(),
        };

        let locked_view = group.sanitized_for_renderer(false);
        assert!(locked_view.password_hash.is_none());
        assert!(locked_view.password_salt.is_none());
        assert!(locked_view.recovery_key_hash.is_none());
        assert!(locked_view.security_answer_hash.is_none());
        assert_eq!(locked_view.has_recovery, Some(true));
        assert_eq!(locked_view.is_password_locked, Some(true));
        assert_eq!(locked_view.hidden_item_count, Some(1));
        assert!(locked_view.items.is_empty());

        let unlocked_view = group.sanitized_for_renderer(true);
        assert!(unlocked_view.password_hash.is_none());
        assert_eq!(unlocked_view.is_password_locked, Some(false));
        assert_eq!(unlocked_view.hidden_item_count, None);
        assert_eq!(unlocked_view.items.len(), 1);
    }
}
