import type { KapsulApi } from '../../shared/kapsulApi';

export interface TauriEvent<T> {
  event: string;
  id: number;
  payload: T;
}

export interface TauriListenOptions {
  target?: string | { kind: string; label?: string };
}

export interface TauriDragDropEventPayload {
  type: 'enter' | 'over' | 'drop' | 'leave';
  paths?: string[];
  position?: { x: number; y: number };
}

export interface TauriWebviewWindowLike {
  label?: string;
  onDragDropEvent?: (
    handler: (event: TauriEvent<TauriDragDropEventPayload>) => void
  ) => Promise<() => void>;
}

export interface TauriGlobalApi {
  core: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: TauriEvent<T>) => void,
      options?: TauriListenOptions
    ) => Promise<() => void>;
  };
  webviewWindow?: {
    getCurrentWebviewWindow?: () => TauriWebviewWindowLike;
  };
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobalApi;
    __TAURI_INTERNALS__?: {
      metadata?: {
        currentWindow?: { label?: string };
        currentWebview?: { label?: string };
      };
    };
  }
}

function getCurrentTauriWindowLabel(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ??
    window.__TAURI_INTERNALS__?.metadata?.currentWebview?.label
  );
}

function listenTauriEvent<T>(
  tauri: TauriGlobalApi,
  eventName: string,
  cb: (payload: T) => void,
  options?: TauriListenOptions
): () => void {
  const listen = tauri.event?.listen;
  if (!listen) {
    return () => {};
  }
  let disposed = false;
  let unlistenFn: (() => void) | null = null;
  const register = options
    ? listen<T>(eventName, (ev) => {
        if (!disposed) {
          cb(ev.payload);
        }
      }, options)
    : listen<T>(eventName, (ev) => {
        if (!disposed) {
          cb(ev.payload);
        }
      });
  void register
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

function fireAndForget(tauri: TauriGlobalApi, cmd: string, args?: Record<string, unknown>): void {
  void tauri.core.invoke(cmd, args).catch(() => {
    // High-frequency fire-and-forget bridge call
  });
}

/**
 * Creates the Tauri v2 `window.kapsul` bridge implementing all 25 IPC namespaces.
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
      scan: (forceRefresh) => invoke('apps_scan', { forceRefresh }),
      getIcons: (items, forceRefresh) => invoke('apps_get_icons', { items, forceRefresh }),
      launch: (target) => invoke('apps_launch', { target }),
      openFolder: (targetPath) => invoke('apps_open_folder', { targetPath }),
      setCategory: (appId, category) => invoke('apps_set_category', { appId, category }),
      toggleFavorite: (appId) => invoke('apps_toggle_favorite', { appId }),
      uninstall: (target) => invoke('apps_uninstall', { target }),
      scanLeftovers: (target) => invoke('apps_scan_leftovers', { target }),
      cleanLeftovers: (payload) => invoke('apps_clean_leftovers', { payload }),
    },
    winget: {
      availability: () => invoke('winget_availability'),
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
      snapshots: () => invoke('zones_snapshots'),
      getActiveProfile: () => invoke('zones_get_active_profile'),
      listProfiles: () => invoke('zones_list_profiles'),
      saveProfile: (input) => invoke('zones_save_profile', { input }),
      deleteProfile: (profileId) => invoke('zones_delete_profile', { profileId }),
      applyProfile: (profileId) => invoke('zones_apply_profile', { profileId }),
      onProfileSwitched: (cb) => listenTauriEvent(tauri, 'zones:profile-switched', cb),
      restore: (snapshotId) => invoke('zones_restore', { snapshotId }),
      pickImage: () => invoke('zones_pick_image'),
    },
    groups: {
      getState: () => invoke('groups_get_state'),
      create: (params) => invoke('groups_create', { params }),
      update: (groupId, patch) => invoke('groups_update', { groupId, patch }),
      applyStyleToAll: (sourceGroupId) => invoke('groups_apply_style_to_all', { sourceGroupId }),
      addItems: (groupId, filePaths) => invoke('groups_add_items', { groupId, filePaths }),
      addSystemIcons: (groupId, iconIds) => invoke('groups_add_system_icons', { groupId, iconIds }),
      refresh: () => invoke('groups_refresh'),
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
      listProfiles: () => invoke('groups_list_profiles'),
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
      getWallpaper: (force) => invoke('groups_get_wallpaper', { force }),
      getWallpaperInfo: (force) => invoke('groups_get_wallpaper_info', { force }),
      onWallpaperChanged: (cb) => listenTauriEvent(tauri, 'groups:wallpaper-changed', cb),
      onWallpaperInfoChanged: (cb) => listenTauriEvent(tauri, 'groups:wallpaper-info-changed', cb),
      openItem: (itemPath) => invoke('groups_open_item', { itemPath }),
      showItemInFolder: (itemPath) => invoke('groups_show_item_in_folder', { itemPath }),
      openCustomize: (groupId) => invoke('groups_open_customize', { groupId }),
      takePendingCustomize: () => invoke('groups_take_pending_customize'),
      onOpenCustomize: (cb) => listenTauriEvent<string>(tauri, 'groups:open-customize', cb),
      pickFiles: () => invoke('groups_pick_files'),
      syncRegions: (rects) => fireAndForget(tauri, 'groups_sync_regions', { rects }),
      setInteractiveMode: (full) => fireAndForget(tauri, 'groups_set_interactive_mode', { full }),
      setFocusable: (focusable) => fireAndForget(tauri, 'groups_set_focusable', { focusable }),
      sendToBottom: () => fireAndForget(tauri, 'groups_send_to_bottom'),
      getPathForFile: (file) => {
        const withPath = file as File & { path?: string };
        return typeof withPath.path === 'string' ? withPath.path : '';
      },
      onNativeFileDrop: (cb) => {
        // Primary path: Tauri v2 WebviewWindow.onDragDropEvent automatically subscribes with
        // `{ target: { kind: 'WebviewWindow', label } }`, which is required because Tauri emits
        // `tauri://drag-*` via `emit_to(EventTarget::AnyLabel)` (untargeted `EventTarget::Any`
        // listeners never receive window-targeted drag-drop events).
        const currentWin = tauri.webviewWindow?.getCurrentWebviewWindow?.();
        if (currentWin?.onDragDropEvent) {
          let disposed = false;
          let unlistenFn: (() => void) | null = null;
          void currentWin
            .onDragDropEvent((ev) => {
              if (disposed) return;
              const p = ev.payload;
              if (!p) return;
              if (p.type === 'leave') {
                cb({ type: 'leave', x: 0, y: 0, paths: [] });
                return;
              }
              cb({
                type: p.type,
                x: p.position?.x ?? 0,
                y: p.position?.y ?? 0,
                paths: p.paths ?? [],
              });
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

        type NativeDragPayload = { paths?: string[]; position?: { x: number; y: number } };
        const label = getCurrentTauriWindowLabel();
        const opts: TauriListenOptions | undefined = label
          ? { target: { kind: 'WebviewWindow', label } }
          : undefined;
        const u0 = listenTauriEvent<NativeDragPayload>(
          tauri,
          'tauri://drag-enter',
          (p) => {
            cb({
              type: 'enter',
              x: p?.position?.x ?? 0,
              y: p?.position?.y ?? 0,
              paths: p?.paths ?? [],
            });
          },
          opts
        );
        const u1 = listenTauriEvent<NativeDragPayload>(
          tauri,
          'tauri://drag-over',
          (p) => {
            cb({
              type: 'over',
              x: p?.position?.x ?? 0,
              y: p?.position?.y ?? 0,
              paths: p?.paths ?? [],
            });
          },
          opts
        );
        const u2 = listenTauriEvent<NativeDragPayload>(
          tauri,
          'tauri://drag-drop',
          (p) => {
            cb({
              type: 'drop',
              x: p?.position?.x ?? 0,
              y: p?.position?.y ?? 0,
              paths: p?.paths ?? [],
            });
          },
          opts
        );
        const u3 = listenTauriEvent<unknown>(
          tauri,
          'tauri://drag-leave',
          () => {
            cb({ type: 'leave', x: 0, y: 0, paths: [] });
          },
          opts
        );
        return () => {
          u0();
          u1();
          u2();
          u3();
        };
      },
      onChanged: (cb) => listenTauriEvent(tauri, 'groups:changed', cb),
    },
    folder: {
      pick: () => invoke('folder_pick'),
      stats: (folderPath, includeSubfolders) =>
        invoke('folder_stats', { folderPath, includeSubfolders }),
      plan: (folderPath, options) => invoke('folder_plan', { folderPath, options }),
      apply: (payload) => invoke('folder_apply', { payload }),
      getRules: () => invoke('folder_get_rules'),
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
      list: () => invoke('history_list'),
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
      scan: (options) => invoke('junk_scan', { options: options ?? null }),
      cancel: () => invoke('junk_cancel'),
      clean: (payload) => invoke('junk_clean', { payload }),
      onProgress: (cb) => listenTauriEvent(tauri, 'junk:progress', cb),
    },
    disk: {
      analyze: (options) => invoke('disk_analyze', { options }),
      trashFiles: (paths, mode) => invoke('disk_trash_files', { paths, mode }),
      scanNodeModules: (options) => invoke('disk_scan_node_modules', { options }),
      cleanNodeModules: (payload) => invoke('disk_clean_node_modules', { payload }),
    },
    startup: {
      list: () => invoke('startup_list'),
      toggle: (entry, enabled) => invoke('startup_toggle', { entry, enabled }),
      add: (input) => invoke('startup_add', { input }),
      remove: (entry) => invoke('startup_remove', { entry }),
      pickExe: () => invoke('startup_pick_exe'),
    },
    usage: {
      snapshot: (range, boostActive) => invoke('usage_snapshot', { range, boostActive }),
      sampleNow: () => invoke('usage_sample_now'),
      reset: () => invoke('usage_reset'),
    },
    health: {
      getSummary: (forceJunkScan) =>
        invoke('health_get_summary', { forceJunkScan: Boolean(forceJunkScan) }),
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
      status: () => invoke('autowatch_status'),
      onEvent: (cb) => listenTauriEvent(tauri, 'autowatch:event', cb),
    },
    folderwatch: {
      status: () => invoke('folderwatch_status'),
      onEvent: (cb) => listenTauriEvent(tauri, 'folderwatch:event', cb),
    },
    antiscramble: {
      status: () => invoke('antiscramble_status'),
      restoreNow: () => invoke('antiscramble_restore_now'),
      onRestored: (cb) => listenTauriEvent(tauri, 'antiscramble:restored', cb),
    },
    uptime: {
      status: () => invoke('uptime_status'),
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
      getState: () => invoke('updater_get_state'),
      check: () => invoke('updater_check'),
      download: () => invoke('updater_download'),
      cancel: () => invoke('updater_cancel'),
      install: () => invoke('updater_install'),
      skip: (version) => invoke('updater_skip', { version }),
      onStateChange: (cb) => listenTauriEvent(tauri, 'updater:state', cb),
    },
  };
}

/**
 * Injects the Tauri v2 `window.kapsul` bridge when running inside WebView2.
 */
export function ensureKapsulBridge(): void {
  if (typeof window === 'undefined') return;
  if (window.kapsul) return;
  if (window.__TAURI__?.core?.invoke) {
    window.kapsul = createTauriKapsulApi(window.__TAURI__);
  }
}
