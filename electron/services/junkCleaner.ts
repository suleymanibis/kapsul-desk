import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  JunkCategoryId,
  JunkCategoryScan,
  JunkCleanProgress,
  JunkCleanResult,
  JunkFileEntry,
  JunkScanResult,
  JunkSubBreakdown,
} from '../../shared/types';
import { getDataDir } from './storageService';
import { getKnownWindowsPaths } from './windowsPaths';

const execFileAsync = promisify(execFile);

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;

function getProtectedPrefixes(): string[] {
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/[\\/]+$/, '');
  const sysDrive = (process.env.SystemDrive || 'C:').toLowerCase().replace(/[\\/]+$/, '');
  return Array.from(
    new Set([
      `${sysRoot}\\system32`,
      `${sysRoot}\\syswow64`,
      `${sysRoot}\\winsxs`,
      `${sysDrive}\\program files`,
      `${sysDrive}\\program files (x86)`,
      `${sysDrive}\\boot`,
      `${sysDrive}\\recovery`,
      'c:\\windows\\system32',
      'c:\\windows\\syswow64',
      'c:\\windows\\winsxs',
      'c:\\program files',
      'c:\\program files (x86)',
      'c:\\boot',
      'c:\\recovery',
    ])
  );
}

export function isSafeSteamRedistPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).toLowerCase();
  return /\\steamapps\\common\\[^\\]+\\_commonredist(?:\\|$)/i.test(normalized);
}

