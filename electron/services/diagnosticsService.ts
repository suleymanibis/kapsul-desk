import os from 'node:os';
import type { UpdateState } from '../../shared/types';
import type { PersistedUserData } from './storageService';

export interface DiagnosticDisplayInfo {
  primary: boolean;
  width: number;
  height: number;
  workAreaWidth: number;
  workAreaHeight: number;
  scaleFactor: number;
  rotation: number;
}

export interface DiagnosticsReport {
  schemaVersion: 1;
  generatedAt: string;
  privacyNotice: string;
  app: {
    version: string;
    packaged: boolean;
    installMode: UpdateState['installMode'] | 'unknown';
    electron: string;
    chrome: string;
    node: string;
    v8: string;
  };
  os: {
    platform: string;
    release: string;
    arch: string;
    totalMemMb: number;
    freeMemMb: number;
    cpuCount: number;
    uptimeSec: number;
  };
  processMemory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  displays: DiagnosticDisplayInfo[];
  settingsSummary: {
    language: string;
    theme: string;
    desktopGroupsEnabled: boolean;
    desktopAutoWatch: boolean;
    antiScrambleEnabled: boolean;
    folderWatchCount: number;
    autoCheckUpdates: boolean;
    startWithWindows: boolean;
    uptimeNotifyEnabled: boolean;
  };
  counts: {
    desktopGroups: number;
    privateGroups: number;
    todoWidgets: number;
    weatherWidgets: number;
    savedGroupProfiles: number;
    savedZoneProfiles: number;
    customFolderRules: number;
    historyTransactions: number;
  };
  updater: {
    status: string;
    currentVersion: string;
    latestVersion: string | null;
  };
}

export function redactSensitiveText(input: string): string {
  const home = os.homedir();
  let out = input;
  if (home) {
    const escapedHome = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escapedHome, 'gi'), '<USERPROFILE>');
  }
  const user = os.userInfo().username;
  if (user && user.length >= 2) {
    const escapedUser = user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\\\Users\\\\${escapedUser}(?=\\\\|$)`, 'gi'), '\\Users\\<REDACTED>');
  }
  return out;
}

export function buildDiagnosticsReport(params: {
  appVersion: string;
  packaged: boolean;
  userData: PersistedUserData;
  updateState: UpdateState | null;
  displays: DiagnosticDisplayInfo[];
}): DiagnosticsReport {
  const mem = process.memoryUsage();
  const toMb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 10) / 10;
  const groups = params.userData.desktopGroups ?? [];
  const settings = params.userData.settings;

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    privacyNotice:
      'Generated locally by Kapsul. Contains no usernames, personal file paths, password hashes, or telemetry.',
    app: {
      version: params.appVersion,
      packaged: params.packaged,
      installMode: params.updateState?.installMode ?? 'unknown',
      electron: process.versions.electron || 'unknown',
      chrome: process.versions.chrome || 'unknown',
      node: process.versions.node || 'unknown',
      v8: process.versions.v8 || 'unknown',
    },
    os: {
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      totalMemMb: toMb(os.totalmem()),
      freeMemMb: toMb(os.freemem()),
      cpuCount: os.cpus().length,
      uptimeSec: Math.round(os.uptime()),
    },
    processMemory: {
      rssMb: toMb(mem.rss),
      heapUsedMb: toMb(mem.heapUsed),
      heapTotalMb: toMb(mem.heapTotal),
    },
    displays: params.displays.map((d) => ({
      primary: Boolean(d.primary),
      width: d.width,
      height: d.height,
      workAreaWidth: d.workAreaWidth,
      workAreaHeight: d.workAreaHeight,
      scaleFactor: d.scaleFactor,
      rotation: d.rotation,
    })),
    settingsSummary: {
      language: settings.language,
      theme: settings.theme,
      desktopGroupsEnabled: Boolean(settings.desktopGroupsEnabled),
      desktopAutoWatch: Boolean(settings.autoWatchDesktop),
      antiScrambleEnabled: Boolean(settings.antiScrambleDesktop),
      folderWatchCount: settings.autoWatchFolder
        ? (settings.autoWatchFolderPaths?.length || (settings.autoWatchFolderPath ? 1 : 0))
        : 0,
      autoCheckUpdates: Boolean(settings.autoCheckUpdates),
      startWithWindows: Boolean(settings.launchAtStartup),
      uptimeNotifyEnabled: Boolean(settings.uptimeAlertsEnabled),
    },
    counts: {
      desktopGroups: groups.filter((g) => (g.kind ?? 'files') === 'files').length,
      privateGroups: groups.filter((g) => Boolean(g.passwordProtected)).length,
      todoWidgets: groups.filter((g) => g.kind === 'todo').length,
      weatherWidgets: groups.filter((g) => g.kind === 'weather').length,
      savedGroupProfiles: (params.userData.savedGroupProfiles ?? []).length,
      savedZoneProfiles: (params.userData.savedZoneProfiles ?? []).length,
      customFolderRules: (params.userData.customFolderRules ?? []).length,
      historyTransactions: (params.userData.history ?? []).length,
    },
    updater: {
      status: params.updateState?.status ?? 'idle',
      currentVersion: params.updateState?.currentVersion ?? params.appVersion,
      latestVersion: params.updateState?.release?.version ?? null,
    },
  };
}
