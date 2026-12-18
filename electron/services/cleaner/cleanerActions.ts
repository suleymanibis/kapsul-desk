import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getDataDir } from '../storageService';
import type { JunkCategoryId } from '../../../shared/types';
import type { CleanerActionSpec, CleanerCommandItem } from './cleanerTypes';
import { isProtectedPath, isProtectedRegistryPath, isSafeSteamRedistPath } from './cleanerSafety';

const execFileAsync = promisify(execFile);

const SQLITE_HEADER_MAGIC = 'SQLite format 3\0';
const MIN_VACUUM_RECLAIM_BYTES = 4096;

interface NodeSqliteDatabase {
  exec(sql: string): void;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (filename: string, options?: { open?: boolean; readOnly?: boolean }) => NodeSqliteDatabase;
}

function loadNodeSqlite(): NodeSqliteModule | null {
  try {
    // Native Node 22+/24+ built-in sqlite module (available in Electron 45)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('node:sqlite') as NodeSqliteModule;
  } catch {
    return null;
  }
}

function makeCommandId(categoryId: JunkCategoryId, command: string, targetPath: string): string {
  return `${categoryId}:${command}:${targetPath.toLowerCase()}`;
}

function passesRegexFilters(name: string, fullPath: string, spec: CleanerActionSpec): boolean {
  if (spec.regex && !spec.regex.test(name)) return false;
  if (spec.nregex && spec.nregex.test(name)) return false;
  if (spec.wholeregex && !spec.wholeregex.test(fullPath)) return false;
  if (spec.nwholeregex && spec.nwholeregex.test(fullPath)) return false;
  return true;
}

function globToRegExp(glob: string): RegExp | null {
  const trimmed = glob.trim();
  if (!trimmed || trimmed.length > 200 || trimmed.includes('\0')) return null;
  const collapsed = trimmed.replace(/\*+/g, '*');
  const escaped = collapsed
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try {
    return new RegExp(`^${escaped}$`, 'i');
  } catch {
    return null;
  }
}

/**
 * Pure binary header reader for SQLite 3 databases (zero locks, zero dependencies).
 * Offset 16..17 (uint16 BE) = page size (value 1 means 65536).
 * Offset 36..39 (uint32 BE) = freelist page count.
 */
