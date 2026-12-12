import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  FolderAutoWatchEvent,
  FolderAutoWatchMode,
  FolderAutoWatchStatus,
} from '../../shared/types';
import { buildFolderPlan } from './folderOrganizer';
import { applyPlannedMoves } from './moveExecutor';
import { appendFolderWatchEventsBatch, loadUserData } from './storageService';
import { getKnownWindowsPaths } from './windowsPaths';

export const MAX_WATCHED_FOLDERS = 2;

const PARTIAL_DOWNLOAD_RE =
  /(\.crdownload|\.part|\.tmp|\.temp|\.opdownload|\.download|\.partial|\.aria2|\.!qb|\.bc!|~)$/i;
const IGNORED_SYSTEM_FILE_RE = /^(desktop\.ini|thumbs\.db|\.ds_store|~\$.*)$/i;
const MAX_STABILITY_RETRIES = 8;

export function isIncompleteDownloadFile(fileName: string): boolean {
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.startsWith('.')) return true;
  if (IGNORED_SYSTEM_FILE_RE.test(trimmed)) return true;
  if (PARTIAL_DOWNLOAD_RE.test(trimmed)) return true;
  return false;
}

/**
 * Deduplicates and normalizes watched folder paths while strictly enforcing MAX_WATCHED_FOLDERS (2).
 */
export function normalizeWatchedFolderPaths(
  paths?: string[],
  fallbackPath?: string
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const rawList = Array.isArray(paths) && paths.length > 0 ? paths : fallbackPath ? [fallbackPath] : [];
  for (const raw of rawList) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const key = path.resolve(clean).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= MAX_WATCHED_FOLDERS) break;
  }
  if (result.length === 0) {
    const dl = getKnownWindowsPaths().downloads;
    if (dl) result.push(dl);
  }
  return result;
}

type FolderEventListener = (events: FolderAutoWatchEvent[]) => void;

interface PendingFile {
  fullPath: string;
  rootDir: string;
  retries: number;
}

export interface FolderWatcherConfig {
  enabled: boolean;
  targetPath?: string;
  targetPaths?: string[];
  mode: FolderAutoWatchMode;
  prefixNumbers: boolean;
  delayMs?: number;
  stabilityCheckMs?: number;
}

export class FolderAutoWatcher {
  private watchers = new Map<string, fs.FSWatcher>();
  private watchedDirs: string[] = [];
  private mode: FolderAutoWatchMode = 'smart-category';
  private prefixNumbers = false;
  private delayMs = 2000;
  private stabilityCheckMs = 1200;
  private knownPaths = new Set<string>();
  private pendingFiles = new Map<string, PendingFile>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private listeners = new Set<FolderEventListener>();

