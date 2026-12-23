pub mod backup;
pub mod crypto;
pub mod diagnostics;
pub mod storage;
pub mod types;
pub mod undo_redo;

pub use backup::{build_portable_backup, parse_and_validate_backup};
pub use crypto::{
    CryptoError, PasswordHashPair, RECOVERY_ALPHABET, generate_recovery_key, hash_group_password,
    normalize_recovery_secret, normalize_security_answer, turkish_lowercase, verify_group_password,
};
pub use diagnostics::{
    DiagnosticDisplayInfo, DiagnosticsBuildParams, DiagnosticsReport, build_diagnostics_report,
    redact_sensitive_text,
};
pub use storage::{
    SaveGroupProfileInput, SaveZoneProfileInput, StorageError, StorageManager, now_iso,
};
pub use types::{
    ActiveZoneProfile, AppCategoryId, AppLanguage, AppSettings, AppSettingsPatch, AppTheme,
    AutoLaunchMode, AutoLaunchState, AutoLaunchStatus, AutoWatchEvent, BackupExportResult,
    BackupImportResult, BackupImportSummary, CustomFolderRule, DefaultCleanMode,
    DesktopGroupAppearanceFields, DesktopGroupBorderStyle, DesktopGroupHeaderIcon,
    DesktopGroupHeaderStyle, DesktopGroupIconSize, DesktopGroupItem, DesktopGroupItemStorageMode,
    DesktopGroupKind, DesktopGroupProfileSlot, DesktopGroupRect, DesktopGroupShadowStyle,
    DesktopGroupSortOrder, DesktopGroupSurfaceTheme, DesktopGroupTitleAlign, DesktopGroupViewMode,
    DesktopGroupWindow, DesktopTodoItem, DesktopViewSnapshot, DesktopWeatherConfig,
    DesktopWeatherMode, DesktopWeatherUnit, DesktopZoneDef, DesktopZoneSnapshot,
    DesktopZoneSnapshotIcon, DiagnosticsExportResult, FolderAutoWatchEvent, FolderAutoWatchMode,
    HistoryMove, HistoryTransaction, HistoryTransactionKind, KapsulBackupPayload,
    LiveDesktopIconCoord, NamedDesktopGroupProfile, NamedZoneProfile, PersistedUserData,
    PhysicalRegionRect, PortableAppSettings, PositionIconTarget, PositionIconsResult, QuickPaths,
    RuntimeAboutInfo, SemanticDesktopGroup, StoreUpdateAvailability, SystemDesktopIconId,
    SystemDriveInfo, SystemDriveType, SystemTelemetry, UndoRedoActionResult, UndoRedoDirection,
    UndoRedoStatus, UpdateInstallMode, UpdateReleaseInfo, UpdateState, UpdateStatus,
    ZonePatternId, ZoneVisualStyle, ZoneWallpaperTheme, default_custom_folder_rules,
    scale_group_rects_to_physical,
};
pub use undo_redo::{
    BoxFutureResult, MAX_UNDO_STACK_SIZE, UndoRedoCallback, UndoRedoManager, UndoRedoOperation,
};
