import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getDataDir } from '../storageService';
import { getKnownWindowsPaths } from '../windowsPaths';
import type { JunkCategoryId } from '../../../shared/types';
import type { CleanerActionSpec, CleanerRuleDefinition, CustomCleanerJsonRule } from './cleanerTypes';
import { isProtectedPath, isSafeRegexPattern } from './cleanerSafety';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;

interface DiscoveredBrowserProfile {
  browserLabel: string;
  profileDir: string;
  kind: 'chromium' | 'firefox';
}

async function discoverChromiumProfiles(
  localAppData: string
): Promise<DiscoveredBrowserProfile[]> {
  const browsers: Array<{ label: string; userDataDir: string; flat?: boolean }> = [
    { label: 'Chrome', userDataDir: path.join(localAppData, 'Google', 'Chrome', 'User Data') },
    { label: 'Edge', userDataDir: path.join(localAppData, 'Microsoft', 'Edge', 'User Data') },
    { label: 'Brave', userDataDir: path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data') },
    { label: 'Vivaldi', userDataDir: path.join(localAppData, 'Vivaldi', 'User Data') },
    { label: 'Opera', userDataDir: path.join(localAppData, 'Opera Software', 'Opera Stable'), flat: true },
    { label: 'Opera GX', userDataDir: path.join(localAppData, 'Opera Software', 'Opera GX Stable'), flat: true },
  ];

  const profiles: DiscoveredBrowserProfile[] = [];
  for (const b of browsers) {
    if (b.flat) {
      try {
        await fs.access(b.userDataDir);
        profiles.push({ browserLabel: b.label, profileDir: b.userDataDir, kind: 'chromium' });
      } catch {
        // not installed
      }
      continue;
    }
    try {
      const entries = await fs.readdir(b.userDataDir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && (e.name === 'Default' || /^Profile \d+$/i.test(e.name))) {
          profiles.push({
            browserLabel: b.label,
            profileDir: path.join(b.userDataDir, e.name),
            kind: 'chromium',
          });
        }
      }
    } catch {
      // not installed
    }
  }
  return profiles;
}

async function discoverFirefoxProfiles(
  localAppData: string,
  appData: string
): Promise<{ cacheProfiles: DiscoveredBrowserProfile[]; roamingProfiles: DiscoveredBrowserProfile[] }> {
  const cacheProfiles: DiscoveredBrowserProfile[] = [];
  const roamingProfiles: DiscoveredBrowserProfile[] = [];

  const bases = [
    { label: 'Firefox', local: path.join(localAppData, 'Mozilla', 'Firefox', 'Profiles'), roaming: path.join(appData, 'Mozilla', 'Firefox', 'Profiles') },
    { label: 'LibreWolf', local: path.join(localAppData, 'LibreWolf', 'Profiles'), roaming: path.join(appData, 'LibreWolf', 'Profiles') },
    { label: 'Waterfox', local: path.join(localAppData, 'Waterfox', 'Profiles'), roaming: path.join(appData, 'Waterfox', 'Profiles') },
  ];

  for (const b of bases) {
    try {
      const localEntries = await fs.readdir(b.local, { withFileTypes: true });
      for (const e of localEntries) {
        if (e.isDirectory()) {
          cacheProfiles.push({ browserLabel: b.label, profileDir: path.join(b.local, e.name), kind: 'firefox' });
        }
      }
    } catch {
      // not installed
    }
    try {
      const roamingEntries = await fs.readdir(b.roaming, { withFileTypes: true });
      for (const e of roamingEntries) {
        if (e.isDirectory()) {
          roamingProfiles.push({ browserLabel: b.label, profileDir: path.join(b.roaming, e.name), kind: 'firefox' });
        }
      }
    } catch {
      // not installed
    }
  }

  return { cacheProfiles, roamingProfiles };
}

