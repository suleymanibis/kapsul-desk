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
// Folder Rules & History Transactions
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomFolderRule {
    pub id: String,
    pub folder_name: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_pattern: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_age_days: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_size_mb: Option<f64>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HistoryTransactionKind {
    Desktop,
    Folder,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryMove {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryTransaction {
    pub id: String,
    pub kind: HistoryTransactionKind,
    pub label: String,
    pub root_path: String,
    pub created_at: String,
    #[serde(default)]
    pub undone: bool,
    #[serde(default)]
    pub moves: Vec<HistoryMove>,
    #[serde(default)]
    pub created_dirs: Vec<String>,
}

// ============================================================================
// Desktop Zones & Watch Events
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ZonePatternId {
    CommandQuad,
    DevWorkbench,
    GamerArena,
    EdgeMinimal,
    SixDeck,
}

impl ZonePatternId {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "command-quad" => Some(Self::CommandQuad),
            "dev-workbench" => Some(Self::DevWorkbench),
            "gamer-arena" => Some(Self::GamerArena),
            "edge-minimal" => Some(Self::EdgeMinimal),
            "six-deck" => Some(Self::SixDeck),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ZoneWallpaperTheme {
    CurrentWallpaper,
    ObsidianGrid,
    MidnightSlate,
    AmberStudio,
    CustomImage,
}

impl ZoneWallpaperTheme {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "current-wallpaper" => Some(Self::CurrentWallpaper),
            "obsidian-grid" => Some(Self::ObsidianGrid),
            "midnight-slate" => Some(Self::MidnightSlate),
            "amber-studio" => Some(Self::AmberStudio),
            "custom-image" => Some(Self::CustomImage),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SemanticDesktopGroup {
    Dev,
    Browsers,
    Games,
    Creative,
    Communication,
    Productivity,
    Security,
    Utilities,
    Other,
    Folders,
    Documents,
    Media,
    System,
    Misc,
}

impl SemanticDesktopGroup {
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
            "folders" => Some(Self::Folders),
            "documents" => Some(Self::Documents),
            "media" => Some(Self::Media),
            "system" => Some(Self::System),
            "misc" => Some(Self::Misc),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopZoneDef {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    pub accent: String,
    pub x_pct: f64,
    pub y_pct: f64,
    pub w_pct: f64,
    pub h_pct: f64,
    #[serde(default)]
    pub match_groups: Vec<SemanticDesktopGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_fallback: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneVisualStyle {
    pub theme: ZoneWallpaperTheme,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_image_path: Option<String>,
    pub panel_opacity: f64,
    #[serde(default)]
    pub show_subtitles: bool,
    #[serde(default)]
    pub show_grid_overlay: bool,
    #[serde(default)]
    pub apply_wallpaper: bool,
    #[serde(default)]
    pub apply_icon_positions: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopZoneSnapshotIcon {
    pub name: String,
    pub parsing_path: String,
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopZoneSnapshot {
    pub id: String,
    pub created_at: String,
    pub label: String,
    #[serde(default)]
    pub original_wallpaper_path: String,
    #[serde(default)]
    pub original_wallpaper_style: String,
    #[serde(default)]
    pub original_tile_wallpaper: String,
    #[serde(default)]
    pub original_folder_flags: u32,
    #[serde(default)]
    pub icons: Vec<DesktopZoneSnapshotIcon>,
    #[serde(default)]
    pub restored: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveZoneProfile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_name: Option<String>,
    pub pattern_id: ZonePatternId,
    #[serde(default)]
    pub zones: Vec<DesktopZoneDef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<ZoneVisualStyle>,
    #[serde(default)]
    pub manual_overrides: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screen_width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screen_height: Option<u32>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedZoneProfile {
    pub id: String,
    pub name: String,
    pub pattern_id: ZonePatternId,
    #[serde(default)]
    pub zones: Vec<DesktopZoneDef>,
    pub style: ZoneVisualStyle,
    #[serde(default)]
    pub manual_overrides: BTreeMap<String, String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoWatchEvent {
    pub id: String,
    pub timestamp: String,
    pub icon_name: String,
    pub zone_title: String,
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAutoWatchEvent {
    pub id: String,
    pub timestamp: String,
    pub file_name: String,
    pub target_bucket: String,
    pub folder_path: String,
    pub transaction_id: String,
}

// ============================================================================
// Desktop Groups, Appearance & Widgets
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SystemDesktopIconId {
    ThisPc,
    RecycleBin,
    ControlPanel,
    UserFiles,
    Network,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupItemStorageMode {
    Vaulted,
    Reference,
    System,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupItem {
    pub id: String,
    pub name: String,
    pub current_path: String,
    pub original_path: String,
    pub storage_mode: DesktopGroupItemStorageMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_icon_id: Option<SystemDesktopIconId>,
    pub is_directory: bool,
    pub extension: String,
    pub added_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupKind {
    #[default]
    Files,
    Todo,
    Weather,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupSurfaceTheme {
    Dark,
    Light,
    Tinted,
}

impl DesktopGroupSurfaceTheme {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "dark" => Some(Self::Dark),
            "light" => Some(Self::Light),
            "tinted" => Some(Self::Tinted),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupBorderStyle {
    Subtle,
    Accent,
    None,
}

impl DesktopGroupBorderStyle {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "subtle" => Some(Self::Subtle),
            "accent" => Some(Self::Accent),
            "none" => Some(Self::None),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupShadowStyle {
    Soft,
    Deep,
    None,
}

impl DesktopGroupShadowStyle {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "soft" => Some(Self::Soft),
            "deep" => Some(Self::Deep),
            "none" => Some(Self::None),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopGroupHeaderStyle {
    Bar,
    Minimal,
    AutoHide,
}

impl DesktopGroupHeaderStyle {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "bar" => Some(Self::Bar),
            "minimal" => Some(Self::Minimal),
            "auto-hide" => Some(Self::AutoHide),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupTitleAlign {
    Left,
    Center,
}

impl DesktopGroupTitleAlign {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "left" => Some(Self::Left),
            "center" => Some(Self::Center),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupHeaderIcon {
    Dot,
    Folder,
    Apps,
    Gamepad,
    Code,
    Star,
    Briefcase,
    Music,
    Image,
    Shield,
    None,
}

impl DesktopGroupHeaderIcon {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "dot" => Some(Self::Dot),
            "folder" => Some(Self::Folder),
            "apps" => Some(Self::Apps),
            "gamepad" => Some(Self::Gamepad),
            "code" => Some(Self::Code),
            "star" => Some(Self::Star),
            "briefcase" => Some(Self::Briefcase),
            "music" => Some(Self::Music),
            "image" => Some(Self::Image),
            "shield" => Some(Self::Shield),
            "none" => Some(Self::None),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupViewMode {
    Grid,
    List,
}

impl DesktopGroupViewMode {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "grid" => Some(Self::Grid),
            "list" => Some(Self::List),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopGroupIconSize {
    Sm,
    Md,
    Lg,
}

impl DesktopGroupIconSize {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "sm" => Some(Self::Sm),
            "md" => Some(Self::Md),
            "lg" => Some(Self::Lg),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopGroupSortOrder {
    Manual,
    NameAsc,
    NameDesc,
    Type,
    Recent,
}

impl DesktopGroupSortOrder {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s {
            "manual" => Some(Self::Manual),
            "name-asc" => Some(Self::NameAsc),
            "name-desc" => Some(Self::NameDesc),
            "type" => Some(Self::Type),
            "recent" => Some(Self::Recent),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupAppearanceFields {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface_theme: Option<DesktopGroupSurfaceTheme>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur_enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur_strength: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corner_radius: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border_style: Option<DesktopGroupBorderStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow_style: Option<DesktopGroupShadowStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header_style: Option<DesktopGroupHeaderStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_align: Option<DesktopGroupTitleAlign>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header_icon: Option<DesktopGroupHeaderIcon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_item_count: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_mode: Option<DesktopGroupViewMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_size: Option<DesktopGroupIconSize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label_lines: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_order: Option<DesktopGroupSortOrder>,
}

pub fn clamp_blur_strength(value: f64) -> u32 {
    if !value.is_finite() {
        return 20;
    }
    value.round().clamp(6.0, 32.0) as u32
}

pub fn clamp_corner_radius(value: f64) -> u32 {
    if !value.is_finite() {
        return 12;
    }
    value.round().clamp(0.0, 24.0) as u32
}

impl DesktopGroupAppearanceFields {
    pub fn sanitize(&self) -> Self {
        Self {
            surface_theme: self.surface_theme,
            blur_enabled: self.blur_enabled,
            blur_strength: self.blur_strength.map(|v| v.clamp(6, 32)),
            corner_radius: self.corner_radius.map(|v| v.clamp(0, 24)),
            border_style: self.border_style,
            shadow_style: self.shadow_style,
            header_style: self.header_style,
            title_align: self.title_align,
            header_icon: self.header_icon,
            show_item_count: self.show_item_count,
            view_mode: self.view_mode,
            icon_size: self.icon_size,
            label_lines: self.label_lines.filter(|&v| v <= 2),
            sort_order: self.sort_order,
        }
    }

    pub fn from_untrusted_json(obj: &serde_json::Map<String, Value>) -> Self {
        let mut out = Self::default();
        if let Some(s) = obj.get("surfaceTheme").and_then(Value::as_str) {
            out.surface_theme = DesktopGroupSurfaceTheme::from_str_opt(s);
        }
        if let Some(b) = obj.get("blurEnabled").and_then(Value::as_bool) {
            out.blur_enabled = Some(b);
        }
        if let Some(n) = obj.get("blurStrength").and_then(Value::as_f64) {
            if n.is_finite() {
                out.blur_strength = Some(clamp_blur_strength(n));
            }
        }
        if let Some(n) = obj.get("cornerRadius").and_then(Value::as_f64) {
            if n.is_finite() {
                out.corner_radius = Some(clamp_corner_radius(n));
            }
        }
        if let Some(s) = obj.get("borderStyle").and_then(Value::as_str) {
            out.border_style = DesktopGroupBorderStyle::from_str_opt(s);
        }
        if let Some(s) = obj.get("shadowStyle").and_then(Value::as_str) {
            out.shadow_style = DesktopGroupShadowStyle::from_str_opt(s);
        }
        if let Some(s) = obj.get("headerStyle").and_then(Value::as_str) {
            out.header_style = DesktopGroupHeaderStyle::from_str_opt(s);
        }
        if let Some(s) = obj.get("titleAlign").and_then(Value::as_str) {
            out.title_align = DesktopGroupTitleAlign::from_str_opt(s);
        }
        if let Some(s) = obj.get("headerIcon").and_then(Value::as_str) {
            out.header_icon = DesktopGroupHeaderIcon::from_str_opt(s);
        }
        if let Some(b) = obj.get("showItemCount").and_then(Value::as_bool) {
            out.show_item_count = Some(b);
        }
        if let Some(s) = obj.get("viewMode").and_then(Value::as_str) {
            out.view_mode = DesktopGroupViewMode::from_str_opt(s);
        }
        if let Some(s) = obj.get("iconSize").and_then(Value::as_str) {
            out.icon_size = DesktopGroupIconSize::from_str_opt(s);
        }
        if let Some(n) = obj.get("labelLines").and_then(Value::as_u64) {
            if n <= 2 {
                out.label_lines = Some(n as u8);
            }
        }
        if let Some(s) = obj.get("sortOrder").and_then(Value::as_str) {
            out.sort_order = DesktopGroupSortOrder::from_str_opt(s);
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopTodoItem {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub completed: bool,
    pub due_date: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DesktopWeatherMode {
    Auto,
    #[default]
    Manual,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DesktopWeatherUnit {
    #[default]
    C,
    F,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWeatherConfig {
    #[serde(default)]
    pub mode: DesktopWeatherMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_location_consent: Option<bool>,
    #[serde(default)]
    pub city: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latitude: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub longitude: Option<f64>,
    #[serde(default)]
    pub unit: DesktopWeatherUnit,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupProfileSlot {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<DesktopGroupKind>,
    pub color: String,
    pub bg_opacity: f64,
    #[serde(flatten)]
    pub appearance: DesktopGroupAppearanceFields,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collapsed: Option<bool>,
    pub x_pct: f64,
    pub y_pct: f64,
    pub w_pct: f64,
    pub h_pct: f64,
    #[serde(default)]
    pub match_groups: Vec<SemanticDesktopGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_fallback: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinned_item_keys: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weather_config: Option<DesktopWeatherConfig>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedDesktopGroupProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub groups: Vec<DesktopGroupProfileSlot>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupWindow {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<DesktopGroupKind>,
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_y: Option<f64>,
    pub width: f64,
    pub height: f64,
    pub color: String,
    pub bg_opacity: f64,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(flatten)]
    pub appearance: DesktopGroupAppearanceFields,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub match_groups: Option<Vec<SemanticDesktopGroup>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_fallback: Option<bool>,
    #[serde(default)]
    pub items: Vec<DesktopGroupItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub todo_items: Option<Vec<DesktopTodoItem>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weather_config: Option<DesktopWeatherConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password_protected: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password_salt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_key_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_key_salt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub security_question: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub security_answer_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub security_answer_salt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub has_recovery: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_password_locked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hidden_item_count: Option<usize>,
    pub created_at: String,
    pub updated_at: String,
}

impl DesktopGroupWindow {
    /// Returns a renderer-safe copy with all password/recovery hashes & salts stripped.
    /// When locked, hides `items` and exposes only `hidden_item_count`.
    pub fn sanitized_for_renderer(&self, unlocked: bool) -> Self {
        let protected = self.password_protected.unwrap_or(false);
        let locked_by_password = protected && !unlocked;
        let has_recovery = (self.recovery_key_hash.is_some() && self.recovery_key_salt.is_some())
            || (self.security_question.is_some()
                && self.security_answer_hash.is_some()
                && self.security_answer_salt.is_some());

        let mut safe = self.clone();
        safe.password_hash = None;
        safe.password_salt = None;
        safe.recovery_key_hash = None;
        safe.recovery_key_salt = None;
        safe.security_answer_hash = None;
        safe.security_answer_salt = None;
        safe.has_recovery = Some(has_recovery);
        safe.is_password_locked = Some(locked_by_password);
        if locked_by_password {
            safe.hidden_item_count = Some(self.items.len());
            safe.items = Vec::new();
        } else {
            safe.hidden_item_count = None;
        }
        safe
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
    pub electron_version: String,
    pub node_version: String,
    pub chrome_version: String,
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

// ============================================================================
// Phase 0 Overlay Region & Desktop Icon Coordinate Types
// ============================================================================

/// CSS-pixel bounding box of an overlay group window (mirrors `DesktopGroupRect` in `shared/types.ts`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupRect {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub radius: Option<f64>,
}

/// Physical-pixel rounded rectangle ready for Win32 `CreateRoundRectRgn` / `CreateRectRgn`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalRegionRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub radius: i32,
}

/// Converts CSS-pixel group bounding boxes into DPI-scaled physical-pixel region rectangles.
/// Mirrors `formatRegionCommand` semantics in `electron/services/desktopWindowBridge.ts`.
pub fn scale_group_rects_to_physical(
    rects: &[DesktopGroupRect],
    scale_factor: f64,
) -> Vec<PhysicalRegionRect> {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };

    rects
        .iter()
        .filter(|r| {
            r.x.is_finite()
                && r.y.is_finite()
                && r.width.is_finite()
                && r.height.is_finite()
                && r.width > 0.0
                && r.height > 0.0
        })
        .map(|r| {
            let x = (r.x * scale).round().max(0.0) as i32;
            let y = (r.y * scale).round().max(0.0) as i32;
            let width = (r.width * scale).round().max(1.0) as i32;
            let height = (r.height * scale).round().max(1.0) as i32;
            let raw_radius = r.radius.filter(|v| v.is_finite()).unwrap_or(14.0);
            let max_radius = (width.min(height) / 2).max(0);
            let radius = ((raw_radius * scale).round().max(0.0) as i32).min(max_radius);
            PhysicalRegionRect {
                x,
                y,
                width,
                height,
                radius,
            }
        })
        .collect()
}

/// Single icon entry read from Windows Explorer `IFolderView2`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDesktopIconCoord {
    pub index: i32,
    pub name: String,
    pub parsing_path: String,
    pub x: i32,
    pub y: i32,
}

/// Snapshot of desktop metrics and icon positions from Explorer `IFolderView2`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopViewSnapshot {
    pub screen_width: i32,
    pub screen_height: i32,
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub dpi: u32,
    pub spacing_x: i32,
    pub spacing_y: i32,
    pub folder_flags: u32,
    pub wallpaper_path: String,
    pub icons: Vec<LiveDesktopIconCoord>,
}

/// Desired target coordinate for a single desktop icon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionIconTarget {
    pub parsing_path: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
}

/// Outcome of positioning desktop icons via `IFolderView2::SelectAndPositionItems`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionIconsResult {
    pub positioned: usize,
    pub unplaced: Vec<String>,
}

// ============================================================================
// Phase 2: Categorizer, Folder Organizer, Subfolder Manager & Folder Watcher
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AppSource {
    Registry,
    #[serde(rename = "startmenu")]
    StartMenu,
    Uwp,
    Steam,
    Epic,
    Riot,
    Desktop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FolderMode {
    SmartCategory,
    ByExtension,
    ByDate,
    BySize,
    CustomRules,
}

impl FolderMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::SmartCategory => "smart-category",
            Self::ByExtension => "by-extension",
            Self::ByDate => "by-date",
            Self::BySize => "by-size",
            Self::CustomRules => "custom-rules",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAnalyzeOptions {
    pub mode: FolderMode,
    #[serde(default)]
    pub include_subfolders: bool,
    #[serde(default)]
    pub group_rare_extensions: bool,
    #[serde(default)]
    pub prefix_numbers: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_rules: Option<Vec<CustomFolderRule>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderBreakdownItem {
    pub label: String,
    pub count: usize,
    pub size_bytes: u64,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStats {
    pub folder_path: String,
    pub total_files: usize,
    pub total_folders: usize,
    pub total_size_bytes: u64,
    pub breakdown: Vec<FolderBreakdownItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedMove {
    pub id: String,
    pub source_path: String,
    pub target_dir: String,
    pub target_path: String,
    pub file_name: String,
    pub bucket: String,
    pub size_bytes: u64,
    #[serde(default)]
    pub is_directory: bool,
    pub reason: String,
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collision_rename: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedEntry {
    pub name: String,
    pub full_path: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BucketSummary {
    pub name: String,
    pub count: usize,
    pub total_size_bytes: u64,
    pub items: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizePlan {
    pub root_path: String,
    pub pattern_id: String,
    pub pattern_name: String,
    pub moves: Vec<PlannedMove>,
    pub skipped: Vec<SkippedEntry>,
    pub buckets: Vec<BucketSummary>,
    pub total_files: usize,
    pub total_size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePathError {
    pub path: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPlanResult {
    pub transaction_id: String,
    pub moved_count: usize,
    pub failed_count: usize,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    pub transaction_id: String,
    pub restored_count: usize,
    pub failed_count: usize,
    pub removed_dirs: usize,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedoResult {
    pub transaction_id: String,
    pub reapplied_count: usize,
    pub failed_count: usize,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum SubfolderCategoryGroup {
    #[serde(rename = "Projeler_ve_Kod")]
    ProjelerVeKod,
    #[serde(rename = "Medya_ve_Tasarim")]
    MedyaVeTasarim,
    Belgeler,
    #[serde(rename = "Oyun_ve_Uygulama")]
    OyunVeUygulama,
    #[serde(rename = "Arsiv_ve_Yedek")]
    ArsivVeYedek,
    #[serde(rename = "Bos_Klasorler")]
    BosKlasorler,
    Diger,
}

impl SubfolderCategoryGroup {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ProjelerVeKod => "Projeler_ve_Kod",
            Self::MedyaVeTasarim => "Medya_ve_Tasarim",
            Self::Belgeler => "Belgeler",
            Self::OyunVeUygulama => "Oyun_ve_Uygulama",
            Self::ArsivVeYedek => "Arsiv_ve_Yedek",
            Self::BosKlasorler => "Bos_Klasorler",
            Self::Diger => "Diger",
        }
    }

    pub fn order(self) -> u32 {
        match self {
            Self::ProjelerVeKod => 1,
            Self::MedyaVeTasarim => 2,
            Self::Belgeler => 3,
            Self::OyunVeUygulama => 4,
            Self::ArsivVeYedek => 5,
            Self::BosKlasorler => 6,
            Self::Diger => 7,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderEntry {
    pub name: String,
    pub full_path: String,
    pub file_count: usize,
    pub subfolder_count: usize,
    pub total_size_bytes: u64,
    pub modified_at: String,
    pub dominant_group: SubfolderCategoryGroup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BulkRenameCaseMode {
    Keep,
    Lower,
    Upper,
    Title,
    Slug,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkRenameOptions {
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
    #[serde(default)]
    pub find_text: String,
    #[serde(default)]
    pub replace_text: String,
    pub case_mode: BulkRenameCaseMode,
    #[serde(default)]
    pub add_numbering: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkRenamePreviewItem {
    pub full_path: String,
    pub old_name: String,
    pub new_name: String,
    pub changed: bool,
    pub conflict: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkRenameResult {
    pub transaction_id: String,
    pub renamed_count: usize,
    pub failed_count: usize,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAutoWatchStatus {
    pub running: bool,
    pub watched_dir: String,
    pub watched_dirs: Vec<String>,
    pub max_folders: usize,
    pub mode: FolderAutoWatchMode,
    pub prefix_numbers: bool,
    pub recent_events: Vec<FolderAutoWatchEvent>,
}

// ============================================================================
// Phase 3: Declarative Junk Cleaner & Disk Analyzer
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JunkCategoryId {
    UserTemp,
    WindowsTemp,
    RecycleBin,
    BrowserCache,
    AppCaches,
    WindowsLogs,
    ThumbnailCache,
    CrashDumps,
    SqliteVacuum,
    ExplorerMru,
    OldInstallers,
    EmptyFolders,
    DevCaches,
    GamerCaches,
}

impl JunkCategoryId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UserTemp => "user-temp",
            Self::WindowsTemp => "windows-temp",
            Self::RecycleBin => "recycle-bin",
            Self::BrowserCache => "browser-cache",
            Self::AppCaches => "app-caches",
            Self::WindowsLogs => "windows-logs",
            Self::ThumbnailCache => "thumbnail-cache",
            Self::CrashDumps => "crash-dumps",
            Self::SqliteVacuum => "sqlite-vacuum",
            Self::ExplorerMru => "explorer-mru",
            Self::OldInstallers => "old-installers",
            Self::EmptyFolders => "empty-folders",
            Self::DevCaches => "dev-caches",
            Self::GamerCaches => "gamer-caches",
        }
    }

    pub fn from_custom_str(s: &str) -> Option<Self> {
        match s {
            "user-temp" => Some(Self::UserTemp),
            "windows-temp" => Some(Self::WindowsTemp),
            "browser-cache" => Some(Self::BrowserCache),
            "app-caches" => Some(Self::AppCaches),
            "windows-logs" => Some(Self::WindowsLogs),
            "thumbnail-cache" => Some(Self::ThumbnailCache),
            "crash-dumps" => Some(Self::CrashDumps),
            "sqlite-vacuum" => Some(Self::SqliteVacuum),
            "explorer-mru" => Some(Self::ExplorerMru),
            "old-installers" => Some(Self::OldInstallers),
            "empty-folders" => Some(Self::EmptyFolders),
            "dev-caches" => Some(Self::DevCaches),
            "gamer-caches" => Some(Self::GamerCaches),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JunkCategoryGroup {
    Standard,
    Advanced,
    Developer,
    Gamer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JunkCleanMode {
    Trash,
    Permanent,
    Shred,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JunkRisk {
    Safe,
    Review,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JunkActionCommandKind {
    Delete,
    Truncate,
    JsonPrune,
    IniPrune,
    WinregDelete,
    SqliteVacuum,
    EmptyRecycleBin,
}

impl JunkActionCommandKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Delete => "delete",
            Self::Truncate => "truncate",
            Self::JsonPrune => "json-prune",
            Self::IniPrune => "ini-prune",
            Self::WinregDelete => "winreg-delete",
            Self::SqliteVacuum => "sqlite-vacuum",
            Self::EmptyRecycleBin => "empty-recycle-bin",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkSubBreakdown {
    pub label: String,
    pub size_bytes: u64,
    pub file_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkFileEntry {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_directory: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<JunkActionCommandKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkCategoryScan {
    pub id: JunkCategoryId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<JunkCategoryGroup>,
    pub title: String,
    pub description: String,
    pub risk: JunkRisk,
    pub default_selected: bool,
    pub file_count: usize,
    pub total_size_bytes: u64,
    pub sample_files: Vec<JunkFileEntry>,
    pub all_paths: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub breakdown: Option<Vec<JunkSubBreakdown>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running_apps: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine_commands: Option<Vec<JunkActionCommandKind>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkScanResult {
    pub categories: Vec<JunkCategoryScan>,
    pub total_reclaimable_bytes: u64,
    pub total_files: usize,
    pub scanned_at: String,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_rules_loaded: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkCleanResult {
    pub cleaned_files: usize,
    pub skipped_files: usize,
    pub failed_files: usize,
    pub freed_bytes: u64,
    pub mode: JunkCleanMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
    pub duration_ms: u64,
    pub errors: Vec<MovePathError>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shredded_files: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vacuumed_dbs: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated_files: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registry_cleaned: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub structured_pruned: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deferred_to_reboot: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkCleanProgress {
    pub active_category_id: JunkCategoryId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_command: Option<JunkActionCommandKind>,
    pub processed_files: usize,
    pub total_files: usize,
    pub percent: u8,
    pub cleaned_files: usize,
    pub skipped_files: usize,
    pub freed_bytes: u64,
    pub current_file: String,
    pub elapsed_ms: u64,
    pub rate_files_per_sec: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateFileItem {
    pub path: String,
    pub name: String,
    pub directory: String,
    pub size_bytes: u64,
    pub modified_at: String,
    pub created_at: String,
    pub is_original: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub hash: String,
    pub size_bytes: u64,
    pub wasted_bytes: u64,
    pub files: Vec<DuplicateFileItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileItem {
    pub path: String,
    pub name: String,
    pub directory: String,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskAnalysisResult {
    pub roots: Vec<String>,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub large_files: Vec<LargeFileItem>,
    pub total_scanned_files: usize,
    pub stage1_candidates: usize,
    pub stage2_candidates: usize,
    pub total_wasted_bytes: u64,
    pub total_large_bytes: u64,
    pub scanned_at: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskCleanResult {
    pub cleaned_count: usize,
    pub failed_count: usize,
    pub freed_bytes: u64,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleNodeModulesEntry {
    pub path: String,
    pub project_name: String,
    pub project_path: String,
    pub size_bytes: u64,
    pub file_count: usize,
    pub days_untouched: u64,
    pub last_modified_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleNodeModulesScanResult {
    pub root_path: String,
    pub min_days: u64,
    pub entries: Vec<StaleNodeModulesEntry>,
    pub total_size_bytes: u64,
    pub scanned_at: String,
    pub duration_ms: u64,
}

// ============================================================================
// Phase 4: Apps, WinGet, Leftovers, Startup, Usage, Health & Uptime
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SystemCriticalLevel {
    None,
    Warning,
    Critical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SystemCriticalReasonKey {
    DriverHardware,
    WindowsCore,
    SecurityAv,
    RuntimeDev,
    OemVendor,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppLaunchType {
    Exe,
    Lnk,
    Uri,
    Uwp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub category: AppCategoryId,
    pub category_auto: AppCategoryId,
    pub category_overridden: bool,
    pub sources: Vec<AppSource>,
    pub launch_target: String,
    pub launch_type: AppLaunchType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install_location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_data_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install_date: Option<String>,
    pub is_game: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_favorite: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform_badge: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uninstall_string: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quiet_uninstall_string: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<String>,
    pub system_critical_level: SystemCriticalLevel,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_critical_reason_key: Option<SystemCriticalReasonKey>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppScanStats {
    pub total: usize,
    pub games: usize,
    pub by_category: BTreeMap<AppCategoryId, usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppScanResult {
    pub apps: Vec<InstalledApp>,
    pub scanned_at: String,
    pub duration_ms: u64,
    pub stats: AppScanStats,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLaunchResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused_existing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppUninstallMethod {
    Registry,
    Steam,
    Uwp,
    Settings,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUninstallResult {
    pub ok: bool,
    pub method: AppUninstallMethod,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waited: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LeftoverRootKind {
    Appdata,
    Localappdata,
    Programdata,
    InstallLocation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LeftoverConfidence {
    High,
    Medium,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftoverCandidate {
    pub path: String,
    pub name: String,
    pub root_kind: LeftoverRootKind,
    pub size_bytes: u64,
    pub file_count: usize,
    pub confidence: LeftoverConfidence,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftoverScanResult {
    pub app_name: String,
    pub candidates: Vec<LeftoverCandidate>,
    pub total_size_bytes: u64,
    pub scanned_at: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftoverCleanResult {
    pub cleaned_count: usize,
    pub failed_count: usize,
    pub freed_bytes: u64,
    pub errors: Vec<MovePathError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetAvailability {
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetUpgradeItem {
    pub id: String,
    pub name: String,
    pub current_version: String,
    pub available_version: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetCheckResult {
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub winget_version: Option<String>,
    pub upgrades: Vec<WingetUpgradeItem>,
    pub checked_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WingetUpgradeProgressStatus {
    Running,
    Success,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetUpgradeProgress {
    pub active_id: String,
    pub active_name: String,
    pub completed: usize,
    pub total: usize,
    pub status: WingetUpgradeProgressStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetUpgradeResult {
    pub ok: bool,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetBatchUpgradeResult {
    pub total: usize,
    pub succeeded: usize,
    pub failed: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
    pub results: Vec<WingetUpgradeResult>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StartupScope {
    HkcuRun,
    HklmRun,
    HklmRun32,
    UserFolder,
    CommonFolder,
}

impl StartupScope {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::HkcuRun => "hkcu-run",
            Self::HklmRun => "hklm-run",
            Self::HklmRun32 => "hklm-run32",
            Self::UserFolder => "user-folder",
            Self::CommonFolder => "common-folder",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StartupImpact {
    Low,
    Medium,
    High,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupAppEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    pub target_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<String>,
    pub scope: StartupScope,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_detail: Option<String>,
    pub enabled: bool,
    pub can_toggle: bool,
    pub can_delete: bool,
    pub publisher: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_path: Option<String>,
    pub impact: StartupImpact,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impact_estimated: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddStartupAppInput {
    pub name: String,
    pub target_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupOpResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UsageRange {
    Today,
    #[serde(rename = "7d")]
    SevenDays,
    All,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUsageSummary {
    pub key: String,
    pub display_name: String,
    pub process_name: String,
    pub executable_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_path: Option<String>,
    pub category: AppCategoryId,
    pub is_running_now: bool,
    pub is_foreground_now: bool,
    pub active_seconds: u64,
    pub running_seconds: u64,
    pub avg_ram_bytes: u64,
    pub peak_ram_bytes: u64,
    pub live_ram_bytes: u64,
    pub avg_cpu_pct: f64,
    pub live_cpu_pct: f64,
    pub avg_gpu_pct: f64,
    pub live_gpu_pct: f64,
    pub storage_bytes: u64,
    pub sample_count: u64,
    pub last_seen_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageTimelinePoint {
    pub key: String,
    pub label: String,
    pub active_seconds: u64,
    pub running_seconds: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_current: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSnapshot {
    pub range: UsageRange,
    pub items: Vec<AppUsageSummary>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeline: Option<Vec<UsageTimelinePoint>>,
    pub total_active_seconds: u64,
    pub total_running_seconds: u64,
    pub live_total_ram_bytes: u64,
    pub live_total_cpu_pct: f64,
    pub live_total_gpu_pct: f64,
    pub last_sampled_at: Option<String>,
    pub tracking_active: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnusedHeavyAppEntry {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub size_bytes: u64,
    pub days_since_used: Option<u64>,
    pub category: AppCategoryId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HighImpactStartupSummary {
    pub id: String,
    pub name: String,
    pub scope: StartupScope,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PcHealthStatus {
    Good,
    Attention,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PcHealthSummary {
    pub status: PcHealthStatus,
    pub unused_heavy_apps: Vec<UnusedHeavyAppEntry>,
    pub unused_heavy_total_bytes: u64,
    pub high_impact_startup_apps: Vec<HighImpactStartupSummary>,
    pub pending_junk_bytes: u64,
    pub pending_junk_files: usize,
    pub last_junk_cleaned_at: Option<String>,
    pub computed_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UptimeAlertStatus {
    pub enabled: bool,
    pub threshold_hours: u32,
    pub max_notifications: u32,
    pub interval_minutes: u32,
    pub uptime_seconds: u64,
    pub sent_count: u32,
    pub last_sent_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UptimeNotificationPayload {
    pub title: String,
    pub body: String,
    pub uptime_seconds: u64,
    pub notification_index: u32,
    pub max_notifications: u32,
    pub timestamp: String,
}

// ============================================================================
// Phase 5: Desktop Groups, Zones, Wallpaper, Weather, AutoWatch & AntiScramble
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopPatternId {
    SmartCategories,
    DeveloperStudio,
    GamerCockpit,
    MinimalistZen,
    ByFileType,
    Chronological,
}

impl DesktopPatternId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::SmartCategories => "smart-categories",
            Self::DeveloperStudio => "developer-studio",
            Self::GamerCockpit => "gamer-cockpit",
            Self::MinimalistZen => "minimalist-zen",
            Self::ByFileType => "by-file-type",
            Self::Chronological => "chronological",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::SmartCategories => "Akıllı Kategoriler",
            Self::DeveloperStudio => "Geliştirici Stüdyosu",
            Self::GamerCockpit => "Oyuncu Kokpiti",
            Self::MinimalistZen => "Minimalist Zen",
            Self::ByFileType => "Dosya Türüne Göre",
            Self::Chronological => "Tarih Bazlı Arşiv",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopItem {
    pub name: String,
    pub full_path: String,
    pub is_directory: bool,
    pub is_shortcut: bool,
    pub is_public_desktop: bool,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shortcut_target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detected_app_category: Option<AppCategoryId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAnalyzeResult {
    pub desktop_path: String,
    pub public_desktop_path: String,
    pub items: Vec<DesktopItem>,
    pub total_size_bytes: u64,
    pub user_item_count: usize,
    pub public_item_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizePlanOptions {
    #[serde(default)]
    pub keep_shortcuts_loose: bool,
    #[serde(default)]
    pub include_existing_folders: bool,
    #[serde(default)]
    pub prefix_numbers: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkAreaRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconSpacing {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDesktopIcon {
    pub index: i32,
    pub name: String,
    pub parsing_path: String,
    pub x: i32,
    pub y: i32,
    pub is_system_icon: bool,
    pub is_directory: bool,
    pub is_shortcut: bool,
    pub semantic_group: SemanticDesktopGroup,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDesktopState {
    pub screen_width: i32,
    pub screen_height: i32,
    pub work_area: WorkAreaRect,
    pub dpi: u32,
    pub spacing: IconSpacing,
    pub folder_flags: u32,
    pub auto_arrange: bool,
    pub snap_to_grid: bool,
    pub current_wallpaper_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wallpaper_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tile_wallpaper: Option<String>,
    pub wallpaper_preview_data_url: Option<String>,
    pub icons: Vec<LiveDesktopIcon>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneIconPlacement {
    pub name: String,
    pub parsing_path: String,
    pub zone_id: String,
    pub x: i32,
    pub y: i32,
    pub overflow: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComputedDesktopZone {
    #[serde(flatten)]
    pub zone: DesktopZoneDef,
    pub px_rect: WorkAreaRect,
    pub capacity: usize,
    pub icons: Vec<ZoneIconPlacement>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneLayoutPlan {
    pub zones: Vec<ComputedDesktopZone>,
    pub placements: Vec<ZoneIconPlacement>,
    pub overflow_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyZoneLayoutResult {
    pub snapshot_id: String,
    pub positioned_count: usize,
    pub total_icons: usize,
    pub wallpaper_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopZoneRestoreResult {
    pub restored_icons: usize,
    pub total_snapshot_icons: usize,
    pub unplaced_icons: Vec<String>,
    pub restored_wallpaper: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wallpaper_warning: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopGroupTemplateId {
    CommandQuad,
    DevWorkbench,
    MinimalRails,
    GamerArena,
    BlankStarter,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupUpdatePatch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collapsed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub match_groups: Option<Vec<SemanticDesktopGroup>>,
    #[serde(flatten)]
    pub appearance: DesktopGroupAppearanceFields,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDesktopGroupParams {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub kind: Option<DesktopGroupKind>,
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default)]
    pub is_screen_point: Option<bool>,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub bg_opacity: Option<f64>,
    #[serde(default)]
    pub match_groups: Option<Vec<SemanticDesktopGroup>>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub security_question: Option<String>,
    #[serde(default)]
    pub security_answer: Option<String>,
    #[serde(flatten)]
    pub appearance: DesktopGroupAppearanceFields,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupsState {
    pub enabled: bool,
    pub context_menu_enabled: bool,
    pub groups: Vec<DesktopGroupWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work_area: Option<WorkAreaRect>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum WallpaperObjectFit {
    #[default]
    Cover,
    Contain,
    Fill,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWallpaperInfo {
    pub data_url: Option<String>,
    pub source_path: Option<String>,
    pub is_solid_color: bool,
    pub solid_color_hex: Option<String>,
    pub object_fit: WallpaperObjectFit,
}

impl Default for ActiveWallpaperInfo {
    fn default() -> Self {
        Self {
            data_url: None,
            source_path: None,
            is_solid_color: false,
            solid_color_hex: None,
            object_fit: WallpaperObjectFit::Cover,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherForecastDay {
    pub date: String,
    pub weather_code: i32,
    pub temp_max_c: i32,
    pub temp_min_c: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherData {
    pub city: String,
    pub country: String,
    pub latitude: f64,
    pub longitude: f64,
    pub temperature_c: i32,
    pub feels_like_c: i32,
    pub humidity: i32,
    pub wind_kmh: i32,
    pub weather_code: i32,
    pub is_day: bool,
    pub daily: Vec<WeatherForecastDay>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherCityMatch {
    pub name: String,
    pub country: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub admin1: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWeatherConfigPatch {
    #[serde(default)]
    pub mode: Option<DesktopWeatherMode>,
    #[serde(default)]
    pub auto_location_consent: Option<bool>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub country: Option<String>,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    #[serde(default)]
    pub unit: Option<DesktopWeatherUnit>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoWatchStatus {
    pub running: bool,
    pub has_active_profile: bool,
    pub watched_dir: String,
    pub recent_events: Vec<AutoWatchEvent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayResolution {
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntiScrambleStatus {
    pub enabled: bool,
    pub locked_resolution: Option<DisplayResolution>,
    pub last_restored_at: Option<String>,
    pub restore_count: usize,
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