  public onEvents(listener: FolderEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public isRunning(): boolean {
    return this.watchers.size > 0;
  }

  public getWatchedDir(): string {
    return this.watchedDirs[0] || getKnownWindowsPaths().downloads;
  }

  public getWatchedDirs(): string[] {
    return this.watchedDirs.length > 0
      ? [...this.watchedDirs]
      : normalizeWatchedFolderPaths([], '');
  }

  public async getStatus(): Promise<FolderAutoWatchStatus> {
    const data = await loadUserData();
    const resolvedDirs =
      this.watchedDirs.length > 0
        ? [...this.watchedDirs]
        : normalizeWatchedFolderPaths(
            data.settings.autoWatchFolderPaths,
            data.settings.autoWatchFolderPath
          );
    return {
      running: this.watchers.size > 0,
      watchedDir: resolvedDirs[0] || getKnownWindowsPaths().downloads,
      watchedDirs: resolvedDirs,
      maxFolders: MAX_WATCHED_FOLDERS,
      mode: this.mode,
      prefixNumbers: this.prefixNumbers,
      recentEvents: data.folderWatchEvents,
    };
  }

  public async configure(config: FolderWatcherConfig): Promise<void> {
    const nextDirs = normalizeWatchedFolderPaths(config.targetPaths, config.targetPath);
    this.mode = config.mode || 'smart-category';
    this.prefixNumbers = Boolean(config.prefixNumbers);
    if (config.delayMs !== undefined) {
      this.delayMs = Math.max(100, Math.min(10000, Number(config.delayMs) || 2000));
    }
    if (config.stabilityCheckMs !== undefined) {
      this.stabilityCheckMs = Math.max(50, Math.min(5000, Number(config.stabilityCheckMs) || 1200));
    }

    if (!config.enabled) {
      this.stop();
      this.watchedDirs = nextDirs;
      return;
    }

    const currentSig = this.watchedDirs.map((d) => path.resolve(d).toLowerCase()).join('|');
    const nextSig = nextDirs.map((d) => path.resolve(d).toLowerCase()).join('|');
    if (this.watchers.size > 0 && currentSig === nextSig) {
      return;
    }

    this.stop();
    await this.startMany(nextDirs);
  }

  public async start(targetDir?: string): Promise<void> {
    const dirs = normalizeWatchedFolderPaths(undefined, targetDir);
    await this.startMany(dirs);
  }

  public async startMany(targetDirs: string[]): Promise<void> {
    const normalized = normalizeWatchedFolderPaths(targetDirs);
    this.stop();
    this.watchedDirs = [];
    this.knownPaths.clear();

    for (const dir of normalized.slice(0, MAX_WATCHED_FOLDERS)) {
      try {
        const stat = await fsp.stat(dir);
        if (!stat.isDirectory()) continue;
      } catch {
        continue;
      }

      try {
        const existing = await fsp.readdir(dir);
        for (const name of existing) {
          this.knownPaths.add(path.join(dir, name).toLowerCase());
        }
      } catch {
        // ignore initial read error
      }

      try {
        const dirKey = path.resolve(dir).toLowerCase();
        const w = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
          if (!filename) return;
          const name = String(filename);
          const fullPath = path.join(dir, name);
          const key = fullPath.toLowerCase();

          // Always skip incomplete browser downloads until renamed to final filename
          if (isIncompleteDownloadFile(name)) {
            return;
          }

          if (this.knownPaths.has(key)) {
            void fsp.access(fullPath).catch(() => {
              this.knownPaths.delete(key);
            });
            return;
          }

          if (!this.pendingFiles.has(key)) {
            this.pendingFiles.set(key, { fullPath, rootDir: dir, retries: 0 });
          }
          this.scheduleProcess();
        });

        w.on('error', () => {
          try {
            w.close();
          } catch {
            // ignore
          }
          this.watchers.delete(dirKey);
        });

        this.watchers.set(dirKey, w);
        this.watchedDirs.push(dir);
      } catch {
        // skip unwatcheable folder
      }
    }
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingFiles.clear();
    for (const w of this.watchers.values()) {
      try {
        w.close();
      } catch {
        // ignore
      }
    }
    this.watchers.clear();
  }

  private scheduleProcess(overrideDelayMs?: number): void {
    const delay = overrideDelayMs ?? this.delayMs;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPending();
    }, delay);
  }

  private async isFileStableAndReady(fullPath: string): Promise<'ready' | 'busy' | 'gone'> {
    const name = path.basename(fullPath);
    if (isIncompleteDownloadFile(name)) return 'gone';

    let stat1: fs.Stats;
    try {
      stat1 = await fsp.stat(fullPath);
    } catch {
      return 'gone';
    }
    if (!stat1.isFile()) return 'gone';

    await new Promise((resolve) => setTimeout(resolve, this.stabilityCheckMs));

    let stat2: fs.Stats;
    try {
      stat2 = await fsp.stat(fullPath);
    } catch {
      return 'gone';
    }
    if (!stat2.isFile()) return 'gone';

    if (stat1.size !== stat2.size || stat1.mtimeMs !== stat2.mtimeMs) {
      return 'busy';
    }

    return 'ready';
  }

  public async flushPending(): Promise<FolderAutoWatchEvent[]> {
    if (this.processing || this.pendingFiles.size === 0 || this.watchedDirs.length === 0) return [];
    this.processing = true;

    const batch = Array.from(this.pendingFiles.entries());
    this.pendingFiles.clear();
    let needsRetry = false;
    const emitted: FolderAutoWatchEvent[] = [];

    try {
      const readyByRoot = new Map<string, Set<string>>();
      const checked = await Promise.all(
        batch.map(async ([key, item]) => ({
          key,
          item,
          status: await this.isFileStableAndReady(item.fullPath),
        }))
      );

      // Abort if watcher was stopped while awaiting file stability
      if (this.watchers.size === 0) return [];

      for (const { key, item, status } of checked) {
        if (status === 'ready') {
          const set = readyByRoot.get(item.rootDir) ?? new Set<string>();
          set.add(key);
          readyByRoot.set(item.rootDir, set);
        } else if (status === 'busy' && item.retries < MAX_STABILITY_RETRIES) {
          this.pendingFiles.set(key, {
            fullPath: item.fullPath,
            rootDir: item.rootDir,
            retries: item.retries + 1,
          });
          needsRetry = true;
        }
      }

      if (readyByRoot.size === 0) return [];

      const data = await loadUserData();

      for (const [rootDir, readyKeys] of readyByRoot.entries()) {
        const plan = await buildFolderPlan(rootDir, {
          mode: this.mode,
          includeSubfolders: false,
          groupRareExtensions: true,
          prefixNumbers: this.prefixNumbers,
          customRules: data.customFolderRules,
        });

        const targetMoves = plan.moves.filter(
          (m) => m.enabled && readyKeys.has(m.sourcePath.toLowerCase())
        );

        if (targetMoves.length === 0) {
          for (const k of readyKeys) this.knownPaths.add(k);
          continue;
        }

        const folderLabel = path.basename(rootDir) || rootDir;
        const result = await applyPlannedMoves({
          kind: 'folder',
          label: `Auto-Watch (${folderLabel})`,
          rootPath: rootDir,
          moves: targetMoves,
        });

        const failedSources = new Set(result.errors.map((e) => e.path.toLowerCase()));
        const now = new Date().toISOString();

        for (const m of targetMoves) {
          const key = m.sourcePath.toLowerCase();
          if (failedSources.has(key)) {
            const prev = batch.find(([k]) => k === key)?.[1];
            const retries = (prev?.retries ?? 0) + 1;
            if (retries < MAX_STABILITY_RETRIES) {
              this.pendingFiles.set(key, { fullPath: m.sourcePath, rootDir, retries });
              needsRetry = true;
            }
            continue;
          }

          this.knownPaths.add(m.targetDir.toLowerCase());
          emitted.push({
            id: `faw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: now,
            fileName: m.fileName,
            targetBucket: m.bucket,
            folderPath: rootDir,
            transactionId: result.transactionId,
          });
        }
      }

      if (emitted.length > 0) {
        await appendFolderWatchEventsBatch(emitted);
        for (const listener of this.listeners) {
          listener(emitted);
        }
      }
      return emitted;
    } catch {
      return [];
    } finally {
      this.processing = false;
      if (this.pendingFiles.size > 0 && this.watchers.size > 0) {
        this.scheduleProcess(needsRetry ? Math.max(1500, this.delayMs) : undefined);
      }
    }
  }
}

export const folderAutoWatcher = new FolderAutoWatcher();
