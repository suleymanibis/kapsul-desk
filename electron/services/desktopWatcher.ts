import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AutoWatchEvent, AutoWatchStatus } from '../../shared/types';
import { ZONE_PATTERNS } from '../../shared/zonePatterns';
import { positionSpecificIcons, readLiveDesktopState } from './desktopZoneEngine';
import { findFreeSlotInZone, isIconInsideZone, pickZoneForIcon } from './zonePlanner';
import { appendAutoWatchEventsBatch, loadUserData } from './storageService';
import { getKnownWindowsPaths } from './windowsPaths';

const IGNORED_TEMP_RE = /(\.tmp|\.crdownload|\.part|\.download|~$)|^(desktop\.ini|thumbs\.db)$/i;
const MAX_EXPLORER_RETRIES = 3;
const RETRY_DELAY_MS = 1500;

type EventListener = (event: AutoWatchEvent) => void;

interface PendingItem {
  fullPath: string;
  retries: number;
}

class DesktopAutoWatcher {
  private watchers: fs.FSWatcher[] = [];
  private knownPaths = new Set<string>();
  private pendingItems = new Map<string, PendingItem>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private startupReconcileTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private listeners = new Set<EventListener>();
  private desktopDir = path.join(os.homedir(), 'Desktop');
  private cachedDelayMs = 2000;

  public setDelayMs(ms: number): void {
    this.cachedDelayMs = Math.max(800, Math.min(8000, Number(ms) || 2000));
  }

  public onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public isRunning(): boolean {
    return this.watchers.length > 0;
  }

  public async getStatus(): Promise<AutoWatchStatus> {
    const data = await loadUserData();
    return {
      running: this.watchers.length > 0,
      hasActiveProfile: Boolean(data.activeZoneProfile),
      watchedDir: this.desktopDir,
      recentEvents: data.autoWatchEvents,
    };
  }

  private getWatchedDirectories(): string[] {
    const userDesktop = getKnownWindowsPaths().desktop || path.join(os.homedir(), 'Desktop');
    const publicRoot = process.env.PUBLIC?.trim() || 'C:\\Users\\Public';
    const publicDesktop = path.join(publicRoot, 'Desktop');
    const dirs = [userDesktop];
    if (publicDesktop.toLowerCase() !== userDesktop.toLowerCase()) {
      dirs.push(publicDesktop);
    }
    return dirs;
  }

