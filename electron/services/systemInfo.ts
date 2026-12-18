import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SystemDriveInfo, SystemDriveType, SystemTelemetry } from '../../shared/types';
import { getKnownWindowsPaths } from './windowsPaths';

const execFileAsync = promisify(execFile);

const DRIVES_SPACE_TTL_MS = 15_000;
const DRIVES_META_TTL_MS = 5 * 60_000; // Refresh volume labels/types via PowerShell at most once per 5 min
let cachedDrives: { items: SystemDriveInfo[]; spaceFetchedAt: number; metaFetchedAt: number } | null = null;
let inflightDrivesPromise: Promise<SystemDriveInfo[]> | null = null;

function mapDriveType(raw: unknown): SystemDriveType {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'fixed' || s === '3') return 'fixed';
  if (s === 'removable' || s === '2') return 'removable';
  if (s === 'network' || s === '4') return 'network';
  if (s === 'cdrom' || s === '5') return 'cdrom';
  return 'other';
}

function getSystemDriveLetter(): string {
  const envDrive = (process.env.SystemDrive || '').trim().toUpperCase();
  if (/^[A-Z]:$/.test(envDrive)) return envDrive;
  const homeRoot = path.parse(os.homedir()).root || 'C:\\';
  const match = homeRoot.toUpperCase().match(/^([A-Z]:)/);
  return match ? match[1] : 'C:';
}

function sortDrives(drives: SystemDriveInfo[]): SystemDriveInfo[] {
  return [...drives].sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    const typeRank = (t: SystemDriveType) =>
      t === 'fixed' ? 0 : t === 'removable' ? 1 : t === 'network' ? 2 : 3;
    const tr = typeRank(a.driveType) - typeRank(b.driveType);
    if (tr !== 0) return tr;
    return a.letter.localeCompare(b.letter);
  });
}

async function listDrivesViaPowerShell(systemLetter: string): Promise<SystemDriveInfo[] | null> {
  if (process.platform !== 'win32') return null;
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
    '$list = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.TotalSize -gt 0 } | ForEach-Object {',
    '  [pscustomobject]@{',
    '    Name = $_.Name;',
    '    Label = $_.VolumeLabel;',
    '    Type = $_.DriveType.ToString();',
    '    Format = $_.DriveFormat;',
    '    Total = [double]$_.TotalSize;',
    '    Free = [double]$_.AvailableFreeSpace',
    '  }',
    '});',
    "if ($list.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $list -Compress }",
  ].join(' ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 4500, windowsHide: true, maxBuffer: 512 * 1024 }
    );
    const trimmed = (stdout || '').trim();
    if (!trimmed) return null;
    const parsed = JSON.parse(trimmed) as unknown;
    const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
    const drives: SystemDriveInfo[] = [];

    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const rawName = String(r.Name ?? '').trim();
      const match = rawName.toUpperCase().match(/^([A-Z]:)/);
      if (!match) continue;
      const letter = match[1];
      const mount = `${letter}\\`;
      const totalBytes = Math.max(0, Math.round(Number(r.Total) || 0));
      const freeBytes = Math.max(0, Math.min(totalBytes, Math.round(Number(r.Free) || 0)));
      if (totalBytes <= 0) continue;
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const usedPct = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
      drives.push({
        letter,
        mount,
        label: String(r.Label ?? '').trim(),
        driveType: mapDriveType(r.Type),
        fileSystem: String(r.Format ?? '').trim() || undefined,
        totalBytes,
        freeBytes,
        usedBytes,
        usedPct,
        isSystem: letter === systemLetter,
      });
    }

    return sortDrives(drives);
  } catch {
    return null;
  }
}

async function listDrivesViaStatfsFallback(systemLetter: string): Promise<SystemDriveInfo[]> {
  if (process.platform !== 'win32') {
    try {
      const stat = await fs.statfs('/');
      const totalBytes = Math.max(0, Number(stat.blocks) * Number(stat.bsize));
      const freeBytes = Math.max(0, Math.min(totalBytes, Number(stat.bavail) * Number(stat.bsize)));
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const usedPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
      return totalBytes > 0
        ? [
            {
              letter: '/',
              mount: '/',
              label: '',
              driveType: 'fixed',
              totalBytes,
              freeBytes,
              usedBytes,
              usedPct,
              isSystem: true,
            },
          ]
        : [];
    } catch {
      return [];
    }
  }

  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZAB'.split('');
  const checks = await Promise.all(
    letters.map(async (ch): Promise<SystemDriveInfo | null> => {
      const letter = `${ch}:`;
      const mount = `${letter}\\`;
      try {
        const stat = await fs.statfs(mount);
        const totalBytes = Math.max(0, Number(stat.blocks) * Number(stat.bsize));
        if (totalBytes <= 0) return null;
        const freeBytes = Math.max(0, Math.min(totalBytes, Number(stat.bavail) * Number(stat.bsize)));
        const usedBytes = Math.max(0, totalBytes - freeBytes);
        const usedPct = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
        return {
          letter,
          mount,
          label: '',
          driveType: 'fixed',
          totalBytes,
          freeBytes,
          usedBytes,
          usedPct,
          isSystem: letter === systemLetter,
        };
      } catch {
        return null;
      }
    })
  );

  return sortDrives(checks.filter((d): d is SystemDriveInfo => d !== null));
}