async function discoverSteamCommonRedistDirs(): Promise<string[]> {
  const steamCandidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'),
    'D:\\Steam',
    'D:\\SteamLibrary',
    'E:\\SteamLibrary',
  ];

  const libraryRoots = new Set<string>();
  for (const base of steamCandidates) {
    try {
      await fs.access(path.join(base, 'steamapps'));
      libraryRoots.add(base);
      const vdfPath = path.join(base, 'steamapps', 'libraryfolders.vdf');
      const raw = await fs.readFile(vdfPath, 'utf-8').catch(() => '');
      const rx = /"path"\s+"([^"]+)"/gi;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(raw)) !== null) {
        const libPath = m[1].replace(/\\\\/g, '\\');
        if (libPath) libraryRoots.add(libPath);
      }
    } catch {
      // not present
    }
  }

  const redistDirs: string[] = [];
  for (const lib of libraryRoots) {
    const commonDir = path.join(lib, 'steamapps', 'common');
    let games;
    try {
      games = await fs.readdir(commonDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const g of games) {
      if (!g.isDirectory()) continue;
      const redistPath = path.join(commonDir, g.name, '_CommonRedist');
      try {
        const st = await fs.stat(redistPath);
        if (st.isDirectory()) redistDirs.push(redistPath);
      } catch {
        // no _CommonRedist
      }
    }
  }

  return redistDirs;
}

/**
 * Expands %ENVVAR% placeholders safely inside user-defined custom JSON cleaner rules.
 */
function expandEnvPath(rawPath: string): string {
  const home = os.homedir();
  const map: Record<string, string> = {
    USERPROFILE: home,
    HOME: home,
    LOCALAPPDATA: process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
    APPDATA: process.env.APPDATA || path.join(home, 'AppData', 'Roaming'),
    TEMP: process.env.TEMP || path.join(home, 'AppData', 'Local', 'Temp'),
    TMP: process.env.TMP || process.env.TEMP || path.join(home, 'AppData', 'Local', 'Temp'),
    PROGRAMDATA: process.env.ProgramData || 'C:\\ProgramData',
  };
  return rawPath.replace(/%([A-Z0-9_]+)%/gi, (_, key: string) => map[key.toUpperCase()] ?? '');
}

/**
 * Loads optional user JSON cleaner rules from %APPDATA%/kapsul-desk/cleaners/*.json.
 * Every rule path is validated against isProtectedPath() before acceptance.
 */
