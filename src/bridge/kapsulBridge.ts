import type { KapsulApi } from '../../electron/preload';
import type {
  ActiveWallpaperInfo,
  AppScanResult,
  AntiScrambleStatus,
  AutoWatchStatus,
  DesktopGroupsState,
  FolderAutoWatchStatus,
  PcHealthSummary,
  UpdateState,
  UptimeAlertStatus,
  UsageSnapshot,
} from '../../shared/types';

export interface TauriEvent<T> {
  event: string;
  id: number;
  payload: T;
}

export interface TauriGlobalApi {
  core: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: TauriEvent<T>) => void
    ) => Promise<() => void>;
  };
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobalApi;
  }
}

function isCommandNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /command .+ not found/i.test(msg);
}

function listenTauriEvent<T>(
  tauri: TauriGlobalApi,
  eventName: string,
  cb: (payload: T) => void
): () => void {
  const listen = tauri.event?.listen;
  if (!listen) {
    return () => {};
  }
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  void listen<T>(eventName, (ev) => {
    if (!disposed) {
      cb(ev.payload);
    }
  })
    .then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    })
    .catch(() => {
      // Ignore listener registration errors if window is closing
    });

  return () => {
    disposed = true;
    if (unlistenFn) {
      unlistenFn();
      unlistenFn = null;
    }
  };
}

function listenTauriVoidEvent(
  tauri: TauriGlobalApi,
  eventName: string,
  cb: () => void
): () => void {
  return listenTauriEvent<unknown>(tauri, eventName, () => cb());
}

async function invokeWithFallback<T>(
  tauri: TauriGlobalApi,
  cmd: string,
  args: Record<string, unknown> | undefined,
  fallback: () => T
): Promise<T> {
  try {
    return await tauri.core.invoke<T>(cmd, args);
  } catch (err) {
    if (isCommandNotFoundError(err)) {
      return fallback();
    }
    throw err;
  }
}

function fireAndForget(tauri: TauriGlobalApi, cmd: string, args?: Record<string, unknown>): void {
  void tauri.core.invoke(cmd, args).catch(() => {
    // High-frequency fire-and-forget bridge call (matches Electron ipcRenderer.send)
  });
}

function emptyAppScanResult(): AppScanResult {
  return {
    apps: [],
    scannedAt: new Date().toISOString(),
    durationMs: 0,
    stats: {
      total: 0,
      games: 0,
      byCategory: {
        dev: 0,
        browsers: 0,
        games: 0,
        creative: 0,
        communication: 0,
        productivity: 0,
        security: 0,
        utilities: 0,
        other: 0,
      },
    },
  };
}

function emptyHealthSummary(): PcHealthSummary {
  return {
    status: 'good',
    unusedHeavyApps: [],
    unusedHeavyTotalBytes: 0,
    highImpactStartupApps: [],
    pendingJunkBytes: 0,
    pendingJunkFiles: 0,
    lastJunkCleanedAt: null,
    computedAt: new Date().toISOString(),
  };
}

function emptyGroupsState(): DesktopGroupsState {
  return {
    enabled: false,
    contextMenuEnabled: false,
    groups: [],
  };
}

function emptyWallpaperInfo(): ActiveWallpaperInfo {
  return {
    dataUrl: null,
    sourcePath: null,
    isSolidColor: false,
    solidColorHex: null,
    objectFit: 'cover',
  };
}

function emptyAutoWatchStatus(): AutoWatchStatus {
  return {
    running: false,
    hasActiveProfile: false,
    watchedDir: '',
    recentEvents: [],
  };
}

function emptyFolderWatchStatus(): FolderAutoWatchStatus {
  return {
    running: false,
    watchedDir: '',
    watchedDirs: [],
    maxFolders: 2,
    mode: 'smart-category',
    prefixNumbers: false,
    recentEvents: [],
  };
}

function emptyAntiScrambleStatus(): AntiScrambleStatus {
  return {
    enabled: false,
    lockedResolution: null,
    lastRestoredAt: null,
    restoreCount: 0,
  };
}

function emptyUptimeStatus(): UptimeAlertStatus {
  return {
    enabled: false,
    thresholdHours: 4,
    maxNotifications: 3,
    intervalMinutes: 30,
    uptimeSeconds: 0,
    sentCount: 0,
    lastSentAt: null,
  };
}

function emptyUpdateState(): UpdateState {
  return {
    status: 'idle',
    currentVersion: '2.0.0-alpha',
    installMode: 'installer',
    release: null,
    skippedVersion: null,
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    bytesPerSec: 0,
    downloadedPath: null,
    lastCheckedAt: null,
    errorMessage: null,
  };
}

/**
 * Creates a Tauri v2 adapter implementing 100% of the `KapsulApi` (`window.kapsul`) contract
 * across all 24 IPC namespaces with zero changes to React components.
 */
