import type {
  ActiveWallpaperInfo,
  ActiveZoneProfile,
  AddStartupAppInput,
  AntiScrambleStatus,
  AppCategoryId,
  AppScanResult,
  AppSettings,
  ApplyPlanResult,
  ApplyZoneLayoutResult,
  AutoLaunchStatus,
  AutoWatchEvent,
  AutoWatchStatus,
  BackupExportResult,
  BackupImportResult,
  BulkRenameOptions,
  BulkRenamePreviewItem,
  BulkRenameResult,
  CustomFolderRule,
  DesktopAnalyzeResult,
  DesktopGroupAppearanceFields,
  DesktopGroupKind,
  DesktopGroupProfileSlot,
  DesktopGroupRect,
  DesktopGroupsState,
  DesktopGroupTemplateId,
  DesktopGroupUpdatePatch,
  DesktopGroupWindow,
  DesktopItem,
  DesktopPatternId,
  DesktopWeatherConfig,
  DesktopZoneDef,
  DesktopZoneRestoreResult,
  DesktopZoneSnapshot,
  DiagnosticsExportResult,
  DiskAnalysisResult,
  DiskCleanResult,
  FolderAnalyzeOptions,
  FolderAutoWatchEvent,
  FolderAutoWatchStatus,
  FolderStats,
  HistoryTransaction,
  InstalledApp,
  JunkCategoryId,
  JunkCleanMode,
  JunkCleanProgress,
  JunkCleanResult,
  JunkScanOptions,
  JunkScanResult,
  LeftoverCleanResult,
  LeftoverScanResult,
  LiveDesktopState,
  NamedDesktopGroupProfile,
  NamedZoneProfile,
  OrganizePlan,
  OrganizePlanOptions,
  PcHealthSummary,
  PlannedMove,
  RedoResult,
  RuntimeAboutInfo,
  SemanticDesktopGroup,
  StaleNodeModulesScanResult,
  StartupAppEntry,
  SubfolderEntry,
  SystemDesktopIconId,
  SystemTelemetry,
  UndoRedoActionResult,
  UndoRedoStatus,
  UndoResult,
  UpdateState,
  UptimeAlertStatus,
  UsageRange,
  UsageSnapshot,
  WeatherCityMatch,
  WeatherData,
  WingetBatchUpgradeResult,
  WingetCheckResult,
  WingetUpgradeProgress,
  WingetUpgradeResult,
  ZoneLayoutPlan,
  ZonePatternId,
  ZoneVisualStyle,
} from './types';