export async function loadCustomCleanerRules(
  customDirOverride?: string
): Promise<{ byCategory: Map<JunkCategoryId, CleanerActionSpec[]>; loadedCount: number }> {
  const byCategory = new Map<JunkCategoryId, CleanerActionSpec[]>();
  let loadedCount = 0;

  const cleanersDir = customDirOverride || path.join(getDataDir(), 'cleaners');
  let entries;
  try {
    entries = await fs.readdir(cleanersDir, { withFileTypes: true });
  } catch {
    return { byCategory, loadedCount: 0 };
  }

  const VALID_CATEGORIES = new Set<JunkCategoryId>([
    'user-temp',
    'windows-temp',
    'browser-cache',
    'app-caches',
    'windows-logs',
    'thumbnail-cache',
    'crash-dumps',
    'sqlite-vacuum',
    'explorer-mru',
    'old-installers',
    'empty-folders',
    'dev-caches',
    'gamer-caches',
  ]);

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    try {
      const raw = await fs.readFile(path.join(cleanersDir, entry.name), 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      const items: CustomCleanerJsonRule[] = Array.isArray(parsed)
        ? (parsed as CustomCleanerJsonRule[])
        : [parsed as CustomCleanerJsonRule];

      for (const rule of items) {
        if (!rule || typeof rule !== 'object' || typeof rule.path !== 'string') continue;
        if (rule.path.includes('\0')) continue;
        // Reject unknown %ENV% placeholders instead of collapsing them to empty strings
        let hasUnknownEnv = false;
        const expanded = rule.path
          .replace(/%([A-Z0-9_]+)%/gi, (full, key: string) => {
            const val = expandEnvPath(full);
            if (!val) {
              hasUnknownEnv = true;
              return '';
            }
            return val;
          })
          .trim();
        if (hasUnknownEnv || !expanded || !path.isAbsolute(expanded) || isProtectedPath(expanded)) continue;
        const targetCat: JunkCategoryId =
          rule.targetCategoryId && VALID_CATEGORIES.has(rule.targetCategoryId)
            ? rule.targetCategoryId
            : 'app-caches';

        let regex: RegExp | undefined;
        let nregex: RegExp | undefined;
        if (rule.regex !== undefined) {
          if (typeof rule.regex !== 'string' || !isSafeRegexPattern(rule.regex)) continue;
          regex = new RegExp(rule.regex, 'i');
        }
        if (rule.nregex !== undefined) {
          if (typeof rule.nregex !== 'string' || !isSafeRegexPattern(rule.nregex)) continue;
          nregex = new RegExp(rule.nregex, 'i');
        }

        let globPattern: string | undefined;
        if (typeof (rule as { globPattern?: unknown }).globPattern === 'string') {
          const rawGlob = ((rule as { globPattern?: string }).globPattern ?? '').trim();
          if (rawGlob.length > 120 || /[\\/\0]/.test(rawGlob)) continue;
          if (rawGlob) globPattern = rawGlob;
        }

        if (rule.search !== 'file' && rule.search !== 'glob' && rule.search !== 'walk.files') continue;
        if (
          rule.command !== 'delete' &&
          rule.command !== 'truncate' &&
          rule.command !== 'json-prune' &&
          rule.command !== 'ini-prune' &&
          rule.command !== 'sqlite-vacuum'
        ) {
          continue;
        }

        const safeJsonKeys = Array.isArray(rule.jsonKeys)
          ? rule.jsonKeys.filter(
              (k): k is string =>
                typeof k === 'string' &&
                k.trim().length > 0 &&
                !k.split('.').some((seg) => seg === '__proto__' || seg === 'constructor' || seg === 'prototype')
            )
          : undefined;
        if (rule.command === 'json-prune' && (!safeJsonKeys || safeJsonKeys.length === 0)) continue;

        const iniSection =
          typeof rule.iniSection === 'string' && rule.iniSection.trim() ? rule.iniSection.trim() : undefined;
        if (rule.command === 'ini-prune' && !iniSection) continue;

        const spec: CleanerActionSpec = {
          search: rule.search,
          command: rule.command,
          paths: [expanded],
          globPattern,
          label: typeof rule.label === 'string' && rule.label.trim() ? rule.label.trim() : entry.name,
          regex,
          nregex,
          minAgeMs:
            typeof rule.minAgeHours === 'number' && Number.isFinite(rule.minAgeHours) && rule.minAgeHours > 0
              ? rule.minAgeHours * 3600 * 1000
              : undefined,
          maxDepth:
            typeof rule.maxDepth === 'number' && Number.isFinite(rule.maxDepth)
              ? Math.max(1, Math.min(6, Math.floor(rule.maxDepth)))
              : 3,
          jsonKeys: safeJsonKeys && safeJsonKeys.length > 0 ? safeJsonKeys : undefined,
          iniSection,
          iniKey: typeof rule.iniKey === 'string' && rule.iniKey.trim() ? rule.iniKey.trim() : undefined,
        };

        const list = byCategory.get(targetCat) ?? [];
        list.push(spec);
        byCategory.set(targetCat, list);
        loadedCount++;
      }
    } catch {
      // Ignore malformed custom JSON file
    }
  }

  return { byCategory, loadedCount };
}

/**
 * Builds the full declarative CleanerRuleDefinition registry for the current Windows host.
 */
