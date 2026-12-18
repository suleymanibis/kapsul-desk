import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AppCategoryId, AppScanResult, AppSource, InstalledApp } from '../../shared/types';
import { APP_CATEGORIES } from '../../shared/categories';
import { categorizeApp } from './categorizer';
import { classifySystemCriticality } from './appUninstaller';
import { loadUserData } from './storageService';

const execFileAsync = promisify(execFile);

interface RawAppEntry {
  name: string;
  publisher: string;
  version: string;
  installLocation: string;
  launchTarget: string;
  launchType: 'exe' | 'lnk' | 'uri' | 'uwp';
  iconPath: string;
  sizeBytes?: number;
  installDate?: string;
  source: AppSource;
  platformBadge?: string;
  uninstallString?: string;
  quietUninstallString?: string;
  steamAppId?: string;
}

const NOISE_NAME_PATTERNS: RegExp[] = [
  /^microsoft visual c\+\+ (\d{4}|v\d+)/i,
  /^microsoft \.net (runtime|windows desktop runtime|asp\.net|host)/i,
  /^microsoft windows desktop runtime/i,
  /^microsoft odbc driver/i,
  /^microsoft system clr types/i,
  /^microsoft teams meeting add-in/i,
  /^microsoft windows application compatibility/i,
  /^epic online services$/i,
  /^msi center sdk$/i,
  /^msi nbfoundation service$/i,
  /^windows sdk/i,
  /^windows software development kit/i,
  /^windows app cert kit/i,
  /^universal crt/i,
  /^vs_minshell/i,
  /^vs_community/i,
  /^vs_coreeditorfonts/i,
  /^kits configuration/i,
  /^clickonce/i,
  /^application verifier/i,
  /^debuggable package manager/i,
  /^intel\(r\) (management engine|chipset|serial io|dynamic tuning)/i,
  /^vulkan runtime/i,
  /^directx/i,
  /^(nvidia\s+)?physx system software/i,
  /^openal$/i,
  /^microsoft update health/i,
  /^update for /i,
  /^security update/i,
  /^hotfix/i,
  /^kb\d{6,}/i,
  /^uninstall\b/i,
  /\buninstall\b/i,
  /\(remove or repair\)/i,
  /\bkaldır\b/i,
  /\bkılavuzu$/i,
  /^telemetry log for /i,
  /^about java$/i,
  /^configure java$/i,
  /^check for updates$/i,
  /^reload configuration$/i,
  /^report a problem with /i,
  /^başlarken$/i,
  /^yardım alın$/i,
  /^tıklayarak yap$/i,
  /\bcomponents$/i,
  /^readme\b/i,
  /^release notes/i,
  /^documentation$/i,
  /^license$/i,
  /^help$/i,
  /^steamworks common redistributables/i,
  /^microsoft edge webview2/i,
  /^microsoft gameinput/i,
  /^windows driver package/i,
  /^office \d+ click-to-run/i,
  /^microsoft onedrive.*setup/i,
  /^python \d+\.\d+(\.\d+)?\s+(core|dev|doc|executables|pip|standard|tcltk|test|utility|launcher|add to path|module docs)/i,
];

function isNoiseEntry(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length < 2) return true;
  return NOISE_NAME_PATTERNS.some((rx) => rx.test(trimmed));
}

function normalizeNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\((x64|x86|64-bit|32-bit|user|machine|system|\d+|remove or repair)\)/gi, '')
    .replace(/\b(x64|x86|64-bit|32-bit|64 bit|32 bit)\b/gi, '')
    .replace(/\b\d+(\.\d+){1,3}([-_]\d+)?\b/g, '')
    .replace(/[^a-z0-9ğüşıöç]+/gi, ' ')
    .trim();
}

function makeStableId(normalizedKey: string): string {
  return crypto.createHash('sha1').update(normalizedKey).digest('hex').slice(0, 14);
}

function cleanIconPath(raw: string): string {
  if (!raw) return '';
  let cleaned = raw.trim().replace(/^"+|"+$/g, '');
  // Strip ",0" or ",-101" icon index suffixes
  cleaned = cleaned.replace(/,-?\d+$/, '').trim().replace(/^"+|"+$/g, '');
  return cleaned;
}

function parseRegistryInstallDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

