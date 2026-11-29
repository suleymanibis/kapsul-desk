import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  JunkCategoryId,
  JunkCategoryScan,
  JunkCleanResult,
  JunkFileEntry,
  JunkScanResult,
} from '../../shared/types';

const execFileAsync = promisify(execFile);

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;

const PROTECTED_PREFIXES = [
  'c:\\windows\\system32',
  'c:\\windows\\syswow64',
  'c:\\windows\\winsxs',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\boot',
  'c:\\recovery',
];

export function isProtectedPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).toLowerCase();
  // Never delete root drives or user root
  if (/^[a-z]:\\?$/.test(normalized)) return true;
  if (normalized === os.homedir().toLowerCase()) return true;
  if (normalized.includes('\\.git\\') || normalized.endsWith('\\.git')) return true;
  for (const prefix of PROTECTED_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(prefix + '\\')) {
      return true;
    }
  }
  return false;
}

async function walkFilesSafe(
  rootDir: string,
  options: {
    minAgeMs?: number;
    maxDepth?: number;
    filter?: (name: string, fullPath: string) => boolean;
  } = {}
): Promise<{ entries: JunkFileEntry[]; accessDenied: boolean }> {
  const entries: JunkFileEntry[] = [];
  let accessDenied = false;
  const now = Date.now();
  const maxDepth = options.maxDepth ?? 4;
  const minAgeMs = options.minAgeMs ?? 0;

  async function walk(dir: string, depth: number): Promise<void> {
    let dirEntries;
    try {
      dirEntries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EACCES' || code === 'EPERM') accessDenied = true;
      return;
    }

    for (const entry of dirEntries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth) {
          await walk(fullPath, depth + 1);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      if (options.filter && !options.filter(entry.name, fullPath)) continue;

      try {
        const stat = await fs.stat(fullPath);
        if (minAgeMs > 0 && now - stat.mtimeMs < minAgeMs) continue;
        entries.push({
          path: fullPath,
          name: entry.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
      } catch {
        // locked or disappeared
      }
    }
  }

  try {
    await fs.access(rootDir);
    await walk(rootDir, 0);
  } catch {
    // folder doesn't exist
  }

  return { entries, accessDenied };
}

async function scanRecycleBin(): Promise<{ count: number; totalSizeBytes: number; samples: JunkFileEntry[] }> {
  try {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$shell = New-Object -ComObject Shell.Application
$bin = $shell.NameSpace(10)
$items = @()
$totalSize = [int64]0
$count = 0
foreach ($item in $bin.Items()) {
  $count++
  $sz = [int64]$item.Size
  $totalSize += $sz
  if ($items.Count -lt 15) {
    $items += [PSCustomObject]@{ Name = [string]$item.Name; Path = [string]$item.Path; Size = $sz }
  }
}
[PSCustomObject]@{ Count = $count; TotalSize = $totalSize; Samples = $items } | ConvertTo-Json -Depth 3 -Compress
`;
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout.trim() || '{}') as {
      Count?: number;
      TotalSize?: number;
      Samples?: Array<{ Name: string; Path: string; Size: number }>;
    };
    const samples: JunkFileEntry[] = (parsed.Samples ?? []).map((s) => ({
      name: s.Name || 'Öğe',
      path: s.Path || 'Geri Dönüşüm Kutusu',
      sizeBytes: Number(s.Size) || 0,
      modifiedAt: new Date().toISOString(),
    }));
    return {
      count: Number(parsed.Count) || 0,
      totalSizeBytes: Number(parsed.TotalSize) || 0,
      samples,
    };
  } catch {
    return { count: 0, totalSizeBytes: 0, samples: [] };
  }
}

async function scanBrowserCaches(): Promise<JunkFileEntry[]> {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const cacheDirs: string[] = [
    path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Cache', 'Cache_Data'),
    path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Code Cache'),
    path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache', 'Cache_Data'),
    path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'Code Cache'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache', 'Cache_Data'),
    path.join(localAppData, 'Opera Software', 'Opera Stable', 'Cache', 'Cache_Data'),
    path.join(localAppData, 'Opera Software', 'Opera GX Stable', 'Cache', 'Cache_Data'),
  ];

  // Add Firefox profiles cache2/entries dynamically
  const ffProfilesDir = path.join(localAppData, 'Mozilla', 'Firefox', 'Profiles');
  try {
    const profiles = await fs.readdir(ffProfilesDir, { withFileTypes: true });
    for (const p of profiles) {
      if (p.isDirectory()) {
        cacheDirs.push(path.join(ffProfilesDir, p.name, 'cache2', 'entries'));
      }
    }
  } catch {
    // Firefox not installed
  }

  const allEntries: JunkFileEntry[] = [];
  for (const dir of cacheDirs) {
    const { entries } = await walkFilesSafe(dir, { maxDepth: 3 });
    allEntries.push(...entries);
  }
  return allEntries;
}

async function findEmptySubfolders(dirs: string[]): Promise<JunkFileEntry[]> {
  const empty: JunkFileEntry[] = [];
  for (const root of dirs) {
    let entries;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const fullPath = path.join(root, entry.name);
      try {
        const sub = await fs.readdir(fullPath);
        if (sub.length === 0) {
          const stat = await fs.stat(fullPath);
          empty.push({
            path: fullPath,
            name: entry.name,
            sizeBytes: 0,
            modifiedAt: stat.mtime.toISOString(),
            isDirectory: true,
          });
        }
      } catch {
        // ignore
      }
    }
  }
  return empty;
}

function summarizeCategory(
  meta: Omit<JunkCategoryScan, 'fileCount' | 'totalSizeBytes' | 'sampleFiles' | 'allPaths'>,
  entries: JunkFileEntry[],
  accessNote?: string
): JunkCategoryScan {
  const sorted = [...entries].sort((a, b) => b.sizeBytes - a.sizeBytes);
  return {
    ...meta,
    fileCount: entries.length,
    totalSizeBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
    sampleFiles: sorted.slice(0, 15),
    allPaths: entries.map((e) => e.path),
    accessNote,
  };
}

let lastScanMap = new Map<JunkCategoryId, JunkCategoryScan>();

export async function scanJunkFiles(): Promise<JunkScanResult> {
  const started = Date.now();
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const userTemp = process.env.TEMP || path.join(localAppData, 'Temp');
  const winTemp = 'C:\\Windows\\Temp';
  const explorerDir = path.join(localAppData, 'Microsoft', 'Windows', 'Explorer');
  const crashDumpsDir = path.join(localAppData, 'CrashDumps');
  const d3dCacheDir = path.join(localAppData, 'D3DSCache');
  const downloadsDir = path.join(home, 'Downloads');
  const desktopDir = path.join(home, 'Desktop');

  const [
    userTempRes,
    winTempRes,
    recycleRes,
    browserEntries,
    thumbRes,
    crashRes,
    d3dRes,
    oldInstallersRes,
    emptyDirs,
  ] = await Promise.all([
    walkFilesSafe(userTemp, { minAgeMs: ONE_DAY_MS, maxDepth: 4 }),
    walkFilesSafe(winTemp, { minAgeMs: ONE_DAY_MS, maxDepth: 3 }),
    scanRecycleBin(),
    scanBrowserCaches(),
    walkFilesSafe(explorerDir, {
      maxDepth: 1,
      filter: (name) => /^thumbcache_.*\.db$/i.test(name),
    }),
    walkFilesSafe(crashDumpsDir, { maxDepth: 2 }),
    walkFilesSafe(d3dCacheDir, { minAgeMs: ONE_DAY_MS, maxDepth: 2 }),
    walkFilesSafe(downloadsDir, {
      minAgeMs: THIRTY_DAYS_MS,
      maxDepth: 1,
      filter: (name) => /\.(exe|msi|msix|msp)$/i.test(name),
    }),
    findEmptySubfolders([downloadsDir, desktopDir]),
  ]);

  const categories: JunkCategoryScan[] = [
    summarizeCategory(
      {
        id: 'user-temp',
        title: 'Kullanıcı Geçici Dosyaları (%TEMP%)',
        description: '24 saatten eski geçici uygulama dosyaları. Aktif çalışan dosyalar atlanır.',
        risk: 'safe',
        defaultSelected: true,
      },
      userTempRes.entries
    ),
    summarizeCategory(
      {
        id: 'browser-cache',
        title: 'Tarayıcı Önbellekleri',
        description: 'Chrome, Edge, Brave, Opera ve Firefox disk önbelleği. Oturumlar, çerezler ve yer imleri korunur.',
        risk: 'safe',
        defaultSelected: true,
      },
      browserEntries
    ),
    {
      id: 'recycle-bin',
      title: 'Geri Dönüşüm Kutusu',
      description: 'Silinmiş ve Geri Dönüşüm Kutusunda bekleyen tüm öğeler.',
      risk: 'safe',
      defaultSelected: false,
      fileCount: recycleRes.count,
      totalSizeBytes: recycleRes.totalSizeBytes,
      sampleFiles: recycleRes.samples,
      allPaths: [],
    },
    summarizeCategory(
      {
        id: 'windows-temp',
        title: 'Windows Sistem Temp',
        description: 'C:\\Windows\\Temp klasöründeki 24 saatten eski geçici sistem dosyaları.',
        risk: 'safe',
        defaultSelected: true,
      },
      winTempRes.entries,
      winTempRes.accessDenied ? 'Bazı sistem dosyaları yönetici izni gerektirebilir.' : undefined
    ),
    summarizeCategory(
      {
        id: 'crash-dumps',
        title: 'Çökme Dökümleri & Shader Önbelleği',
        description: 'CrashDumps ve eski Direct3D shader önbellek dosyaları.',
        risk: 'safe',
        defaultSelected: true,
      },
      [...crashRes.entries, ...d3dRes.entries]
    ),
    summarizeCategory(
      {
        id: 'thumbnail-cache',
        title: 'Küçük Resim Önbelleği',
        description: 'Windows Gezgini thumbcache veritabanları (Windows otomatik yeniden oluşturur).',
        risk: 'safe',
        defaultSelected: false,
      },
      thumbRes.entries
    ),
    summarizeCategory(
      {
        id: 'old-installers',
        title: 'Eski Kurulum Dosyaları (İndirilenler)',
        description: 'İndirilenler klasöründe 30 günden eski .exe / .msi kurulum paketleri.',
        risk: 'review',
        defaultSelected: false,
      },
      oldInstallersRes.entries
    ),
    summarizeCategory(
      {
        id: 'empty-folders',
        title: 'Boş Klasörler',
        description: 'Masaüstü ve İndirilenler içindeki tamamen boş alt klasörler.',
        risk: 'review',
        defaultSelected: false,
      },
      emptyDirs
    ),
  ];

  lastScanMap = new Map(categories.map((c) => [c.id, c]));

  const totalReclaimableBytes = categories.reduce((sum, c) => sum + c.totalSizeBytes, 0);
  const totalFiles = categories.reduce((sum, c) => sum + c.fileCount, 0);

  return {
    categories,
    totalReclaimableBytes,
    totalFiles,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
}

export async function cleanSelectedJunk(params: {
  categoryIds: JunkCategoryId[];
  mode: 'trash' | 'permanent';
  trashItemFn: (targetPath: string) => Promise<void>;
}): Promise<JunkCleanResult> {
  let cleanedFiles = 0;
  let skippedFiles = 0;
  let freedBytes = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (const catId of params.categoryIds) {
    const scanned = lastScanMap.get(catId);
    if (!scanned) continue;

    if (catId === 'recycle-bin') {
      if (scanned.fileCount > 0) {
        try {
          await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'],
            { timeout: 15000 }
          );
          cleanedFiles += scanned.fileCount;
          freedBytes += scanned.totalSizeBytes;
        } catch (err) {
          errors.push({
            path: 'Geri Dönüşüm Kutusu',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
      continue;
    }

    for (const targetPath of scanned.allPaths) {
      if (isProtectedPath(targetPath)) {
        skippedFiles++;
        errors.push({ path: targetPath, message: 'Korumalı sistem yolu atlandı.' });
        continue;
      }

      try {
        const stat = await fs.stat(targetPath);
        const size = stat.isDirectory() ? 0 : stat.size;

        if (params.mode === 'trash') {
          await params.trashItemFn(targetPath);
        } else {
          if (stat.isDirectory()) {
            await fs.rmdir(targetPath);
          } else {
            await fs.unlink(targetPath);
          }
        }
        cleanedFiles++;
        freedBytes += size;
      } catch {
        // Locked by running process or permission denied -> skip safely
        skippedFiles++;
      }
    }
  }

  return {
    cleanedFiles,
    skippedFiles,
    freedBytes,
    mode: params.mode,
    errors,
  };
}
