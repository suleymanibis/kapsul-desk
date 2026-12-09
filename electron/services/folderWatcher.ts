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

type FolderEventListener = (events: FolderAutoWatchEvent[]) => void;

interface PendingFile {
  fullPath: string;
  retries: number;
}

export interface FolderWatcherConfig {
  enabled: boolean;
  targetPath?: string;
  mode: FolderAutoWatchMode;
  prefixNumbers: boolean;
  delayMs?: number;
  stabilityCheckMs?: number;
}

export class FolderAutoWatcher {
  private watcher: fs.FSWatcher | null = null;
  private watchedDir = '';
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
    return this.watcher !== null;
  }

  public getWatchedDir(): string {
    return this.watchedDir || getKnownWindowsPaths().downloads;
  }

  public async getStatus(): Promise<FolderAutoWatchStatus> {
    const data = await loadUserData();
    const resolvedDir =
      this.watchedDir || data.settings.autoWatchFolderPath || getKnownWindowsPaths().downloads;
    return {
      running: this.watcher !== null,
      watchedDir: resolvedDir,
      mode: this.mode,
      prefixNumbers: this.prefixNumbers,
      recentEvents: data.folderWatchEvents,
    };
  }

  public async configure(config: FolderWatcherConfig): Promise<void> {
    const nextDir = (config.targetPath || '').trim() || getKnownWindowsPaths().downloads;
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
      this.watchedDir = nextDir;
      return;
    }

    if (this.watcher && this.watchedDir.toLowerCase() === nextDir.toLowerCase()) {
      return;
    }

    this.stop();
    await this.start(nextDir);
  }

  public async start(targetDir?: string): Promise<void> {
    const dir = (targetDir || '').trim() || getKnownWindowsPaths().downloads;
    if (!dir) return;

    try {
      const stat = await fsp.stat(dir);
      if (!stat.isDirectory()) return;
    } catch {
      return;
    }

    this.stop();
    this.watchedDir = dir;
    this.knownPaths.clear();

    try {
      const existing = await fsp.readdir(dir);
      for (const name of existing) {
        this.knownPaths.add(path.join(dir, name).toLowerCase());
      }
    } catch {
      // ignore initial read error
    }

    try {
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
          this.pendingFiles.set(key, { fullPath, retries: 0 });
        }
        this.scheduleProcess();
      });

      w.on('error', () => {
        this.stop();
      });

      this.watcher = w;
    } catch {
      this.watcher = null;
    }
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingFiles.clear();
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // ignore
      }
      this.watcher = null;
    }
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
    if (this.processing || this.pendingFiles.size === 0 || !this.watchedDir) return [];
    this.processing = true;

    const batch = Array.from(this.pendingFiles.entries());
    this.pendingFiles.clear();
    let needsRetry = false;
    const emitted: FolderAutoWatchEvent[] = [];

    try {
      const readyKeys = new Set<string>();
      for (const [key, item] of batch) {
        const status = await this.isFileStableAndReady(item.fullPath);
        if (status === 'ready') {
          readyKeys.add(key);
        } else if (status === 'busy' && item.retries < MAX_STABILITY_RETRIES) {
          this.pendingFiles.set(key, { fullPath: item.fullPath, retries: item.retries + 1 });
          needsRetry = true;
        }
      }

      if (readyKeys.size === 0) return [];

      const data = await loadUserData();
      const plan = await buildFolderPlan(this.watchedDir, {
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
        return [];
      }

      const folderLabel = path.basename(this.watchedDir) || this.watchedDir;
      const result = await applyPlannedMoves({
        kind: 'folder',
        label: `Auto-Watch (${folderLabel})`,
        rootPath: this.watchedDir,
        moves: targetMoves,
      });

      const failedSources = new Set(result.errors.map((e) => e.path.toLowerCase()));
      const now = new Date().toISOString();

      for (const m of targetMoves) {
        const key = m.sourcePath.toLowerCase();
        if (failedSources.has(key)) {
          // File may still be locked by AV/browser — retry a few times
          const prev = batch.find(([k]) => k === key)?.[1];
          const retries = (prev?.retries ?? 0) + 1;
          if (retries < MAX_STABILITY_RETRIES) {
            this.pendingFiles.set(key, { fullPath: m.sourcePath, retries });
            needsRetry = true;
          }
          continue;
        }

        // Remember created target directory so fs.watch doesn't treat it as a new file
        this.knownPaths.add(m.targetDir.toLowerCase());
        emitted.push({
          id: `faw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: now,
          fileName: m.fileName,
          targetBucket: m.bucket,
          folderPath: this.watchedDir,
          transactionId: result.transactionId,
        });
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
      if (this.pendingFiles.size > 0 && this.watcher) {
        this.scheduleProcess(needsRetry ? Math.max(1500, this.delayMs) : undefined);
      }
    }
  }
}

export const folderAutoWatcher = new FolderAutoWatcher();
