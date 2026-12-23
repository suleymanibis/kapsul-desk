import { describe, expect, it, vi } from 'vitest';
import { createTauriKapsulApi, type TauriGlobalApi } from '../src/bridge/kapsulBridge';

describe('Tauri kapsulBridge adapter', () => {
  it('maps Phase 1 commands to snake_case Tauri commands and forwards arguments', async () => {
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => ({ cmd, args }));
    const unlisten = vi.fn();
    const listen = vi.fn(async () => unlisten);

    const tauri: TauriGlobalApi = {
      core: { invoke: invoke as TauriGlobalApi['core']['invoke'] },
      event: { listen: listen as NonNullable<TauriGlobalApi['event']>['listen'] },
    };

    const api = createTauriKapsulApi(tauri);

    // Verify all 25 exposed top-level namespaces exist (matches preload.ts)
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
  });

  it('returns safe fallback only when an unmigrated command is not found', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'apps_scan') {
        throw new Error('Command apps_scan not found');
      }
      throw new Error('Real runtime failure');
    });
    const api = createTauriKapsulApi({
      core: { invoke: invoke as TauriGlobalApi['core']['invoke'] },
    });

    const scan = await api.apps.scan();
    expect(scan.apps).toEqual([]);
    expect(scan.stats.total).toBe(0);

    await expect(api.settings.get()).rejects.toThrow('Real runtime failure');
  });
});