export async function inspectSqliteFreeSpace(
  dbPath: string
): Promise<{ isValidSqlite: boolean; pageSize: number; freelistPages: number; reclaimableBytes: number; fileSize: number }> {
  let fh: fs.FileHandle | null = null;
  try {
    const lstat = await fs.lstat(dbPath);
    if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size < 100) {
      return { isValidSqlite: false, pageSize: 0, freelistPages: 0, reclaimableBytes: 0, fileSize: lstat.size };
    }
    fh = await fs.open(dbPath, 'r');
    const stat = await fh.stat();
    if (!stat.isFile() || stat.size < 100) {
      return { isValidSqlite: false, pageSize: 0, freelistPages: 0, reclaimableBytes: 0, fileSize: stat.size };
    }
    const header = Buffer.alloc(100);
    const { bytesRead } = await fh.read(header, 0, 100, 0);
    if (bytesRead < 100) {
      return { isValidSqlite: false, pageSize: 0, freelistPages: 0, reclaimableBytes: 0, fileSize: stat.size };
    }
    if (header.subarray(0, 16).toString('ascii') !== SQLITE_HEADER_MAGIC) {
      return { isValidSqlite: false, pageSize: 0, freelistPages: 0, reclaimableBytes: 0, fileSize: stat.size };
    }
    const rawPageSize = header.readUInt16BE(16);
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
    const freelistPages = header.readUInt32BE(36);
    const reclaimableBytes = freelistPages * pageSize;
    return {
      isValidSqlite: pageSize >= 512,
      pageSize,
      freelistPages,
      reclaimableBytes,
      fileSize: stat.size,
    };
  } catch {
    return { isValidSqlite: false, pageSize: 0, freelistPages: 0, reclaimableBytes: 0, fileSize: 0 };
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

/**
 * Executes real SQLite VACUUM via native node:sqlite DatabaseSync.
 * Reclaims free pages without deleting any records (lossless optimization).
 */
export async function executeSqliteVacuum(
  dbPath: string
): Promise<{ ok: boolean; freedBytes: number; skippedReason?: string; error?: string }> {
  if (isProtectedPath(dbPath)) {
    return { ok: false, freedBytes: 0, error: 'Protected path blocked.' };
  }
  const sqlite = loadNodeSqlite();
  if (!sqlite) {
    return { ok: false, freedBytes: 0, skippedReason: 'SQLite engine unavailable' };
  }

  let beforeSize = 0;
  try {
    const stat = await fs.lstat(dbPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, freedBytes: 0, skippedReason: 'symlink' };
    }
    beforeSize = stat.size;
  } catch {
    return { ok: false, freedBytes: 0, skippedReason: 'ENOENT' };
  }

  let db: NodeSqliteDatabase | null = null;
  try {
    db = new sqlite.DatabaseSync(dbPath, { open: true, readOnly: false });
    db.exec('PRAGMA busy_timeout = 1000;');
    db.exec('VACUUM;');
    db.close();
    db = null;

    const afterStat = await fs.stat(dbPath).catch(() => null);
    const afterSize = afterStat ? afterStat.size : beforeSize;
    const freedBytes = Math.max(0, beforeSize - afterSize);
    return { ok: true, freedBytes };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (db) {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
    if (/locked|busy/i.test(msg)) {
      return { ok: false, freedBytes: 0, skippedReason: 'locked' };
    }
    return { ok: false, freedBytes: 0, error: msg };
  }
}

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Selective JSON key pruning: deletes only specified dot-separated keys.
 */
function deleteDotKey(obj: Record<string, unknown>, dotKey: string): boolean {
  const parts = dotKey.split('.').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => FORBIDDEN_JSON_KEYS.has(p))) return false;
  let curr: unknown = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!curr || typeof curr !== 'object' || Array.isArray(curr)) return false;
    if (!Object.prototype.hasOwnProperty.call(curr, parts[i])) return false;
    curr = (curr as Record<string, unknown>)[parts[i]];
  }
  if (!curr || typeof curr !== 'object' || Array.isArray(curr)) return false;
  const last = parts[parts.length - 1];
  if (!Object.prototype.hasOwnProperty.call(curr, last)) return false;
  delete (curr as Record<string, unknown>)[last];
  return true;
}

export async function inspectJsonPrune(
  filePath: string,
  jsonKeys: string[]
): Promise<{ hasMatches: boolean; matchedKeys: string[]; estimatedFreedBytes: number; modifiedAt: string }> {
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 16 * 1024 * 1024) {
      return { hasMatches: false, matchedKeys: [], estimatedFreedBytes: 0, modifiedAt: '' };
    }
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { hasMatches: false, matchedKeys: [], estimatedFreedBytes: 0, modifiedAt: '' };
    }
    const clone = JSON.parse(raw) as Record<string, unknown>;
    const matchedKeys: string[] = [];
    for (const key of jsonKeys) {
      if (deleteDotKey(clone, key)) matchedKeys.push(key);
    }
    if (matchedKeys.length === 0) {
      return { hasMatches: false, matchedKeys: [], estimatedFreedBytes: 0, modifiedAt: '' };
    }
    const nextText = JSON.stringify(clone, null, 2);
    const delta = Math.max(0, Buffer.byteLength(raw, 'utf-8') - Buffer.byteLength(nextText, 'utf-8'));
    return {
      hasMatches: true,
      matchedKeys,
      estimatedFreedBytes: delta,
      modifiedAt: stat.mtime.toISOString(),
    };
  } catch {
    return { hasMatches: false, matchedKeys: [], estimatedFreedBytes: 0, modifiedAt: '' };
  }
}