async function refreshDriveSpaceNative(existing: SystemDriveInfo[]): Promise<SystemDriveInfo[] | null> {
  const updated = await Promise.all(
    existing.map(async (drive): Promise<SystemDriveInfo | null> => {
      try {
        const stat = await fs.statfs(drive.mount);
        const totalBytes = Math.max(0, Number(stat.blocks) * Number(stat.bsize));
        if (totalBytes <= 0) return null;
        const freeBytes = Math.max(0, Math.min(totalBytes, Number(stat.bavail) * Number(stat.bsize)));
        const usedBytes = Math.max(0, totalBytes - freeBytes);
        const usedPct = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
        return {
          ...drive,
          totalBytes,
          freeBytes,
          usedBytes,
          usedPct,
        };
      } catch {
        // Drive may have been unmounted (e.g. USB removed) -> trigger full metadata refresh
        return null;
      }
    })
  );
  if (updated.some((d) => d === null)) return null;
  return sortDrives(updated as SystemDriveInfo[]);
}

export async function listSystemDrives(forceRefresh = false): Promise<SystemDriveInfo[]> {
  const now = Date.now();
  if (!forceRefresh && cachedDrives && now - cachedDrives.spaceFetchedAt < DRIVES_SPACE_TTL_MS) {
    return cachedDrives.items;
  }
  if (!forceRefresh && inflightDrivesPromise) {
    return inflightDrivesPromise;
  }

  const systemLetter = getSystemDriveLetter();
  const promise = (async () => {
    const canUseNativeRefresh =
      !forceRefresh &&
      cachedDrives !== null &&
      cachedDrives.items.length > 0 &&
      Date.now() - cachedDrives.metaFetchedAt < DRIVES_META_TTL_MS;

    if (canUseNativeRefresh && cachedDrives) {
      const nativeRefreshed = await refreshDriveSpaceNative(cachedDrives.items);
      if (nativeRefreshed && nativeRefreshed.length > 0) {
        cachedDrives = {
          items: nativeRefreshed,
          spaceFetchedAt: Date.now(),
          metaFetchedAt: cachedDrives.metaFetchedAt,
        };
        return nativeRefreshed;
      }
    }

    const psDrives = await listDrivesViaPowerShell(systemLetter);
    const result = psDrives && psDrives.length > 0 ? psDrives : await listDrivesViaStatfsFallback(systemLetter);
    const ts = Date.now();
    cachedDrives = { items: result, spaceFetchedAt: ts, metaFetchedAt: ts };
    return result;
  })();

  inflightDrivesPromise = promise;
  try {
    return await promise;
  } finally {
    if (inflightDrivesPromise === promise) {
      inflightDrivesPromise = null;
    }
  }
}

export async function getSystemTelemetry(forceRefresh = false): Promise<SystemTelemetry> {
  const home = os.homedir();
  const quickPaths = getKnownWindowsPaths();
  const drives = await listSystemDrives(forceRefresh);

  let diskFreeBytes = 0;
  let diskTotalBytes = 0;

  const sysDrive = drives.find((d) => d.isSystem) ?? drives[0];
  if (sysDrive) {
    diskFreeBytes = sysDrive.freeBytes;
    diskTotalBytes = sysDrive.totalBytes;
  } else {
    try {
      const driveRoot = path.parse(home).root || 'C:\\';
      const stat = await fs.statfs(driveRoot);
      diskFreeBytes = Number(stat.bavail) * Number(stat.bsize);
      diskTotalBytes = Number(stat.blocks) * Number(stat.bsize);
    } catch {
      // fallback zeros if unavailable
    }
  }

  return {
    hostname: os.hostname(),
    username: os.userInfo().username,
    osVersion: `${os.type()} ${os.release()}`,
    uptimeSeconds: Math.floor(os.uptime()),
    totalMemBytes: os.totalmem(),
    freeMemBytes: os.freemem(),
    diskFreeBytes,
    diskTotalBytes,
    drives,
    quickPaths,
  };
}