async function runPowerShellJson<T>(script: string): Promise<T[]> {
  try {
    const wrapped = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ErrorActionPreference = 'SilentlyContinue'; ${script}`;
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', wrapped],
      { maxBuffer: 25 * 1024 * 1024, timeout: 25000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function scanStartMenuAndRegistry(): Promise<RawAppEntry[]> {
  const psScript = `
$results = [System.Collections.Generic.List[object]]::new()

# 1. Registry Uninstall Keys
$regPaths = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
foreach ($rp in $regPaths) {
  Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.DisplayName -and ($_.SystemComponent -ne 1) -and (-not $_.ParentKeyName) -and ($_.ReleaseType -ne 'Update') -and ($_.ReleaseType -ne 'Security Update')) {
      $results.Add([PSCustomObject]@{
        Source = 'registry'
        Name = [string]$_.DisplayName
        Publisher = [string]$_.Publisher
        Version = [string]$_.DisplayVersion
        InstallLocation = [string]$_.InstallLocation
        LaunchTarget = ''
        IconPath = [string]$_.DisplayIcon
        UninstallString = [string]$_.UninstallString
        QuietUninstallString = [string]$_.QuietUninstallString
        InstallDate = [string]$_.InstallDate
        SizeKB = if ($_.EstimatedSize) { [int64]$_.EstimatedSize } else { 0 }
      })
    }
  }
}

# 2. Start Menu Shortcuts (.lnk)
$wsh = New-Object -ComObject WScript.Shell
$menuDirs = @(
  "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
  "$env:AppData\\Microsoft\\Windows\\Start Menu\\Programs"
)
foreach ($dir in $menuDirs) {
  if (Test-Path -LiteralPath $dir) {
    Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $sc = $wsh.CreateShortcut($_.FullName)
        $target = [string]$sc.TargetPath
        if ($target -and ($target -match '\\.exe$|\\.cmd$|\\.bat$|\\.msc$')) {
          $results.Add([PSCustomObject]@{
            Source = 'startmenu'
            Name = $_.BaseName
            Publisher = ''
            Version = ''
            InstallLocation = Split-Path -Parent $target
            LaunchTarget = $_.FullName
            IconPath = if ($sc.IconLocation -and ($sc.IconLocation -notmatch '^,')) { [string]$sc.IconLocation } else { $target }
            SizeKB = 0
          })
        }
      } catch {}
    }
  }
}

# 3. UWP / StartApps (Modern Microsoft Store Apps & Xbox)
try {
  Get-StartApps | ForEach-Object {
    if ($_.Name -and $_.AppID -and ($_.AppID -match '!')) {
      $results.Add([PSCustomObject]@{
        Source = 'uwp'
        Name = [string]$_.Name
        Publisher = 'Microsoft Store'
        Version = ''
        InstallLocation = ''
        LaunchTarget = [string]$_.AppID
        IconPath = ''
        SizeKB = 0
      })
    }
  }
} catch {}

