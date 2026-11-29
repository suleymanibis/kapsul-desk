import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AutoWatchEvent, AutoWatchStatus } from '../../shared/types';
import { ZONE_PATTERNS } from '../../shared/zonePatterns';
import { positionSpecificIcons, readLiveDesktopState } from './desktopZoneEngine';
import { findFreeSlotInZone, pickZoneForIcon } from './zonePlanner';
import { appendAutoWatchEvent, loadUserData } from './storageService';
import { getKnownWindowsPaths } from './windowsPaths';

const IGNORED_TEMP_RE = /(\.tmp|\.crdownload|\.part|\.download|~$)|^(desktop\.ini|thumbs\.db)$/i;

type EventListener = (event: AutoWatchEvent) => void;

class DesktopAutoWatcher {
  private watcher: fs.FSWatcher | null = null;
  private knownEntries = new Set<string>();
  private pendingNames = new Set<string>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private listeners = new Set<EventListener>();
  private desktopDir = path.join(os.homedir(), 'Desktop');

  public onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public isRunning(): boolean {
    return this.watcher !== null;
  }

  public async getStatus(): Promise<AutoWatchStatus> {
    const data = await loadUserData();
    return {
      running: this.watcher !== null,
      hasActiveProfile: Boolean(data.activeZoneProfile),
      watchedDir: this.desktopDir,
      recentEvents: data.autoWatchEvents,
    };
  }

  public async start(): Promise<void> {
    if (this.watcher) return;
    this.desktopDir = getKnownWindowsPaths().desktop || path.join(os.homedir(), 'Desktop');

    // Snapshot currently existing items so we only auto-place NEW additions
    this.knownEntries.clear();
    try {
      const existing = await fsp.readdir(this.desktopDir);
      for (const name of existing) {
        this.knownEntries.add(name.toLowerCase());
      }
    } catch {
      return;
    }

    try {
      this.watcher = fs.watch(this.desktopDir, { persistent: false }, (_eventType, filename) => {
        if (!filename) return;
        const name = String(filename);
        const lower = name.toLowerCase();
        if (IGNORED_TEMP_RE.test(name)) return;

        // If a known file was deleted/renamed away, forget it so future re-creation is detected
        if (this.knownEntries.has(lower)) {
          void fsp.access(path.join(this.desktopDir, name)).catch(() => {
            this.knownEntries.delete(lower);
          });
          return;
        }

        this.pendingNames.add(name);
        void this.scheduleProcess();
      });

      this.watcher.on('error', () => {
        this.stop();
      });
    } catch {
      this.watcher = null;
    }
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingNames.clear();
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // ignore
      }
      this.watcher = null;
    }
  }

  private async scheduleProcess(): Promise<void> {
    const data = await loadUserData();
    const delay = Math.max(800, Math.min(8000, data.settings.autoWatchDelayMs || 2000));
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.flushPending();
    }, delay);
  }

  private async flushPending(): Promise<void> {
    if (this.processing || this.pendingNames.size === 0) return;
    this.processing = true;

    const batch = Array.from(this.pendingNames);
    this.pendingNames.clear();

    try {
      // Confirm which pending files actually exist on disk now
      const existingNewPaths = new Set<string>();
      for (const name of batch) {
        const full = path.join(this.desktopDir, name);
        try {
          await fsp.access(full);
          existingNewPaths.add(full.toLowerCase());
          this.knownEntries.add(name.toLowerCase());
        } catch {
          // disappeared before debounce finished (temp file)
        }
      }

      if (existingNewPaths.size === 0) return;

      const data = await loadUserData();
      if (!data.settings.autoWatchDesktop) return;

      const zones = data.activeZoneProfile?.zones ?? ZONE_PATTERNS[0].zones;
      const overrides = data.activeZoneProfile?.manualOverrides ?? {};
      const liveState = await readLiveDesktopState();

      const newIcons = liveState.icons.filter(
        (ic) => ic.parsingPath && existingNewPaths.has(ic.parsingPath.toLowerCase())
      );
      if (newIcons.length === 0) return;

      const occupiedTracker = liveState.icons.map((ic) => ({
        x: ic.x,
        y: ic.y,
        parsingPath: ic.parsingPath,
      }));

      const placements: Array<{ parsingPath: string; name: string; x: number; y: number; zoneTitle: string }> = [];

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
        for (const p of placements) {
          const ev: AutoWatchEvent = {
            id: `aw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: new Date().toISOString(),
            iconName: p.name,
            zoneTitle: p.zoneTitle,
            x: p.x,
            y: p.y,
          };
          await appendAutoWatchEvent(ev);
          for (const listener of this.listeners) {
            listener(ev);
          }
        }
      }
    } catch {
      // swallow watcher errors gracefully so background watch never crashes app
    } finally {
      this.processing = false;
      if (this.pendingNames.size > 0) {
        void this.scheduleProcess();
      }
    }
  }
}

export const desktopAutoWatcher = new DesktopAutoWatcher();