export function isProtectedPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).toLowerCase().replace(/[\\/]+$/, '');
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/[\\/]+$/, '');
  if (/^[a-z]:$/.test(normalized)) return true;
  if (normalized === os.homedir().toLowerCase().replace(/[\\/]+$/, '')) return true;
  if (normalized === sysRoot || normalized === 'c:\\windows') return true;
  if (normalized === `${sysRoot}\\explorer.exe` || normalized === 'c:\\windows\\explorer.exe') return true;
  if (normalized.includes('\\.git\\') || normalized.endsWith('\\.git')) return true;
  for (const prefix of getProtectedPrefixes()) {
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
  if ($items.Count -lt 50) {
    $modIso = ''
    try {
      if ($item.ModifyDate) { $modIso = ([datetime]$item.ModifyDate).ToUniversalTime().ToString('o') }
    } catch {}
    $items += [PSCustomObject]@{ Name = [string]$item.Name; Path = [string]$item.Path; Size = $sz; ModifiedAt = $modIso }
  }
}
[PSCustomObject]@{ Count = $count; TotalSize = $totalSize; Samples = $items } | ConvertTo-Json -Depth 3 -Compress
`;
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout.trim() || '{}') as {
      Count?: number;
      TotalSize?: number;
      Samples?: Array<{ Name: string; Path: string; Size: number; ModifiedAt?: string }>;
    };
    const samples: JunkFileEntry[] = (parsed.Samples ?? []).map((s) => ({
      name: s.Name || 'Öğe',
      path: s.Path || 'Geri Dönüşüm Kutusu',
      sizeBytes: Number(s.Size) || 0,
      modifiedAt: s.ModifiedAt || '',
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
    path.join(localAppData, 'Opera Software', 'Opera Stable', 'Cache', 'Cache_Data'),
    path.join(localAppData, 'Opera Software', 'Opera GX Stable', 'Cache', 'Cache_Data'),
  ];

  // Scan Default + Profile N across Chromium browsers (cache only; never cookies/logins)
  const chromiumUserDataDirs = [
    path.join(localAppData, 'Google', 'Chrome', 'User Data'),
    path.join(localAppData, 'Microsoft', 'Edge', 'User Data'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
  ];
  for (const ud of chromiumUserDataDirs) {
    try {
      const entries = await fs.readdir(ud, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && (e.name === 'Default' || /^Profile \d+$/i.test(e.name))) {
          cacheDirs.push(path.join(ud, e.name, 'Cache', 'Cache_Data'));
          cacheDirs.push(path.join(ud, e.name, 'Code Cache'));
        }
      }
    } catch {
      // Browser not installed
    }
  }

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

  const walkResults = await Promise.all(
    cacheDirs.map((dir) => walkFilesSafe(dir, { maxDepth: 3 }))
  );
  return walkResults.flatMap((res) => res.entries);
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

async function scanDeveloperCaches(): Promise<{
  entries: JunkFileEntry[];
  breakdown: JunkSubBreakdown[];
}> {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

  const targets: Array<{ label: string; dirs: string[]; maxDepth: number }> = [
    {
      label: 'npm',
      dirs: [path.join(localAppData, 'npm-cache'), path.join(appData, 'npm-cache')],
      maxDepth: 5,
    },
    {
      label: 'pnpm',
      dirs: [path.join(localAppData, 'pnpm', 'store'), path.join(localAppData, 'pnpm-store')],
      maxDepth: 5,
    },
    {
      label: 'Yarn',
      dirs: [path.join(localAppData, 'Yarn', 'Cache')],
      maxDepth: 4,
    },
    {
      label: 'pip',
      dirs: [path.join(localAppData, 'pip', 'Cache')],
      maxDepth: 5,
    },
    {
      label: 'NuGet',
      dirs: [
        path.join(home, '.nuget', 'packages'),
        path.join(localAppData, 'NuGet', 'v3-cache'),
      ],
      maxDepth: 5,
    },
    {
      label: 'Gradle',
      dirs: [path.join(home, '.gradle', 'caches')],
      maxDepth: 5,
    },
    {
      label: 'Cargo',
      dirs: [
        path.join(home, '.cargo', 'registry', 'cache'),
        path.join(home, '.cargo', 'registry', 'src'),
      ],
      maxDepth: 4,
    },
  ];

  const results = await Promise.all(
    targets.map(async (t) => {
      const walked = await Promise.all(
        t.dirs.map((d) => walkFilesSafe(d, { maxDepth: t.maxDepth }))
      );
      const entries = walked.flatMap((w) => w.entries);
      return {
        label: t.label,
        entries,
        sizeBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
      };
    })
  );

  const breakdown: JunkSubBreakdown[] = results
    .filter((r) => r.entries.length > 0)
    .map((r) => ({
      label: r.label,
      sizeBytes: r.sizeBytes,
      fileCount: r.entries.length,
    }))
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  return {
    entries: results.flatMap((r) => r.entries),
    breakdown,
  };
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

async function scanGamerCaches(): Promise<{
  entries: JunkFileEntry[];
  breakdown: JunkSubBreakdown[];
}> {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const localLow = path.join(home, 'AppData', 'LocalLow');

  const steamRedistDirs = await discoverSteamCommonRedistDirs();

  const targets: Array<{ label: string; dirs: string[]; maxDepth: number }> = [
    {
      label: 'NVIDIA DX/GLCache',
      dirs: [
        path.join(localAppData, 'NVIDIA', 'DXCache'),
        path.join(localAppData, 'NVIDIA', 'GLCache'),
        path.join(localLow, 'NVIDIA', 'PerDriverVersion', 'DXCache'),
        path.join(localAppData, 'NVIDIA Corporation', 'NV_Cache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'AMD DxCache',
      dirs: [
        path.join(localAppData, 'AMD', 'DxCache'),
        path.join(localAppData, 'AMD', 'GLCache'),
        path.join(localAppData, 'AMD', 'VkCache'),
      ],
      maxDepth: 3,
    },
    {
      label: 'Steam _CommonRedist',
      dirs: steamRedistDirs,
      maxDepth: 5,
    },
  ];

  const results = await Promise.all(
    targets.map(async (t) => {
      const walked = await Promise.all(
        t.dirs.map((d) => walkFilesSafe(d, { maxDepth: t.maxDepth }))
      );
      const entries = walked.flatMap((w) => w.entries);
      return {
        label: t.label,
        entries,
        sizeBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
      };
    })
  );

  const breakdown: JunkSubBreakdown[] = results
    .filter((r) => r.entries.length > 0)
    .map((r) => ({
      label: r.label,
      sizeBytes: r.sizeBytes,
      fileCount: r.entries.length,
    }))
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  return {
    entries: results.flatMap((r) => r.entries),
    breakdown,
  };
}

interface InternalCategoryRecord {
  scan: JunkCategoryScan;
  entries: JunkFileEntry[];
}

function summarizeCategory(
  meta: Omit<JunkCategoryScan, 'fileCount' | 'totalSizeBytes' | 'sampleFiles' | 'allPaths'>,
  entries: JunkFileEntry[],
  accessNote?: string
): InternalCategoryRecord {
  const sorted = [...entries].sort((a, b) => b.sizeBytes - a.sizeBytes);
  return {
    scan: {
      ...meta,
      fileCount: entries.length,
      totalSizeBytes: entries.reduce((sum, e) => sum + e.sizeBytes, 0),
      sampleFiles: sorted.slice(0, 150),
      allPaths: entries.map((e) => e.path),
      accessNote,
    },
    entries,
  };
}

let lastScanMap = new Map<JunkCategoryId, InternalCategoryRecord>();
let cancelRequested = false;
let isCleaningActive = false;

export function cancelJunkClean(): void {
  cancelRequested = true;
}

export async function scanJunkFiles(): Promise<JunkScanResult> {
  const started = Date.now();
  const home = os.homedir();
  const known = getKnownWindowsPaths();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const userTemp = process.env.TEMP || path.join(localAppData, 'Temp');
  const winTemp = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
  const explorerDir = path.join(localAppData, 'Microsoft', 'Windows', 'Explorer');
  const crashDumpsDir = path.join(localAppData, 'CrashDumps');
  const d3dCacheDir = path.join(localAppData, 'D3DSCache');
  const downloadsDir = known.downloads;
  const desktopDir = known.desktop;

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
    devCacheRes,
    gamerCacheRes,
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
    scanDeveloperCaches(),
    scanGamerCaches(),
  ]);

  const records: InternalCategoryRecord[] = [
    summarizeCategory(
      {
        id: 'user-temp',
        group: 'standard',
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
        group: 'standard',
        title: 'Tarayıcı Önbellekleri',
        description: 'Chrome, Edge, Brave, Opera ve Firefox disk önbelleği. Oturumlar, çerezler ve yer imleri korunur.',
        risk: 'safe',
        defaultSelected: true,
      },
      browserEntries
    ),
    {
      scan: {
        id: 'recycle-bin',
        group: 'standard',
        title: 'Geri Dönüşüm Kutusu',
        description: 'Silinmiş ve Geri Dönüşüm Kutusunda bekleyen öğeler. Kurtarmak isteyebileceğin dosyalar olabilir.',
        risk: 'review',
        defaultSelected: false,
        fileCount: recycleRes.count,
        totalSizeBytes: recycleRes.totalSizeBytes,
        sampleFiles: recycleRes.samples,
        allPaths: [],
      },
      entries: [],
    },
    summarizeCategory(
      {
        id: 'windows-temp',
        group: 'standard',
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
        group: 'standard',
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
        group: 'standard',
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
        group: 'standard',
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
        group: 'standard',
        title: 'Boş Klasörler',
        description: 'Masaüstü ve İndirilenler içindeki tamamen boş alt klasörler.',
        risk: 'review',
        defaultSelected: false,
      },
      emptyDirs
    ),
    summarizeCategory(
      {
        id: 'dev-caches',
        group: 'developer',
        title: 'Geliştirici Paket Önbellekleri',
        description:
          'npm, pnpm, Yarn, pip, NuGet, Gradle ve Cargo paket önbellekleri (yeniden indirilebilir, opsiyonel).',
        risk: 'review',
        defaultSelected: false,
        breakdown: devCacheRes.breakdown,
      },
      devCacheRes.entries
    ),
    summarizeCategory(
      {
        id: 'gamer-caches',
        group: 'gamer',
        title: 'Oyuncu Shader & Redist Önbellekleri',
        description:
          'NVIDIA DXCache/GLCache, AMD DxCache ve Steam _CommonRedist kurulum kalıntıları (opsiyonel).',
        risk: 'review',
        defaultSelected: false,
        breakdown: gamerCacheRes.breakdown,
      },
      gamerCacheRes.entries
    ),
  ];

  lastScanMap = new Map(records.map((r) => [r.scan.id, r]));
  const categories = records.map((r) => r.scan);

  return {
    categories,
    totalReclaimableBytes: categories.reduce((sum, c) => sum + c.totalSizeBytes, 0),
    totalFiles: categories.reduce((sum, c) => sum + c.fileCount, 0),
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
  };
}

/**
 * Fast batched Win32 SHFileOperationW Recycle Bin mover (~250 files per single Win32 call).
 * Orders of magnitude faster than calling shell.trashItem() sequentially 16,000 times.
 */
async function batchTrashPathsWin32(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const runId = crypto.randomBytes(4).toString('hex');
  const listFile = path.join(dir, `kapsul-trash-${runId}.txt`);
  const scriptFile = path.join(dir, `kapsul-trash-${runId}.ps1`);

  await fs.writeFile(listFile, `\uFEFF${paths.join('\r\n')}`, 'utf-8');

  const psScript = `
