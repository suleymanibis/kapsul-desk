use std::collections::HashSet;
use std::path::PathBuf;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::types::{
    JunkActionCommandKind, JunkCategoryGroup, JunkCategoryId, JunkCleanMode, JunkFileEntry,
    JunkRisk, JunkSubBreakdown,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CleanerSearchMode {
    File,
    Glob,
    WalkFiles,
    WalkAll,
    WalkTop,
    EmptyDirs,
    Winreg,
    RecycleBin,
}

#[derive(Debug, Clone)]
pub struct RunningProcessSpec {
    pub exe: String,
    pub display_name: String,
}

#[derive(Debug, Clone)]
pub struct CleanerActionSpec {
    pub search: CleanerSearchMode,
    pub command: JunkActionCommandKind,
    pub paths: Vec<String>,
    pub glob_pattern: Option<String>,
    pub regex: Option<Regex>,
    pub nregex: Option<Regex>,
    pub wholeregex: Option<Regex>,
    pub nwholeregex: Option<Regex>,
    pub min_age_ms: Option<u64>,
    pub max_depth: Option<usize>,
    pub label: Option<String>,
    pub json_keys: Option<Vec<String>>,
    pub ini_section: Option<String>,
    pub ini_key: Option<String>,
    pub reg_path: Option<String>,
    pub reg_value_name: Option<String>,
    pub allow_safe_steam_redist: bool,
}

impl Default for CleanerActionSpec {
    fn default() -> Self {
        Self {
            search: CleanerSearchMode::WalkFiles,
            command: JunkActionCommandKind::Delete,
            paths: Vec::new(),
            glob_pattern: None,
            regex: None,
            nregex: None,
            wholeregex: None,
            nwholeregex: None,
            min_age_ms: None,
            max_depth: None,
            label: None,
            json_keys: None,
            ini_section: None,
            ini_key: None,
            reg_path: None,
            reg_value_name: None,
            allow_safe_steam_redist: false,
        }
    }
}

#[derive(Debug, Clone)]
pub struct CleanerRuleDefinition {
    pub id: JunkCategoryId,
    pub group: JunkCategoryGroup,
    pub title: String,
    pub description: String,
    pub risk: JunkRisk,
    pub default_selected: bool,
    pub running_processes: Vec<RunningProcessSpec>,
    pub actions: Vec<CleanerActionSpec>,
    pub custom_rule_source: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CleanerCommandItem {
    pub id: String,
    pub category_id: JunkCategoryId,
    pub command: JunkActionCommandKind,
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: String,
    pub is_directory: bool,
    pub label: Option<String>,
    pub detail: Option<String>,
    pub allow_safe_steam_redist: bool,
    pub json_keys: Option<Vec<String>>,
    pub ini_section: Option<String>,
    pub ini_key: Option<String>,
    pub reg_path: Option<String>,
    pub reg_value_name: Option<String>,
    pub reg_value_count: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct CleanerCategoryPreview {
    pub definition: CleanerRuleDefinition,
    pub commands: Vec<CleanerCommandItem>,
    pub sample_files: Vec<JunkFileEntry>,
    pub file_count: usize,
    pub total_size_bytes: u64,
    pub access_denied: bool,
    pub running_apps: Vec<String>,
    pub breakdown: Vec<JunkSubBreakdown>,
    pub engine_commands: Vec<JunkActionCommandKind>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkScanOptions {
    #[serde(default)]
    pub whitelist_patterns: Vec<String>,
    #[serde(default)]
    pub include_recent_temp: bool,
}

#[derive(Debug, Clone)]
pub struct CleanerExecutionOptions {
    pub category_ids: Vec<JunkCategoryId>,
    pub mode: JunkCleanMode,
    pub excluded_paths: Vec<String>,
    pub whitelist_patterns: Vec<String>,
    pub defer_locked_to_reboot: bool,
}

#[derive(Debug, Clone, Default)]
pub struct RecycleBinSample {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, Default)]
pub struct RecycleBinInfo {
    pub count: usize,
    pub total_size_bytes: u64,
    pub samples: Vec<RecycleBinSample>,
}

#[derive(Debug, Clone, Default)]
pub struct WinregKeyInfo {
    pub exists: bool,
    pub value_count: usize,
}

#[derive(Debug, Clone)]
pub struct CleanerEnvPaths {
    pub home: PathBuf,
    pub local_app_data: PathBuf,
    pub local_low: PathBuf,
    pub app_data: PathBuf,
    pub user_temp: PathBuf,
    pub extra_user_temp_dirs: Vec<PathBuf>,
    pub win_root: PathBuf,
    pub downloads: PathBuf,
    pub desktop: PathBuf,
    pub cleaners_dir: PathBuf,
    pub program_files: PathBuf,
    pub program_files_x86: PathBuf,
}

/// Platform host abstraction for OS-level cleaner primitives (Win32 implementation lives in `kapsul-win32`).
pub trait CleanerHost: Send + Sync {
    fn detect_running_processes(&self) -> HashSet<String>;
    fn scan_recycle_bin(&self) -> RecycleBinInfo;
    fn empty_recycle_bin(&self) -> Result<(), String>;
    fn trash_paths_batch(&self, paths: &[String]) -> bool;
    fn trash_single_path(&self, path: &str) -> Result<(), String>;
    fn schedule_delete_on_reboot(&self, paths: &[String]) -> usize;
    fn inspect_winreg_key(&self, reg_path: &str, value_name: Option<&str>) -> WinregKeyInfo;
    fn delete_winreg(&self, reg_path: &str, value_name: Option<&str>) -> Result<(), String>;
}
