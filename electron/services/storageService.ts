import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type {
  ActiveZoneProfile,
  AppCategoryId,
  AppSettings,
  AutoWatchEvent,
  CustomFolderRule,
  DesktopZoneSnapshot,
  HistoryTransaction,
} from '../../shared/types';

export interface PersistedUserData {
  categoryOverrides: Record<string, AppCategoryId>;
  favorites: string[];
  customFolderRules: CustomFolderRule[];
  history: HistoryTransaction[];
  zoneSnapshots: DesktopZoneSnapshot[];
  settings: AppSettings;
  activeZoneProfile: ActiveZoneProfile | null;
  autoWatchEvents: AutoWatchEvent[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'tr',
  autoWatchDesktop: false,
  autoWatchDelayMs: 2000,
  minimizeToTray: false,
  launchAtStartup: false,
  defaultCleanMode: 'trash',
  autoCheckUpdates: true,
  skippedUpdateVersion: null,
};

const DEFAULT_CUSTOM_RULES: CustomFolderRule[] = [
  {
    id: 'rule-design',
    folderName: 'Tasarim_Kaynaklari',
    extensions: ['fig', 'psd', 'ai', 'xd', 'sketch', 'svg', 'eps', 'blend'],
    enabled: true,
  },
  {
    id: 'rule-data',
    folderName: 'Veri_ve_Tablolar',
    extensions: ['csv', 'xlsx', 'xls', 'sql', 'sqlite', 'db', 'parquet', 'json'],
    enabled: true,
  },
  {
    id: 'rule-docs',
    folderName: 'Belgeler_ve_PDF',
    extensions: ['pdf', 'docx', 'doc', 'pptx', 'txt', 'md', 'rtf'],
    enabled: true,
  },
  {
    id: 'rule-media',
    folderName: 'Medya_Dosyalari',
    extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'mkv', 'mov', 'mp3', 'wav'],
    enabled: true,
  },
];

const DEFAULT_DATA: PersistedUserData = {
  categoryOverrides: {},
  favorites: [],
  customFolderRules: DEFAULT_CUSTOM_RULES,
  history: [],
  zoneSnapshots: [],
  settings: DEFAULT_SETTINGS,
  activeZoneProfile: null,
  autoWatchEvents: [],
};

let customDataDir: string | null = null;
let stateWriteChain: Promise<unknown> = Promise.resolve();

function withStateLock<T>(task: () => Promise<T>): Promise<T> {
  const run = stateWriteChain.then(task, task);
  stateWriteChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function setDataDir(dir: string): void {
  customDataDir = dir;
}

export function getDataDir(): string {
  if (customDataDir) return customDataDir;
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'kapsul-desk');
}

function getDataFilePath(): string {
  return path.join(getDataDir(), 'state.json');
}

export async function loadUserData(): Promise<PersistedUserData> {
  const filePath = getDataFilePath();
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedUserData>;
    return {
      categoryOverrides: parsed.categoryOverrides ?? {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      customFolderRules:
        Array.isArray(parsed.customFolderRules) && parsed.customFolderRules.length > 0
          ? parsed.customFolderRules
          : DEFAULT_CUSTOM_RULES,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      zoneSnapshots: Array.isArray(parsed.zoneSnapshots) ? parsed.zoneSnapshots : [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      activeZoneProfile: parsed.activeZoneProfile ?? null,
      autoWatchEvents: Array.isArray(parsed.autoWatchEvents) ? parsed.autoWatchEvents : [],
    };
  } catch {
    return {
      ...DEFAULT_DATA,
      categoryOverrides: {},
      favorites: [],
      customFolderRules: DEFAULT_CUSTOM_RULES.map((r) => ({ ...r, extensions: [...r.extensions] })),
      history: [],
      zoneSnapshots: [],
      settings: { ...DEFAULT_SETTINGS },
      activeZoneProfile: null,
      autoWatchEvents: [],
    };
  }
}

export async function saveUserData(data: PersistedUserData): Promise<void> {
  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const filePath = getDataFilePath();
  const tempPath = path.join(dir, `state.${crypto.randomBytes(4).toString('hex')}.tmp`);
  const payload = JSON.stringify(data, null, 2);
  try {
    await fs.writeFile(tempPath, payload, 'utf-8');
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function mutateUserData<T>(fn: (data: PersistedUserData) => T | Promise<T>): Promise<T> {
  return withStateLock(async () => {
    const data = await loadUserData();
    const result = await fn(data);
    await saveUserData(data);
    return result;
  });
}

export async function setAppCategoryOverride(appId: string, category: AppCategoryId | null): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    if (category === null) {
      delete data.categoryOverrides[appId];
    } else {
      data.categoryOverrides[appId] = category;
    }
    return data;
  });
}

export async function toggleAppFavorite(appId: string): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    const idx = data.favorites.indexOf(appId);
    if (idx >= 0) {
      data.favorites.splice(idx, 1);
    } else {
      data.favorites.push(appId);
    }
    return data;
  });
}

export async function saveCustomFolderRules(rules: CustomFolderRule[]): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    data.customFolderRules = rules;
    return data;
  });
}

export async function appendHistoryTransaction(tx: HistoryTransaction): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    data.history = [tx, ...data.history].slice(0, 50);
    return data;
  });
}

export async function markHistoryUndone(transactionId: string): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    const target = data.history.find((t) => t.id === transactionId);
    if (target) {
      target.undone = true;
    }
    return data;
  });
}

export async function appendZoneSnapshot(snapshot: DesktopZoneSnapshot): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    data.zoneSnapshots = [snapshot, ...data.zoneSnapshots].slice(0, 20);
    return data;
  });
}

export async function markZoneSnapshotRestored(snapshotId: string): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    const target = data.zoneSnapshots.find((s) => s.id === snapshotId);
    if (target) {
      target.restored = true;
    }
    return data;
  });
}

export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  return mutateUserData((data) => {
    data.settings = { ...data.settings, ...patch };
    return data.settings;
  });
}

export async function saveActiveZoneProfile(profile: ActiveZoneProfile): Promise<void> {
  await mutateUserData((data) => {
    data.activeZoneProfile = profile;
  });
}

export async function appendAutoWatchEvent(ev: AutoWatchEvent): Promise<AutoWatchEvent[]> {
  return appendAutoWatchEventsBatch([ev]);
}

export async function appendAutoWatchEventsBatch(events: AutoWatchEvent[]): Promise<AutoWatchEvent[]> {
  if (events.length === 0) {
    return (await loadUserData()).autoWatchEvents;
  }
  return mutateUserData((data) => {
    data.autoWatchEvents = [...events.slice().reverse(), ...data.autoWatchEvents].slice(0, 30);
    return data.autoWatchEvents;
  });
}

export async function resetCategoryOverrides(): Promise<void> {
  await mutateUserData((data) => {
    data.categoryOverrides = {};
  });
}

export async function clearHistoryLog(): Promise<void> {
  await mutateUserData((data) => {
    data.history = [];
  });
}