$results | ConvertTo-Json -Depth 3 -Compress
`;

  interface PsRow {
    Source: 'registry' | 'startmenu' | 'uwp';
    Name: string;
    Publisher: string;
    Version: string;
    InstallLocation: string;
    LaunchTarget: string;
    IconPath: string;
    UninstallString?: string;
    QuietUninstallString?: string;
    InstallDate?: string;
    SizeKB: number;
  }

  const rows = await runPowerShellJson<PsRow>(psScript);
  const entries: RawAppEntry[] = [];

  for (const row of rows) {
    if (!row?.Name || isNoiseEntry(row.Name)) continue;
    // Ignore dev-only Electron shortcut pointing inside node_modules\electron\dist\electron.exe
    if (
      row.Source === 'startmenu' &&
      /^electron$/i.test(row.Name.trim()) &&
      /\\node_modules\\electron\\dist\\electron\.exe$/i.test(row.IconPath || row.InstallLocation || '')
    ) {
      continue;
    }
    const icon = cleanIconPath(row.IconPath);
    let launchTarget = row.LaunchTarget || '';
    let launchType: RawAppEntry['launchType'] = 'exe';

    if (row.Source === 'uwp') {
      launchType = 'uwp';
    } else if (row.Source === 'startmenu') {
      launchType = 'lnk';
    } else {
      // Registry entry: use icon exe if it points to a real exe, or fallback to InstallLocation
      if (icon && /\.exe$/i.test(icon) && !/unins/i.test(icon)) {
        launchTarget = icon;
        launchType = 'exe';
      } else if (row.InstallLocation) {
        launchTarget = row.InstallLocation;
        launchType = 'exe';
      }
    }

    entries.push({
      name: row.Name.trim(),
      publisher: (row.Publisher || '').trim(),
      version: (row.Version || '').trim(),
      installLocation: (row.InstallLocation || '').trim(),
      launchTarget,
      launchType,
      iconPath: icon,
      sizeBytes: row.SizeKB > 0 ? row.SizeKB * 1024 : undefined,
      installDate: parseRegistryInstallDate(row.InstallDate),
      source: row.Source,
      platformBadge: row.Source === 'uwp' ? 'Store' : undefined,
      uninstallString: (row.UninstallString || '').trim() || undefined,
      quietUninstallString: (row.QuietUninstallString || '').trim() || undefined,
    });
  }

  return entries;
}

async function getSteamInstallPath(): Promise<string | null> {
  const candidates = [
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'D:\\Steam',
    'E:\\Steam',
  ];

  // Try registry first
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "(Get-ItemProperty -Path 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath",
      ],
      { timeout: 5000, windowsHide: true }
    );
    const regPath = stdout.trim().replace(/\//g, '\\');
    if (regPath) candidates.unshift(regPath);
  } catch {
    // ignore
  }

  for (const dir of candidates) {
    try {
      await fs.access(path.join(dir, 'steamapps'));
      return dir;
    } catch {
      // continue
    }
  }
  return null;
}

function parseVdfPaths(vdfContent: string): string[] {
  const paths: string[] = [];
  const regex = /"path"\s+"([^"]+)"/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(vdfContent)) !== null) {
    const p = match[1].replace(/\\\\/g, '\\');
    if (p) paths.push(p);
  }
  return paths;
}

function parseAcfField(content: string, field: string): string {
  const regex = new RegExp(`"${field}"\\s+"([^"]*)"`, 'i');
  const match = regex.exec(content);
  return match ? match[1] : '';
}

async function scanSteamGames(): Promise<RawAppEntry[]> {
  const steamPath = await getSteamInstallPath();
  if (!steamPath) return [];

  const libraries = new Set<string>([steamPath]);
  try {
    const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
    const vdfContent = await fs.readFile(vdfPath, 'utf-8');
    for (const p of parseVdfPaths(vdfContent)) {
      libraries.add(p);
    }
  } catch {
    // default library only
  }

  const results: RawAppEntry[] = [];
  for (const lib of libraries) {
    const steamapps = path.join(lib, 'steamapps');
    let files: string[] = [];
    try {
      files = await fs.readdir(steamapps);
    } catch {
      continue;
    }

    for (const file of files) {
      if (!/^appmanifest_\d+\.acf$/i.test(file)) continue;
      try {
        const content = await fs.readFile(path.join(steamapps, file), 'utf-8');
        const appId = parseAcfField(content, 'appid');
        const name = parseAcfField(content, 'name');
        const installdir = parseAcfField(content, 'installdir');
        const sizeOnDisk = Number(parseAcfField(content, 'SizeOnDisk')) || undefined;
        if (!appId || !name || isNoiseEntry(name)) continue;

        const fullInstallDir = installdir ? path.join(steamapps, 'common', installdir) : '';
        results.push({
          name,
          publisher: 'Steam',
          version: '',
          installLocation: fullInstallDir,
          launchTarget: `steam://rungameid/${appId}`,
          launchType: 'uri',
          iconPath: '',
          sizeBytes: sizeOnDisk,
          source: 'steam',
          platformBadge: 'Steam',
          steamAppId: appId,
        });
      } catch {
        // skip unreadable manifest
      }
    }
  }

  return results;
}