export async function executeJsonPrune(
  filePath: string,
  jsonKeys: string[]
): Promise<{ ok: boolean; freedBytes: number; error?: string }> {
  if (isProtectedPath(filePath)) {
    return { ok: false, freedBytes: 0, error: 'Protected path blocked.' };
  }
  let tmpPath = '';
  try {
    const st = await fs.lstat(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, freedBytes: 0, error: 'Symbolic links are skipped for safety.' };
    }
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, freedBytes: 0, error: 'Invalid JSON object' };
    }
    const record = parsed as Record<string, unknown>;
    let changed = false;
    for (const key of jsonKeys) {
      if (deleteDotKey(record, key)) changed = true;
    }
    if (!changed) return { ok: true, freedBytes: 0 };

    const nextText = JSON.stringify(record, null, 2);
    tmpPath = `${filePath}.kapsul-${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, nextText, 'utf-8');
    await fs.rename(tmpPath, filePath);
    tmpPath = '';
    const freedBytes = Math.max(0, Buffer.byteLength(raw, 'utf-8') - Buffer.byteLength(nextText, 'utf-8'));
    return { ok: true, freedBytes };
  } catch (err) {
    if (tmpPath) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
    return { ok: false, freedBytes: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Selective INI pruning: removes a section or single key while keeping other settings intact.
 */
export function pruneIniContent(
  raw: string,
  sectionName: string,
  keyName?: string
): { changed: boolean; content: string; removedLines: number } {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const targetSection = sectionName.trim().toLowerCase();
  const targetKey = keyName?.trim().toLowerCase();

  let inTargetSection = false;
  let removedLines = 0;
  const output: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const secMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (secMatch) {
      const current = secMatch[1].trim().toLowerCase();
      inTargetSection = current === targetSection;
      if (inTargetSection && !targetKey) {
        removedLines++;
        continue;
      }
      output.push(line);
      continue;
    }

    if (inTargetSection) {
      if (!targetKey) {
        // Removing entire section until next [section]
        removedLines++;
        continue;
      }
      if (trimmed && !trimmed.startsWith(';') && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const lineKey = trimmed.slice(0, eqIdx).trim().toLowerCase();
          if (lineKey === targetKey) {
            removedLines++;
            continue;
          }
        }
      }
    }

    output.push(line);
  }

  return {
    changed: removedLines > 0,
    content: output.join(eol),
    removedLines,
  };
}

export async function inspectIniPrune(
  filePath: string,
  sectionName: string,
  keyName?: string
): Promise<{ hasMatches: boolean; estimatedFreedBytes: number; modifiedAt: string }> {
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > 4 * 1024 * 1024) {
      return { hasMatches: false, estimatedFreedBytes: 0, modifiedAt: '' };
    }
    const raw = await fs.readFile(filePath, 'utf-8');
    const pruned = pruneIniContent(raw, sectionName, keyName);
    if (!pruned.changed) {
      return { hasMatches: false, estimatedFreedBytes: 0, modifiedAt: '' };
    }
    const delta = Math.max(0, Buffer.byteLength(raw, 'utf-8') - Buffer.byteLength(pruned.content, 'utf-8'));
    return { hasMatches: true, estimatedFreedBytes: delta, modifiedAt: stat.mtime.toISOString() };
  } catch {
    return { hasMatches: false, estimatedFreedBytes: 0, modifiedAt: '' };
  }
}

export async function executeIniPrune(
  filePath: string,
  sectionName: string,
  keyName?: string
): Promise<{ ok: boolean; freedBytes: number; error?: string }> {
  if (isProtectedPath(filePath)) {
    return { ok: false, freedBytes: 0, error: 'Protected path blocked.' };
  }
  let tmpPath = '';
  try {
    const st = await fs.lstat(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, freedBytes: 0, error: 'Symbolic links are skipped for safety.' };
    }
    const raw = await fs.readFile(filePath, 'utf-8');
    const pruned = pruneIniContent(raw, sectionName, keyName);
    if (!pruned.changed) return { ok: true, freedBytes: 0 };
    tmpPath = `${filePath}.kapsul-${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, pruned.content, 'utf-8');
    await fs.rename(tmpPath, filePath);
    tmpPath = '';
    const freedBytes = Math.max(0, Buffer.byteLength(raw, 'utf-8') - Buffer.byteLength(pruned.content, 'utf-8'));
    return { ok: true, freedBytes };
  } catch (err) {
    if (tmpPath) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
    return { ok: false, freedBytes: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Truncate command: zeroes file size in-place without unlinking active file handles.
 * Never follows symbolic links.
 */
export async function executeTruncateFile(
  filePath: string
): Promise<{ ok: boolean; freedBytes: number; skipped?: boolean; error?: string }> {
  if (isProtectedPath(filePath)) {
    return { ok: false, freedBytes: 0, error: 'Protected path blocked.' };
  }
  let fh: fs.FileHandle | null = null;
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, freedBytes: 0, skipped: true };
    }
    const prevSize = stat.size;
    if (prevSize === 0) return { ok: true, freedBytes: 0 };
    fh = await fs.open(filePath, 'r+');
    await fh.truncate(0);
    await fh.close();
    fh = null;
    return { ok: true, freedBytes: prevSize };
  } catch (err) {
    if (fh) await fh.close().catch(() => {});
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return { ok: false, freedBytes: 0, skipped: true };
    return { ok: false, freedBytes: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Secure file shredder:
 * 1) Overwrite file bytes with cryptographically strong random data (chunked 1 MB buffer)
 * 2) Flush to disk (fsync)
 * 3) Zero pass (for files <= 32 MB) + truncate to 0
 * 4) Rename to obfuscated random filename in same dir (scrubs NTFS MFT filename)
 * 5) Unlink
 */
