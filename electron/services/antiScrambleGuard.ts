import type { AntiScrambleStatus } from '../../shared/types';

export interface DisplayResolution {
  width: number;
  height: number;
}

type RestoreCallback = () => Promise<{ restoredIcons: number; reason?: string }>;
type RestoredListener = (info: { restoredIcons: number; timestamp: string }) => void;

export class AntiScrambleGuard {
  private enabled = false;
  private lockedResolution: DisplayResolution | null = null;
  private lastRestoredAt: string | null = null;
  private restoreCount = 0;
  private debounceMs = 1500;
  private debounceTimer: NodeJS.Timeout | null = null;
  private restoring = false;
  private sawDeviation = false;
  private restoreFn: RestoreCallback | null = null;
  private listeners = new Set<RestoredListener>();

  public configure(params: {
    enabled: boolean;
    lockedResolution?: DisplayResolution | null;
    debounceMs?: number;
    restoreFn?: RestoreCallback;
  }): void {
    this.enabled = params.enabled;
    if (params.lockedResolution !== undefined) {
      this.lockedResolution = params.lockedResolution;
    }
    if (params.debounceMs !== undefined) {
      this.debounceMs = Math.max(50, Math.min(10000, params.debounceMs));
    }
    if (params.restoreFn) {
      this.restoreFn = params.restoreFn;
    }
    if (!this.enabled) {
      this.cancelPending();
      this.sawDeviation = false;
    }
  }

  public setExpectedResolution(resolution: DisplayResolution | null): void {
    if (resolution && resolution.width > 0 && resolution.height > 0) {
      this.lockedResolution = { width: Math.round(resolution.width), height: Math.round(resolution.height) };
      this.sawDeviation = false;
    }
  }

  public onRestored(listener: RestoredListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getStatus(): AntiScrambleStatus {
    return {
      enabled: this.enabled,
      lockedResolution: this.lockedResolution ? { ...this.lockedResolution } : null,
      lastRestoredAt: this.lastRestoredAt,
      restoreCount: this.restoreCount,
    };
  }

  public cancelPending(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  /**
   * Called whenever Electron reports display-metrics-changed, display-added, or display-removed.
   * Waits for primary display to return to the expected desktop resolution (or handles monitor
   * topology changes at the same resolution), then restores icon coordinates after a 1.5s settle delay.
   */
  public handleDisplayMetricsChanged(
    currentPrimary: DisplayResolution,
    options?: { topologyChanged?: boolean }
  ): void {
    if (!this.enabled || !this.restoreFn) return;

    const width = Math.round(currentPrimary.width);
    const height = Math.round(currentPrimary.height);
    if (width <= 0 || height <= 0) return;

    if (!this.lockedResolution) {
      this.lockedResolution = { width, height };
      return;
    }

    const matchesLocked =
      width === this.lockedResolution.width && height === this.lockedResolution.height;

    if (!matchesLocked) {
      // Fullscreen game / RDP / docked mode switched resolution — mark deviation and wait for return
      this.sawDeviation = true;
      this.cancelPending();
      return;
    }

    // Returned to locked resolution after a resolution drop, or monitor topology changed at locked resolution
    if (this.sawDeviation || options?.topologyChanged) {
      this.sawDeviation = false;
      this.scheduleRestore();
    }
  }

  private scheduleRestore(): void {
    this.cancelPending();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.triggerRestore();
    }, this.debounceMs);
  }

  public async triggerRestore(): Promise<{ restoredIcons: number }> {
    if (this.restoring || !this.restoreFn) {
      return { restoredIcons: 0 };
    }
    this.restoring = true;
    try {
      const res = await this.restoreFn();
      if (res.restoredIcons > 0) {
        const now = new Date().toISOString();
        this.lastRestoredAt = now;
        this.restoreCount += 1;
        for (const listener of this.listeners) {
          listener({ restoredIcons: res.restoredIcons, timestamp: now });
        }
      }
      return { restoredIcons: res.restoredIcons };
    } catch {
      return { restoredIcons: 0 };
    } finally {
      this.restoring = false;
    }
  }
}

export const antiScrambleGuard = new AntiScrambleGuard();
