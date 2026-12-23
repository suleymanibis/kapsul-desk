pub mod apps;
pub mod backup;
pub mod categories;
pub mod cleaner;
pub mod crypto;
pub mod diagnostics;
pub mod disk_analyzer;
pub mod folder_organizer;
pub mod health;
pub mod leftover_scanner;
pub mod move_executor;
pub mod safety;
pub mod storage;
pub mod types;
pub mod undo_redo;
pub mod uptime;
pub mod usage;
pub mod winget;

pub use apps::{
    RawAppEntry, classify_system_criticality, clean_icon_path, estimate_startup_impact,
    extract_command_arguments, extract_executable_from_command, extract_process_candidates,
    format_startup_run_command, get_startup_source_detail, is_noise_app_entry,
    is_startup_approved_bytes_enabled, is_system_component_app, make_stable_app_id,
    make_startup_id, match_app_to_usage, merge_raw_apps, normalize_app_name_key,
    parse_registry_install_date, parse_store_startup_task_state, parse_uninstall_command,
    sha1_hex_14, tokenize_win_args,
};
pub use backup::{build_portable_backup, parse_and_validate_backup};
pub use categories::{
    CategorizeInput, CategorizeResult, FileDomainCategory, categorize_app,
    categorize_file_extension,
};
pub use cleaner::{
    ActionExecOutcome, CLEANER_ENGINE_VERSION, CleanerActionSpec, CleanerCategoryPreview,
    CleanerCommandItem, CleanerEnvPaths, CleanerExecutionOptions, CleanerHost,
    CleanerRuleDefinition, CleanerSearchMode, CleanerWorker, IniPruneContent, IniPruneInspect,
    JsonPruneInspect, MIN_VACUUM_RECLAIM_BYTES, RecycleBinInfo, RecycleBinSample,
    RunningProcessSpec, SqliteFreeSpaceInfo, WinregKeyInfo, build_cleaner_definitions,
    discover_action_commands, execute_ini_prune, execute_json_prune, execute_shred_file,
    execute_sqlite_vacuum, execute_truncate_file, glob_to_regex, inspect_ini_prune,
    inspect_json_prune, inspect_sqlite_free_space, load_custom_cleaner_rules, prune_ini_content,
};
pub use crypto::{
    CryptoError, PasswordHashPair, RECOVERY_ALPHABET, generate_recovery_key, hash_group_password,
    normalize_recovery_secret, normalize_security_answer, turkish_lowercase, verify_group_password,
};
pub use diagnostics::{
    DiagnosticDisplayInfo, DiagnosticsBuildParams, DiagnosticsReport, build_diagnostics_report,
    redact_sensitive_text,
};
pub use disk_analyzer::{
    DiskAnalyzeOptions, StaleNodeModulesOptions, analyze_duplicates_and_large_files,
    clean_stale_node_modules, compute_full_file_hash, compute_head_tail_hash,
    scan_stale_node_modules, trash_analyzed_files,
};
pub use folder_organizer::{
    MAX_WATCHED_FOLDERS, analyze_folder_stats, build_folder_plan, build_subfolder_auto_group_plan,
    create_subfolder, is_incomplete_download_file, list_subfolders, matches_custom_folder_rule,
    move_subfolders_to_destination, normalize_watched_folder_paths, preview_bulk_rename,
    rename_subfolders_batch, sanitize_folder_name, sanitize_rule_bucket_name,
    validate_new_folder_name,
};
pub use move_executor::{
    ApplyMovesParams, MoveFsOps, RealMoveFs, apply_planned_moves, apply_planned_moves_with_ops,
    redo_history_transaction, redo_history_transaction_with_ops, resolve_collision_path, safe_move,
    safe_move_with_ops, undo_history_transaction, undo_history_transaction_with_ops,
};
pub use safety::{
    is_protected_path, is_protected_registry_path, is_reserved_windows_name,
    is_safe_regex_pattern, is_safe_steam_redist_path, is_symlink_or_reparse_point,
    matches_whitelist, normalize_for_protection_check,
};
pub use storage::{
    SaveGroupProfileInput, SaveZoneProfileInput, StorageError, StorageManager, now_iso,
};
pub use types::{
    ActiveZoneProfile, AddStartupAppInput, AppCategoryId, AppLanguage, AppLaunchResult,
    AppLaunchType, AppScanResult, AppScanStats, AppSettings, AppSettingsPatch, AppSource,
    AppTheme, AppUninstallMethod, AppUninstallResult, AppUsageSummary, ApplyPlanResult,
    AutoLaunchMode, AutoLaunchState, AutoLaunchStatus, AutoWatchEvent, BackupExportResult,
    BackupImportResult, BackupImportSummary, BucketSummary, BulkRenameCaseMode, BulkRenameOptions,
    BulkRenamePreviewItem, BulkRenameResult, CustomFolderRule, DefaultCleanMode,
    DesktopGroupAppearanceFields, DesktopGroupBorderStyle, DesktopGroupHeaderIcon,
    DesktopGroupHeaderStyle, DesktopGroupIconSize, DesktopGroupItem, DesktopGroupItemStorageMode,
    DesktopGroupKind, DesktopGroupProfileSlot, DesktopGroupRect, DesktopGroupShadowStyle,
    DesktopGroupSortOrder, DesktopGroupSurfaceTheme, DesktopGroupTitleAlign,
    DesktopGroupViewMode, DesktopGroupWindow, DesktopTodoItem, DesktopViewSnapshot,
    DesktopWeatherConfig, DesktopWeatherMode, DesktopWeatherUnit, DesktopZoneDef,
    DesktopZoneSnapshot, DesktopZoneSnapshotIcon, DiagnosticsExportResult, DiskAnalysisResult,
    DiskCleanResult, DuplicateFileItem, DuplicateGroup, FolderAnalyzeOptions,
    FolderAutoWatchEvent, FolderAutoWatchMode, FolderAutoWatchStatus, FolderBreakdownItem,
    FolderMode, FolderStats, HighImpactStartupSummary, HistoryMove, HistoryTransaction,
    HistoryTransactionKind, InstalledApp, JunkActionCommandKind, JunkCategoryGroup,
    JunkCategoryId, JunkCategoryScan, JunkCleanMode, JunkCleanProgress, JunkCleanResult,
    JunkFileEntry, JunkRisk, JunkScanResult, JunkSubBreakdown, KapsulBackupPayload, LargeFileItem,
    LeftoverCandidate, LeftoverCleanResult, LeftoverConfidence, LeftoverRootKind,
    LeftoverScanResult, LiveDesktopIconCoord, MovePathError, NamedDesktopGroupProfile,
    NamedZoneProfile, OrganizePlan, PcHealthStatus, PcHealthSummary, PersistedUserData,
    PhysicalRegionRect, PlannedMove, PortableAppSettings, PositionIconTarget, PositionIconsResult,
    QuickPaths, RedoResult, RuntimeAboutInfo, SemanticDesktopGroup, SkippedEntry,
    StaleNodeModulesEntry, StaleNodeModulesScanResult, StartupAppEntry, StartupImpact,
    StartupOpResult, StartupScope, StoreUpdateAvailability, SubfolderCategoryGroup,
    SubfolderEntry, SystemCriticalLevel, SystemCriticalReasonKey, SystemDesktopIconId,
    SystemDriveInfo, SystemDriveType, SystemTelemetry, UndoRedoActionResult, UndoRedoDirection,
    UndoRedoStatus, UndoResult, UnusedHeavyAppEntry, UpdateInstallMode, UpdateReleaseInfo,
    UpdateState, UpdateStatus, UptimeAlertStatus, UptimeNotificationPayload, UsageRange,
    UsageSnapshot, UsageTimelinePoint, WingetAvailability, WingetBatchUpgradeResult,
    WingetCheckResult, WingetUpgradeItem, WingetUpgradeProgress, WingetUpgradeProgressStatus,
    WingetUpgradeResult, ZonePatternId, ZoneVisualStyle, ZoneWallpaperTheme,
    default_custom_folder_rules, scale_group_rects_to_physical,
};
pub use health::{PcHealthBuildInput, build_pc_health_summary};
pub use leftover_scanner::{
    AppMatchKeys, LeftoverRoots, ScanLeftoversInput, build_app_match_keys, clean_leftover_paths,
    is_blacklisted_leftover_folder, is_safe_install_location_leftover, normalize_leftover_token,
    scan_app_leftovers,
};
pub use undo_redo::{
    BoxFutureResult, MAX_UNDO_STACK_SIZE, UndoRedoCallback, UndoRedoManager, UndoRedoOperation,
};
pub use uptime::{
    UptimeEvalInput, UptimeEvalResult, build_uptime_notification_copy,
    evaluate_uptime_notification, format_uptime_text,
};
pub use usage::{
    DailyBucket, LiveMetricState, PersistedAppRecord, PersistedUsageFile, RawSamplePayload,
    RawSampleProcess, UsageSamplingMode, UsageTrackerStore, build_usage_timeline, format_date_key,
    normalize_app_process_key,
};
pub use winget::{is_safe_winget_id, parse_winget_upgrade_output, sanitize_winget_output};