export interface KapsulApi {
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChange: (cb: (isMax: boolean) => void) => () => void;
  };
  system: {
    getTelemetry: (forceRefresh?: boolean) => Promise<SystemTelemetry>;
    openExternal: (url: string) => Promise<void>;
  };
  apps: {
    scan: (forceRefresh?: boolean) => Promise<AppScanResult>;
    getIcons: (
      items: Array<{ id: string; iconPath?: string }>,
      forceRefresh?: boolean
    ) => Promise<Record<string, string>>;
    launch: (
      target: Pick<InstalledApp, 'launchTarget' | 'launchType'> & {
        name?: string;
        preferFocusExisting?: boolean;
      }
    ) => Promise<{ ok: boolean; focusedExisting?: boolean; error?: string }>;
    openFolder: (targetPath: string) => Promise<void>;
    setCategory: (appId: string, category: AppCategoryId | null) => Promise<{ ok: boolean }>;
    toggleFavorite: (appId: string) => Promise<{ favorites: string[] }>;
    uninstall: (
      target: Pick<InstalledApp, 'name' | 'launchType' | 'launchTarget' | 'uninstallString' | 'steamAppId'>
    ) => Promise<{ ok: boolean; method: 'registry' | 'steam' | 'uwp' | 'settings'; waited?: boolean; message?: string }>;
    scanLeftovers: (target: {
      name: string;
      publisher?: string;
      installLocation?: string;
    }) => Promise<LeftoverScanResult>;
    cleanLeftovers: (payload: {
      paths: string[];
      allowedInstallLocation?: string;
    }) => Promise<LeftoverCleanResult>;
  };
  winget: {
    availability: () => Promise<{ available: boolean; version?: string }>;
    check: () => Promise<WingetCheckResult>;
    upgrade: (id: string, name?: string) => Promise<WingetUpgradeResult>;
    upgradeAll: (packages: Array<{ id: string; name: string }>) => Promise<WingetBatchUpgradeResult>;
    cancel: () => Promise<{ ok: boolean }>;
    onProgress: (cb: (progress: WingetUpgradeProgress) => void) => () => void;
  };
  desktop: {
    analyze: () => Promise<DesktopAnalyzeResult>;
    plan: (payload: {
      items: DesktopItem[];
      rootPath: string;
      patternId: DesktopPatternId;
      options: OrganizePlanOptions;
    }) => Promise<OrganizePlan>;
    apply: (payload: { label: string; rootPath: string; moves: PlannedMove[] }) => Promise<ApplyPlanResult>;
  };
  zones: {
    readState: () => Promise<LiveDesktopState>;
    plan: (payload: {
      state: Pick<LiveDesktopState, 'workArea' | 'dpi' | 'spacing' | 'icons'>;
      zones: DesktopZoneDef[];
      manualOverrides: Record<string, string>;
    }) => Promise<ZoneLayoutPlan>;
    apply: (payload: {
      label: string;
      profileId?: string | null;
      profileName?: string | null;
      patternId?: ZonePatternId;
      zones: DesktopZoneDef[];
      style: ZoneVisualStyle;
      manualOverrides: Record<string, string>;
    }) => Promise<ApplyZoneLayoutResult>;
    snapshots: () => Promise<DesktopZoneSnapshot[]>;
    getActiveProfile: () => Promise<ActiveZoneProfile | null>;
    listProfiles: () => Promise<NamedZoneProfile[]>;
    saveProfile: (input: {
      id?: string;
      name: string;
      patternId: ZonePatternId;
      zones: DesktopZoneDef[];
      style: ZoneVisualStyle;
      manualOverrides: Record<string, string>;
    }) => Promise<{ profile: NamedZoneProfile; profiles: NamedZoneProfile[] }>;
    deleteProfile: (profileId: string) => Promise<NamedZoneProfile[]>;
    applyProfile: (
      profileId: string
    ) => Promise<{ ok: boolean; profileName?: string; positionedCount?: number; error?: string }>;
    onProfileSwitched: (
      cb: (info: { profileId?: string | null; profileName?: string; positionedCount?: number; imported?: boolean }) => void
    ) => () => void;
    restore: (snapshotId: string) => Promise<DesktopZoneRestoreResult>;
    pickImage: () => Promise<{ path: string; previewDataUrl: string | null } | null>;
  };
  groups: {
    getState: () => Promise<DesktopGroupsState>;
    create: (params?: {
      title?: string;
      kind?: DesktopGroupKind;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      color?: string;
      bgOpacity?: number;
      matchGroups?: SemanticDesktopGroup[];
      password?: string;
      securityQuestion?: string;
      securityAnswer?: string;
    } & DesktopGroupAppearanceFields) => Promise<{
      group: DesktopGroupWindow;
      groups: DesktopGroupWindow[];
      recoveryKey?: string;
    }>;
    update: (groupId: string, patch: DesktopGroupUpdatePatch) => Promise<DesktopGroupWindow[]>;
    applyStyleToAll: (
      sourceGroupId: string
    ) => Promise<{ updatedCount: number; groups: DesktopGroupWindow[] }>;
    addItems: (
      groupId: string,
      filePaths: string[]
    ) => Promise<{ addedCount: number; skippedCount: number; groups: DesktopGroupWindow[] }>;
    addSystemIcons: (
      groupId: string,
      iconIds?: SystemDesktopIconId[]
    ) => Promise<{ addedCount: number; groups: DesktopGroupWindow[] }>;
    refresh: () => Promise<DesktopGroupWindow[]>;
    removeItem: (
      groupId: string,
      itemId: string
    ) => Promise<{ restoredToDesktop: boolean; groups: DesktopGroupWindow[] }>;
    dropOutToDesktop: (
      groupId: string,
      itemId: string
    ) => Promise<{ droppedToDesktop: boolean; restoredToDesktop: boolean; groups: DesktopGroupWindow[] }>;
    moveItem: (payload: {
      fromGroupId: string;
      toGroupId: string;
      itemId: string;
      targetIndex?: number;
    }) => Promise<DesktopGroupWindow[]>;
    delete: (groupId: string) => Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }>;
    restoreAll: (
      clearGroups?: boolean
    ) => Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }>;
    setPassword: (
      groupId: string,
      newPassword: string,
      currentPassword?: string,
      securityQuestion?: string,
      securityAnswer?: string
    ) => Promise<{ ok: boolean; error?: string; recoveryKey?: string; groups: DesktopGroupWindow[] }>;
    recoverPassword: (payload: {
      groupId: string;
      method: 'recovery-key' | 'security-question';
      secret: string;
      newPassword: string;
    }) => Promise<{ ok: boolean; error?: string; newRecoveryKey?: string; groups: DesktopGroupWindow[] }>;
    emergencyResetLegacy: (
      groupId: string,
      confirmTitle: string
    ) => Promise<{ ok: boolean; restoredCount: number; error?: string; groups: DesktopGroupWindow[] }>;
    removePassword: (
      groupId: string,
      currentPassword: string
    ) => Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }>;
    unlock: (
      groupId: string,
      password: string
    ) => Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }>;
    lock: (groupId: string) => Promise<DesktopGroupWindow[]>;
    applyTemplate: (
      templateId: DesktopGroupTemplateId,
      autoPopulateDesktop?: boolean
    ) => Promise<{ groups: DesktopGroupWindow[]; populatedCount: number }>;
    listProfiles: () => Promise<NamedDesktopGroupProfile[]>;
    saveProfile: (input: {
      id?: string;
      name: string;
      groups?: DesktopGroupProfileSlot[];
      captureCurrent?: boolean;
    }) => Promise<{ profile: NamedDesktopGroupProfile; profiles: NamedDesktopGroupProfile[] }>;
    deleteProfile: (profileId: string) => Promise<NamedDesktopGroupProfile[]>;
    applyProfile: (
      profileId: string,
      autoPopulateDesktop?: boolean
    ) => Promise<{ groups: DesktopGroupWindow[]; populatedCount: number; profileName: string }>;
    todoAdd: (groupId: string, input: { text: string; dueDate: string }) => Promise<DesktopGroupWindow[]>;
    todoToggle: (groupId: string, todoId: string) => Promise<DesktopGroupWindow[]>;
    todoDelete: (groupId: string, todoId: string) => Promise<DesktopGroupWindow[]>;
    weatherUpdateConfig: (
      groupId: string,
      patch: Partial<DesktopWeatherConfig>
    ) => Promise<DesktopGroupWindow[]>;
    weatherFetch: (config: DesktopWeatherConfig, forceRefresh?: boolean) => Promise<WeatherData>;
    weatherSearchCities: (query: string) => Promise<WeatherCityMatch[]>;
    getWallpaper: (force?: boolean) => Promise<string | null>;
    getWallpaperInfo: (force?: boolean) => Promise<ActiveWallpaperInfo>;
    onWallpaperChanged: (cb: (dataUrl: string | null) => void) => () => void;
    onWallpaperInfoChanged: (cb: (info: ActiveWallpaperInfo) => void) => () => void;
    openItem: (itemPath: string) => Promise<{ ok: boolean; error?: string }>;
    showItemInFolder: (itemPath: string) => Promise<void>;
    openCustomize: (groupId: string) => Promise<void>;
    takePendingCustomize: () => Promise<string | null>;
    onOpenCustomize: (cb: (groupId: string) => void) => () => void;
    pickFiles: () => Promise<string[]>;
    syncRegions: (rects: DesktopGroupRect[]) => void;
    setInteractiveMode: (full: boolean) => void;
    setFocusable: (focusable: boolean) => void;
    sendToBottom: () => void;
    onNativeFileDrop?: (
      cb: (ev: {
        type: 'enter' | 'over' | 'drop' | 'leave';
        x: number;
        y: number;
        paths: string[];
      }) => void
    ) => () => void;
    onChanged: (cb: (state: DesktopGroupsState) => void) => () => void;
  };
  folder: {
    pick: () => Promise<string | null>;
    stats: (folderPath: string, includeSubfolders: boolean) => Promise<FolderStats>;
    plan: (folderPath: string, options: FolderAnalyzeOptions) => Promise<OrganizePlan>;
    apply: (payload: { label: string; rootPath: string; moves: PlannedMove[] }) => Promise<ApplyPlanResult>;
    getRules: () => Promise<CustomFolderRule[]>;
    saveRules: (rules: CustomFolderRule[]) => Promise<CustomFolderRule[]>;
    openPath: (targetPath: string) => Promise<void>;
  };
  subfolder: {
    list: (parentDir: string) => Promise<SubfolderEntry[]>;
    previewBulkRename: (
      folders: Array<{ fullPath: string; name: string }>,
      options: BulkRenameOptions,
      allSiblingNames?: string[]
    ) => Promise<BulkRenamePreviewItem[]>;
    renameBatch: (payload: {
      parentDir: string;
      items: Array<{ fullPath: string; newName: string }>;
      label?: string;
    }) => Promise<BulkRenameResult>;
    create: (parentDir: string, folderName: string) => Promise<{ path: string }>;
    move: (payload: {
      parentDir: string;
      sourcePaths: string[];
      destinationDir: string;
      label?: string;
    }) => Promise<ApplyPlanResult>;
    autoGroupPlan: (
      parentDir: string,
      subfolders: SubfolderEntry[],
      prefixNumbers: boolean
    ) => Promise<OrganizePlan>;
  };
  history: {
    list: () => Promise<HistoryTransaction[]>;
    undo: (transactionId: string) => Promise<UndoResult>;
    redo: (transactionId: string) => Promise<RedoResult>;
  };
  actions: {
    status: () => Promise<UndoRedoStatus>;
    undo: () => Promise<UndoRedoActionResult>;
    redo: () => Promise<UndoRedoActionResult>;
    onStatusChanged: (cb: (status: UndoRedoStatus) => void) => () => void;
  };
  junk: {
    scan: (options?: JunkScanOptions) => Promise<JunkScanResult>;
    cancel: () => Promise<{ ok: boolean }>;
    clean: (payload: {
      categoryIds: JunkCategoryId[];
      mode: JunkCleanMode;
      excludedPaths?: string[];
      whitelistPatterns?: string[];
      deferLockedToReboot?: boolean;
    }) => Promise<JunkCleanResult>;
    onProgress: (cb: (progress: JunkCleanProgress) => void) => () => void;
  };
  disk: {
    analyze: (options: {
      roots: string[];
      minDuplicateBytes?: number;
      minLargeFileBytes?: number;
    }) => Promise<DiskAnalysisResult>;
    trashFiles: (paths: string[], mode?: 'trash' | 'permanent') => Promise<DiskCleanResult>;
    scanNodeModules: (options: {
      rootPath: string;
      minDays?: number;
    }) => Promise<StaleNodeModulesScanResult>;
    cleanNodeModules: (payload: {
      paths: string[];
      mode: 'trash' | 'permanent';
    }) => Promise<DiskCleanResult>;
  };
  startup: {
    list: () => Promise<StartupAppEntry[]>;
    toggle: (
      entry: Pick<StartupAppEntry, 'name' | 'scope'>,
      enabled: boolean
    ) => Promise<{ ok: boolean; error?: string }>;
    add: (input: AddStartupAppInput) => Promise<{ ok: boolean; error?: string }>;
    remove: (entry: Pick<StartupAppEntry, 'name' | 'scope' | 'command'>) => Promise<{ ok: boolean; error?: string }>;
    pickExe: () => Promise<string | null>;
  };
  usage: {
    snapshot: (range: UsageRange, boostActive?: boolean) => Promise<UsageSnapshot>;
    sampleNow: () => Promise<{ ok: boolean }>;
    reset: () => Promise<{ ok: boolean }>;
  };
  health: {
    getSummary: (forceJunkScan?: boolean) => Promise<PcHealthSummary>;
  };
  palette: {
    getPinnedApps: () => Promise<string[] | null>;
    savePinnedApps: (appIds: string[] | null) => Promise<string[] | null>;
    takePendingOpen: () => Promise<boolean>;
    onOpen: (cb: () => void) => () => void;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>;
    getAutoLaunchStatus: () => Promise<AutoLaunchStatus>;
    openDataDir: () => Promise<void>;
    resetOverrides: () => Promise<{ ok: boolean }>;
    clearHistory: () => Promise<{ ok: boolean }>;
    onChanged: (cb: () => void) => () => void;
  };
  autowatch: {
    status: () => Promise<AutoWatchStatus>;
    onEvent: (cb: (ev: AutoWatchEvent) => void) => () => void;
  };
  folderwatch: {
    status: () => Promise<FolderAutoWatchStatus>;
    onEvent: (cb: (events: FolderAutoWatchEvent[]) => void) => () => void;
  };
  antiscramble: {
    status: () => Promise<AntiScrambleStatus>;
    restoreNow: () => Promise<{ restoredIcons: number }>;
    onRestored: (cb: (info: { restoredIcons: number; timestamp: string }) => void) => () => void;
  };
  uptime: {
    status: () => Promise<UptimeAlertStatus>;
    test: () => Promise<{ title: string; body: string }>;
    onNotify: (
      cb: (payload: {
        title: string;
        body: string;
        uptimeSeconds: number;
        notificationIndex: number;
        maxNotifications: number;
        timestamp: string;
      }) => void
    ) => () => void;
  };
  backup: {
    exportJson: () => Promise<BackupExportResult>;
    importJson: () => Promise<BackupImportResult>;
  };
  about: {
    getInfo: () => Promise<RuntimeAboutInfo>;
    exportDiagnostics: () => Promise<DiagnosticsExportResult>;
  };
  updater: {
    getState: () => Promise<UpdateState>;
    check: () => Promise<UpdateState>;
    download: () => Promise<UpdateState>;
    cancel: () => Promise<UpdateState>;
    install: () => Promise<{ ok: boolean; error?: string }>;
    skip: (version: string | null) => Promise<UpdateState>;
    onStateChange: (cb: (state: UpdateState) => void) => () => void;
  };
}
