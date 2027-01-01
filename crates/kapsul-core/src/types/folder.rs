use super::*;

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