  public async start(): Promise<void> {
    if (this.watchers.length > 0) return;

    const dirs = this.getWatchedDirectories();
    this.desktopDir = dirs[0];
    this.knownPaths.clear();

    for (const dir of dirs) {
      try {
        const existing = await fsp.readdir(dir);
        for (const name of existing) {
          this.knownPaths.add(path.join(dir, name).toLowerCase());
        }
      } catch {
        continue;
      }

      try {
        const w = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
          if (!filename) return;
          const name = String(filename);
          if (IGNORED_TEMP_RE.test(name)) return;

          const fullPath = path.join(dir, name);
          const key = fullPath.toLowerCase();

          // If a known file was deleted/renamed away, forget it so future re-creation is detected
          if (this.knownPaths.has(key)) {
            void fsp.access(fullPath).catch(() => {
              this.knownPaths.delete(key);
            });
            return;
          }

          if (!this.pendingItems.has(key)) {
            this.pendingItems.set(key, { fullPath, retries: 0 });
          }
          void this.scheduleProcess();
        });

        w.on('error', () => {
          try {
            w.close();
          } catch {
            // ignore
          }
          this.watchers = this.watchers.filter((item) => item !== w);
        });

        this.watchers.push(w);
      } catch {
        // skip unwatcheable directory (e.g. Public Desktop restricted)
      }
    }

    if (this.watchers.length > 0) {
      // Reconcile icons that arrived on Desktop while Kapsül was closed
      if (this.startupReconcileTimer) clearTimeout(this.startupReconcileTimer);
      this.startupReconcileTimer = setTimeout(() => {
        this.startupReconcileTimer = null;
        void this.reconcileOutOfZoneIcons();
      }, 1500);
    }
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.startupReconcileTimer) {
      clearTimeout(this.startupReconcileTimer);
      this.startupReconcileTimer = null;
    }
    this.pendingItems.clear();
    for (const w of this.watchers) {
      try {
        w.close();
      } catch {
        // ignore
      }
    }
    this.watchers = [];
  }

  private scheduleProcess(overrideDelayMs?: number): void {
    const delay = overrideDelayMs ?? this.cachedDelayMs;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPending();
    }, delay);
  }

  /**
   * Moves any desktop icon currently outside its assigned zone into a free slot
   * inside its target zone. Runs once on watcher startup so files that arrived
   * while Kapsül was closed are automatically organized.
   */
  public async reconcileOutOfZoneIcons(): Promise<number> {
    if (this.processing) return 0;
    this.processing = true;

    try {
      const data = await loadUserData();
      if (!data.settings.autoWatchDesktop || !data.activeZoneProfile) return 0;

      const zones = data.activeZoneProfile.zones;
      if (!zones || zones.length === 0) return 0;
      const overrides = data.activeZoneProfile.manualOverrides ?? {};

      const liveState = await readLiveDesktopState();
      const outOfZoneIcons = liveState.icons.filter((icon) => {
        if (!icon.parsingPath) return false;
        const targetZone = pickZoneForIcon(icon, zones, overrides);
        return !isIconInsideZone({
          x: icon.x,
          y: icon.y,
          workArea: liveState.workArea,
          dpi: liveState.dpi,
          zone: targetZone,
        });
      });

      if (outOfZoneIcons.length === 0) return 0;

      const occupiedTracker = liveState.icons.map((ic) => ({
        x: ic.x,
        y: ic.y,
        parsingPath: ic.parsingPath,
      }));

      const placements: Array<{
        parsingPath: string;
        name: string;
        x: number;
        y: number;
        zoneTitle: string;
      }> = [];

      for (const icon of outOfZoneIcons) {
        const targetZone = pickZoneForIcon(icon, zones, overrides);
        const slot = findFreeSlotInZone({
          workArea: liveState.workArea,
          dpi: liveState.dpi,
          spacing: liveState.spacing,
          zone: targetZone,
          existingIcons: occupiedTracker,
          ignoreParsingPath: icon.parsingPath,
        });

        const idx = occupiedTracker.findIndex(
          (o) => o.parsingPath.toLowerCase() === icon.parsingPath.toLowerCase()
        );
        if (idx >= 0) {
          occupiedTracker[idx] = { ...occupiedTracker[idx], x: slot.x, y: slot.y };
        } else {
          occupiedTracker.push({ x: slot.x, y: slot.y, parsingPath: icon.parsingPath });
        }

        placements.push({
          parsingPath: icon.parsingPath,
          name: icon.name,
          x: slot.x,
          y: slot.y,
          zoneTitle: targetZone.title,
        });
      }

      const moved = await positionSpecificIcons(placements);
      if (moved > 0) {
        const events: AutoWatchEvent[] = placements.map((p) => ({
          id: `aw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: new Date().toISOString(),
          iconName: p.name,
          zoneTitle: p.zoneTitle,
          x: p.x,
          y: p.y,
        }));
        await appendAutoWatchEventsBatch(events);
        for (const ev of events) {
          for (const listener of this.listeners) {
            listener(ev);
          }
        }
      }
      return moved;
    } catch {
      return 0;
    } finally {
      this.processing = false;
      if (this.pendingItems.size > 0) {
        void this.scheduleProcess();
      }
    }
  }

  private async flushPending(): Promise<void> {
    if (this.processing || this.pendingItems.size === 0) return;
    this.processing = true;

    const batch = Array.from(this.pendingItems.entries());
    this.pendingItems.clear();
    let needsRetry = false;

    try {
      // Confirm which pending files actually exist on disk now
      const existingBatch = new Map<string, PendingItem>();
      for (const [key, item] of batch) {
        try {
          await fsp.access(item.fullPath);
          existingBatch.set(key, item);
        } catch {
          // disappeared before debounce finished (temp file)
        }
      }

      if (existingBatch.size === 0) return;

      const data = await loadUserData();
      if (!data.settings.autoWatchDesktop) return;

      const zones = data.activeZoneProfile?.zones ?? ZONE_PATTERNS[0].zones;
      const overrides = data.activeZoneProfile?.manualOverrides ?? {};
      const liveState = await readLiveDesktopState();

      const liveByPath = new Map<string, (typeof liveState.icons)[number]>();
      for (const ic of liveState.icons) {
        if (ic.parsingPath) {
          liveByPath.set(ic.parsingPath.toLowerCase(), ic);
        }
      }

      const newIcons: typeof liveState.icons = [];
      for (const [key, item] of existingBatch) {
        const liveIcon = liveByPath.get(key);
        if (liveIcon) {
          this.knownPaths.add(key);
          newIcons.push(liveIcon);
        } else if (item.retries < MAX_EXPLORER_RETRIES) {
          // Explorer has not registered the new icon in Shell ListView yet — retry
          this.pendingItems.set(key, { fullPath: item.fullPath, retries: item.retries + 1 });
          needsRetry = true;
        } else {
          // Give up after max retries to avoid infinite loop
          this.knownPaths.add(key);
        }
      }

      if (newIcons.length === 0) return;

      const occupiedTracker = liveState.icons.map((ic) => ({
        x: ic.x,
        y: ic.y,
        parsingPath: ic.parsingPath,
      }));

      const placements: Array<{
        parsingPath: string;
        name: string;
        x: number;
        y: number;
        zoneTitle: string;
      }> = [];

      for (const icon of newIcons) {
        const targetZone = pickZoneForIcon(icon, zones, overrides);
        const slot = findFreeSlotInZone({
          workArea: liveState.workArea,
          dpi: liveState.dpi,
          spacing: liveState.spacing,
          zone: targetZone,
          existingIcons: occupiedTracker,
          ignoreParsingPath: icon.parsingPath,
        });

        // Update local occupancy tracker so two simultaneous new files don't land on same slot
        const idx = occupiedTracker.findIndex(
          (o) => o.parsingPath.toLowerCase() === icon.parsingPath.toLowerCase()
        );
        if (idx >= 0) {
          occupiedTracker[idx] = { ...occupiedTracker[idx], x: slot.x, y: slot.y };
        } else {
          occupiedTracker.push({ x: slot.x, y: slot.y, parsingPath: icon.parsingPath });
        }

        placements.push({
          parsingPath: icon.parsingPath,
          name: icon.name,
          x: slot.x,
          y: slot.y,
          zoneTitle: targetZone.title,
        });
      }

      const moved = await positionSpecificIcons(placements);
      if (moved > 0) {
        const events: AutoWatchEvent[] = placements.map((p) => ({
          id: `aw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: new Date().toISOString(),
          iconName: p.name,
          zoneTitle: p.zoneTitle,
          x: p.x,
          y: p.y,
        }));
        await appendAutoWatchEventsBatch(events);
        for (const ev of events) {
          for (const listener of this.listeners) {
            listener(ev);
          }
        }
      }
    } catch {
      // swallow watcher errors gracefully so background watch never crashes app
    } finally {
      this.processing = false;
      if (this.pendingItems.size > 0) {
        void this.scheduleProcess(needsRetry ? RETRY_DELAY_MS : undefined);
      }
    }
  }
}

export const desktopAutoWatcher = new DesktopAutoWatcher();
