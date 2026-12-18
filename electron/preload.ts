import { contextBridge, ipcRenderer, webUtils } from 'electron';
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
} from '../shared/types';

const kapsulApi = {
  window: {
    minimize: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
    maximize: (): Promise<boolean> => ipcRenderer.invoke('window:maximize'),
    close: (): Promise<void> => ipcRenderer.invoke('window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
    onMaximizedChange: (cb: (isMax: boolean) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: boolean) => cb(value);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => ipcRenderer.removeListener('window:maximized-changed', listener);
    },
  },
  system: {
    getTelemetry: (forceRefresh?: boolean): Promise<SystemTelemetry> =>
      ipcRenderer.invoke('system:getTelemetry', forceRefresh),
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('system:openExternal', url),
  },
  apps: {
    scan: (): Promise<AppScanResult> => ipcRenderer.invoke('apps:scan'),
    getIcons: (
      items: Array<{ id: string; iconPath?: string }>,
      forceRefresh?: boolean
    ): Promise<Record<string, string>> => ipcRenderer.invoke('apps:getIcons', items, forceRefresh),
    launch: (
      target: Pick<InstalledApp, 'launchTarget' | 'launchType'> & {
        name?: string;
        preferFocusExisting?: boolean;
      }
    ): Promise<{ ok: boolean; focusedExisting?: boolean; error?: string }> =>
      ipcRenderer.invoke('apps:launch', target),
    openFolder: (targetPath: string): Promise<void> => ipcRenderer.invoke('apps:openFolder', targetPath),
    setCategory: (appId: string, category: AppCategoryId | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('apps:setCategory', appId, category),
    toggleFavorite: (appId: string): Promise<{ favorites: string[] }> =>
      ipcRenderer.invoke('apps:toggleFavorite', appId),
    uninstall: (
      target: Pick<InstalledApp, 'name' | 'launchType' | 'launchTarget' | 'uninstallString' | 'steamAppId'>
    ): Promise<{ ok: boolean; method: 'registry' | 'steam' | 'uwp' | 'settings'; waited?: boolean; message?: string }> =>
      ipcRenderer.invoke('apps:uninstall', target),
    scanLeftovers: (target: {
      name: string;
      publisher?: string;
      installLocation?: string;
    }): Promise<LeftoverScanResult> => ipcRenderer.invoke('apps:scanLeftovers', target),
    cleanLeftovers: (payload: {
      paths: string[];
      allowedInstallLocation?: string;
    }): Promise<LeftoverCleanResult> => ipcRenderer.invoke('apps:cleanLeftovers', payload),
  },
  winget: {
    availability: (): Promise<{ available: boolean; version?: string }> =>
      ipcRenderer.invoke('winget:availability'),
    check: (): Promise<WingetCheckResult> => ipcRenderer.invoke('winget:check'),
    upgrade: (id: string, name?: string): Promise<WingetUpgradeResult> =>
      ipcRenderer.invoke('winget:upgrade', id, name),
    upgradeAll: (packages: Array<{ id: string; name: string }>): Promise<WingetBatchUpgradeResult> =>
      ipcRenderer.invoke('winget:upgradeAll', packages),
    cancel: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('winget:cancel'),
    onProgress: (cb: (progress: WingetUpgradeProgress) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, p: WingetUpgradeProgress) => cb(p);
      ipcRenderer.on('winget:progress', listener);
      return () => ipcRenderer.removeListener('winget:progress', listener);
    },
  },
  desktop: {
    analyze: (): Promise<DesktopAnalyzeResult> => ipcRenderer.invoke('desktop:analyze'),
    plan: (payload: {
      items: DesktopItem[];
      rootPath: string;
      patternId: DesktopPatternId;
      options: OrganizePlanOptions;
    }): Promise<OrganizePlan> => ipcRenderer.invoke('desktop:plan', payload),
    apply: (payload: { label: string; rootPath: string; moves: PlannedMove[] }): Promise<ApplyPlanResult> =>
      ipcRenderer.invoke('desktop:apply', payload),
  },
  zones: {
    readState: (): Promise<LiveDesktopState> => ipcRenderer.invoke('zones:readState'),
    plan: (payload: {
      state: Pick<LiveDesktopState, 'workArea' | 'dpi' | 'spacing' | 'icons'>;
      zones: DesktopZoneDef[];
      manualOverrides: Record<string, string>;
    }): Promise<ZoneLayoutPlan> => ipcRenderer.invoke('zones:plan', payload),
    apply: (payload: {
      label: string;
      profileId?: string | null;
      profileName?: string | null;
      patternId?: ZonePatternId;
      zones: DesktopZoneDef[];
      style: ZoneVisualStyle;
      manualOverrides: Record<string, string>;
    }): Promise<ApplyZoneLayoutResult> => ipcRenderer.invoke('zones:apply', payload),
    snapshots: (): Promise<DesktopZoneSnapshot[]> => ipcRenderer.invoke('zones:snapshots'),
    getActiveProfile: (): Promise<ActiveZoneProfile | null> =>
      ipcRenderer.invoke('zones:getActiveProfile'),
    listProfiles: (): Promise<NamedZoneProfile[]> => ipcRenderer.invoke('zones:listProfiles'),
    saveProfile: (input: {
      id?: string;
      name: string;
      patternId: ZonePatternId;
      zones: DesktopZoneDef[];
      style: ZoneVisualStyle;
      manualOverrides: Record<string, string>;
    }): Promise<{ profile: NamedZoneProfile; profiles: NamedZoneProfile[] }> =>
      ipcRenderer.invoke('zones:saveProfile', input),
    deleteProfile: (profileId: string): Promise<NamedZoneProfile[]> =>
      ipcRenderer.invoke('zones:deleteProfile', profileId),
    applyProfile: (
      profileId: string
    ): Promise<{ ok: boolean; profileName?: string; positionedCount?: number; error?: string }> =>
      ipcRenderer.invoke('zones:applyProfile', profileId),
    onProfileSwitched: (
      cb: (info: { profileId?: string | null; profileName?: string; positionedCount?: number; imported?: boolean }) => void
    ): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        info: { profileId?: string | null; profileName?: string; positionedCount?: number; imported?: boolean }
      ) => cb(info);
      ipcRenderer.on('zones:profile-switched', listener);
      return () => ipcRenderer.removeListener('zones:profile-switched', listener);
    },
    restore: (snapshotId: string): Promise<DesktopZoneRestoreResult> =>
      ipcRenderer.invoke('zones:restore', snapshotId),
    pickImage: (): Promise<{ path: string; previewDataUrl: string | null } | null> =>
      ipcRenderer.invoke('zones:pickImage'),
  },
  groups: {
    getState: (): Promise<DesktopGroupsState> => ipcRenderer.invoke('groups:getState'),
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
    } & DesktopGroupAppearanceFields): Promise<{
      group: DesktopGroupWindow;
      groups: DesktopGroupWindow[];
      recoveryKey?: string;
    }> => ipcRenderer.invoke('groups:create', params),
    update: (
      groupId: string,
      patch: DesktopGroupUpdatePatch
    ): Promise<DesktopGroupWindow[]> => ipcRenderer.invoke('groups:update', groupId, patch),
    applyStyleToAll: (
      sourceGroupId: string
    ): Promise<{ updatedCount: number; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:applyStyleToAll', sourceGroupId),
    addItems: (
      groupId: string,
      filePaths: string[]
    ): Promise<{ addedCount: number; skippedCount: number; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:addItems', groupId, filePaths),
    addSystemIcons: (
      groupId: string,
      iconIds?: SystemDesktopIconId[]
    ): Promise<{ addedCount: number; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:addSystemIcons', groupId, iconIds),
    refresh: (): Promise<DesktopGroupWindow[]> => ipcRenderer.invoke('groups:refresh'),
    removeItem: (
      groupId: string,
      itemId: string
    ): Promise<{ restoredToDesktop: boolean; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:removeItem', groupId, itemId),
    dropOutToDesktop: (
      groupId: string,
      itemId: string
    ): Promise<{ droppedToDesktop: boolean; restoredToDesktop: boolean; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:dropOutToDesktop', groupId, itemId),
    moveItem: (payload: {
      fromGroupId: string;
      toGroupId: string;
      itemId: string;
      targetIndex?: number;
    }): Promise<DesktopGroupWindow[]> => ipcRenderer.invoke('groups:moveItem', payload),
    delete: (groupId: string): Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:delete', groupId),
    restoreAll: (
      clearGroups?: boolean
    ): Promise<{ restoredCount: number; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:restoreAll', clearGroups),
    setPassword: (
      groupId: string,
      newPassword: string,
      currentPassword?: string,
      securityQuestion?: string,
      securityAnswer?: string
    ): Promise<{ ok: boolean; error?: string; recoveryKey?: string; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke(
        'groups:setPassword',
        groupId,
        newPassword,
        currentPassword,
        securityQuestion,
        securityAnswer
      ),
    recoverPassword: (payload: {
      groupId: string;
      method: 'recovery-key' | 'security-question';
      secret: string;
      newPassword: string;
    }): Promise<{ ok: boolean; error?: string; newRecoveryKey?: string; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:recoverPassword', payload),
    emergencyResetLegacy: (
      groupId: string,
      confirmTitle: string
    ): Promise<{ ok: boolean; restoredCount: number; error?: string; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:emergencyResetLegacy', groupId, confirmTitle),
    removePassword: (
      groupId: string,
      currentPassword: string
    ): Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:removePassword', groupId, currentPassword),
    unlock: (
      groupId: string,
      password: string
    ): Promise<{ ok: boolean; error?: string; groups: DesktopGroupWindow[] }> =>
      ipcRenderer.invoke('groups:unlock', groupId, password),
    lock: (groupId: string): Promise<DesktopGroupWindow[]> =>
      ipcRenderer.invoke('groups:lock', groupId),
    applyTemplate: (
      templateId: DesktopGroupTemplateId,
      autoPopulateDesktop?: boolean
    ): Promise<{ groups: DesktopGroupWindow[]; populatedCount: number }> =>
      ipcRenderer.invoke('groups:applyTemplate', templateId, autoPopulateDesktop),
    listProfiles: (): Promise<NamedDesktopGroupProfile[]> =>
      ipcRenderer.invoke('groups:listProfiles'),
    saveProfile: (input: {
      id?: string;
      name: string;
      groups?: DesktopGroupProfileSlot[];
      captureCurrent?: boolean;
    }): Promise<{ profile: NamedDesktopGroupProfile; profiles: NamedDesktopGroupProfile[] }> =>
      ipcRenderer.invoke('groups:saveProfile', input),
    deleteProfile: (profileId: string): Promise<NamedDesktopGroupProfile[]> =>
      ipcRenderer.invoke('groups:deleteProfile', profileId),
    applyProfile: (
      profileId: string,
      autoPopulateDesktop?: boolean
    ): Promise<{ groups: DesktopGroupWindow[]; populatedCount: number; profileName: string }> =>
      ipcRenderer.invoke('groups:applyProfile', profileId, autoPopulateDesktop),
    todoAdd: (
      groupId: string,
      input: { text: string; dueDate: string }
    ): Promise<DesktopGroupWindow[]> => ipcRenderer.invoke('groups:todoAdd', groupId, input),
    todoToggle: (groupId: string, todoId: string): Promise<DesktopGroupWindow[]> =>
      ipcRenderer.invoke('groups:todoToggle', groupId, todoId),
    todoDelete: (groupId: string, todoId: string): Promise<DesktopGroupWindow[]> =>
      ipcRenderer.invoke('groups:todoDelete', groupId, todoId),
    weatherUpdateConfig: (
      groupId: string,
      patch: Partial<DesktopWeatherConfig>
    ): Promise<DesktopGroupWindow[]> =>
      ipcRenderer.invoke('groups:weatherUpdateConfig', groupId, patch),
    weatherFetch: (config: DesktopWeatherConfig, forceRefresh?: boolean): Promise<WeatherData> =>
      ipcRenderer.invoke('groups:weatherFetch', config, forceRefresh),
    weatherSearchCities: (query: string): Promise<WeatherCityMatch[]> =>
      ipcRenderer.invoke('groups:weatherSearchCities', query),
    getWallpaper: (force?: boolean): Promise<string | null> =>
      ipcRenderer.invoke('groups:getWallpaper', force),
    getWallpaperInfo: (force?: boolean): Promise<ActiveWallpaperInfo> =>
      ipcRenderer.invoke('groups:getWallpaperInfo', force),
    onWallpaperChanged: (cb: (dataUrl: string | null) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, dataUrl: string | null) => cb(dataUrl);
      ipcRenderer.on('groups:wallpaper-changed', listener);
      return () => ipcRenderer.removeListener('groups:wallpaper-changed', listener);
    },
    onWallpaperInfoChanged: (cb: (info: ActiveWallpaperInfo) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, info: ActiveWallpaperInfo) => cb(info);
      ipcRenderer.on('groups:wallpaper-info-changed', listener);
      return () => ipcRenderer.removeListener('groups:wallpaper-info-changed', listener);
    },
    openItem: (itemPath: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('groups:openItem', itemPath),
    showItemInFolder: (itemPath: string): Promise<void> =>
      ipcRenderer.invoke('groups:showItemInFolder', itemPath),
    syncRegions: (rects: DesktopGroupRect[]): void => {
      ipcRenderer.send('groups:syncRegions', rects);
    },
    setInteractiveMode: (full: boolean): void => {
      ipcRenderer.send('groups:setInteractiveMode', full);
    },
    setFocusable: (focusable: boolean): void => {
      ipcRenderer.send('groups:setFocusable', focusable);
    },
    sendToBottom: (): void => {
      ipcRenderer.send('groups:sendToBottom');
    },
    getPathForFile: (file: File): string => {
      try {
        return webUtils.getPathForFile(file) || '';
      } catch {
        return '';
      }
    },
    onChanged: (cb: (state: DesktopGroupsState) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, s: DesktopGroupsState) => cb(s);
      ipcRenderer.on('groups:changed', listener);
      return () => ipcRenderer.removeListener('groups:changed', listener);
    },
  },
  folder: {
    pick: (): Promise<string | null> => ipcRenderer.invoke('folder:pick'),
    stats: (folderPath: string, includeSubfolders: boolean): Promise<FolderStats> =>
      ipcRenderer.invoke('folder:stats', folderPath, includeSubfolders),
    plan: (folderPath: string, options: FolderAnalyzeOptions): Promise<OrganizePlan> =>
      ipcRenderer.invoke('folder:plan', folderPath, options),
    apply: (payload: { label: string; rootPath: string; moves: PlannedMove[] }): Promise<ApplyPlanResult> =>
      ipcRenderer.invoke('folder:apply', payload),
    getRules: (): Promise<CustomFolderRule[]> => ipcRenderer.invoke('folder:getRules'),
    saveRules: (rules: CustomFolderRule[]): Promise<CustomFolderRule[]> =>
      ipcRenderer.invoke('folder:saveRules', rules),
    openPath: (targetPath: string): Promise<void> => ipcRenderer.invoke('folder:openPath', targetPath),
  },
  subfolder: {
    list: (parentDir: string): Promise<SubfolderEntry[]> => ipcRenderer.invoke('subfolder:list', parentDir),
    previewBulkRename: (
      folders: Array<{ fullPath: string; name: string }>,
      options: BulkRenameOptions,
      allSiblingNames?: string[]
    ): Promise<BulkRenamePreviewItem[]> =>
      ipcRenderer.invoke('subfolder:previewBulkRename', folders, options, allSiblingNames),
    renameBatch: (payload: {
      parentDir: string;
      items: Array<{ fullPath: string; newName: string }>;
      label?: string;
    }): Promise<BulkRenameResult> => ipcRenderer.invoke('subfolder:renameBatch', payload),
    create: (parentDir: string, folderName: string): Promise<{ path: string }> =>
      ipcRenderer.invoke('subfolder:create', parentDir, folderName),
    move: (payload: {
      parentDir: string;
      sourcePaths: string[];
      destinationDir: string;
      label?: string;
    }): Promise<ApplyPlanResult> => ipcRenderer.invoke('subfolder:move', payload),
    autoGroupPlan: (
      parentDir: string,
      subfolders: SubfolderEntry[],
      prefixNumbers: boolean
    ): Promise<OrganizePlan> => ipcRenderer.invoke('subfolder:autoGroupPlan', parentDir, subfolders, prefixNumbers),
  },
  history: {
    list: (): Promise<HistoryTransaction[]> => ipcRenderer.invoke('history:list'),
    undo: (transactionId: string): Promise<UndoResult> => ipcRenderer.invoke('history:undo', transactionId),
    redo: (transactionId: string): Promise<RedoResult> => ipcRenderer.invoke('history:redo', transactionId),
  },
  actions: {
    status: (): Promise<UndoRedoStatus> => ipcRenderer.invoke('actions:status'),
    undo: (): Promise<UndoRedoActionResult> => ipcRenderer.invoke('actions:undo'),
    redo: (): Promise<UndoRedoActionResult> => ipcRenderer.invoke('actions:redo'),
    onStatusChanged: (cb: (status: UndoRedoStatus) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: UndoRedoStatus) => cb(status);
      ipcRenderer.on('actions:status-changed', listener);
      return () => ipcRenderer.removeListener('actions:status-changed', listener);
    },
  },
  junk: {
    scan: (options?: { whitelistPatterns?: string[] }): Promise<JunkScanResult> =>
      ipcRenderer.invoke('junk:scan', options),
    cancel: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('junk:cancel'),
    clean: (payload: {
      categoryIds: JunkCategoryId[];
      mode: JunkCleanMode;
      excludedPaths?: string[];
      whitelistPatterns?: string[];
      deferLockedToReboot?: boolean;
    }): Promise<JunkCleanResult> => ipcRenderer.invoke('junk:clean', payload),
    onProgress: (cb: (progress: JunkCleanProgress) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, p: JunkCleanProgress) => cb(p);
      ipcRenderer.on('junk:progress', listener);
      return () => ipcRenderer.removeListener('junk:progress', listener);
    },
  },
  disk: {
    analyze: (options: {
      roots: string[];
      minDuplicateBytes?: number;
      minLargeFileBytes?: number;
    }): Promise<DiskAnalysisResult> => ipcRenderer.invoke('disk:analyze', options),
    trashFiles: (paths: string[]): Promise<DiskCleanResult> =>
      ipcRenderer.invoke('disk:trashFiles', paths),
    scanNodeModules: (options: {
      rootPath: string;
      minDays?: number;
    }): Promise<StaleNodeModulesScanResult> => ipcRenderer.invoke('disk:scanNodeModules', options),
    cleanNodeModules: (payload: {
      paths: string[];
      mode: 'trash' | 'permanent';
    }): Promise<DiskCleanResult> => ipcRenderer.invoke('disk:cleanNodeModules', payload),
  },
  startup: {
    list: (): Promise<StartupAppEntry[]> => ipcRenderer.invoke('startup:list'),
    toggle: (
      entry: Pick<StartupAppEntry, 'name' | 'scope'>,
      enabled: boolean
    ): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('startup:toggle', entry, enabled),
    add: (input: AddStartupAppInput): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('startup:add', input),
    remove: (entry: Pick<StartupAppEntry, 'name' | 'scope' | 'command'>): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('startup:remove', entry),
    pickExe: (): Promise<string | null> => ipcRenderer.invoke('startup:pickExe'),
  },
  usage: {
    snapshot: (range: UsageRange): Promise<UsageSnapshot> => ipcRenderer.invoke('usage:snapshot', range),
    sampleNow: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('usage:sampleNow'),
    reset: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('usage:reset'),
  },
  health: {
    getSummary: (forceJunkScan?: boolean): Promise<PcHealthSummary> =>
      ipcRenderer.invoke('health:getSummary', Boolean(forceJunkScan)),
  },
  palette: {
    getPinnedApps: (): Promise<string[] | null> => ipcRenderer.invoke('palette:getPinnedApps'),
    savePinnedApps: (appIds: string[] | null): Promise<string[] | null> =>
      ipcRenderer.invoke('palette:savePinnedApps', appIds),
    onOpen: (cb: () => void): (() => void) => {
      const listener = () => cb();
      ipcRenderer.on('palette:open', listener);
      return () => ipcRenderer.removeListener('palette:open', listener);
    },
  },
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('settings:update', patch),
    getAutoLaunchStatus: (): Promise<AutoLaunchStatus> => ipcRenderer.invoke('settings:getAutoLaunchStatus'),
    openDataDir: (): Promise<void> => ipcRenderer.invoke('settings:openDataDir'),
    resetOverrides: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('settings:resetOverrides'),
    clearHistory: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('settings:clearHistory'),
    onChanged: (cb: () => void): (() => void) => {
      const listener = () => cb();
      ipcRenderer.on('settings:changed', listener);
      return () => ipcRenderer.removeListener('settings:changed', listener);
    },
  },
  autowatch: {
    status: (): Promise<AutoWatchStatus> => ipcRenderer.invoke('autowatch:status'),
    onEvent: (cb: (ev: AutoWatchEvent) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, ev: AutoWatchEvent) => cb(ev);
      ipcRenderer.on('autowatch:event', listener);
      return () => ipcRenderer.removeListener('autowatch:event', listener);
    },
  },
  folderwatch: {
    status: (): Promise<FolderAutoWatchStatus> => ipcRenderer.invoke('folderwatch:status'),
    onEvent: (cb: (events: FolderAutoWatchEvent[]) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, events: FolderAutoWatchEvent[]) => cb(events);
      ipcRenderer.on('folderwatch:event', listener);
      return () => ipcRenderer.removeListener('folderwatch:event', listener);
    },
  },
  antiscramble: {
    status: (): Promise<AntiScrambleStatus> => ipcRenderer.invoke('antiscramble:status'),
    restoreNow: (): Promise<{ restoredIcons: number }> => ipcRenderer.invoke('antiscramble:restoreNow'),
    onRestored: (cb: (info: { restoredIcons: number; timestamp: string }) => void): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        info: { restoredIcons: number; timestamp: string }
      ) => cb(info);
      ipcRenderer.on('antiscramble:restored', listener);
      return () => ipcRenderer.removeListener('antiscramble:restored', listener);
    },
  },
  uptime: {
    status: (): Promise<UptimeAlertStatus> => ipcRenderer.invoke('uptime:status'),
    test: (): Promise<{ title: string; body: string }> => ipcRenderer.invoke('uptime:test'),
    onNotify: (
      cb: (payload: {
        title: string;
        body: string;
        uptimeSeconds: number;
        notificationIndex: number;
        maxNotifications: number;
        timestamp: string;
      }) => void
    ): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: {
          title: string;
          body: string;
          uptimeSeconds: number;
          notificationIndex: number;
          maxNotifications: number;
          timestamp: string;
        }
      ) => cb(payload);
      ipcRenderer.on('uptime:notify', listener);
      return () => ipcRenderer.removeListener('uptime:notify', listener);
    },
  },
  backup: {
    exportJson: (): Promise<BackupExportResult> => ipcRenderer.invoke('backup:export'),
    importJson: (): Promise<BackupImportResult> => ipcRenderer.invoke('backup:import'),
  },
  about: {
    getInfo: (): Promise<RuntimeAboutInfo> => ipcRenderer.invoke('about:getInfo'),
    exportDiagnostics: (): Promise<DiagnosticsExportResult> =>
      ipcRenderer.invoke('about:exportDiagnostics'),
  },
  updater: {
    getState: (): Promise<UpdateState> => ipcRenderer.invoke('updater:getState'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('updater:check'),
    download: (): Promise<UpdateState> => ipcRenderer.invoke('updater:download'),
    cancel: (): Promise<UpdateState> => ipcRenderer.invoke('updater:cancel'),
    install: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('updater:install'),
    skip: (version: string | null): Promise<UpdateState> => ipcRenderer.invoke('updater:skip', version),
    onStateChange: (cb: (state: UpdateState) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, s: UpdateState) => cb(s);
      ipcRenderer.on('updater:state', listener);
      return () => ipcRenderer.removeListener('updater:state', listener);
    },
  },
};

export type KapsulApi = typeof kapsulApi;

contextBridge.exposeInMainWorld('kapsul', kapsulApi);
