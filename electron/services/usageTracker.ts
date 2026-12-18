import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type {
  AppCategoryId,
  AppUsageSummary,
  InstalledApp,
  UsageRange,
  UsageSnapshot,
  UsageTimelinePoint,
} from '../../shared/types';
import { categorizeApp } from './categorizer';
import { getDataDir } from './storageService';

const execFileAsync = promisify(execFile);

const IGNORED_PROCESSES = new Set([
  'idle',
  'system',
  'registry',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'svchost',
  'fontdrvhost',
  'winlogon',
  'dwm',
  'memory compression',
  'sihost',
  'taskhostw',
  'ctfmon',
  'conhost',
  'runtimebroker',
  'searchhost',
  'searchindexer',
  'startmenuexperiencehost',
  'shellexperiencehost',
  'textinputhost',
  'lockapp',
  'dllhost',
  'wmiprvse',
  'spoolsv',
  'audiodg',
  'msmpeng',
  'nissrv',
  'securityhealthservice',
  'securityhealthsystray',
  'smartscreen',
  'applicationframehost',
  'backgroundtaskhost',
  'compattelrunner',
  'trustedinstaller',
  'tiworker',
  'wuauclt',
  'usoclient',
  'mousocoreworker',
  'powershell',
  'pwsh',
  'cmd',
  'wscript',
  'cscript',
  'electron',
]);

const FRIENDLY_PROCESS_NAMES: Record<string, string> = {
  code: 'Visual Studio Code',
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
  firefox: 'Mozilla Firefox',
  brave: 'Brave Browser',
  opera: 'Opera',
  idea64: 'IntelliJ IDEA',
  pycharm64: 'PyCharm',
  webstorm64: 'WebStorm',
  clion64: 'CLion',
  rider64: 'JetBrains Rider',
  datagrip64: 'DataGrip',
  studio64: 'Android Studio',
  devenv: 'Visual Studio',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  discord: 'Discord',
  slack: 'Slack',
  spotify: 'Spotify',
  steam: 'Steam',
  steamwebhelper: 'Steam',
  epicgameslauncher: 'Epic Games Launcher',
  riotclientservices: 'Riot Client',
  riotclientux: 'Riot Client',
  valorant: 'VALORANT',
  'valorant-win64-shipping': 'VALORANT',
  leagueclient: 'League of Legends',
  'league of legends': 'League of Legends',
  cs2: 'Counter-Strike 2',
  'docker desktop': 'Docker Desktop',
  obs64: 'OBS Studio',
  photoshop: 'Adobe Photoshop',
  premiere: 'Adobe Premiere Pro',
  afterfx: 'Adobe After Effects',
  blender: 'Blender',
  vlc: 'VLC Media Player',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  winword: 'Microsoft Word',
  excel: 'Microsoft Excel',
  powerpnt: 'Microsoft PowerPoint',
  onenote: 'Microsoft OneNote',
  outlook: 'Microsoft Outlook',
  notion: 'Notion',
  obsidian: 'Obsidian',
  windowsterminal: 'Windows Terminal',
  explorer: 'File Explorer',
  kapsul: 'Kapsül',
  totalcmd64: 'Total Commander',
  qbittorrent: 'qBittorrent',
};

interface DailyBucket {
  activeSeconds: number;
  runningSeconds: number;
  ramSumBytes: number;
  peakRamBytes: number;
  cpuPctSum: number;
  cpuSampleCount?: number;
  gpuPctSum: number;
  sampleCount: number;
  hourlyActive?: Record<string, number>;
  hourlyRunning?: Record<string, number>;
}

interface PersistedAppRecord {
  key: string;
  displayName: string;
  processName: string;
  executablePath: string;
  category: AppCategoryId;
  storageBytes: number;
  lastSeenAt: string;
  daily: Record<string, DailyBucket>;
}

interface PersistedUsageFile {
  version: 1;
  records: Record<string, PersistedAppRecord>;
}

interface LiveMetricState {
  isRunningNow: boolean;
  isForegroundNow: boolean;
  liveRamBytes: number;
  liveCpuPct: number;
  liveGpuPct: number;
}

interface RawSampleProcess {
  pid: number;
  name: string;
  path: string;
  desc: string;
  ram: number;
  cpuMs: number;
  hasWindow: boolean;
}

interface RawSamplePayload {
  fgPid: number;
  cpuCount: number;
  tsMs: number;
  procs: RawSampleProcess[];
  gpuByPid: Record<string, number>;
}

