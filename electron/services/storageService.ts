import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type {
  AppCategoryId,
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
}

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
};

let customDataDir: string | null = null;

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
    };
  } catch {
    return {
      ...DEFAULT_DATA,
      categoryOverrides: {},
      favorites: [],
      customFolderRules: DEFAULT_CUSTOM_RULES.map((r) => ({ ...r, extensions: [...r.extensions] })),
      history: [],
      zoneSnapshots: [],
    };
  }
}

export async function saveUserData(data: PersistedUserData): Promise<void> {
  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const filePath = getDataFilePath();
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export async function setAppCategoryOverride(appId: string, category: AppCategoryId | null): Promise<PersistedUserData> {
  const data = await loadUserData();
  if (category === null) {
    delete data.categoryOverrides[appId];
  } else {
    data.categoryOverrides[appId] = category;
  }
  await saveUserData(data);
  return data;
}

export async function toggleAppFavorite(appId: string): Promise<PersistedUserData> {
  const data = await loadUserData();
  const idx = data.favorites.indexOf(appId);
  if (idx >= 0) {
    data.favorites.splice(idx, 1);
  } else {
    data.favorites.push(appId);
  }
  await saveUserData(data);
  return data;
}

export async function saveCustomFolderRules(rules: CustomFolderRule[]): Promise<PersistedUserData> {
  const data = await loadUserData();
  data.customFolderRules = rules;
  await saveUserData(data);
  return data;
}

export async function appendHistoryTransaction(tx: HistoryTransaction): Promise<PersistedUserData> {
  const data = await loadUserData();
  data.history = [tx, ...data.history].slice(0, 50);
  await saveUserData(data);
  return data;
}

export async function markHistoryUndone(transactionId: string): Promise<PersistedUserData> {
  const data = await loadUserData();
  const target = data.history.find((t) => t.id === transactionId);
  if (target) {
    target.undone = true;
  }
  await saveUserData(data);
  return data;
}

export async function appendZoneSnapshot(snapshot: DesktopZoneSnapshot): Promise<PersistedUserData> {
  const data = await loadUserData();
  data.zoneSnapshots = [snapshot, ...data.zoneSnapshots].slice(0, 20);
  await saveUserData(data);
  return data;
}

export async function markZoneSnapshotRestored(snapshotId: string): Promise<PersistedUserData> {
  const data = await loadUserData();
  const target = data.zoneSnapshots.find((s) => s.id === snapshotId);
  if (target) {
    target.restored = true;
  }
  await saveUserData(data);
  return data;
}

