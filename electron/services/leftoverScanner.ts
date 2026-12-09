import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type {
  LeftoverCandidate,
  LeftoverCleanResult,
  LeftoverRootKind,
  LeftoverScanResult,
} from '../../shared/types';
import { isProtectedPath } from './junkCleaner';

/**
 * Strictly blacklisted top-level folder names inside AppData / LocalAppData / ProgramData
 * that belong to Windows, hardware drivers, or shared ecosystems and must NEVER be offered as leftovers.
 */
const LEFTOVER_FOLDER_BLACKLIST = new Set([
  'windows',
  'microsoft',
  'microsoft corporation',
  'system32',
  'syswow64',
  'drivers',
  'driverstore',
  'common files',
  'windowsapps',
  'packages',
  'temp',
  'tmp',
  'cache',
  'caches',
  'logs',
  'crashdumps',
  'd3dscache',
  'nvidia',
  'nvidia corporation',
  'amd',
  'ati',
  'intel',
  'realtek',
  'qualcomm',
  'broadcom',
  'lenovo',
  'dell',
  'hp',
  'hewlett-packard',
  'asus',
  'acer',
  'msi',
  'dotnet',
  'directx',
  'vulkan',
  'programs',
  'program files',
  'program files (x86)',
  'programdata',
  'appdata',
  'roaming',
  'local',
  'locallow',
  'users',
  'public',
  'default',
  'kapsul-desk',
  'kapsul',
  'electron',
  'google',
  'mozilla',
  'adobe',
  'jetbrains',
  'valve',
  'steam',
  'epic games',
  'riot games',
  'oracle',
  'python',
  'nodejs',
  'npm',
  'npm-cache',
  'pnpm',
  'yarn',
  'git',
  'docker',
  'wsl',
  'onedrive',
  'squirreltemp',
  'elevateddiagnostics',
  'identities',
  'connecteddevicesplatform',
  'comms',
  'publishers',
  'history',
  'inetcache',
  'inethistory',
]);

const GENERIC_TOKENS = new Set([
  'app',
  'application',
  'desktop',
  'client',
  'player',
  'viewer',
  'editor',
  'studio',
  'tools',
  'tool',
  'utility',
  'manager',
  'launcher',
  'setup',
  'installer',
  'updater',
  'update',
  'service',
  'helper',
  'windows',
  'win',
  'win64',
  'win32',
  'x64',
  'x86',
  '64bit',
  '32bit',
  'free',
  'pro',
  'plus',
  'home',
  'community',
  'edition',
  'inc',
  'llc',
  'ltd',
  'corp',
  'corporation',
  'software',
  'technologies',
  'technology',
  'systems',
  'labs',
  'games',
  'interactive',
  'entertainment',
  'gmbh',
  'sas',
  'sro',
]);

export function normalizeLeftoverToken(raw: string): string {
  return (raw || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/\((x64|x86|64-bit|32-bit|user|machine|system)\)/gi, ' ')
    .replace(/\bv?\d+(\.\d+){1,3}\b/g, ' ')
    .replace(/[^a-z0-9çğıöşü]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isBlacklistedLeftoverFolder(folderName: string): boolean {
  const lower = folderName.trim().toLowerCase();
  if (!lower || lower.startsWith('.')) return true;
  if (LEFTOVER_FOLDER_BLACKLIST.has(lower)) return true;
  if (/^(windows|microsoft|driver|nvidia|amd|intel|realtek)\b/i.test(lower)) return true;
  return false;
}

/**
 * Extracts high-signal app name variants (stripped of version numbers and generic suffixes).
 */
export function buildAppMatchKeys(appName: string, publisher?: string): {
  appExact: string[];
  appCompact: string[];
  publisherExact: string[];
} {
  const appNorm = normalizeLeftoverToken(appName);
  const words = appNorm.split(' ').filter((w) => w.length > 0 && !GENERIC_TOKENS.has(w));
  const coreNorm = words.join(' ').trim();

  const appExactSet = new Set<string>();
  const appCompactSet = new Set<string>();

  for (const variant of [appNorm, coreNorm]) {
    if (variant.length >= 4) {
      appExactSet.add(variant);
      const compact = variant.replace(/\s+/g, '');
      if (compact.length >= 4) appCompactSet.add(compact);
    }
  }
  // If first word is distinctive (>= 6 chars and not generic), include it as a secondary key
  if (words.length >= 2 && words[0].length >= 6 && !LEFTOVER_FOLDER_BLACKLIST.has(words[0])) {
    appExactSet.add(words[0]);
    appCompactSet.add(words[0]);
  }

  const pubNorm = normalizeLeftoverToken(publisher || '');
  const pubWords = pubNorm.split(' ').filter((w) => w.length > 0 && !GENERIC_TOKENS.has(w));
  const pubCore = pubWords.join(' ').trim();
  const publisherExact = Array.from(new Set([pubNorm, pubCore].filter((p) => p.length >= 4)));

  return {
    appExact: Array.from(appExactSet),
    appCompact: Array.from(appCompactSet),
    publisherExact,
  };
}

function matchFolderAgainstKeys(
  folderName: string,
  keys: ReturnType<typeof buildAppMatchKeys>
): { confidence: 'high' | 'medium'; reason: string } | null {
  if (isBlacklistedLeftoverFolder(folderName)) return null;

  const norm = normalizeLeftoverToken(folderName);
  const compact = norm.replace(/\s+/g, '');
  if (compact.length < 4) return null;

  for (const exact of keys.appExact) {
    if (norm === exact) {
      return { confidence: 'high', reason: 'Uygulama adıyla birebir eşleşme' };
    }
  }
  for (const c of keys.appCompact) {
    if (compact === c) {
      return { confidence: 'high', reason: 'Uygulama adıyla tam eşleşme' };
    }
  }
  for (const c of keys.appCompact) {
    if (c.length >= 6 && (compact.startsWith(c) || (compact.length >= 6 && c.startsWith(compact)))) {
      return { confidence: 'medium', reason: 'Uygulama adıyla yüksek benzerlik' };
    }
  }

  return null;
}

async function measureDirectorySafe(
  dirPath: string,
  maxDepth = 5,
  maxFiles = 8000
): Promise<{ sizeBytes: number; fileCount: number }> {
  let sizeBytes = 0;
  let fileCount = 0;

  async function walk(current: string, depth: number): Promise<void> {
    if (fileCount >= maxFiles) return;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (fileCount >= maxFiles) return;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth) await walk(full, depth + 1);
      } else if (entry.isFile()) {
        fileCount++;
        try {
          const st = await fs.stat(full);
          sizeBytes += st.size;
        } catch {
          // ignore
        }
      }
    }
  }

  await walk(dirPath, 0);
  return { sizeBytes, fileCount };
}

