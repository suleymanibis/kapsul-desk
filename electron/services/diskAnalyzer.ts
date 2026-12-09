import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  DiskAnalysisResult,
  DiskCleanResult,
  DuplicateFileItem,
  DuplicateGroup,
  LargeFileItem,
  StaleNodeModulesEntry,
  StaleNodeModulesScanResult,
} from '../../shared/types';
import { isProtectedPath } from './junkCleaner';

const PARTIAL_CHUNK_BYTES = 64 * 1024; // First 64 KB + Last 64 KB
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const SKIP_DIR_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'appdata',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'recovery',
  'msocache',
  '__pycache__',
  '.venv',
  'venv',
]);

interface WalkedFile {
  path: string;
  name: string;
  directory: string;
  extension: string;
  sizeBytes: number;
  mtimeMs: number;
  birthtimeMs: number;
}

/**
 * Stage 2 hash: hashes only the first 64 KB + last 64 KB (or entire file if <= 128 KB).
 */
export async function computeHeadTailHash(filePath: string, sizeBytes: number): Promise<string> {
  const hash = crypto.createHash('sha256');
  hash.update(String(sizeBytes));
  hash.update(':');

  const handle = await fs.open(filePath, 'r');
  try {
    if (sizeBytes <= PARTIAL_CHUNK_BYTES * 2) {
      const buf = Buffer.allocUnsafe(sizeBytes);
      let offset = 0;
      while (offset < sizeBytes) {
        const { bytesRead } = await handle.read(buf, offset, sizeBytes - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      hash.update(buf.subarray(0, offset));
    } else {
      const headBuf = Buffer.allocUnsafe(PARTIAL_CHUNK_BYTES);
      const tailBuf = Buffer.allocUnsafe(PARTIAL_CHUNK_BYTES);
      const headRes = await handle.read(headBuf, 0, PARTIAL_CHUNK_BYTES, 0);
      const tailRes = await handle.read(
        tailBuf,
        0,
        PARTIAL_CHUNK_BYTES,
        Math.max(0, sizeBytes - PARTIAL_CHUNK_BYTES)
      );
      hash.update(headBuf.subarray(0, headRes.bytesRead));
      hash.update(tailBuf.subarray(0, tailRes.bytesRead));
    }
    return hash.digest('hex');
  } finally {
    await handle.close();
  }
}

/**
 * Stage 3 hash: streams full file SHA-256 verification.
 */
export async function computeFullFileHash(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath, { highWaterMark: 256 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const count = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (cursor < items.length) {
        const current = items[cursor++];
        await worker(current);
      }
    })
  );
}

/**
 * High-performance 3-stage duplicate finder + large file analyzer:
 *  Stage 1: Size grouping (unique sizes eliminated immediately — 0 bytes read)
 *  Stage 2: Fast head+tail 64 KB SHA-256 hash on size collisions
 *  Stage 3: Full SHA-256 verification only on stage-2 collisions
 * Automatically protects the oldest/original copy in every duplicate group and skips protected paths.
 */