export async function buildCleanerDefinitions(): Promise<{
  definitions: CleanerRuleDefinition[];
  customRulesLoaded: number;
}> {
  const home = os.homedir();
  const known = getKnownWindowsPaths();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const localLow = path.join(home, 'AppData', 'LocalLow');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const userTemp = process.env.TEMP || path.join(localAppData, 'Temp');
  const winRoot = process.env.SystemRoot || 'C:\\Windows';
  const winTemp = path.join(winRoot, 'Temp');
  const explorerDir = path.join(localAppData, 'Microsoft', 'Windows', 'Explorer');
  const crashDumpsDir = path.join(localAppData, 'CrashDumps');
  const werQueueDir = path.join(localAppData, 'Microsoft', 'Windows', 'WER', 'ReportQueue');
  const werArchiveDir = path.join(localAppData, 'Microsoft', 'Windows', 'WER', 'ReportArchive');
  const d3dCacheDir = path.join(localAppData, 'D3DSCache');
  const recentDir = path.join(appData, 'Microsoft', 'Windows', 'Recent');
  const downloadsDir = known.downloads;
  const desktopDir = known.desktop;

  const [chromiumProfiles, firefoxDiscovery, steamRedistDirs, customRules] = await Promise.all([
    discoverChromiumProfiles(localAppData),
    discoverFirefoxProfiles(localAppData, appData),
    discoverSteamCommonRedistDirs(),
    loadCustomCleanerRules(),
  ]);

  // 1) Browser Cache Actions (grouped per browser for breakdown chips)
  const browserActions: CleanerActionSpec[] = [];
  const browserCacheByLabel = new Map<string, string[]>();
  for (const prof of chromiumProfiles) {
    const dirs = browserCacheByLabel.get(prof.browserLabel) ?? [];
    dirs.push(
      path.join(prof.profileDir, 'Cache', 'Cache_Data'),
      path.join(prof.profileDir, 'Code Cache'),
      path.join(prof.profileDir, 'GPUCache'),
      path.join(prof.profileDir, 'Service Worker', 'CacheStorage')
    );
    browserCacheByLabel.set(prof.browserLabel, dirs);
  }
  for (const prof of firefoxDiscovery.cacheProfiles) {
    const dirs = browserCacheByLabel.get(prof.browserLabel) ?? [];
    dirs.push(path.join(prof.profileDir, 'cache2', 'entries'), path.join(prof.profileDir, 'startupCache'));
    browserCacheByLabel.set(prof.browserLabel, dirs);
  }
  for (const [label, paths] of browserCacheByLabel.entries()) {
    browserActions.push({
      search: 'walk.files',
      command: 'delete',
      paths,
      maxDepth: 3,
      label,
    });
  }

  // 2) SQLite VACUUM Actions (lossless free-page compaction on browser DBs)
  const sqliteActions: CleanerActionSpec[] = [];
  const sqliteByLabel = new Map<string, string[]>();
  const CHROMIUM_SQLITE_DBS = ['History', 'Favicons', 'Web Data', 'Top Sites', 'Shortcuts', 'Network Action Predictor'];
  for (const prof of chromiumProfiles) {
    const files = sqliteByLabel.get(prof.browserLabel) ?? [];
    for (const dbName of CHROMIUM_SQLITE_DBS) {
      files.push(path.join(prof.profileDir, dbName));
    }
    sqliteByLabel.set(prof.browserLabel, files);
  }
  const FIREFOX_SQLITE_DBS = ['places.sqlite', 'favicons.sqlite', 'cookies.sqlite', 'formhistory.sqlite', 'content-prefs.sqlite'];
  for (const prof of firefoxDiscovery.roamingProfiles) {
    const files = sqliteByLabel.get(prof.browserLabel) ?? [];
    for (const dbName of FIREFOX_SQLITE_DBS) {
      files.push(path.join(prof.profileDir, dbName));
    }
    sqliteByLabel.set(prof.browserLabel, files);
  }
  for (const [label, paths] of sqliteByLabel.entries()) {
    sqliteActions.push({
      search: 'file',
      command: 'sqlite-vacuum',
      paths,
      label,
    });
  }

  // 3) Desktop App Cache Actions (Discord, Spotify, VS Code, Slack, Teams)
  const appCacheActions: CleanerActionSpec[] = [
    {
      label: 'Discord',
      search: 'walk.files',
      command: 'delete',
      paths: [
        path.join(appData, 'discord', 'Cache', 'Cache_Data'),
        path.join(appData, 'discord', 'Code Cache'),
        path.join(appData, 'discord', 'GPUCache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'Spotify',
      search: 'walk.files',
      command: 'delete',
      paths: [
        path.join(localAppData, 'Spotify', 'Data'),
        path.join(localAppData, 'Spotify', 'Storage'),
        path.join(localAppData, 'Spotify', 'Browser', 'Cache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'VS Code',
      search: 'walk.files',
      command: 'delete',
      paths: [
        path.join(appData, 'Code', 'Cache', 'Cache_Data'),
        path.join(appData, 'Code', 'CachedData'),
        path.join(appData, 'Code', 'Code Cache'),
        path.join(appData, 'Code', 'GPUCache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'Slack',
      search: 'walk.files',
      command: 'delete',
      paths: [
        path.join(appData, 'Slack', 'Cache', 'Cache_Data'),
        path.join(appData, 'Slack', 'Code Cache'),
        path.join(appData, 'Slack', 'GPUCache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'Microsoft Teams',
      search: 'walk.files',
      command: 'delete',
      paths: [
        path.join(appData, 'Microsoft', 'Teams', 'Cache'),
        path.join(appData, 'Microsoft', 'Teams', 'Code Cache'),
        path.join(appData, 'Microsoft', 'Teams', 'GPUCache'),
      ],
      maxDepth: 3,
    },
  ];

  // 4) Windows & App Log Actions (truncate / delete old .log files)
  const windowsLogActions: CleanerActionSpec[] = [
    {
      label: 'Temp Logs',
      search: 'walk.files',
      command: 'truncate',
      paths: [userTemp],
      regex: /\.log$/i,
      minAgeMs: ONE_DAY_MS,
      maxDepth: 2,
    },
    {
      label: 'VS Code Logs',
      search: 'walk.files',
      command: 'delete',
      paths: [path.join(appData, 'Code', 'logs')],
      regex: /\.log$/i,
      minAgeMs: SEVEN_DAYS_MS,
      maxDepth: 3,
    },
    {
      label: 'Windows Update / CBS Logs',
      search: 'walk.files',
      command: 'truncate',
      paths: [path.join(winRoot, 'Logs', 'CBS'), path.join(winRoot, 'Logs', 'DISM')],
      regex: /\.log$/i,
      minAgeMs: SEVEN_DAYS_MS,
      maxDepth: 1,
    },
  ];

  // 5) Explorer MRU & History (Winreg allowlisted MRU keys + Recent .lnk)
  const explorerMruActions: CleanerActionSpec[] = [
    {
      label: 'RunMRU',
      search: 'winreg',
      command: 'winreg-delete',
      regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU',
    },
    {
      label: 'TypedPaths',
      search: 'winreg',
      command: 'winreg-delete',
      regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths',
    },
    {
      label: 'Search History',
      search: 'winreg',
      command: 'winreg-delete',
      regPath: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\WordWheelQuery',
    },
    {
      label: 'Recent Shortcuts',
      search: 'walk.files',
      command: 'delete',
      paths: [recentDir],
      regex: /\.lnk$/i,
      maxDepth: 1,
    },
  ];

  const definitions: CleanerRuleDefinition[] = [
    {
      id: 'user-temp',
      group: 'standard',
      title: 'Kullanıcı Geçici Dosyaları (%TEMP%)',
      description: '24 saatten eski geçici uygulama dosyaları. Aktif çalışan dosyalar atlanır.',
      risk: 'safe',
      defaultSelected: true,
      actions: [
        {
          search: 'walk.files',
          command: 'delete',
          paths: [userTemp],
          nregex: /\.log$/i, // .log handled cleanly by windows-logs truncate rule
          minAgeMs: ONE_DAY_MS,
          maxDepth: 4,
        },
      ],
    },
    {
      id: 'browser-cache',
      group: 'standard',
      title: 'Tarayıcı Önbellekleri',
      description: 'Chrome, Edge, Brave, Opera, Vivaldi ve Firefox disk önbelleği. Oturumlar, çerezler ve yer imleri korunur.',
      risk: 'safe',
      defaultSelected: true,
      runningProcesses: [
        { exe: 'chrome.exe', displayName: 'Chrome' },
        { exe: 'msedge.exe', displayName: 'Edge' },
        { exe: 'brave.exe', displayName: 'Brave' },
        { exe: 'opera.exe', displayName: 'Opera' },
        { exe: 'vivaldi.exe', displayName: 'Vivaldi' },
        { exe: 'firefox.exe', displayName: 'Firefox' },
      ],
      actions: browserActions,
    },
    {
      id: 'app-caches',
      group: 'standard',
      title: 'Masaüstü Uygulama Önbellekleri',
      description: 'Discord, Spotify, VS Code, Slack ve Teams disk/GPU önbellekleri. Oturum ve ayarlar korunur.',
      risk: 'safe',
      defaultSelected: true,
      runningProcesses: [
        { exe: 'discord.exe', displayName: 'Discord' },
        { exe: 'spotify.exe', displayName: 'Spotify' },
        { exe: 'code.exe', displayName: 'VS Code' },
        { exe: 'slack.exe', displayName: 'Slack' },
        { exe: 'ms-teams.exe', displayName: 'Teams' },
      ],
      actions: appCacheActions,
    },
    {
      id: 'windows-temp',
      group: 'standard',
      title: 'Windows Sistem Temp',
      description: 'C:\\Windows\\Temp klasöründeki 24 saatten eski geçici sistem dosyaları.',
      risk: 'safe',
      defaultSelected: true,
      actions: [
        {
          search: 'walk.files',
          command: 'delete',
          paths: [winTemp],
          minAgeMs: ONE_DAY_MS,
          maxDepth: 3,
        },
      ],
    },
    {
      id: 'windows-logs',
      group: 'standard',
      title: 'Sistem ve Uygulama Günlükleri',
      description: 'Eski .log dosyaları sıfırlanır (truncate) veya temizlenir; çalışan servisler etkilenmez.',
      risk: 'safe',
      defaultSelected: true,
      actions: windowsLogActions,
    },
    {
      id: 'crash-dumps',
      group: 'standard',
      title: 'Çökme Dökümleri & Shader Önbelleği',
      description: 'CrashDumps, WER hata raporları ve eski Direct3D shader önbellek dosyaları.',
      risk: 'safe',
      defaultSelected: true,
      actions: [
        {
          label: 'CrashDumps',
          search: 'walk.files',
          command: 'delete',
          paths: [crashDumpsDir, werQueueDir, werArchiveDir],
          maxDepth: 2,
        },
        {
          label: 'Direct3D Shader',
          search: 'walk.files',
          command: 'delete',
          paths: [d3dCacheDir],
          minAgeMs: ONE_DAY_MS,
          maxDepth: 2,
        },
      ],
    },
    {
      id: 'sqlite-vacuum',
      group: 'advanced',
      title: 'SQLite Veritabanı Sıkıştırma (VACUUM)',
      description: 'Tarayıcı SQLite veritabanlarındaki boş sayfaları sıkıştırır. Varsayılan olarak kapalıdır; tarayıcı kapalıyken çalıştırın.',
      risk: 'review',
      defaultSelected: false,
      runningProcesses: [
        { exe: 'chrome.exe', displayName: 'Chrome' },
        { exe: 'msedge.exe', displayName: 'Edge' },
        { exe: 'brave.exe', displayName: 'Brave' },
        { exe: 'opera.exe', displayName: 'Opera' },
        { exe: 'firefox.exe', displayName: 'Firefox' },
      ],
      actions: sqliteActions,
    },
    {
      id: 'thumbnail-cache',
      group: 'standard',
      title: 'Küçük Resim Önbelleği',
      description: 'Windows Gezgini thumbcache ve iconcache veritabanları (Windows otomatik yeniden oluşturur).',
      risk: 'safe',
      defaultSelected: false,
      actions: [
        {
          search: 'walk.files',
          command: 'delete',
          paths: [explorerDir],
          regex: /^(thumb|icon)cache_.*\.db$/i,
          maxDepth: 1,
        },
      ],
    },
    {
      id: 'explorer-mru',
      group: 'standard',
      title: 'Windows Gezgini Geçmişi ve MRU',
      description: 'Çalıştır (RunMRU), adres çubuğu, arama geçmişi kayıt defteri girdileri ve Son Kullanılan kısayollar.',
      risk: 'review',
      defaultSelected: false,
      actions: explorerMruActions,
    },
    {
      id: 'recycle-bin',
      group: 'standard',
      title: 'Geri Dönüşüm Kutusu',
      description: 'Silinmiş ve Geri Dönüşüm Kutusunda bekleyen öğeler. Kurtarmak isteyebileceğin dosyalar olabilir.',
      risk: 'review',
      defaultSelected: false,
      actions: [
        {
          search: 'recycle-bin',
          command: 'empty-recycle-bin',
        },
      ],
    },
    {
      id: 'old-installers',
      group: 'standard',
      title: 'Eski Kurulum Dosyaları (İndirilenler)',
      description: 'İndirilenler klasöründe 30 günden eski .exe / .msi kurulum paketleri.',
      risk: 'review',
      defaultSelected: false,
      actions: [
        {
          search: 'walk.files',
          command: 'delete',
          paths: [downloadsDir],
          regex: /\.(exe|msi|msix|msp)$/i,
          minAgeMs: THIRTY_DAYS_MS,
          maxDepth: 1,
        },
      ],
    },
    {
      id: 'empty-folders',
      group: 'standard',
      title: 'Boş Klasörler',
      description: 'Masaüstü ve İndirilenler içindeki tamamen boş alt klasörler.',
      risk: 'review',
      defaultSelected: false,
      actions: [
        {
          search: 'empty-dirs',
          command: 'delete',
          paths: [downloadsDir, desktopDir],
        },
      ],
    },
    {
      id: 'dev-caches',
      group: 'developer',
      title: 'Geliştirici Paket Önbellekleri',
      description: 'npm, pnpm, Yarn, pip, NuGet, Gradle, Cargo ve Go paket önbellekleri (yeniden indirilebilir, opsiyonel).',
      risk: 'review',
      defaultSelected: false,
      actions: [
        { label: 'npm', search: 'walk.files', command: 'delete', paths: [path.join(localAppData, 'npm-cache'), path.join(appData, 'npm-cache')], maxDepth: 5 },
        { label: 'pnpm', search: 'walk.files', command: 'delete', paths: [path.join(localAppData, 'pnpm', 'store'), path.join(localAppData, 'pnpm-store')], maxDepth: 5 },
        { label: 'Yarn', search: 'walk.files', command: 'delete', paths: [path.join(localAppData, 'Yarn', 'Cache')], maxDepth: 4 },
        { label: 'pip', search: 'walk.files', command: 'delete', paths: [path.join(localAppData, 'pip', 'Cache')], maxDepth: 5 },
        { label: 'NuGet', search: 'walk.files', command: 'delete', paths: [path.join(home, '.nuget', 'packages'), path.join(localAppData, 'NuGet', 'v3-cache')], maxDepth: 5 },
        { label: 'Gradle', search: 'walk.files', command: 'delete', paths: [path.join(home, '.gradle', 'caches')], maxDepth: 5 },
        { label: 'Cargo', search: 'walk.files', command: 'delete', paths: [path.join(home, '.cargo', 'registry', 'cache'), path.join(home, '.cargo', 'registry', 'src')], maxDepth: 4 },
        { label: 'Go Build', search: 'walk.files', command: 'delete', paths: [path.join(localAppData, 'go-build')], maxDepth: 4 },
      ],
    },
    {
      id: 'gamer-caches',
      group: 'gamer',
      title: 'Oyuncu Shader & Redist Önbellekleri',
      description: 'NVIDIA DXCache/GLCache, AMD DxCache, Steam _CommonRedist ve oyun başlatıcı önbellekleri (opsiyonel).',
      risk: 'review',
      defaultSelected: false,
      runningProcesses: [
        { exe: 'steam.exe', displayName: 'Steam' },
        { exe: 'epicgameslauncher.exe', displayName: 'Epic Games' },
      ],
      actions: [
        {
          label: 'NVIDIA DX/GLCache',
          search: 'walk.files',
          command: 'delete',
          paths: [
            path.join(localAppData, 'NVIDIA', 'DXCache'),
            path.join(localAppData, 'NVIDIA', 'GLCache'),
            path.join(localLow, 'NVIDIA', 'PerDriverVersion', 'DXCache'),
            path.join(localAppData, 'NVIDIA Corporation', 'NV_Cache'),
          ],
          maxDepth: 3,
        },
        {
          label: 'AMD DxCache',
          search: 'walk.files',
          command: 'delete',
          paths: [
            path.join(localAppData, 'AMD', 'DxCache'),
            path.join(localAppData, 'AMD', 'GLCache'),
            path.join(localAppData, 'AMD', 'VkCache'),
          ],
          maxDepth: 3,
        },
        {
          label: 'Steam _CommonRedist',
          search: 'walk.files',
          command: 'delete',
          paths: steamRedistDirs,
          maxDepth: 5,
          allowSafeSteamRedist: true,
        },
        {
          label: 'Epic / Steam WebCache',
          search: 'walk.files',
          command: 'delete',
          paths: [
            path.join(localAppData, 'EpicGamesLauncher', 'Saved', 'webcache'),
            path.join(localAppData, 'EpicGamesLauncher', 'Saved', 'webcache_4430'),
            path.join(localAppData, 'Steam', 'htmlcache', 'Cache'),
          ],
          maxDepth: 3,
        },
      ],
    },
  ];

  // Merge user-defined custom JSON rules into matching categories
  for (const def of definitions) {
    const extra = customRules.byCategory.get(def.id);
    if (extra && extra.length > 0) {
      def.actions.push(...extra);
    }
  }

  return { definitions, customRulesLoaded: customRules.loadedCount };
}