function isSafeInstallLocationLeftover(installLoc: string): boolean {
  const resolved = path.resolve(installLoc);
  const lower = resolved.toLowerCase().replace(/[\\/]+$/, '');
  const parts = lower.split('\\').filter(Boolean);
  // Must be at least 3 segments deep, e.g. C:\Program Files\MyApp or D:\Apps\MyApp
  if (parts.length < 3) return false;
  // Never allow Windows directory or top-level system roots
  if (lower.startsWith((process.env.SystemRoot || 'C:\\Windows').toLowerCase())) return false;
  const baseName = path.basename(resolved);
  if (isBlacklistedLeftoverFolder(baseName)) return false;
  // Must not be directly Program Files, Program Files (x86), Users, etc.
  if (
    /^[a-z]:\\(program files|program files \(x86\)|programdata|users|windows)$/i.test(lower)
  ) {
    return false;
  }
  return true;
}

export interface ScanLeftoversInput {
  name: string;
  publisher?: string;
  installLocation?: string;
  /** Optional root overrides for unit testing */
  rootsOverride?: {
    appData?: string;
    localAppData?: string;
    programData?: string;
  };
}

export async function scanAppLeftovers(input: ScanLeftoversInput): Promise<LeftoverScanResult> {
  const startedAt = Date.now();
  const keys = buildAppMatchKeys(input.name, input.publisher);

  const home = os.homedir();
  const roots: Array<{ dir: string; kind: LeftoverRootKind }> = [
    {
      dir: input.rootsOverride?.appData ?? (process.env.APPDATA || path.join(home, 'AppData', 'Roaming')),
      kind: 'appdata',
    },
    {
      dir:
        input.rootsOverride?.localAppData ??
        (process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')),
      kind: 'localappdata',
    },
    {
      dir: input.rootsOverride?.programData ?? (process.env.ProgramData || 'C:\\ProgramData'),
      kind: 'programdata',
    },
  ];

  const foundMap = new Map<string, LeftoverCandidate>();

  for (const root of roots) {
    if (!root.dir) continue;
    let topEntries;
    try {
      topEntries = await fs.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of topEntries) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(root.dir, entry.name);
      const lowerKey = path.resolve(fullPath).toLowerCase();
      if (foundMap.has(lowerKey)) continue;

      // 1. Direct top-level folder match (never matches blacklisted vendor/OS names)
      const directMatch = matchFolderAgainstKeys(entry.name, keys);
      if (directMatch && !isProtectedPath(fullPath)) {
        const stats = await measureDirectorySafe(fullPath);
        foundMap.set(lowerKey, {
          path: fullPath,
          name: entry.name,
          rootKind: root.kind,
          sizeBytes: stats.sizeBytes,
          fileCount: stats.fileCount,
          confidence: directMatch.confidence,
          reason: directMatch.reason,
        });
        continue;
      }

      // 2. If top-level folder matches the app's Publisher, inspect ONLY one level deeper for the specific AppName
      const entryNorm = normalizeLeftoverToken(entry.name);
      const isPublisherFolder =
        entryNorm.length >= 4 &&
        keys.publisherExact.some((p) => entryNorm === p || entryNorm.replace(/\s+/g, '') === p.replace(/\s+/g, ''));

      if (isPublisherFolder && !/^(windows|system32|drivers)$/i.test(entry.name)) {
        let subEntries;
        try {
          subEntries = await fs.readdir(fullPath, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const sub of subEntries) {
          if (!sub.isDirectory()) continue;
          const subPath = path.join(fullPath, sub.name);
          const subKey = path.resolve(subPath).toLowerCase();
          if (foundMap.has(subKey)) continue;
          const subMatch = matchFolderAgainstKeys(sub.name, keys);
          if (subMatch && !isProtectedPath(subPath)) {
            const stats = await measureDirectorySafe(subPath);
            foundMap.set(subKey, {
              path: subPath,
              name: `${entry.name}\\${sub.name}`,
              rootKind: root.kind,
              sizeBytes: stats.sizeBytes,
              fileCount: stats.fileCount,
              confidence: subMatch.confidence,
              reason: `Yayıncı altında uygulama artığı (${entry.name})`,
            });
          }
        }
      }
    }
  }

  // 3. Check old InstallLocation if it still exists on disk and passes safety checks
  if (input.installLocation && isSafeInstallLocationLeftover(input.installLocation)) {
    const resolvedInstall = path.resolve(input.installLocation);
    const lowerInstall = resolvedInstall.toLowerCase();
    if (!foundMap.has(lowerInstall)) {
      try {
        const st = await fs.stat(resolvedInstall);
        if (st.isDirectory()) {
          const stats = await measureDirectorySafe(resolvedInstall);
          foundMap.set(lowerInstall, {
            path: resolvedInstall,
            name: path.basename(resolvedInstall),
            rootKind: 'install-location',
            sizeBytes: stats.sizeBytes,
            fileCount: stats.fileCount,
            confidence: 'high',
            reason: 'Eski kurulum klasörü kalıntısı',
          });
        }
      } catch {
        // already removed cleanly by uninstaller
      }
    }
  }

  const candidates = Array.from(foundMap.values()).sort((a, b) => {
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    return b.sizeBytes - a.sizeBytes;
  });

  return {
    appName: input.name,
    candidates,
    totalSizeBytes: candidates.reduce((sum, c) => sum + c.sizeBytes, 0),
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}

/**
 * Safely moves user-confirmed leftover directories to the Windows Recycle Bin.
 * Re-validates every path against blacklist and allowed roots before touching disk.
 */
export async function cleanLeftoverPaths(params: {
  paths: string[];
  trashItemFn: (targetPath: string) => Promise<void>;
  allowedInstallLocation?: string;
  rootsOverride?: {
    appData?: string;
    localAppData?: string;
    programData?: string;
  };
}): Promise<LeftoverCleanResult> {
  const home = os.homedir();
  const allowedRoots = [
    params.rootsOverride?.appData ?? (process.env.APPDATA || path.join(home, 'AppData', 'Roaming')),
    params.rootsOverride?.localAppData ??
      (process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')),
    params.rootsOverride?.programData ?? (process.env.ProgramData || 'C:\\ProgramData'),
  ]
    .filter(Boolean)
    .map((r) => path.resolve(r).toLowerCase());

  const allowedInstall =
    params.allowedInstallLocation && isSafeInstallLocationLeftover(params.allowedInstallLocation)
      ? path.resolve(params.allowedInstallLocation).toLowerCase()
      : null;

  let cleanedCount = 0;
  let failedCount = 0;
  let freedBytes = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (const rawPath of params.paths) {
    const resolved = path.resolve(rawPath);
    const lower = resolved.toLowerCase();
    const base = path.basename(resolved);

    const insideAllowedRoot = allowedRoots.some(
      (r) => lower !== r && lower.startsWith(r + '\\')
    );
    const isAllowedInstall = allowedInstall !== null && lower === allowedInstall;

    if ((!insideAllowedRoot && !isAllowedInstall) || isBlacklistedLeftoverFolder(base)) {
      failedCount++;
      errors.push({ path: resolved, message: 'Güvenlik kalkanı: korunan dizin atlandı.' });
      continue;
    }
    if (!isAllowedInstall && isProtectedPath(resolved)) {
      failedCount++;
      errors.push({ path: resolved, message: 'Güvenlik kalkanı: korunan sistem yolu atlandı.' });
      continue;
    }

    try {
      const stats = await measureDirectorySafe(resolved);
      await params.trashItemFn(resolved);
      cleanedCount++;
      freedBytes += stats.sizeBytes;
    } catch (err) {
      failedCount++;
      errors.push({
        path: resolved,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { cleanedCount, failedCount, freedBytes, errors };
}