export async function analyzeDuplicatesAndLargeFiles(options: {
  roots: string[];
  minDuplicateBytes?: number;
  minLargeFileBytes?: number;
  maxLargeFiles?: number;
  maxDepth?: number;
}): Promise<DiskAnalysisResult> {
  const startedAt = Date.now();
  const minDupBytes = Math.max(1, options.minDuplicateBytes ?? 1024 * 1024); // default 1 MB
  const minLargeBytes = Math.max(1024, options.minLargeFileBytes ?? 50 * 1024 * 1024); // default 50 MB
  const maxLargeFiles = options.maxLargeFiles ?? 100;
  const maxDepth = options.maxDepth ?? 8;

  const uniqueRoots = Array.from(
    new Set(options.roots.filter(Boolean).map((r) => path.resolve(r)))
  ).filter((r) => !isProtectedPath(r));

  const visitedDirs = new Set<string>();
  const walkedFiles: WalkedFile[] = [];
  const largeCandidates: WalkedFile[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    const resolved = path.resolve(dir);
    const key = resolved.toLowerCase();
    if (visitedDirs.has(key)) return;
    if (isProtectedPath(resolved)) return;
    visitedDirs.add(key);

    let entries;
    try {
      entries = await fs.readdir(resolved, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(resolved, entry.name);

      if (entry.isDirectory()) {
        if (depth >= maxDepth) continue;
        if (SKIP_DIR_NAMES.has(entry.name.toLowerCase())) continue;
        await walk(fullPath, depth + 1);
        continue;
      }

      if (!entry.isFile()) continue;
      if (isProtectedPath(fullPath)) continue;

      try {
        const st = await fs.stat(fullPath);
        if (st.size <= 0) continue;
        const ext = path.extname(entry.name).replace(/^\./, '').toLowerCase();
        const rec: WalkedFile = {
          path: fullPath,
          name: entry.name,
          directory: resolved,
          extension: ext,
          sizeBytes: st.size,
          mtimeMs: st.mtimeMs,
          birthtimeMs: st.birthtimeMs || st.mtimeMs,
        };
        if (st.size >= minDupBytes) {
          walkedFiles.push(rec);
        }
        if (st.size >= minLargeBytes) {
          largeCandidates.push(rec);
        }
      } catch {
        // locked or vanished
      }
    }
  }

  for (const root of uniqueRoots) {
    await walk(root, 0);
  }

  // Stage 1: Group by exact byte size — drop all unique-size files immediately (0 I/O)
  const bySize = new Map<number, WalkedFile[]>();
  for (const f of walkedFiles) {
    const list = bySize.get(f.sizeBytes);
    if (list) list.push(f);
    else bySize.set(f.sizeBytes, [f]);
  }

  const stage1Survivors: WalkedFile[] = [];
  for (const list of bySize.values()) {
    if (list.length >= 2) {
      stage1Survivors.push(...list);
    }
  }

  // Stage 2: Fast head+tail 64 KB SHA-256 on size collisions
  const byPartialHash = new Map<string, WalkedFile[]>();
  await runWithConcurrency(stage1Survivors, 16, async (file) => {
    try {
      const partial = await computeHeadTailHash(file.path, file.sizeBytes);
      const list = byPartialHash.get(partial);
      if (list) list.push(file);
      else byPartialHash.set(partial, [file]);
    } catch {
      // unreadable / locked
    }
  });

  const stage2Groups: Array<{ partialKey: string; files: WalkedFile[] }> = [];
  let stage2Candidates = 0;
  for (const [partialKey, list] of byPartialHash.entries()) {
    if (list.length >= 2) {
      stage2Groups.push({ partialKey, files: list });
      stage2Candidates += list.length;
    }
  }

  // Stage 3: Full SHA-256 verification for files > 128 KB (files <= 128 KB were already fully hashed in stage 2)
  const byFullHash = new Map<string, WalkedFile[]>();
  const needsFullHash: WalkedFile[] = [];

  for (const grp of stage2Groups) {
    if (grp.files[0].sizeBytes <= PARTIAL_CHUNK_BYTES * 2) {
      byFullHash.set(grp.partialKey, grp.files);
    } else {
      needsFullHash.push(...grp.files);
    }
  }

  await runWithConcurrency(needsFullHash, 8, async (file) => {
    try {
      const fullHash = await computeFullFileHash(file.path);
      const key = `${file.sizeBytes}:${fullHash}`;
      const list = byFullHash.get(key);
      if (list) list.push(file);
      else byFullHash.set(key, [file]);
    } catch {
      // unreadable / locked
    }
  });

  const duplicateGroups: DuplicateGroup[] = [];
  for (const [hash, list] of byFullHash.entries()) {
    if (list.length < 2) continue;

    // Sort oldest / original first so index 0 is automatically protected
    const sorted = [...list].sort((a, b) => {
      const aTime = Math.min(a.birthtimeMs, a.mtimeMs);
      const bTime = Math.min(b.birthtimeMs, b.mtimeMs);
      if (aTime !== bTime) return aTime - bTime;
      if (a.path.length !== b.path.length) return a.path.length - b.path.length;
      return a.path.localeCompare(b.path);
    });

    const sizeBytes = sorted[0].sizeBytes;
    const files: DuplicateFileItem[] = sorted.map((f, idx) => ({
      path: f.path,
      name: f.name,
      directory: f.directory,
      sizeBytes: f.sizeBytes,
      modifiedAt: new Date(f.mtimeMs).toISOString(),
      createdAt: new Date(f.birthtimeMs).toISOString(),
      isOriginal: idx === 0,
    }));

    duplicateGroups.push({
      hash: hash.includes(':') ? hash.split(':')[1] : hash,
      sizeBytes,
      wastedBytes: sizeBytes * (files.length - 1),
      files,
    });
  }

  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes);

  const largeFiles: LargeFileItem[] = largeCandidates
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, maxLargeFiles)
    .map((f) => ({
      path: f.path,
      name: f.name,
      directory: f.directory,
      extension: f.extension,
      sizeBytes: f.sizeBytes,
      modifiedAt: new Date(f.mtimeMs).toISOString(),
    }));

  return {
    roots: uniqueRoots,
    duplicateGroups,
    largeFiles,
    totalScannedFiles: walkedFiles.length,
    stage1Candidates: stage1Survivors.length,
    stage2Candidates,
    totalWastedBytes: duplicateGroups.reduce((sum, g) => sum + g.wastedBytes, 0),
    totalLargeBytes: largeFiles.reduce((sum, f) => sum + f.sizeBytes, 0),
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}

/**
 * Safely moves selected duplicate / large files to Windows Recycle Bin by default.
 */
