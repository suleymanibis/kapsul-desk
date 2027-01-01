use super::*;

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