export async function executeShredFile(
  filePath: string
): Promise<{ ok: boolean; freedBytes: number; skipped?: boolean; error?: string }> {
  if (isProtectedPath(filePath) && !isSafeSteamRedistPath(filePath)) {
    return { ok: false, freedBytes: 0, error: 'Protected path blocked.' };
  }
  let fh: fs.FileHandle | null = null;
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink()) {
      return { ok: false, freedBytes: 0, skipped: true };
    }
    if (stat.isDirectory()) {
      await fs.rmdir(filePath);
      return { ok: true, freedBytes: 0 };
    }

    const totalSize = stat.size;
    if (totalSize > 0) {
      const CHUNK_SIZE = Math.min(1024 * 1024, Math.max(4096, totalSize));
      fh = await fs.open(filePath, 'r+');

      // Pass 1: cryptographically random bytes
      let offset = 0;
      while (offset < totalSize) {
        const len = Math.min(CHUNK_SIZE, totalSize - offset);
        const buf = crypto.randomBytes(len);
        await fh.write(buf, 0, len, offset);
        offset += len;
      }
      await fh.sync();

      // Pass 2: zero-fill for files <= 32 MB
      if (totalSize <= 32 * 1024 * 1024) {
        const zeroBuf = Buffer.alloc(CHUNK_SIZE);
        offset = 0;
        while (offset < totalSize) {
          const len = Math.min(CHUNK_SIZE, totalSize - offset);
          await fh.write(zeroBuf, 0, len, offset);
          offset += len;
        }
        await fh.sync();
      }

      await fh.truncate(0);
      await fh.close();
      fh = null;
    }

    // Rename obfuscation before unlink
    const dir = path.dirname(filePath);
    const obfuscated = path.join(dir, `.kshred-${crypto.randomBytes(8).toString('hex')}.tmp`);
    let unlinkTarget = filePath;
    try {
      await fs.rename(filePath, obfuscated);
      unlinkTarget = obfuscated;
    } catch {
      // If rename fails (e.g. long path), unlink original directly
    }

    await fs.unlink(unlinkTarget);
    return { ok: true, freedBytes: totalSize };
  } catch (err) {
    if (fh) await fh.close().catch(() => {});
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return { ok: false, freedBytes: 0, skipped: true };
    return { ok: false, freedBytes: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Queries a safe HKCU Windows Registry key for preview without modifying anything.
 */
export async function inspectWinregKey(
  regPath: string,
  regValueName?: string
): Promise<{ exists: boolean; valueCount: number }> {
  if (process.platform !== 'win32') return { exists: false, valueCount: 0 };
  if (isProtectedRegistryPath(regPath)) return { exists: false, valueCount: 0 };

  try {
    const args = regValueName ? ['query', regPath, '/v', regValueName] : ['query', regPath];
    const { stdout } = await execFileAsync('reg.exe', args, {
      timeout: 5000,
      windowsHide: true,
    });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('HKEY_') && !l.startsWith('End of search'));

    // Filter out "(Default)" empty placeholder line when counting real MRU values
    const valueLines = lines.filter((l) => /\s+REG_[A-Z0-9_]+\s+/i.test(l) && !/^\(Default\)\s+REG_SZ\s+\(value not set\)/i.test(l));
    return { exists: valueLines.length > 0, valueCount: valueLines.length };
  } catch {
    return { exists: false, valueCount: 0 };
  }
}

/**
 * Deletes a safe HKCU Registry value or clears values under an allowlisted MRU key.
 */
export async function executeWinregDelete(
  regPath: string,
  regValueName?: string
): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' };
  if (isProtectedRegistryPath(regPath)) {
    return { ok: false, error: 'Protected registry path blocked.' };
  }
  try {
    const args = regValueName
      ? ['delete', regPath, '/v', regValueName, '/f']
      : ['delete', regPath, '/va', '/f'];
    await execFileAsync('reg.exe', args, { timeout: 5000, windowsHide: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Fast batched Win32 SHFileOperationW Recycle Bin mover (~200 files per single Win32 call).
 */
export async function batchTrashPathsWin32(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  if (process.platform !== 'win32') return false;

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

/**
 * Deferred locked-file deletion via Win32 MoveFileExW(MOVEFILE_DELAY_UNTIL_REBOOT).
 * Requires elevation on Windows; gracefully returns 0 if non-admin.
 */
export async function scheduleDeleteOnRebootWin32(paths: string[]): Promise<number> {
  const safePaths = paths.filter((p) => !isProtectedPath(p));
  if (safePaths.length === 0 || process.platform !== 'win32') return 0;

  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const runId = crypto.randomBytes(4).toString('hex');
  const listFile = path.join(dir, `kapsul-reboot-${runId}.txt`);
  const scriptFile = path.join(dir, `kapsul-reboot-${runId}.ps1`);

  await fs.writeFile(listFile, `\uFEFF${safePaths.join('\r\n')}`, 'utf-8');

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$cs = @'
using System;
using System.Runtime.InteropServices;

public static class KapsulRebootDelete {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool MoveFileEx(string lpExistingFileName, string lpNewFileName, int dwFlags);

    public static int Schedule(string[] paths) {
        int ok = 0;
        const int MOVEFILE_DELAY_UNTIL_REBOOT = 0x4;
        foreach (var p in paths) {
            if (!string.IsNullOrEmpty(p) && MoveFileEx(p, null, MOVEFILE_DELAY_UNTIL_REBOOT)) {
                ok++;
            }
        }
        return ok;
    }
}
'@
if (-not ('KapsulRebootDelete' -as [type])) {
  Add-Type -TypeDefinition $cs -Language CSharp
}
$lines = [string[]]@(Get-Content -LiteralPath $env:KAPSUL_REBOOT_LIST -Encoding UTF8)
Write-Output ([KapsulRebootDelete]::Schedule($lines))
`;

  await fs.writeFile(scriptFile, `\uFEFF${psScript}`, 'utf-8');
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile],
      { timeout: 15000, windowsHide: true, env: { ...process.env, KAPSUL_REBOOT_LIST: listFile } }
    );
    return Math.max(0, Number.parseInt(stdout.trim(), 10) || 0);
  } catch {
    return 0;
  } finally {
    await fs.rm(listFile, { force: true }).catch(() => {});
    await fs.rm(scriptFile, { force: true }).catch(() => {});
  }
}

export async function scanRecycleBinInfo(): Promise<{
  count: number;
  totalSizeBytes: number;
  samples: Array<{ name: string; path: string; sizeBytes: number; modifiedAt: string }>;
}> {
  if (process.platform !== 'win32') return { count: 0, totalSizeBytes: 0, samples: [] };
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
    const samples = (parsed.Samples ?? []).map((s) => ({
      name: s.Name || 'Item',
      path: s.Path || 'Recycle Bin',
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

export async function executeEmptyRecycleBin(): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' };
  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'],
      { timeout: 20000, windowsHide: true }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Evaluates a single declarative CleanerActionSpec in Preview (Dry-Run) mode.
 * Produces concrete CleanerCommandItem[] without mutating disk or registry.
 */
export async function discoverActionCommands(
  categoryId: JunkCategoryId,
  spec: CleanerActionSpec
): Promise<{ commands: CleanerCommandItem[]; accessDenied: boolean }> {
  const commands: CleanerCommandItem[] = [];
  let accessDenied = false;
  const now = Date.now();
  const minAgeMs = spec.minAgeMs ?? 0;

  if (spec.search === 'winreg' && spec.command === 'winreg-delete' && spec.regPath) {
    const info = await inspectWinregKey(spec.regPath, spec.regValueName);
    if (info.exists && info.valueCount > 0) {
      const shortKey = spec.regPath.split('\\').pop() || spec.regPath;
      commands.push({
        id: makeCommandId(categoryId, spec.command, `${spec.regPath}${spec.regValueName ? `::${spec.regValueName}` : ''}`),
        categoryId,
        command: 'winreg-delete',
        path: spec.regPath,
        name: spec.regValueName ? `${shortKey} → ${spec.regValueName}` : shortKey,
        sizeBytes: info.valueCount * 256, // lightweight metadata footprint estimate
        modifiedAt: '',
        label: spec.label,
        detail: `${info.valueCount} registry entries`,
        regPath: spec.regPath,
        regValueName: spec.regValueName,
        regValueCount: info.valueCount,
      });
    }
    return { commands, accessDenied };
  }

  const targetPaths = spec.paths ?? [];
  if (targetPaths.length === 0) return { commands, accessDenied };

  const emitFileCommand = async (fullPath: string, name: string): Promise<void> => {
    if (!passesRegexFilters(name, fullPath, spec)) return;

    if (spec.command === 'sqlite-vacuum') {
      const sq = await inspectSqliteFreeSpace(fullPath);
      if (sq.isValidSqlite && sq.reclaimableBytes >= MIN_VACUUM_RECLAIM_BYTES) {
        const stat = await fs.stat(fullPath).catch(() => null);
        commands.push({
          id: makeCommandId(categoryId, spec.command, fullPath),
          categoryId,
          command: 'sqlite-vacuum',
          path: fullPath,
          name,
          sizeBytes: sq.reclaimableBytes,
          modifiedAt: stat ? stat.mtime.toISOString() : '',
          label: spec.label,
          detail: `${sq.freelistPages} free pages (${Math.round(sq.pageSize / 1024)} KB/page)`,
        });
      }
      return;
    }

    if (spec.command === 'json-prune' && spec.jsonKeys && spec.jsonKeys.length > 0) {
      const jp = await inspectJsonPrune(fullPath, spec.jsonKeys);
      if (jp.hasMatches) {
        commands.push({
          id: makeCommandId(categoryId, spec.command, fullPath),
          categoryId,
          command: 'json-prune',
          path: fullPath,
          name,
          sizeBytes: jp.estimatedFreedBytes,
          modifiedAt: jp.modifiedAt,
          label: spec.label,
          detail: `Prune ${jp.matchedKeys.length} JSON key(s)`,
          jsonKeys: spec.jsonKeys,
        });
      }
      return;
    }

    if (spec.command === 'ini-prune' && spec.iniSection) {
      const ip = await inspectIniPrune(fullPath, spec.iniSection, spec.iniKey);
      if (ip.hasMatches) {
        commands.push({
          id: makeCommandId(categoryId, spec.command, fullPath),
          categoryId,
          command: 'ini-prune',
          path: fullPath,
          name,
          sizeBytes: ip.estimatedFreedBytes,
          modifiedAt: ip.modifiedAt,
          label: spec.label,
          detail: spec.iniKey ? `INI [${spec.iniSection}] ${spec.iniKey}` : `INI [${spec.iniSection}]`,
          iniSection: spec.iniSection,
          iniKey: spec.iniKey,
        });
      }
      return;
    }

    try {
      const stat = await fs.lstat(fullPath);
      if (stat.isSymbolicLink() || !stat.isFile()) return;
      if (minAgeMs > 0 && now - stat.mtimeMs < minAgeMs) return;
      if (spec.command === 'truncate' && stat.size === 0) return;
      commands.push({
        id: makeCommandId(categoryId, spec.command, fullPath),
        categoryId,
        command: spec.command,
        path: fullPath,
        name,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        label: spec.label,
        detail: spec.command === 'truncate' ? 'Truncate to 0 B' : undefined,
        allowSafeSteamRedist: spec.allowSafeSteamRedist,
      });
    } catch {
      // Locked or disappeared
    }
  };

  if (spec.search === 'file') {
    await Promise.all(
      targetPaths.map(async (p) => {
        if (isProtectedPath(p) && !(spec.allowSafeSteamRedist && isSafeSteamRedistPath(p))) return;
        await emitFileCommand(p, path.basename(p));
      })
    );
    return { commands, accessDenied };
  }

  if (spec.search === 'glob') {
    const matcher = spec.globPattern ? globToRegExp(spec.globPattern) : null;
    if (spec.globPattern && !matcher) return { commands, accessDenied };
    for (const root of targetPaths) {
      if (isProtectedPath(root) && !(spec.allowSafeSteamRedist && isSafeSteamRedistPath(root))) continue;
      let dirEntries;
      try {
        const rootStat = await fs.lstat(root);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) continue;
        dirEntries = await fs.readdir(root, { withFileTypes: true });
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EACCES' || code === 'EPERM') accessDenied = true;
        continue;
      }
      for (const entry of dirEntries) {
        if (entry.isSymbolicLink() || !entry.isFile()) continue;
        if (matcher && !matcher.test(entry.name)) continue;
        await emitFileCommand(path.join(root, entry.name), entry.name);
      }
    }
    return { commands, accessDenied };
  }

  if (spec.search === 'empty-dirs') {
    for (const root of targetPaths) {
      if (isProtectedPath(root)) continue;
      let dirEntries;
      try {
        const rootStat = await fs.lstat(root);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) continue;
        dirEntries = await fs.readdir(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of dirEntries) {
        if (entry.isSymbolicLink() || !entry.isDirectory() || entry.name.startsWith('.')) continue;
        const fullPath = path.join(root, entry.name);
        if (!passesRegexFilters(entry.name, fullPath, spec)) continue;
        try {
          const entryStat = await fs.lstat(fullPath);
          if (entryStat.isSymbolicLink() || !entryStat.isDirectory()) continue;
          const sub = await fs.readdir(fullPath);
          if (sub.length === 0) {
            commands.push({
              id: makeCommandId(categoryId, spec.command, fullPath),
              categoryId,
              command: spec.command,
              path: fullPath,
              name: entry.name,
              sizeBytes: 0,
              modifiedAt: entryStat.mtime.toISOString(),
              isDirectory: true,
              label: spec.label,
            });
          }
        } catch {
          // ignore
        }
      }
    }
    return { commands, accessDenied };
  }

  // walk.files | walk.all | walk.top
  const maxDepth = spec.maxDepth ?? 4;
  const includeDirs = spec.search === 'walk.all' || spec.search === 'walk.top';

  const walk = async (dir: string, depth: number): Promise<void> => {
    let dirEntries;
    try {
      dirEntries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EACCES' || code === 'EPERM') accessDenied = true;
      return;
    }

    for (const entry of dirEntries) {
      if (entry.isSymbolicLink()) continue; // Never follow junctions/symlinks
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Defense-in-depth: confirm with lstat that directory is not a Windows junction/reparse symlink
        const dirStat = await fs.lstat(fullPath).catch(() => null);
        if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
        if (depth < maxDepth) {
          await walk(fullPath, depth + 1);
        }
        if (includeDirs && passesRegexFilters(entry.name, fullPath, spec)) {
          commands.push({
            id: makeCommandId(categoryId, spec.command, fullPath),
            categoryId,
            command: spec.command,
            path: fullPath,
            name: entry.name,
            sizeBytes: 0,
            modifiedAt: dirStat.mtime.toISOString(),
            isDirectory: true,
            label: spec.label,
            allowSafeSteamRedist: spec.allowSafeSteamRedist,
          });
        }
        continue;
      }
      if (!entry.isFile()) continue;
      await emitFileCommand(fullPath, entry.name);
    }
  };

  for (const root of targetPaths) {
    if (isProtectedPath(root) && !(spec.allowSafeSteamRedist && isSafeSteamRedistPath(root))) continue;
    try {
      const st = await fs.lstat(root);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      await walk(root, 0);
      if (spec.search === 'walk.top') {
        commands.push({
          id: makeCommandId(categoryId, spec.command, root),
          categoryId,
          command: spec.command,
          path: root,
          name: path.basename(root),
          sizeBytes: 0,
          modifiedAt: st.mtime.toISOString(),
          isDirectory: true,
          label: spec.label,
          allowSafeSteamRedist: spec.allowSafeSteamRedist,
        });
      }
    } catch {
      // Directory doesn't exist
    }
  }

  return { commands, accessDenied };
}