async function scanEpicGames(): Promise<RawAppEntry[]> {
  const manifestDir = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
  let files: string[] = [];
  try {
    files = await fs.readdir(manifestDir);
  } catch {
    return [];
  }

  const results: RawAppEntry[] = [];
  for (const file of files) {
    if (!file.endsWith('.item')) continue;
    try {
      const raw = await fs.readFile(path.join(manifestDir, file), 'utf-8');
      const data = JSON.parse(raw) as {
        DisplayName?: string;
        InstallLocation?: string;
        LaunchExecutable?: string;
        AppName?: string;
        InstallSize?: number;
        AppVersionString?: string;
      };
      if (!data.DisplayName) continue;
      const exePath =
        data.InstallLocation && data.LaunchExecutable
          ? path.join(data.InstallLocation, data.LaunchExecutable)
          : '';
      results.push({
        name: data.DisplayName,
        publisher: 'Epic Games',
        version: data.AppVersionString || '',
        installLocation: data.InstallLocation || '',
        launchTarget: data.AppName
          ? `com.epicgames.launcher://apps/${data.AppName}?action=launch&silent=true`
          : exePath,
        launchType: data.AppName ? 'uri' : 'exe',
        iconPath: exePath,
        sizeBytes: typeof data.InstallSize === 'number' ? data.InstallSize : undefined,
        source: 'epic',
        platformBadge: 'Epic',
      });
    } catch {
      // skip invalid manifest
    }
  }
  return results;
}

async function scanRiotGames(): Promise<RawAppEntry[]> {
  const riotPath = 'C:\\ProgramData\\Riot Games\\RiotClientInstalls.json';
  try {
    const raw = await fs.readFile(riotPath, 'utf-8');
    const data = JSON.parse(raw) as Record<string, unknown>;
    const results: RawAppEntry[] = [];
    const clientExe =
      (typeof data.rc_live === 'string' && data.rc_live) ||
      (typeof data.rc_default === 'string' && data.rc_default) ||
      '';

    const knownRiotGames = [
      { name: 'VALORANT', folder: 'C:\\Riot Games\\VALORANT', product: 'valorant' },
      { name: 'League of Legends', folder: 'C:\\Riot Games\\League of Legends', product: 'league_of_legends' },
    ];

    for (const game of knownRiotGames) {
      try {
        await fs.access(game.folder);
        results.push({
          name: game.name,
          publisher: 'Riot Games',
          version: '',
          installLocation: game.folder,
          launchTarget: clientExe || game.folder,
          launchType: 'exe',
          iconPath: clientExe,
          source: 'riot',
          platformBadge: 'Riot',
        });
      } catch {
        // not installed
      }
    }
    return results;
  } catch {
    return [];
  }
}

function launchPriority(type: RawAppEntry['launchType'], target: string): number {
  if (!target) return 0;
  if (type === 'uri') return 5;
  if (type === 'lnk') return 4;
  if (type === 'exe' && /\.exe$/i.test(target)) return 3;
  if (type === 'uwp') return 2;
  return 1;
}

const APP_SCAN_CACHE_TTL_MS = 30_000;
let cachedAppScan: { result: AppScanResult; fetchedAt: number } | null = null;
let inflightAppScan: Promise<AppScanResult> | null = null;

export function invalidateAppScanCache(): void {
  cachedAppScan = null;
}

export async function scanInstalledApps(options?: { force?: boolean }): Promise<AppScanResult> {
  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force && cachedAppScan && now - cachedAppScan.fetchedAt < APP_SCAN_CACHE_TTL_MS) {
    return cachedAppScan.result;
  }
  if (!force && inflightAppScan) {
    return inflightAppScan;
  }

  const run = scanInstalledAppsUncached();
  inflightAppScan = run;
  try {
    const result = await run;
    cachedAppScan = { result, fetchedAt: Date.now() };
    return result;
  } finally {
    if (inflightAppScan === run) {
      inflightAppScan = null;
    }
  }
}

