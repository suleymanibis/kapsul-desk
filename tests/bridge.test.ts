import { describe, expect, it, vi } from 'vitest';
import { createTauriKapsulApi, type TauriGlobalApi } from '../src/bridge/kapsulBridge';

describe('Tauri kapsulBridge adapter', () => {
  it('exposes all 25 window.kapsul namespaces and forwards commands/events cleanly', async () => {
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => ({ cmd, args }));
    const unlisten = vi.fn();
    const listen = vi.fn(async () => unlisten);

    const tauri: TauriGlobalApi = {
      core: { invoke: invoke as TauriGlobalApi['core']['invoke'] },
      event: { listen: listen as NonNullable<TauriGlobalApi['event']>['listen'] },
    };

    const api = createTauriKapsulApi(tauri);

    expect(Object.keys(api).sort()).toEqual([
      'about',
      'actions',
      'antiscramble',
      'apps',
      'autowatch',
      'backup',
      'desktop',
      'disk',
      'folder',
      'folderwatch',
      'groups',
      'health',
      'history',
      'junk',
      'palette',
      'settings',
      'startup',
      'subfolder',
      'system',
      'updater',
      'uptime',
      'usage',
      'window',
      'winget',
      'zones',
    ]);

    await api.settings.get();
    expect(invoke).toHaveBeenCalledWith('settings_get', undefined);

    await api.settings.update({ language: 'tr', skippedUpdateVersion: null });
    expect(invoke).toHaveBeenCalledWith('settings_update', {
      patch: { language: 'tr', skippedUpdateVersion: null },
    });

    await api.system.getTelemetry(true);
    expect(invoke).toHaveBeenCalledWith('system_get_telemetry', { forceRefresh: true });

    await api.apps.scan(true);
    expect(invoke).toHaveBeenCalledWith('apps_scan', { forceRefresh: true });

    await api.usage.snapshot('7d', true);
    expect(invoke).toHaveBeenCalledWith('usage_snapshot', { range: '7d', boostActive: true });

    await api.disk.trashFiles(['C:\\Temp\\a.bin'], 'permanent');
    expect(invoke).toHaveBeenCalledWith('disk_trash_files', {
      paths: ['C:\\Temp\\a.bin'],
      mode: 'permanent',
    });

    await api.groups.getState();
    expect(invoke).toHaveBeenCalledWith('groups_get_state', undefined);

    await api.groups.openCustomize('grp-1');
    expect(invoke).toHaveBeenCalledWith('groups_open_customize', { groupId: 'grp-1' });

    await api.groups.takePendingCustomize();
    expect(invoke).toHaveBeenCalledWith('groups_take_pending_customize', undefined);

    await api.groups.pickFiles();
    expect(invoke).toHaveBeenCalledWith('groups_pick_files', undefined);

    await api.updater.check();
    expect(invoke).toHaveBeenCalledWith('updater_check', undefined);

    await api.palette.savePinnedApps(['app-1']);
    expect(invoke).toHaveBeenCalledWith('palette_save_pinned_apps', { appIds: ['app-1'] });

    await api.backup.exportJson();
    expect(invoke).toHaveBeenCalledWith('backup_export', undefined);

    await api.about.exportDiagnostics();
    expect(invoke).toHaveBeenCalledWith('about_export_diagnostics', undefined);

    // Event listener registration + cleanup
    const cb = vi.fn();
    const dispose = api.window.onMaximizedChange(cb);
    await Promise.resolve();
    expect(listen).toHaveBeenCalledWith('window:maximized-changed', expect.any(Function));
    dispose();
    expect(unlisten).toHaveBeenCalledTimes(1);

    // Native Tauri OS drag-drop listener registers all 3 events and cleans up
    const dropCb = vi.fn();
    const disposeDrop = api.groups.onNativeFileDrop?.(dropCb);
    await Promise.resolve();
    expect(listen).toHaveBeenCalledWith('tauri://drag-over', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('tauri://drag-drop', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('tauri://drag-leave', expect.any(Function));
    disposeDrop?.();
    expect(unlisten).toHaveBeenCalledTimes(4);
  });

  it('propagates Tauri backend errors directly without swallowing failures', async () => {
    const invoke = vi.fn(async () => {
      throw new Error('Real runtime failure');
    });
    const api = createTauriKapsulApi({
      core: { invoke: invoke as TauriGlobalApi['core']['invoke'] },
    });

    await expect(api.apps.scan()).rejects.toThrow('Real runtime failure');
    await expect(api.settings.get()).rejects.toThrow('Real runtime failure');
  });
});