export function createTauriKapsulApi(tauri: TauriGlobalApi): KapsulApi {
  const invoke = <T>(cmd: string, args?: Record<string, unknown>) =>
    tauri.core.invoke<T>(cmd, args);

  return {
    window: {
      minimize: () => invoke('window_minimize'),
      maximize: () => invoke('window_maximize'),
      close: () => invoke('window_close'),
      isMaximized: () => invoke('window_is_maximized'),
      onMaximizedChange: (cb) => listenTauriEvent<boolean>(tauri, 'window:maximized-changed', cb),
    },
    system: {
      getTelemetry: (forceRefresh) => invoke('system_get_telemetry', { forceRefresh }),
      openExternal: (url) => invoke('system_open_external', { url }),
    },
    apps: {
      scan: () => invokeWithFallback(tauri, 'apps_scan', undefined, emptyAppScanResult),
      getIcons: (items, forceRefresh) =>
        invokeWithFallback(tauri, 'apps_get_icons', { items, forceRefresh }, () => ({})),
      launch: (target) => invoke('apps_launch', { target }),
      openFolder: (targetPath) => invoke('apps_open_folder', { targetPath }),
      setCategory: (appId, category) => invoke('apps_set_category', { appId, category }),
      toggleFavorite: (appId) => invoke('apps_toggle_favorite', { appId }),
      uninstall: (target) => invoke('apps_uninstall', { target }),
      scanLeftovers: (target) => invoke('apps_scan_leftovers', { target }),
      cleanLeftovers: (payload) => invoke('apps_clean_leftovers', { payload }),
    },
    winget: {
      availability: () =>
        invokeWithFallback(tauri, 'winget_availability', undefined, () => ({ available: false })),
      check: () => invoke('winget_check'),
      upgrade: (id, name) => invoke('winget_upgrade', { id, name }),
      upgradeAll: (packages) => invoke('winget_upgrade_all', { packages }),
      cancel: () => invoke('winget_cancel'),
      onProgress: (cb) => listenTauriEvent(tauri, 'winget:progress', cb),
    },
    desktop: {
      analyze: () => invoke('desktop_analyze'),
      plan: (payload) => invoke('desktop_plan', { payload }),
      apply: (payload) => invoke('desktop_apply', { payload }),
    },
    zones: {
      readState: () => invoke('zones_read_state'),
      plan: (payload) => invoke('zones_plan', { payload }),
      apply: (payload) => invoke('zones_apply', { payload }),
      snapshots: () => invokeWithFallback(tauri, 'zones_snapshots', undefined, () => []),
      getActiveProfile: () =>
        invokeWithFallback(tauri, 'zones_get_active_profile', undefined, () => null),
      listProfiles: () => invokeWithFallback(tauri, 'zones_list_profiles', undefined, () => []),
      saveProfile: (input) => invoke('zones_save_profile', { input }),
      deleteProfile: (profileId) => invoke('zones_delete_profile', { profileId }),
      applyProfile: (profileId) => invoke('zones_apply_profile', { profileId }),
      onProfileSwitched: (cb) => listenTauriEvent(tauri, 'zones:profile-switched', cb),
      restore: (snapshotId) => invoke('zones_restore', { snapshotId }),
      pickImage: () => invoke('zones_pick_image'),
    },
    groups: {
      getState: () => invokeWithFallback(tauri, 'groups_get_state', undefined, emptyGroupsState),
      create: (params) => invoke('groups_create', { params }),
      update: (groupId, patch) => invoke('groups_update', { groupId, patch }),
      applyStyleToAll: (sourceGroupId) => invoke('groups_apply_style_to_all', { sourceGroupId }),
      addItems: (groupId, filePaths) => invoke('groups_add_items', { groupId, filePaths }),
      addSystemIcons: (groupId, iconIds) => invoke('groups_add_system_icons', { groupId, iconIds }),
      refresh: () => invokeWithFallback(tauri, 'groups_refresh', undefined, () => []),
      removeItem: (groupId, itemId) => invoke('groups_remove_item', { groupId, itemId }),
      dropOutToDesktop: (groupId, itemId) =>
        invoke('groups_drop_out_to_desktop', { groupId, itemId }),
      moveItem: (payload) => invoke('groups_move_item', { payload }),
      delete: (groupId) => invoke('groups_delete', { groupId }),
      restoreAll: (clearGroups) => invoke('groups_restore_all', { clearGroups }),
      setPassword: (groupId, newPassword, currentPassword, securityQuestion, securityAnswer) =>
        invoke('groups_set_password', {
          groupId,
          newPassword,
          currentPassword,
          securityQuestion,
          securityAnswer,
        }),
      recoverPassword: (payload) => invoke('groups_recover_password', { payload }),
      emergencyResetLegacy: (groupId, confirmTitle) =>
        invoke('groups_emergency_reset_legacy', { groupId, confirmTitle }),
      removePassword: (groupId, currentPassword) =>
        invoke('groups_remove_password', { groupId, currentPassword }),
      unlock: (groupId, password) => invoke('groups_unlock', { groupId, password }),
      lock: (groupId) => invoke('groups_lock', { groupId }),
      applyTemplate: (templateId, autoPopulateDesktop) =>
        invoke('groups_apply_template', { templateId, autoPopulateDesktop }),
      listProfiles: () => invokeWithFallback(tauri, 'groups_list_profiles', undefined, () => []),
      saveProfile: (input) => invoke('groups_save_profile', { input }),
      deleteProfile: (profileId) => invoke('groups_delete_profile', { profileId }),
      applyProfile: (profileId, autoPopulateDesktop) =>
        invoke('groups_apply_profile', { profileId, autoPopulateDesktop }),
      todoAdd: (groupId, input) => invoke('groups_todo_add', { groupId, input }),
      todoToggle: (groupId, todoId) => invoke('groups_todo_toggle', { groupId, todoId }),
      todoDelete: (groupId, todoId) => invoke('groups_todo_delete', { groupId, todoId }),
      weatherUpdateConfig: (groupId, patch) =>
        invoke('groups_weather_update_config', { groupId, patch }),
      weatherFetch: (config, forceRefresh) =>
        invoke('groups_weather_fetch', { config, forceRefresh }),
      weatherSearchCities: (query) => invoke('groups_weather_search_cities', { query }),
      getWallpaper: (force) =>
        invokeWithFallback(tauri, 'groups_get_wallpaper', { force }, () => null),
      getWallpaperInfo: (force) =>
        invokeWithFallback(tauri, 'groups_get_wallpaper_info', { force }, emptyWallpaperInfo),
      onWallpaperChanged: (cb) => listenTauriEvent(tauri, 'groups:wallpaper-changed', cb),
      onWallpaperInfoChanged: (cb) => listenTauriEvent(tauri, 'groups:wallpaper-info-changed', cb),
      openItem: (itemPath) => invoke('groups_open_item', { itemPath }),
      showItemInFolder: (itemPath) => invoke('groups_show_item_in_folder', { itemPath }),
      syncRegions: (rects) => fireAndForget(tauri, 'groups_sync_regions', { rects }),
      setInteractiveMode: (full) => fireAndForget(tauri, 'groups_set_interactive_mode', { full }),
      setFocusable: (focusable) => fireAndForget(tauri, 'groups_set_focusable', { focusable }),
      sendToBottom: () => fireAndForget(tauri, 'groups_send_to_bottom'),
      getPathForFile: (file) => {
        const withPath = file as File & { path?: string };
        return typeof withPath.path === 'string' ? withPath.path : '';
      },
      onChanged: (cb) => listenTauriEvent(tauri, 'groups:changed', cb),
    },
    folder: {
      pick: () => invoke('folder_pick'),
      stats: (folderPath, includeSubfolders) =>
        invoke('folder_stats', { folderPath, includeSubfolders }),
      plan: (folderPath, options) => invoke('folder_plan', { folderPath, options }),
      apply: (payload) => invoke('folder_apply', { payload }),
      getRules: () => invokeWithFallback(tauri, 'folder_get_rules', undefined, () => []),
      saveRules: (rules) => invoke('folder_save_rules', { rules }),
      openPath: (targetPath) => invoke('folder_open_path', { targetPath }),
    },
    subfolder: {
      list: (parentDir) => invoke('subfolder_list', { parentDir }),
      previewBulkRename: (folders, options, allSiblingNames) =>
        invoke('subfolder_preview_bulk_rename', { folders, options, allSiblingNames }),
      renameBatch: (payload) => invoke('subfolder_rename_batch', { payload }),
      create: (parentDir, folderName) => invoke('subfolder_create', { parentDir, folderName }),
      move: (payload) => invoke('subfolder_move', { payload }),
      autoGroupPlan: (parentDir, subfolders, prefixNumbers) =>
        invoke('subfolder_auto_group_plan', { parentDir, subfolders, prefixNumbers }),
    },
    history: {
      list: () => invokeWithFallback(tauri, 'history_list', undefined, () => []),
      undo: (transactionId) => invoke('history_undo', { transactionId }),
      redo: (transactionId) => invoke('history_redo', { transactionId }),
    },
    actions: {
      status: () => invoke('actions_status'),
      undo: () => invoke('actions_undo'),
      redo: () => invoke('actions_redo'),
      onStatusChanged: (cb) => listenTauriEvent(tauri, 'actions:status-changed', cb),
    },
    junk: {
      scan: (options) => invoke('junk_scan', { options }),
      cancel: () => invoke('junk_cancel'),
      clean: (payload) => invoke('junk_clean', { payload }),
      onProgress: (cb) => listenTauriEvent(tauri, 'junk:progress', cb),
    },
    disk: {
      analyze: (options) => invoke('disk_analyze', { options }),
      trashFiles: (paths) => invoke('disk_trash_files', { paths }),
      scanNodeModules: (options) => invoke('disk_scan_node_modules', { options }),
      cleanNodeModules: (payload) => invoke('disk_clean_node_modules', { payload }),
    },
    startup: {
      list: () => invokeWithFallback(tauri, 'startup_list', undefined, () => []),
      toggle: (entry, enabled) => invoke('startup_toggle', { entry, enabled }),
      add: (input) => invoke('startup_add', { input }),
      remove: (entry) => invoke('startup_remove', { entry }),
      pickExe: () => invoke('startup_pick_exe'),
    },
    usage: {
      snapshot: (range) =>
        invokeWithFallback<UsageSnapshot>(tauri, 'usage_snapshot', { range }, () => ({
          range,
          items: [],
          totalActiveSeconds: 0,
          totalRunningSeconds: 0,
          liveTotalRamBytes: 0,
          liveTotalCpuPct: 0,
          liveTotalGpuPct: 0,
          lastSampledAt: null,
          trackingActive: false,
        })),
      sampleNow: () => invoke('usage_sample_now'),
      reset: () => invoke('usage_reset'),
    },
    health: {
      getSummary: (forceJunkScan) =>
        invokeWithFallback(
          tauri,
          'health_get_summary',
          { forceJunkScan: Boolean(forceJunkScan) },
          emptyHealthSummary
        ),
    },
    palette: {
      getPinnedApps: () => invoke('palette_get_pinned_apps'),
      savePinnedApps: (appIds) => invoke('palette_save_pinned_apps', { appIds }),
      onOpen: (cb) => listenTauriVoidEvent(tauri, 'palette:open', cb),
    },
    settings: {
      get: () => invoke('settings_get'),
      update: (patch) => invoke('settings_update', { patch }),
      getAutoLaunchStatus: () => invoke('settings_get_auto_launch_status'),
      openDataDir: () => invoke('settings_open_data_dir'),
      resetOverrides: () => invoke('settings_reset_overrides'),
      clearHistory: () => invoke('settings_clear_history'),
      onChanged: (cb) => listenTauriVoidEvent(tauri, 'settings:changed', cb),
    },
    autowatch: {
      status: () => invokeWithFallback(tauri, 'autowatch_status', undefined, emptyAutoWatchStatus),
      onEvent: (cb) => listenTauriEvent(tauri, 'autowatch:event', cb),
    },
    folderwatch: {
      status: () =>
        invokeWithFallback(tauri, 'folderwatch_status', undefined, emptyFolderWatchStatus),
      onEvent: (cb) => listenTauriEvent(tauri, 'folderwatch:event', cb),
    },
    antiscramble: {
      status: () =>
        invokeWithFallback(tauri, 'antiscramble_status', undefined, emptyAntiScrambleStatus),
      restoreNow: () => invoke('antiscramble_restore_now'),
      onRestored: (cb) => listenTauriEvent(tauri, 'antiscramble:restored', cb),
    },
    uptime: {
      status: () => invokeWithFallback(tauri, 'uptime_status', undefined, emptyUptimeStatus),
      test: () => invoke('uptime_test'),
      onNotify: (cb) => listenTauriEvent(tauri, 'uptime:notify', cb),
    },
    backup: {
      exportJson: () => invoke('backup_export'),
      importJson: () => invoke('backup_import'),
    },
    about: {
      getInfo: () => invoke('about_get_info'),
      exportDiagnostics: () => invoke('about_export_diagnostics'),
    },
    updater: {
      getState: () => invokeWithFallback(tauri, 'updater_get_state', undefined, emptyUpdateState),
      check: () => invokeWithFallback(tauri, 'updater_check', undefined, emptyUpdateState),
      download: () => invoke('updater_download'),
      cancel: () => invoke('updater_cancel'),
      install: () => invoke('updater_install'),
      skip: (version) => invoke('updater_skip', { version }),
      onStateChange: (cb) => listenTauriEvent(tauri, 'updater:state', cb),
    },
  };
}

/**
 * Injects the Tauri v2 `window.kapsul` bridge when running inside WebView2
 * without Electron's preload script. No-op in Electron or Node test environments.
 */
export function ensureKapsulBridge(): void {
  if (typeof window === 'undefined') return;
  if (window.kapsul) return;
  if (window.__TAURI__?.core?.invoke) {
    window.kapsul = createTauriKapsulApi(window.__TAURI__);
  }
}