$ErrorActionPreference = 'Stop'
$cs = @'
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class KapsulBatchTrash {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT {
        public IntPtr hwnd;
        public uint wFunc;
        public string pFrom;
        public string pTo;
        public ushort fFlags;
        public bool fAnyOperationsAborted;
        public IntPtr hNameMappings;
        public string lpszProgressTitle;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHFileOperation(ref SHFILEOPSTRUCT FileOp);

    public static int TrashList(string[] files) {
        var existing = new System.Collections.Generic.List<string>();
        foreach (var f in files) {
            if (!string.IsNullOrEmpty(f) && (File.Exists(f) || Directory.Exists(f))) {
                existing.Add(f);
            }
        }
        if (existing.Count == 0) return 0;
        string doubleNull = string.Join("\\0", existing) + "\\0\\0";
        var op = new SHFILEOPSTRUCT {
            wFunc = 0x0003, // FO_DELETE
            pFrom = doubleNull,
            fFlags = 0x0040 | 0x0010 | 0x0004 | 0x0400 // ALLOWUNDO | NOCONFIRMATION | SILENT | NOERRORUI
        };
        return SHFileOperation(ref op);
    }
}
'@
if (-not ('KapsulBatchTrash' -as [type])) {
  Add-Type -TypeDefinition $cs -Language CSharp
}
$lines = [string[]]@(Get-Content -LiteralPath $env:KAPSUL_TRASH_LIST -Encoding UTF8)
$rc = [KapsulBatchTrash]::TrashList($lines)
Write-Output $rc
`;

  await fs.writeFile(scriptFile, `\uFEFF${psScript}`, 'utf-8');
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile],
      { timeout: 30000, windowsHide: true, env: { ...process.env, KAPSUL_TRASH_LIST: listFile } }
    );
    return stdout.trim() === '0';
  } catch {
    return false;
  } finally {
    await fs.rm(listFile, { force: true }).catch(() => {});
    await fs.rm(scriptFile, { force: true }).catch(() => {});
  }
}

export async function cleanSelectedJunk(params: {
  categoryIds: JunkCategoryId[];
  mode: 'trash' | 'permanent';
  excludedPaths?: string[];
  trashItemFn: (targetPath: string) => Promise<void>;
  onProgress?: (progress: JunkCleanProgress) => void;
}): Promise<JunkCleanResult> {
  if (isCleaningActive) {
    throw new Error('Temizlik işlemi zaten devam ediyor.');
  }
  isCleaningActive = true;
  cancelRequested = false;
  const startedAt = Date.now();
  const excludedSet = new Set(
    (params.excludedPaths ?? []).map((p) => path.resolve(p).toLowerCase())
  );

  try {
  let totalFiles = 0;
  for (const catId of params.categoryIds) {
    const rec = lastScanMap.get(catId);
    if (!rec) continue;
    if (catId === 'recycle-bin') {
      totalFiles += rec.scan.fileCount;
    } else {
      totalFiles += rec.entries.filter((e) => !excludedSet.has(path.resolve(e.path).toLowerCase())).length;
    }
  }

  let processedFiles = 0;
  let cleanedFiles = 0;
  let skippedFiles = 0;
  let failedFiles = 0;
  let freedBytes = 0;
  const errors: Array<{ path: string; message: string }> = [];
  let lastEmitAt = 0;

  const emitProgress = (activeCategoryId: JunkCategoryId, currentFile: string, force = false) => {
    if (!params.onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < 90) return;
    lastEmitAt = now;
    const elapsedMs = Math.max(1, now - startedAt);
    const percent = totalFiles > 0 ? Math.min(100, Math.round((processedFiles / totalFiles) * 100)) : 100;
    params.onProgress({
      activeCategoryId,
      processedFiles,
      totalFiles,
      percent,
      cleanedFiles,
      skippedFiles,
      freedBytes,
      currentFile,
      elapsedMs,
      rateFilesPerSec: Math.round((processedFiles / elapsedMs) * 1000),
    });
  };

  for (const catId of params.categoryIds) {
    if (cancelRequested) break;
    const rec = lastScanMap.get(catId);
    if (!rec) continue;

    if (catId === 'recycle-bin') {
      emitProgress(catId, 'Recycle Bin', true);
      if (rec.scan.fileCount > 0) {
        try {
          await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'],
            { timeout: 20000, windowsHide: true }
          );
          cleanedFiles += rec.scan.fileCount;
          freedBytes += rec.scan.totalSizeBytes;
          lastScanMap.set(catId, {
            scan: {
              ...rec.scan,
              fileCount: 0,
              totalSizeBytes: 0,
              sampleFiles: [],
              allPaths: [],
            },
            entries: [],
          });
        } catch (err) {
          failedFiles += rec.scan.fileCount;
          errors.push({
            path: 'Geri Dönüşüm Kutusu',
            message: err instanceof Error ? err.message : String(err),
          });
        }
        processedFiles += rec.scan.fileCount;
        emitProgress(catId, 'Recycle Bin', true);
      }
      continue;
    }

    const safeEntries: JunkFileEntry[] = [];
    for (const entry of rec.entries) {
      if (excludedSet.has(path.resolve(entry.path).toLowerCase())) {
        skippedFiles++;
        continue;
      }
      const allowedRedist = catId === 'gamer-caches' && isSafeSteamRedistPath(entry.path);
      if (isProtectedPath(entry.path) && !allowedRedist) {
        skippedFiles++;
        processedFiles++;
        errors.push({ path: entry.path, message: 'Korumalı sistem yolu atlandı.' });
      } else {
        safeEntries.push(entry);
      }
    }

    if (safeEntries.length === 0) continue;

    const cleanedPaths = new Set<string>();

    if (params.mode === 'permanent') {
      // High-throughput 48-way concurrent deletion using cached scan sizes (zero redundant fs.stat)
      const CONCURRENCY = 48;
      let cursor = 0;

      const worker = async () => {
        while (cursor < safeEntries.length && !cancelRequested) {
          const item = safeEntries[cursor++];
          try {
            if (item.isDirectory) {
              await fs.rmdir(item.path);
            } else {
              await fs.unlink(item.path);
            }
            cleanedFiles++;
            freedBytes += item.sizeBytes;
            cleanedPaths.add(item.path);
          } catch (err) {
            const code = (err as NodeJS.ErrnoException)?.code;
            if (code === 'ENOENT') {
              skippedFiles++;
            } else {
              failedFiles++;
              if (errors.length < 25) {
                errors.push({
                  path: item.path,
                  message: err instanceof Error ? err.message : String(err),
                });
              }
            }
          }
          processedFiles++;
          emitProgress(catId, item.name);
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, safeEntries.length) }, () => worker())
      );
      emitProgress(catId, safeEntries[safeEntries.length - 1]?.name || '', true);
    } else {
      // Fast batched Recycle Bin deletion (200 files per SHFileOperationW call!)
      const BATCH_SIZE = 200;
      for (let i = 0; i < safeEntries.length && !cancelRequested; i += BATCH_SIZE) {
        const rawChunk = safeEntries.slice(i, i + BATCH_SIZE);
        // Re-verify empty directories right before trashing so files added after scan are never deleted
        const chunk: JunkFileEntry[] = [];
        for (const item of rawChunk) {
          if (item.isDirectory) {
            try {
              const contents = await fs.readdir(item.path);
              if (contents.length > 0) {
                skippedFiles++;
                processedFiles++;
                continue;
              }
            } catch {
              skippedFiles++;
              processedFiles++;
              continue;
            }
          }
          chunk.push(item);
        }
        if (chunk.length === 0) continue;
        emitProgress(catId, chunk[0].name, true);

        const batchOk = await batchTrashPathsWin32(chunk.map((c) => c.path));

        if (batchOk) {
          // Verify quickly in parallel which paths were actually moved vs locked
          await Promise.all(
            chunk.map(async (item) => {
              try {
                await fs.access(item.path);
                failedFiles++;
              } catch {
                cleanedFiles++;
                freedBytes += item.sizeBytes;
                cleanedPaths.add(item.path);
              }
              processedFiles++;
            })
          );
        } else {
          // Fallback to Electron shell.trashItem concurrently (8-way) if a locked file aborted the Win32 batch
          let idx = 0;
          const fallbackWorker = async () => {
            while (idx < chunk.length && !cancelRequested) {
              const item = chunk[idx++];
              try {
                await params.trashItemFn(item.path);
                cleanedFiles++;
                freedBytes += item.sizeBytes;
                cleanedPaths.add(item.path);
              } catch (err) {
                const code = (err as NodeJS.ErrnoException)?.code;
                if (code === 'ENOENT') {
                  skippedFiles++;
                } else {
                  failedFiles++;
                  if (errors.length < 25) {
                    errors.push({
                      path: item.path,
                      message: err instanceof Error ? err.message : String(err),
                    });
                  }
                }
              }
              processedFiles++;
              emitProgress(catId, item.name);
            }
          };
          await Promise.all(Array.from({ length: Math.min(8, chunk.length) }, () => fallbackWorker()));
        }

        emitProgress(catId, chunk[chunk.length - 1]?.name || '', true);
      }
    }

    if (cleanedPaths.size > 0) {
      const remaining = rec.entries.filter((e) => !cleanedPaths.has(e.path));
      lastScanMap.set(
        catId,
        summarizeCategory(
          {
            id: rec.scan.id,
            group: rec.scan.group,
            title: rec.scan.title,
            description: rec.scan.description,
            risk: rec.scan.risk,
            defaultSelected: rec.scan.defaultSelected,
            breakdown: rec.scan.breakdown,
          },
          remaining,
          rec.scan.accessNote
        )
      );
    }
  }

  return {
    cleanedFiles,
    skippedFiles,
    failedFiles,
    freedBytes,
    mode: params.mode,
    cancelled: cancelRequested,
    durationMs: Date.now() - startedAt,
    errors,
  };
  } finally {
    isCleaningActive = false;
  }
}
