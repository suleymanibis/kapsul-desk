use super::*;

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

