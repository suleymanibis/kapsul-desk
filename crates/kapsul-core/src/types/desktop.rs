use super::*;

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