export async function trashAnalyzedFiles(params: {
  paths: string[];
  trashItemFn: (targetPath: string) => Promise<void>;
}): Promise<DiskCleanResult> {
  let cleanedCount = 0;
  let failedCount = 0;
  let freedBytes = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (const rawPath of params.paths) {
    const resolved = path.resolve(rawPath);
    if (isProtectedPath(resolved)) {
      failedCount++;
      errors.push({ path: resolved, message: 'Korumalı sistem yolu atlandı.' });
      continue;
    }
    try {
      const st = await fs.stat(resolved);
      await params.trashItemFn(resolved);
      cleanedCount++;
      freedBytes += st.size;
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

async function measureDirSizeRecursive(dirPath: string): Promise<{ sizeBytes: number; fileCount: number }> {
  let sizeBytes = 0;
  let fileCount = 0;
  const stack: string[] = [dirPath];

  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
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

  return { sizeBytes, fileCount };
}

/**
 * Stale node_modules Hunter: scans a user-selected projects directory for node_modules
 * folders untouched for >= minDays (default 30 days) and measures their reclaimable footprint.
 */
export async function scanStaleNodeModules(options: {
  rootPath: string;
  minDays?: number;
  maxDepth?: number;
}): Promise<StaleNodeModulesScanResult> {
  const startedAt = Date.now();
  const resolvedRoot = path.resolve(options.rootPath);
  const minDays = Math.max(0, options.minDays ?? 30);
  const maxDepth = options.maxDepth ?? 6;
  const now = Date.now();

  if (isProtectedPath(resolvedRoot)) {
    return {
      rootPath: resolvedRoot,
      minDays,
      entries: [],
      totalSizeBytes: 0,
      scannedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  const foundDirs: Array<{ nodeModulesPath: string; projectPath: string; lastTouchMs: number }> = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const lower = entry.name.toLowerCase();
      const fullPath = path.join(dir, entry.name);

      if (lower === 'node_modules') {
        try {
          const nmStat = await fs.stat(fullPath);
          let latestMs = nmStat.mtimeMs;
          // Also check sibling package.json / lockfile mtime so actively edited projects aren't flagged as stale
          for (const sibling of ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']) {
            try {
              const sibStat = await fs.stat(path.join(dir, sibling));
              if (sibStat.mtimeMs > latestMs) latestMs = sibStat.mtimeMs;
            } catch {
              // ignore
            }
          }
          const ageDays = Math.floor((now - latestMs) / ONE_DAY_MS);
          if (ageDays >= minDays) {
            foundDirs.push({
              nodeModulesPath: fullPath,
              projectPath: dir,
              lastTouchMs: latestMs,
            });
          }
        } catch {
          // ignore
        }
        // Never descend inside node_modules
        continue;
      }

      if (
        lower === '.git' ||
        lower === 'dist' ||
        lower === 'build' ||
        lower === '.next' ||
        lower === 'target' ||
        lower === 'venv' ||
        lower === '.venv' ||
        lower === '$recycle.bin'
      ) {
        continue;
      }

      await walk(fullPath, depth + 1);
    }
  }

  await walk(resolvedRoot, 0);

  const results: StaleNodeModulesEntry[] = [];
  await runWithConcurrency(foundDirs, 6, async (item) => {
    const stats = await measureDirSizeRecursive(item.nodeModulesPath);
    const daysUntouched = Math.max(0, Math.floor((now - item.lastTouchMs) / ONE_DAY_MS));
    results.push({
      path: item.nodeModulesPath,
      projectName: path.basename(item.projectPath),
      projectPath: item.projectPath,
      sizeBytes: stats.sizeBytes,
      fileCount: stats.fileCount,
      daysUntouched,
      lastModifiedAt: new Date(item.lastTouchMs).toISOString(),
    });
  });

  results.sort((a, b) => b.sizeBytes - a.sizeBytes);

  return {
    rootPath: resolvedRoot,
    minDays,
    entries: results,
    totalSizeBytes: results.reduce((sum, e) => sum + e.sizeBytes, 0),
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
  };
}

/**
 * Cleans selected stale node_modules folders (Recycle Bin or fast recursive delete).
 * Strictly enforces that every target basename is literally `node_modules` and not a protected path.
 */
export async function cleanStaleNodeModules(params: {
  paths: string[];
  mode: 'trash' | 'permanent';
  trashItemFn: (targetPath: string) => Promise<void>;
}): Promise<DiskCleanResult> {
  let cleanedCount = 0;
  let failedCount = 0;
  let freedBytes = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (const rawPath of params.paths) {
    const resolved = path.resolve(rawPath);
    if (path.basename(resolved).toLowerCase() !== 'node_modules' || isProtectedPath(resolved)) {
      failedCount++;
      errors.push({ path: resolved, message: 'Yalnızca geçerli node_modules klasörleri silinebilir.' });
      continue;
    }

    try {
      const stats = await measureDirSizeRecursive(resolved);
      if (params.mode === 'permanent') {
        await fs.rm(resolved, { recursive: true, force: true });
      } else {
        await params.trashItemFn(resolved);
      }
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