function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildUsageTimeline(
  records: Record<string, { daily?: Record<string, DailyBucket> }>,
  range: UsageRange,
  nowDate = new Date()
): UsageTimelinePoint[] {
  const todayKey = getTodayKey(nowDate);
  const currentHourKey = String(nowDate.getHours()).padStart(2, '0');

  if (range === 'today') {
    const activeByHour = new Map<string, number>();
    const runningMaxByHour = new Map<string, number>();

    for (const rec of Object.values(records)) {
      const bucket = rec?.daily?.[todayKey];
      if (!bucket) continue;
      if (bucket.hourlyActive) {
        for (const [hr, secs] of Object.entries(bucket.hourlyActive)) {
          activeByHour.set(hr, (activeByHour.get(hr) ?? 0) + Math.max(0, secs));
        }
      }
      if (bucket.hourlyRunning) {
        for (const [hr, secs] of Object.entries(bucket.hourlyRunning)) {
          runningMaxByHour.set(hr, Math.max(runningMaxByHour.get(hr) ?? 0, Math.max(0, secs)));
        }
      }
    }

    const points: UsageTimelinePoint[] = [];
    for (let h = 0; h < 24; h++) {
      const hr = String(h).padStart(2, '0');
      points.push({
        key: `${todayKey}T${hr}`,
        label: `${hr}:00`,
        activeSeconds: Math.min(3600, Math.round(activeByHour.get(hr) ?? 0)),
        runningSeconds: Math.min(3600, Math.round(runningMaxByHour.get(hr) ?? 0)),
        isCurrent: hr === currentHourKey,
      });
    }
    return points;
  }

  const dayCount = range === '7d' ? 7 : 14;
  const activeByDay = new Map<string, number>();
  const runningMaxByDay = new Map<string, number>();

  for (const rec of Object.values(records)) {
    if (!rec?.daily) continue;
    for (const [dayKey, bucket] of Object.entries(rec.daily)) {
      activeByDay.set(dayKey, (activeByDay.get(dayKey) ?? 0) + Math.max(0, bucket.activeSeconds || 0));
      runningMaxByDay.set(
        dayKey,
        Math.max(runningMaxByDay.get(dayKey) ?? 0, Math.max(0, bucket.runningSeconds || 0))
      );
    }
  }

  const points: UsageTimelinePoint[] = [];
  for (let offset = dayCount - 1; offset >= 0; offset--) {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - offset);
    const key = getTodayKey(d);
    points.push({
      key,
      label: key,
      activeSeconds: Math.round(activeByDay.get(key) ?? 0),
      runningSeconds: Math.round(runningMaxByDay.get(key) ?? 0),
      isCurrent: key === todayKey,
    });
  }
  return points;
}

export function normalizeAppProcessKey(procName: string, desc?: string): { key: string; displayName: string } {
  const lower = (procName || '').toLowerCase().replace(/\.exe$/i, '').trim();
  if (FRIENDLY_PROCESS_NAMES[lower]) {
    const friendly = FRIENDLY_PROCESS_NAMES[lower];
    return { key: friendly.toLowerCase().replace(/[^a-z0-9]+/g, '-'), displayName: friendly };
  }
  // Group Steam helpers / Riot helpers cleanly
  if (lower.startsWith('steamweb')) return { key: 'steam', displayName: 'Steam' };
  if (lower.startsWith('msedgewebview')) return { key: 'microsoft-edge', displayName: 'Microsoft Edge' };
  if (lower.startsWith('chrome')) return { key: 'google-chrome', displayName: 'Google Chrome' };
  if (lower.startsWith('discord')) return { key: 'discord', displayName: 'Discord' };

  const cleanDesc = (desc || '').trim();
  const displayName =
    cleanDesc && cleanDesc.length >= 2 && cleanDesc.length <= 48 && !/host process|windows/i.test(cleanDesc)
      ? cleanDesc
      : procName;
  return {
    key: lower.replace(/[^a-z0-9]+/g, '-') || 'unknown',
    displayName,
  };
}

export type UsageSamplingMode = 'active' | 'window' | 'background';

const MODE_INTERVAL_MS: Record<UsageSamplingMode, number> = {
  active: 10_000,
  window: 20_000,
  background: 45_000,
};
const ACTIVE_BOOST_DURATION_MS = 25_000;
const INITIAL_START_DELAY_MS = 6_000;