async function scanInstalledAppsUncached(): Promise<AppScanResult> {
  const started = Date.now();
  const [sysEntries, steamEntries, epicEntries, riotEntries, userData] = await Promise.all([
    scanStartMenuAndRegistry(),
    scanSteamGames(),
    scanEpicGames(),
    scanRiotGames(),
    loadUserData(),
  ]);

  const allRaw = [...steamEntries, ...epicEntries, ...riotEntries, ...sysEntries];
  const merged = new Map<string, InstalledApp>();

  for (const raw of allRaw) {
    const key = normalizeNameKey(raw.name);
    if (!key) continue;
    const id = makeStableId(key);
    const existing = merged.get(id);

    if (!existing) {
      const auto = categorizeApp({
        name: raw.name,
        publisher: raw.publisher,
        installLocation: raw.installLocation,
        launchTarget: raw.launchTarget,
        sources: [raw.source],
      });
      const override = userData.categoryOverrides[id];
      const finalCategory = override ?? auto.category;
      const crit = classifySystemCriticality({
        name: raw.name,
        publisher: raw.publisher,
        launchType: raw.launchType,
      });

      merged.set(id, {
        id,
        name: raw.name,
        publisher: raw.publisher || 'Bilinmeyen Yayıncı',
        version: raw.version,
        category: finalCategory,
        categoryAuto: auto.category,
        categoryOverridden: Boolean(override),
        sources: [raw.source],
        launchTarget: raw.launchTarget,
        launchType: raw.launchType,
        installLocation: raw.installLocation || undefined,
        iconPath: raw.iconPath || (raw.launchType === 'lnk' || /\.exe$/i.test(raw.launchTarget) ? raw.launchTarget : undefined),
        sizeBytes: raw.sizeBytes,
        installDate: raw.installDate,
        isGame: finalCategory === 'games',
        isFavorite: userData.favorites.includes(id),
        platformBadge: raw.platformBadge,
        uninstallString: raw.uninstallString,
        quietUninstallString: raw.quietUninstallString,
        steamAppId: raw.steamAppId,
        systemCriticalLevel: crit.level,
        systemCriticalReasonKey: crit.reasonKey,
      });
    } else {
      if (!existing.sources.includes(raw.source)) {
        existing.sources.push(raw.source);
      }
      if (!existing.publisher || existing.publisher === 'Bilinmeyen Yayıncı') {
        if (raw.publisher) existing.publisher = raw.publisher;
      }
      if (!existing.version && raw.version) existing.version = raw.version;
      if (!existing.installLocation && raw.installLocation) existing.installLocation = raw.installLocation;
      if (!existing.sizeBytes && raw.sizeBytes) existing.sizeBytes = raw.sizeBytes;
      if (!existing.installDate && raw.installDate) existing.installDate = raw.installDate;
      if (!existing.platformBadge && raw.platformBadge) existing.platformBadge = raw.platformBadge;
      if (!existing.uninstallString && raw.uninstallString) existing.uninstallString = raw.uninstallString;
      if (!existing.quietUninstallString && raw.quietUninstallString) {
        existing.quietUninstallString = raw.quietUninstallString;
      }
      if (!existing.steamAppId && raw.steamAppId) existing.steamAppId = raw.steamAppId;

      // Upgrade launch target if new source has a better direct launcher
      if (launchPriority(raw.launchType, raw.launchTarget) > launchPriority(existing.launchType, existing.launchTarget)) {
        existing.launchTarget = raw.launchTarget;
        existing.launchType = raw.launchType;
      }

      const reCrit = classifySystemCriticality({
        name: existing.name,
        publisher: existing.publisher,
        launchType: existing.launchType,
      });
      existing.systemCriticalLevel = reCrit.level;
      existing.systemCriticalReasonKey = reCrit.reasonKey;
      // Prefer real exe/lnk icon path
      if (!existing.iconPath && raw.iconPath) {
        existing.iconPath = raw.iconPath;
      } else if (!existing.iconPath && (raw.launchType === 'lnk' || /\.exe$/i.test(raw.launchTarget))) {
        existing.iconPath = raw.launchTarget;
      }

      // Re-evaluate auto category now that we have richer publisher/source info
      const reAuto = categorizeApp({
        name: existing.name,
        publisher: existing.publisher,
        installLocation: existing.installLocation,
        launchTarget: existing.launchTarget,
        sources: existing.sources,
      });
      existing.categoryAuto = reAuto.category;
      if (!existing.categoryOverridden) {
        existing.category = reAuto.category;
      }
      existing.isGame = existing.category === 'games';
    }
  }

  const apps = Array.from(merged.values())
    .filter((a) => a.launchTarget || a.installLocation || a.sources.includes('registry'))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  const byCategory = {} as Record<AppCategoryId, number>;
  for (const cat of APP_CATEGORIES) {
    byCategory[cat.id] = 0;
  }
  let games = 0;
  for (const app of apps) {
    byCategory[app.category] = (byCategory[app.category] ?? 0) + 1;
    if (app.category === 'games') games++;
  }

  return {
    apps,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    stats: {
      total: apps.length,
      games,
      byCategory,
    },
  };
}
