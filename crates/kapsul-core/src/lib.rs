pub mod apps;
pub mod backup;
pub mod categories;
pub mod cleaner;
pub mod crypto;
pub mod diagnostics;
pub mod disk_analyzer;
pub mod folder_organizer;
pub mod group_layout;
pub mod groups;
pub mod health;
pub mod leftover_scanner;
pub mod move_executor;
pub mod safety;
pub mod storage;
pub mod types;
pub mod undo_redo;
pub mod updater;
pub mod uptime;
pub mod usage;
pub mod winget;

pub use group_layout::{
    DESKTOP_GROUP_COLORS, GroupBox, GroupTemplateSlotSpec, LAYOUT_EDGE_MARGIN, LAYOUT_GRID_SIZE,
    LAYOUT_HEADER_HEIGHT, LAYOUT_MIN_GAP, LAYOUT_MIN_HEIGHT, LAYOUT_MIN_WIDTH, LayoutWorkArea,
    ResolvedGroupAppearance, apply_appearance_patch, boxes_overlap, build_desktop_plan,
    classify_desktop_icon, compute_zone_layout_plan, default_zones_for_pattern,
    extract_appearance_for_profile, find_free_slot_in_zone, find_nearest_free_position,
    get_effective_group_height, get_group_template_slots, is_icon_inside_zone,
    is_point_outside_all_groups, pick_non_overlapping_group_coords, pick_zone_for_icon,
    resolve_desktop_group_reflow, resolve_group_appearance, resolve_group_drag_position,
    resolve_group_resize, snap_coordinate_to_grid, snap_size_to_grid,
};
pub use groups::{
    DesktopGroupManager, GroupAddItemsOutcome, GroupAddSystemIconsOutcome, GroupCreateOutcome,
    GroupDeleteOutcome, GroupEmergencyResetOutcome, GroupPasswordOutcome, GroupRemoveItemOutcome,
    GroupRestoreAllOutcome, GroupStyleApplyOutcome, MAX_DESKTOP_GROUPS, MAX_TODO_GROUPS,
    MAX_WEATHER_GROUPS, SYSTEM_DESKTOP_ICONS, SystemIconMeta, build_desktop_item_profile_key,
    build_group_profile_slots_from_groups, get_system_icon_label, is_direct_child_of_dir,
    is_ignored_desktop_entry_name, is_widget_group, pick_desktop_group_for_item,
    resolve_visible_system_icon_ids, system_icon_id_slug, system_icon_meta,
};
pub use updater::{
    DOWNLOAD_STALL_TIMEOUT_SECS, ExeVerificationResult, GITHUB_OWNER, GITHUB_REPO,
    GitHubReleaseAsset, LATEST_RELEASE_API, LATEST_RELEASE_WEB_URL, MAX_CHECKSUM_BYTES,
    MAX_UPDATE_DOWNLOAD_BYTES, MICROSOFT_STORE_CATALOG_API, MICROSOFT_STORE_DEEP_LINK,
    MICROSOFT_STORE_PFN_PREFIX, MICROSOFT_STORE_PRODUCT_ID, MICROSOFT_STORE_UPDATES_URI,
    MICROSOFT_STORE_WEB_URL, MIN_REAL_EXE_BYTES, ParsedSemver, RELEASES_PAGE_URL,
    StoreCatalogResult, cleanup_update_cache, compare_semver, compute_appx_four_part_version,
    compute_file_sha256, is_prerelease_version, is_trusted_download_url, normalize_store_version,
    normalize_version, parse_content_range_start, parse_semver, parse_sha256_sums,
    parse_store_catalog_version, sanitize_asset_filename, select_release_asset,
    verify_windows_executable,
};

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
    JsonPruneInspect, JunkScanOptions, MIN_VACUUM_RECLAIM_BYTES, ONE_HOUR_MS, RecycleBinInfo,
    RecycleBinSample, RunningProcessSpec, SqliteFreeSpaceInfo, WinregKeyInfo,
    build_cleaner_definitions, build_cleaner_definitions_with_options, discover_action_commands,
    execute_ini_prune, execute_json_prune, execute_shred_file, execute_sqlite_vacuum,
    execute_truncate_file, glob_to_regex, inspect_ini_prune, inspect_json_prune,
    inspect_sqlite_free_space, load_custom_cleaner_rules, prune_ini_content,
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
    clean_analyzed_files, clean_stale_node_modules, compute_full_file_hash,
    compute_head_tail_hash, scan_stale_node_modules, trash_analyzed_files,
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
    CompiledWhitelist, is_allowed_windows_walk_root, is_metadata_symlink_or_reparse_point,
    is_protected_path, is_protected_registry_path, is_reserved_windows_name,
    is_safe_regex_pattern, is_safe_steam_redist_path, is_symlink_or_reparse_point,
    matches_whitelist, normalize_for_protection_check,
};
pub use storage::{
    SaveGroupProfileInput, SaveZoneProfileInput, StorageError, StorageManager, now_iso,
};
pub use types::{
    ActiveWallpaperInfo, ActiveZoneProfile, AddStartupAppInput, AntiScrambleStatus, AppCategoryId,
    AppLanguage, AppLaunchResult, AppLaunchType, AppScanResult, AppScanStats, AppSettings,
    AppSettingsPatch, AppSource, AppTheme, AppUninstallMethod, AppUninstallResult, AppUsageSummary,
    ApplyPlanResult, ApplyZoneLayoutResult, AutoLaunchMode, AutoLaunchState, AutoLaunchStatus,
    AutoWatchEvent, AutoWatchStatus, BackupExportResult, BackupImportResult, BackupImportSummary,
    BucketSummary, BulkRenameCaseMode, BulkRenameOptions, BulkRenamePreviewItem, BulkRenameResult,
    ComputedDesktopZone, CreateDesktopGroupParams, CustomFolderRule, DefaultCleanMode,
    DesktopAnalyzeResult, DesktopGroupAppearanceFields, DesktopGroupBorderStyle,
    DesktopGroupHeaderIcon, DesktopGroupHeaderStyle, DesktopGroupIconSize, DesktopGroupItem,
    DesktopGroupItemStorageMode, DesktopGroupKind, DesktopGroupProfileSlot, DesktopGroupRect,
    DesktopGroupShadowStyle, DesktopGroupSortOrder, DesktopGroupSurfaceTheme,
    DesktopGroupTemplateId, DesktopGroupTitleAlign, DesktopGroupUpdatePatch, DesktopGroupViewMode,
    DesktopGroupWindow, DesktopGroupsState, DesktopItem, DesktopPatternId, DesktopTodoItem,
    DesktopViewSnapshot, DesktopWeatherConfig, DesktopWeatherConfigPatch, DesktopWeatherMode,
    DesktopWeatherUnit, DesktopZoneDef, DesktopZoneRestoreResult, DesktopZoneSnapshot,
    DesktopZoneSnapshotIcon, DiagnosticsExportResult, DiskAnalysisResult, DiskCleanResult,
    DisplayResolution, DuplicateFileItem, DuplicateGroup, FolderAnalyzeOptions,
    FolderAutoWatchEvent, FolderAutoWatchMode, FolderAutoWatchStatus, FolderBreakdownItem,
    FolderMode, FolderStats, HighImpactStartupSummary, HistoryMove, HistoryTransaction,
    HistoryTransactionKind, IconSpacing, InstalledApp, JunkActionCommandKind, JunkCategoryGroup,
    JunkCategoryId, JunkCategoryScan, JunkCleanMode, JunkCleanProgress, JunkCleanResult,
    JunkFileEntry, JunkRisk, JunkScanResult, JunkSubBreakdown, KapsulBackupPayload, LargeFileItem,
    LeftoverCandidate, LeftoverCleanResult, LeftoverConfidence, LeftoverRootKind,
    LeftoverScanResult, LiveDesktopIcon, LiveDesktopIconCoord, LiveDesktopState, MovePathError,
    NamedDesktopGroupProfile, NamedZoneProfile, OrganizePlan, OrganizePlanOptions, PcHealthStatus,
    PcHealthSummary, PersistedUserData, PhysicalRegionRect, PlannedMove, PortableAppSettings,
    PositionIconTarget, PositionIconsResult, QuickPaths, RedoResult, RuntimeAboutInfo,
    SemanticDesktopGroup, SkippedEntry, StaleNodeModulesEntry, StaleNodeModulesScanResult,
    StartupAppEntry, StartupImpact, StartupOpResult, StartupScope, StoreUpdateAvailability,
    SubfolderCategoryGroup, SubfolderEntry, SystemCriticalLevel, SystemCriticalReasonKey,
    SystemDesktopIconId, SystemDriveInfo, SystemDriveType, SystemTelemetry, UndoRedoActionResult,
    UndoRedoDirection, UndoRedoStatus, UndoResult, UnusedHeavyAppEntry, UpdateInstallMode,
    UpdateReleaseInfo, UpdateState, UpdateStatus, UptimeAlertStatus, UptimeNotificationPayload,
    UsageRange, UsageSnapshot, UsageTimelinePoint, WallpaperObjectFit, WeatherCityMatch,
    WeatherData, WeatherForecastDay, WingetAvailability, WingetBatchUpgradeResult,
    WingetCheckResult, WingetUpgradeItem, WingetUpgradeProgress, WingetUpgradeProgressStatus,
    WingetUpgradeResult, WorkAreaRect, ZoneIconPlacement, ZoneLayoutPlan, ZonePatternId,
    ZoneVisualStyle, ZoneWallpaperTheme, default_custom_folder_rules,
    scale_group_rects_to_physical,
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