class UsageTrackerService {
  private timer: NodeJS.Timeout | null = null;
  private sampling = false;
  private running = false;
  private paused = false;
  private mode: UsageSamplingMode = 'background';
  private activeBoostUntilMs = 0;
  private records: Record<string, PersistedAppRecord> = {};
  private liveMap = new Map<string, LiveMetricState>();
  private prevPidCpuMs = new Map<string, number>();
  private prevSampleTsMs = 0;
  private lastSampledAt: string | null = null;
  private installedSizeIndex = new Map<string, number>();
  private folderSizeCache = new Map<string, number>();
  private dirty = false;
  private lastSaveMs = 0;
  private loaded = false;
  private samplerScriptWrittenPath: string | null = null;

  private getStorePath(): string {
    return path.join(getDataDir(), 'usage-stats.json');
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(this.getStorePath(), 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedUsageFile>;
      if (parsed.records && typeof parsed.records === 'object') {
        this.records = parsed.records;
        this.pruneStaleDailyBuckets(365);
      }
    } catch {
      this.records = {};
    }
  }

  private pruneStaleDailyBuckets(maxRetentionDays: number): void {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - maxRetentionDays);
    const cutoffKey = getTodayKey(cutoff);
    for (const [recKey, rec] of Object.entries(this.records)) {
      if (!rec?.daily) continue;
      for (const dayKey of Object.keys(rec.daily)) {
        if (dayKey < cutoffKey) {
          delete rec.daily[dayKey];
          this.dirty = true;
        }
      }
      if (Object.keys(rec.daily).length === 0) {
        delete this.records[recKey];
        this.dirty = true;
      }
    }
  }

  public async flushSave(force = false): Promise<void> {
    if (!this.dirty && !force) return;
    const now = Date.now();
    if (!force && now - this.lastSaveMs < 20000) return;
    this.lastSaveMs = now;
    let tmp = '';
    try {
      const dir = getDataDir();
      await fs.mkdir(dir, { recursive: true });
      const payload: PersistedUsageFile = { version: 1, records: this.records };
      tmp = path.join(dir, `usage-stats.${crypto.randomBytes(4).toString('hex')}.tmp`);
      await fs.writeFile(tmp, JSON.stringify(payload), 'utf-8');
      await fs.rename(tmp, this.getStorePath());
      this.dirty = false;
    } catch {
      if (tmp) {
        await fs.rm(tmp, { force: true }).catch(() => {});
      }
    }
  }

  public seedInstalledApps(apps: InstalledApp[]): void {
    for (const app of apps) {
      if (app.sizeBytes && app.sizeBytes > 0) {
        this.installedSizeIndex.set(app.name.toLowerCase(), app.sizeBytes);
        if (app.installLocation) {
          this.installedSizeIndex.set(path.resolve(app.installLocation).toLowerCase(), app.sizeBytes);
        }
      }
    }
  }

  private async estimateStorageForApp(displayName: string, execPath: string): Promise<number> {
    const byName = this.installedSizeIndex.get(displayName.toLowerCase());
    if (byName && byName > 0) return byName;

    if (!execPath) return 0;
    const parentDir = path.dirname(execPath);
    const parentLower = parentDir.toLowerCase();

    // Never walk C:\Windows or C:\Program Files root
    if (
      parentLower === 'c:\\windows' ||
      parentLower === 'c:\\windows\\system32' ||
      parentLower === 'c:\\program files' ||
      parentLower === 'c:\\program files (x86)'
    ) {
      try {
        const st = await fs.stat(execPath);
        return st.size;
      } catch {
        return 0;
      }
    }

    // Check installedSizeIndex prefix match (require specific app folder + path boundary)
    for (const [loc, sz] of this.installedSizeIndex.entries()) {
      if (!loc.includes('\\')) continue;
      const cleanLoc = loc.replace(/\\+$/, '');
      if (cleanLoc.split('\\').filter(Boolean).length < 3) continue;
      if (parentLower === cleanLoc || parentLower.startsWith(`${cleanLoc}\\`)) {
        return sz;
      }
    }

    if (this.folderSizeCache.has(parentLower)) {
      return this.folderSizeCache.get(parentLower) ?? 0;
    }

    // Fast bounded directory size estimation (depth 2, max 350 files)
    let total = 0;
    let count = 0;
    async function walk(dir: string, depth: number): Promise<void> {
      if (count > 350) return;
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (count > 350) break;
        count++;
        const fp = path.join(dir, e.name);
        if (e.isFile()) {
          try {
            total += (await fs.stat(fp)).size;
          } catch {
            // ignore
          }
        } else if (e.isDirectory() && depth < 2) {
          await walk(fp, depth + 1);
        }
      }
    }

    await walk(parentDir, 0);
    if (this.folderSizeCache.size >= 500) {
      const oldestKey = this.folderSizeCache.keys().next().value;
      if (oldestKey !== undefined) this.folderSizeCache.delete(oldestKey);
    }
    this.folderSizeCache.set(parentLower, total);
    return total;
  }

  public getEffectiveMode(nowMs = Date.now()): UsageSamplingMode {
    if (this.activeBoostUntilMs > nowMs) return 'active';
    return this.mode;
  }

  public getCurrentIntervalMs(nowMs = Date.now()): number {
    return MODE_INTERVAL_MS[this.getEffectiveMode(nowMs)];
  }

  public setMode(mode: UsageSamplingMode): void {
    const prevInterval = this.getCurrentIntervalMs();
    this.mode = mode;
    if (mode === 'background') {
      this.activeBoostUntilMs = 0;
    }
    const nextInterval = this.getCurrentIntervalMs();
    if (this.running && !this.paused && !this.sampling && nextInterval < prevInterval) {
      this.scheduleNext(Math.min(nextInterval, 2000));
    }
  }

  public boostActiveMode(durationMs = ACTIVE_BOOST_DURATION_MS): void {
    this.activeBoostUntilMs = Math.max(this.activeBoostUntilMs, Date.now() + durationMs);
  }

  public pause(): void {
    if (this.paused) return;
    this.paused = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    void this.flushSave(false);
  }

  public resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.running && !this.sampling) {
      this.scheduleNext(3000);
    }
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    void this.load().then(() => {
      if (this.running && !this.paused) {
        this.scheduleNext(INITIAL_START_DELAY_MS);
      }
    });
  }

  public stop(): void {
    this.running = false;
    this.paused = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    void this.flushSave(true);
  }

  private scheduleNext(overrideDelayMs?: number): void {
    if (!this.running || this.paused) return;
    if (this.timer) clearTimeout(this.timer);
    const delayMs = overrideDelayMs ?? this.getCurrentIntervalMs();
    this.timer = setTimeout(() => {
      void this.loopTick();
    }, delayMs);
  }

  private async loopTick(): Promise<void> {
    if (!this.running || this.paused) return;
    const includeGpu = this.getEffectiveMode() === 'active';
    await this.sampleOnce({ includeGpu });
    this.scheduleNext();
  }

  public async sampleOnce(options?: { includeGpu?: boolean }): Promise<void> {
    if (this.sampling) return;
    this.sampling = true;
    await this.load();

    const includeGpu = options?.includeGpu ?? (this.getEffectiveMode() === 'active');

    try {
      const dataDir = getDataDir();
      const scriptPath = path.join(dataDir, 'kapsul-usage-sampler-v2.ps1');
      const dllPath = path.join(dataDir, 'kapsul-fg-v1.dll');
      if (this.samplerScriptWrittenPath !== scriptPath) {
        await fs.mkdir(dataDir, { recursive: true });

        const psScript = `
param([switch]$IncludeGpu, [string]$DllPath = '')
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
if (-not ('KapsulFg' -as [type])) {
  if ($DllPath -and (Test-Path -LiteralPath $DllPath)) {
    try { [void][System.Reflection.Assembly]::LoadFrom($DllPath) } catch {}
  }
  if (-not ('KapsulFg' -as [type])) {
    $cs = @'
using System;
using System.Runtime.InteropServices;
public static class KapsulFg {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  public static int GetFgPid() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return 0;
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    return (int)pid;
  }
}
'@
    if ($DllPath) {
      try {
        Add-Type -TypeDefinition $cs -Language CSharp -OutputAssembly $DllPath
        [void][System.Reflection.Assembly]::LoadFrom($DllPath)
      } catch {
        Add-Type -TypeDefinition $cs -Language CSharp
      }
    } else {
      Add-Type -TypeDefinition $cs -Language CSharp
    }
  }
}

$fgPid = [KapsulFg]::GetFgPid()
$gpuMap = @{}
if ($IncludeGpu) {
  try {
    $gpuSamples = (Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction SilentlyContinue).CounterSamples
    foreach ($s in $gpuSamples) {
      if ($s.CookedValue -gt 0.01 -and $s.Path -match 'pid_(\\d+)_') {
        $pidKey = $Matches[1]
        $prev = if ($gpuMap.ContainsKey($pidKey)) { [double]$gpuMap[$pidKey] } else { 0.0 }
        $gpuMap[$pidKey] = [Math]::Min(100.0, $prev + [double]$s.CookedValue)
      }
    }
  } catch {}
}

$procs = [System.Collections.Generic.List[object]]::new()
foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
  try {
    $ws = [int64]$p.WorkingSet64
    $hasWin = ($p.MainWindowHandle -ne [IntPtr]::Zero)
    if (-not $hasWin -and $ws -lt 25MB -and $p.Id -ne $fgPid) { continue }
    $pathStr = ''
    $descStr = ''
    try {
      $pathStr = [string]$p.MainModule.FileName
      $descStr = [string]$p.MainModule.FileVersionInfo.FileDescription
    } catch {}
    $cpuMs = 0.0
    try { $cpuMs = [double]$p.TotalProcessorTime.TotalMilliseconds } catch {}
    $procs.Add([PSCustomObject]@{
      pid = $p.Id
      name = [string]$p.ProcessName
      path = $pathStr
      desc = $descStr
      ram = $ws
      cpuMs = [Math]::Round($cpuMs, 1)
      hasWindow = $hasWin
    })
  } catch {} finally {
    try { $p.Dispose() } catch {}
  }
}

[PSCustomObject]@{
  fgPid = $fgPid
  cpuCount = [Environment]::ProcessorCount
  tsMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  procs = $procs
  gpuByPid = $gpuMap
} | ConvertTo-Json -Depth 4 -Compress
`;
        await fs.writeFile(scriptPath, `\uFEFF${psScript}`, 'utf-8');
        this.samplerScriptWrittenPath = scriptPath;
      }

      const psArgs = [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-DllPath',
        dllPath,
      ];
      if (includeGpu) psArgs.push('-IncludeGpu');

      const { stdout } = await execFileAsync('powershell.exe', psArgs, {
        maxBuffer: 15 * 1024 * 1024,
        timeout: 15000,
        windowsHide: true,
      });
      const trimmed = stdout.trim();
      if (!trimmed) return;
      const sample = JSON.parse(trimmed) as RawSamplePayload;
      const procs = Array.isArray(sample.procs) ? sample.procs : [];
      const cpuCount = Math.max(1, sample.cpuCount || os.cpus().length || 1);
      const rawDeltaMs = this.prevSampleTsMs > 0 ? sample.tsMs - this.prevSampleTsMs : 0;
      const sleepGapThresholdMs = Math.max(45_000, this.getCurrentIntervalMs() * 2.5);
      const resumedFromSleep = rawDeltaMs > sleepGapThresholdMs;
      const fallbackDeltaMs = this.getCurrentIntervalMs();
      const deltaWallMs =
        this.prevSampleTsMs > 0 && !resumedFromSleep ? Math.max(1000, rawDeltaMs) : fallbackDeltaMs;
      const deltaSec = Math.round(deltaWallMs / 1000);

      // Aggregate per normalized app key
      const grouped = new Map<
        string,
        {
          displayName: string;
          processName: string;
          executablePath: string;
          ramBytes: number;
          cpuPct: number;
          hasCpuDelta: boolean;
          gpuPct: number;
          isForeground: boolean;
          hasWindow: boolean;
          isKnownFriendly: boolean;
        }
      >();

      const nextPidCpu = new Map<string, number>();

      for (const proc of procs) {
        const lower = (proc.name || '').toLowerCase();
        const pidKey = `${proc.pid}:${lower}`;
        nextPidCpu.set(pidKey, proc.cpuMs);
        if (!lower || IGNORED_PROCESSES.has(lower)) continue;

        const prevCpu = this.prevPidCpuMs.get(pidKey);
        let cpuPct = 0;
        let gotCpuDelta = false;
        if (!resumedFromSleep && prevCpu !== undefined && proc.cpuMs >= prevCpu && this.prevSampleTsMs > 0) {
          cpuPct = Math.min(100, ((proc.cpuMs - prevCpu) / (deltaWallMs * cpuCount)) * 100);
          gotCpuDelta = true;
        }

        const gpuPct = Number(sample.gpuByPid?.[String(proc.pid)] || 0);
        const { key, displayName } = normalizeAppProcessKey(proc.name, proc.desc);

        const cur = grouped.get(key) ?? {
          displayName,
          processName: proc.name,
          executablePath: proc.path || '',
          ramBytes: 0,
          cpuPct: 0,
          hasCpuDelta: false,
          gpuPct: 0,
          isForeground: false,
          hasWindow: false,
          isKnownFriendly: false,
        };
        cur.ramBytes += proc.ram || 0;
        cur.cpuPct = Math.min(100, cur.cpuPct + cpuPct);
        if (gotCpuDelta) cur.hasCpuDelta = true;
        cur.gpuPct = Math.min(100, cur.gpuPct + gpuPct);
        if (proc.pid === sample.fgPid) cur.isForeground = true;
        if (proc.hasWindow) cur.hasWindow = true;
        if (FRIENDLY_PROCESS_NAMES[lower]) cur.isKnownFriendly = true;
        if (!cur.executablePath && proc.path) cur.executablePath = proc.path;
        grouped.set(key, cur);
      }

      this.prevPidCpuMs = nextPidCpu;
      this.prevSampleTsMs = sample.tsMs;
      this.lastSampledAt = new Date().toISOString();

      const now = new Date();
      const today = getTodayKey(now);
      const hourKey = String(now.getHours()).padStart(2, '0');
      const nextLive = new Map<string, LiveMetricState>();

      for (const [key, item] of grouped.entries()) {
        // Keep GUI apps, foreground app, or known friendly desktop apps
        if (!item.hasWindow && !item.isForeground && !item.isKnownFriendly) continue;

        nextLive.set(key, {
          isRunningNow: true,
          isForegroundNow: item.isForeground,
          liveRamBytes: item.ramBytes,
          liveCpuPct: Number(item.cpuPct.toFixed(1)),
          liveGpuPct: Number(item.gpuPct.toFixed(1)),
        });

        let rec = this.records[key];
        if (!rec) {
          const cat = categorizeApp({
            name: item.displayName,
            launchTarget: item.executablePath,
          });
          rec = {
            key,
            displayName: item.displayName,
            processName: item.processName,
            executablePath: item.executablePath,
            category: cat.category,
            storageBytes: 0,
            lastSeenAt: this.lastSampledAt,
            daily: {},
          };
          this.records[key] = rec;
        }

        rec.lastSeenAt = this.lastSampledAt;
        if (!rec.executablePath && item.executablePath) rec.executablePath = item.executablePath;
        if (rec.storageBytes === 0 && (rec.executablePath || rec.displayName)) {
          rec.storageBytes = await this.estimateStorageForApp(rec.displayName, rec.executablePath);
        }

        const bucket = rec.daily[today] ?? {
          activeSeconds: 0,
          runningSeconds: 0,
          ramSumBytes: 0,
          peakRamBytes: 0,
          cpuPctSum: 0,
          cpuSampleCount: 0,
          gpuPctSum: 0,
          sampleCount: 0,
        };

        bucket.runningSeconds += deltaSec;
        if (!bucket.hourlyRunning) bucket.hourlyRunning = {};
        bucket.hourlyRunning[hourKey] = (bucket.hourlyRunning[hourKey] ?? 0) + deltaSec;
        if (item.isForeground) {
          bucket.activeSeconds += deltaSec;
          if (!bucket.hourlyActive) bucket.hourlyActive = {};
          bucket.hourlyActive[hourKey] = (bucket.hourlyActive[hourKey] ?? 0) + deltaSec;
        }
        bucket.ramSumBytes += item.ramBytes;
        if (item.ramBytes > bucket.peakRamBytes) bucket.peakRamBytes = item.ramBytes;
        if (item.hasCpuDelta) {
          bucket.cpuPctSum += item.cpuPct;
          bucket.cpuSampleCount = (bucket.cpuSampleCount ?? bucket.sampleCount) + 1;
        }
        bucket.gpuPctSum += item.gpuPct;
        bucket.sampleCount += 1;
        rec.daily[today] = bucket;
        this.dirty = true;
      }

      this.liveMap = nextLive;
      await this.flushSave(false);
    } catch {
      // keep background tracker resilient
    } finally {
      this.sampling = false;
    }
  }

  public async getSnapshot(
    range: UsageRange,
    options?: { allowImmediateSample?: boolean }
  ): Promise<UsageSnapshot> {
    await this.load();
    if (!this.lastSampledAt && options?.allowImmediateSample) {
      await this.sampleOnce({ includeGpu: this.getEffectiveMode() === 'active' });
    }

    const today = getTodayKey();
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 6);
    const cutoffKey = getTodayKey(cutoffDate);

    const items: AppUsageSummary[] = [];

    for (const rec of Object.values(this.records)) {
      let activeSeconds = 0;
      let runningSeconds = 0;
      let ramSumBytes = 0;
      let peakRamBytes = 0;
      let cpuPctSum = 0;
      let cpuSampleCount = 0;
      let gpuPctSum = 0;
      let sampleCount = 0;

      for (const [dayKey, bucket] of Object.entries(rec.daily)) {
        if (range === 'today' && dayKey !== today) continue;
        if (range === '7d' && dayKey < cutoffKey) continue;
        activeSeconds += bucket.activeSeconds;
        runningSeconds += bucket.runningSeconds;
        ramSumBytes += bucket.ramSumBytes;
        if (bucket.peakRamBytes > peakRamBytes) peakRamBytes = bucket.peakRamBytes;
        cpuPctSum += bucket.cpuPctSum;
        cpuSampleCount += bucket.cpuSampleCount ?? bucket.sampleCount;
        gpuPctSum += bucket.gpuPctSum;
        sampleCount += bucket.sampleCount;
      }

      const live = this.liveMap.get(rec.key);
      if (sampleCount === 0 && !live) continue;

      const avgRamBytes = sampleCount > 0 ? Math.round(ramSumBytes / sampleCount) : live?.liveRamBytes || 0;
      const avgCpuPct = cpuSampleCount > 0 ? Number((cpuPctSum / cpuSampleCount).toFixed(1)) : live?.liveCpuPct || 0;
      const avgGpuPct = sampleCount > 0 ? Number((gpuPctSum / sampleCount).toFixed(1)) : live?.liveGpuPct || 0;

      items.push({
        key: rec.key,
        displayName: rec.displayName,
        processName: rec.processName,
        executablePath: rec.executablePath,
        iconPath: rec.executablePath || undefined,
        category: rec.category,
        isRunningNow: Boolean(live?.isRunningNow),
        isForegroundNow: Boolean(live?.isForegroundNow),
        activeSeconds,
        runningSeconds,
        avgRamBytes,
        peakRamBytes: Math.max(peakRamBytes, live?.liveRamBytes || 0),
        liveRamBytes: live?.liveRamBytes || 0,
        avgCpuPct,
        liveCpuPct: live?.liveCpuPct || 0,
        avgGpuPct,
        liveGpuPct: live?.liveGpuPct || 0,
        storageBytes: rec.storageBytes,
        sampleCount,
        lastSeenAt: rec.lastSeenAt,
      });
    }

    items.sort((a, b) => {
      if (b.activeSeconds !== a.activeSeconds) return b.activeSeconds - a.activeSeconds;
      if (b.runningSeconds !== a.runningSeconds) return b.runningSeconds - a.runningSeconds;
      return b.avgRamBytes - a.avgRamBytes;
    });

    const totalActiveSeconds = items.reduce((s, i) => s + i.activeSeconds, 0);
    const totalRunningSeconds = items.reduce((s, i) => s + i.runningSeconds, 0);
    const liveTotalRamBytes = items.reduce((s, i) => s + i.liveRamBytes, 0);
    const liveTotalCpuPct = Number(Math.min(100, items.reduce((s, i) => s + i.liveCpuPct, 0)).toFixed(1));
    const liveTotalGpuPct = Number(Math.min(100, items.reduce((s, i) => s + i.liveGpuPct, 0)).toFixed(1));

    const timeline = buildUsageTimeline(this.records, range);

    return {
      range,
      items,
      timeline,
      totalActiveSeconds,
      totalRunningSeconds,
      liveTotalRamBytes,
      liveTotalCpuPct,
      liveTotalGpuPct,
      lastSampledAt: this.lastSampledAt,
      trackingActive: this.running,
    };
  }

  public async resetStats(): Promise<void> {
    this.records = {};
    this.liveMap.clear();
    this.prevPidCpuMs.clear();
    this.prevSampleTsMs = 0;
    this.lastSampledAt = null;
    this.dirty = true;
    await this.flushSave(true);
  }
}

export const usageTracker = new UsageTrackerService();
