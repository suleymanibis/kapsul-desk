import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { sanitizeGroupAppearancePatch } from '../../shared/groupAppearance';
import type {
  ActiveZoneProfile,
  AppCategoryId,
  AppSettings,
  AutoWatchEvent,
  CustomFolderRule,
  DesktopGroupProfileSlot,
  DesktopGroupWindow,
  DesktopZoneDef,
  DesktopZoneSnapshot,
  FolderAutoWatchEvent,
  HistoryTransaction,
  KapsulBackupPayload,
  NamedDesktopGroupProfile,
  NamedZoneProfile,
  ZonePatternId,
  ZoneVisualStyle,
} from '../../shared/types';

export interface PersistedUserData {
  categoryOverrides: Record<string, AppCategoryId>;
  favorites: string[];
  palettePinnedApps: string[] | null;
  customFolderRules: CustomFolderRule[];
  history: HistoryTransaction[];
  zoneSnapshots: DesktopZoneSnapshot[];
  settings: AppSettings;
  activeZoneProfile: ActiveZoneProfile | null;
  savedZoneProfiles: NamedZoneProfile[];
  savedGroupProfiles: NamedDesktopGroupProfile[];
  desktopGroups: DesktopGroupWindow[];
  autoWatchEvents: AutoWatchEvent[];
  folderWatchEvents: FolderAutoWatchEvent[];
  lastJunkCleanedAt?: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  autoWatchDesktop: false,
  autoWatchDelayMs: 2000,
  autoWatchFolder: false,
  autoWatchFolderPath: '',
  autoWatchFolderPaths: [],
  autoWatchFolderMode: 'smart-category',
  autoWatchFolderPrefixNumbers: false,
  antiScrambleDesktop: false,
  desktopGroupsEnabled: false,
  desktopGroupsGridSnap: true,
  desktopContextMenuEnabled: false,
  minimizeToTray: false,
  launchAtStartup: false,
  defaultCleanMode: 'trash',
  autoCheckUpdates: false,
  updateCheckPrompted: false,
  skippedUpdateVersion: null,
  globalPaletteShortcut: false,
  uptimeAlertsEnabled: false,
  uptimeThresholdHours: 4,
  uptimeMaxNotifications: 3,
  uptimeIntervalMinutes: 30,
  onboardingCompleted: false,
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
  palettePinnedApps: null,
  customFolderRules: DEFAULT_CUSTOM_RULES,
  history: [],
  zoneSnapshots: [],
  settings: DEFAULT_SETTINGS,
  activeZoneProfile: null,
  savedZoneProfiles: [],
  savedGroupProfiles: [],
  desktopGroups: [],
  autoWatchEvents: [],
  folderWatchEvents: [],
  lastJunkCleanedAt: null,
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
    const raw = (await fs.readFile(filePath, 'utf-8')).replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw) as Partial<PersistedUserData>;
    return {
      categoryOverrides: parsed.categoryOverrides ?? {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      palettePinnedApps: Array.isArray(parsed.palettePinnedApps)
        ? Array.from(
            new Set(
              parsed.palettePinnedApps.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            )
          ).slice(0, 24)
        : null,
      customFolderRules: Array.isArray(parsed.customFolderRules)
        ? parsed.customFolderRules
        : DEFAULT_CUSTOM_RULES.map((r) => ({ ...r, extensions: [...r.extensions] })),
      history: Array.isArray(parsed.history) ? parsed.history : [],
      zoneSnapshots: Array.isArray(parsed.zoneSnapshots) ? parsed.zoneSnapshots : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        updateCheckPrompted:
          typeof parsed.settings?.updateCheckPrompted === 'boolean'
            ? parsed.settings.updateCheckPrompted
            : parsed.settings?.onboardingCompleted === true,
      },
      activeZoneProfile: parsed.activeZoneProfile ?? null,
      savedZoneProfiles: Array.isArray(parsed.savedZoneProfiles) ? parsed.savedZoneProfiles : [],
      savedGroupProfiles: Array.isArray(parsed.savedGroupProfiles) ? parsed.savedGroupProfiles : [],
      desktopGroups: Array.isArray(parsed.desktopGroups) ? parsed.desktopGroups : [],
      autoWatchEvents: Array.isArray(parsed.autoWatchEvents) ? parsed.autoWatchEvents : [],
      folderWatchEvents: Array.isArray(parsed.folderWatchEvents) ? parsed.folderWatchEvents : [],
      lastJunkCleanedAt:
        typeof parsed.lastJunkCleanedAt === 'string' && parsed.lastJunkCleanedAt.trim()
          ? parsed.lastJunkCleanedAt
          : null,
    };
  } catch {
    return {
      ...DEFAULT_DATA,
      categoryOverrides: {},
      favorites: [],
      palettePinnedApps: null,
      customFolderRules: DEFAULT_CUSTOM_RULES.map((r) => ({ ...r, extensions: [...r.extensions] })),
      history: [],
      zoneSnapshots: [],
      settings: { ...DEFAULT_SETTINGS },
      activeZoneProfile: null,
      savedZoneProfiles: [],
      savedGroupProfiles: [],
      desktopGroups: [],
      autoWatchEvents: [],
      folderWatchEvents: [],
      lastJunkCleanedAt: null,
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
  return updateHistoryTransactionState(transactionId, true);
}

export async function markHistoryRedone(transactionId: string): Promise<PersistedUserData> {
  return updateHistoryTransactionState(transactionId, false);
}

export async function updateHistoryTransactionState(
  transactionId: string,
  undone: boolean,
  updatedMoves?: Array<{ from: string; to: string }>
): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    const target = data.history.find((t) => t.id === transactionId);
    if (target) {
      target.undone = undone;
      if (updatedMoves) {
        target.moves = updatedMoves;
      }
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

export async function listSavedZoneProfiles(): Promise<NamedZoneProfile[]> {
  const data = await loadUserData();
  return data.savedZoneProfiles;
}

export async function saveNamedZoneProfile(input: {
  id?: string;
  name: string;
  patternId: ZonePatternId;
  zones: DesktopZoneDef[];
  style: ZoneVisualStyle;
  manualOverrides: Record<string, string>;
}): Promise<{ profile: NamedZoneProfile; profiles: NamedZoneProfile[] }> {
  const cleanName = input.name.trim().slice(0, 48);
  if (!cleanName) {
    throw new Error('Profil adı boş olamaz.');
  }
  return mutateUserData((data) => {
    const now = new Date().toISOString();
    const normName = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
    const existingById = input.id ? data.savedZoneProfiles.find((p) => p.id === input.id) : undefined;
    const existingByName = !existingById
      ? data.savedZoneProfiles.find((p) => normName(p.name) === normName(cleanName))
      : undefined;
    const target = existingById ?? existingByName;

    const clonedZones = input.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }));
    const clonedStyle: ZoneVisualStyle = { ...input.style };
    const clonedOverrides: Record<string, string> = { ...input.manualOverrides };

    if (target) {
      target.name = cleanName;
      target.patternId = input.patternId;
      target.zones = clonedZones;
      target.style = clonedStyle;
      target.manualOverrides = clonedOverrides;
      target.updatedAt = now;
      return { profile: target, profiles: data.savedZoneProfiles };
    }

    const created: NamedZoneProfile = {
      id: `zprof-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      patternId: input.patternId,
      zones: clonedZones,
      style: clonedStyle,
      manualOverrides: clonedOverrides,
      createdAt: now,
      updatedAt: now,
    };
    data.savedZoneProfiles = [created, ...data.savedZoneProfiles].slice(0, 20);
    return { profile: created, profiles: data.savedZoneProfiles };
  });
}

export async function deleteNamedZoneProfile(profileId: string): Promise<NamedZoneProfile[]> {
  return mutateUserData((data) => {
    data.savedZoneProfiles = data.savedZoneProfiles.filter((p) => p.id !== profileId);
    if (data.activeZoneProfile?.profileId === profileId) {
      data.activeZoneProfile = {
        ...data.activeZoneProfile,
        profileId: null,
        profileName: null,
      };
    }
    return data.savedZoneProfiles;
  });
}

export async function appendFolderWatchEventsBatch(
  events: FolderAutoWatchEvent[]
): Promise<FolderAutoWatchEvent[]> {
  if (events.length === 0) {
    return (await loadUserData()).folderWatchEvents;
  }
  return mutateUserData((data) => {
    data.folderWatchEvents = [...events.slice().reverse(), ...data.folderWatchEvents].slice(0, 30);
    return data.folderWatchEvents;
  });
}

export async function applyImportedBackup(payload: KapsulBackupPayload): Promise<PersistedUserData> {
  return mutateUserData((data) => {
    data.settings = {
      ...data.settings,
      ...payload.settings,
      // Explicitly keep machine-specific settings intact
      autoWatchFolderPath: data.settings.autoWatchFolderPath,
      skippedUpdateVersion: data.settings.skippedUpdateVersion,
    };
    data.customFolderRules = payload.customFolderRules.map((r) => ({
      ...r,
      extensions: [...r.extensions],
    }));
    data.categoryOverrides = { ...payload.categoryOverrides };
    data.favorites = [...payload.favorites];
    if (payload.palettePinnedApps !== undefined) {
      data.palettePinnedApps = Array.isArray(payload.palettePinnedApps)
        ? Array.from(new Set(payload.palettePinnedApps)).slice(0, 24)
        : null;
    }
    data.savedZoneProfiles = payload.savedZoneProfiles.map((p) => ({
      ...p,
      zones: p.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] })),
      style: { ...p.style },
      manualOverrides: { ...p.manualOverrides },
    }));
    if (Array.isArray(payload.savedGroupProfiles)) {
      data.savedGroupProfiles = payload.savedGroupProfiles.map((p) => ({
        ...p,
        groups: p.groups.map((g) => ({
          ...g,
          matchGroups: [...g.matchGroups],
          ...(Array.isArray(g.pinnedItemKeys) && g.pinnedItemKeys.length > 0
            ? { pinnedItemKeys: [...g.pinnedItemKeys] }
            : {}),
          ...(g.weatherConfig ? { weatherConfig: { ...g.weatherConfig } } : {}),
        })),
      }));
    }
    return data;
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

export async function saveDesktopGroups(groups: DesktopGroupWindow[]): Promise<DesktopGroupWindow[]> {
  return mutateUserData((data) => {
    data.desktopGroups = groups;
    return data.desktopGroups;
  });
}

export async function updateDesktopGroups(
  updater: (groups: DesktopGroupWindow[]) => DesktopGroupWindow[] | Promise<DesktopGroupWindow[]>
): Promise<DesktopGroupWindow[]> {
  return mutateUserData(async (data) => {
    data.desktopGroups = await updater(data.desktopGroups);
    return data.desktopGroups;
  });
}

export async function clearHistoryLog(): Promise<void> {
  await mutateUserData((data) => {
    data.history = [];
  });
}

export async function recordLastJunkCleanedAt(iso?: string): Promise<void> {
  const timestamp =
    typeof iso === 'string' && iso.trim() && !Number.isNaN(Date.parse(iso))
      ? iso
      : new Date().toISOString();
  await mutateUserData((data) => {
    data.lastJunkCleanedAt = timestamp;
  });
}

export async function savePalettePinnedApps(appIds: string[] | null): Promise<string[] | null> {
  return mutateUserData((data) => {
    if (appIds === null) {
      data.palettePinnedApps = null;
      return null;
    }
    const clean = Array.from(
      new Set(appIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, 24);
    data.palettePinnedApps = clean;
    return clean;
  });
}

export async function listSavedGroupProfiles(): Promise<NamedDesktopGroupProfile[]> {
  const data = await loadUserData();
  return data.savedGroupProfiles;
}

export async function saveNamedGroupProfile(input: {
  id?: string;
  name: string;
  groups: DesktopGroupProfileSlot[];
}): Promise<{ profile: NamedDesktopGroupProfile; profiles: NamedDesktopGroupProfile[] }> {
  const cleanName = input.name.trim().slice(0, 48);
  if (!cleanName) {
    throw new Error('Profil adı boş olamaz.');
  }
  if (!Array.isArray(input.groups) || input.groups.length === 0) {
    throw new Error('Profilde en az bir grup bulunmalıdır.');
  }
  const clonedGroups: DesktopGroupProfileSlot[] = input.groups.slice(0, 7).map((g) => {
    const kind = g.kind === 'todo' || g.kind === 'weather' ? g.kind : 'files';
    const pinnedItemKeys = Array.isArray(g.pinnedItemKeys)
      ? Array.from(
          new Set(
            g.pinnedItemKeys
              .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
              .map((k) => k.trim().toLowerCase())
          )
        ).slice(0, 200)
      : undefined;
    const weatherConfig =
      kind === 'weather' && g.weatherConfig
        ? (() => {
            const consent = g.weatherConfig.autoLocationConsent === true;
            const mode = g.weatherConfig.mode === 'auto' && consent ? ('auto' as const) : ('manual' as const);
            return {
              mode,
              ...(consent ? { autoLocationConsent: true } : { autoLocationConsent: false }),
              city: (g.weatherConfig.city || '').trim().slice(0, 80),
              ...(g.weatherConfig.country
                ? { country: g.weatherConfig.country.trim().slice(0, 60) }
                : {}),
              ...(Number.isFinite(g.weatherConfig.latitude)
                ? { latitude: g.weatherConfig.latitude }
                : {}),
              ...(Number.isFinite(g.weatherConfig.longitude)
                ? { longitude: g.weatherConfig.longitude }
                : {}),
              unit: g.weatherConfig.unit === 'f' ? ('f' as const) : ('c' as const),
            };
          })()
        : undefined;
    return {
      title: (g.title || 'Grup').trim().slice(0, 48) || 'Grup',
      kind,
      color: /^#[0-9a-f]{6}$/i.test(g.color || '') ? g.color : '#6b8cae',
      bgOpacity: Math.max(0.15, Math.min(0.95, Number(g.bgOpacity) || 0.72)),
      ...sanitizeGroupAppearancePatch(g),
      ...(g.locked ? { locked: true } : {}),
      ...(g.collapsed ? { collapsed: true } : {}),
      xPct: Math.max(0, Math.min(92, Number(g.xPct) || 2)),
      yPct: Math.max(0, Math.min(92, Number(g.yPct) || 3)),
      wPct: Math.max(12, Math.min(96, Number(g.wPct) || 28)),
      hPct: Math.max(14, Math.min(96, Number(g.hPct) || 40)),
      matchGroups: Array.isArray(g.matchGroups) ? [...g.matchGroups] : [],
      isFallback: g.isFallback ? true : undefined,
      ...(pinnedItemKeys && pinnedItemKeys.length > 0 ? { pinnedItemKeys } : {}),
      ...(weatherConfig ? { weatherConfig } : {}),
    };
  });

  return mutateUserData((data) => {
    const now = new Date().toISOString();
    const normName = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
    const existingById = input.id ? data.savedGroupProfiles.find((p) => p.id === input.id) : undefined;
    const existingByName = !existingById
      ? data.savedGroupProfiles.find((p) => normName(p.name) === normName(cleanName))
      : undefined;
    const target = existingById ?? existingByName;

    if (target) {
      target.name = cleanName;
      target.groups = clonedGroups;
      target.updatedAt = now;
      return { profile: target, profiles: data.savedGroupProfiles };
    }

    const created: NamedDesktopGroupProfile = {
      id: `gprof-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      groups: clonedGroups,
      createdAt: now,
      updatedAt: now,
    };
    data.savedGroupProfiles = [created, ...data.savedGroupProfiles].slice(0, 20);
    return { profile: created, profiles: data.savedGroupProfiles };
  });
}

export async function deleteNamedGroupProfile(profileId: string): Promise<NamedDesktopGroupProfile[]> {
  return mutateUserData((data) => {
    data.savedGroupProfiles = data.savedGroupProfiles.filter((p) => p.id !== profileId);
    return data.savedGroupProfiles;
  });
}


