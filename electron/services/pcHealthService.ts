import type {
  AppUsageSummary,
  InstalledApp,
  JunkScanResult,
  PcHealthSummary,
  StartupAppEntry,
  UnusedHeavyAppEntry,
} from '../../shared/types';
import { isSystemComponentApp, matchAppToUsage } from '../../shared/appHelpers';

const DAY_MS = 86_400_000;
const HEAVY_APP_MIN_BYTES = 500 * 1024 * 1024; // 500 MB
const UNUSED_DAYS_THRESHOLD = 60;
const UNUSED_APPS_LIMIT = 12;

const JUNK_WARNING_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const JUNK_ATTENTION_BYTES = 500 * 1024 * 1024; // 500 MB

export function buildPcHealthSummary(input: {
  apps: InstalledApp[];
  usageItems: AppUsageSummary[];
  startupApps: StartupAppEntry[];
  junkScan: JunkScanResult | null;
  lastJunkCleanedAt: string | null;
  nowMs?: number;
}): PcHealthSummary {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const apps = Array.isArray(input.apps) ? input.apps : [];
  const usageItems = Array.isArray(input.usageItems) ? input.usageItems : [];
  const startupApps = Array.isArray(input.startupApps) ? input.startupApps : [];

  const unusedCandidates: UnusedHeavyAppEntry[] = [];

  for (const app of apps) {
    const sizeBytes = app.sizeBytes ?? 0;
    if (sizeBytes < HEAVY_APP_MIN_BYTES) continue;
    if (app.systemCriticalLevel === 'critical' || isSystemComponentApp(app)) continue;

    const matchedUsage = matchAppToUsage(app, usageItems);
    let daysSinceUsed: number | null = null;

    if (matchedUsage) {
      if (matchedUsage.isRunningNow) {
        continue;
      }
      const lastSeenMs = Date.parse(matchedUsage.lastSeenAt);
      if (Number.isFinite(lastSeenMs)) {
        const elapsedMs = Math.max(0, nowMs - lastSeenMs);
        if (elapsedMs < UNUSED_DAYS_THRESHOLD * DAY_MS) {
          continue;
        }
        daysSinceUsed = Math.floor(elapsedMs / DAY_MS);
      }
    }

    unusedCandidates.push({
      id: app.id,
      name: app.name,
      publisher: app.publisher,
      sizeBytes,
      daysSinceUsed,
      category: app.category,
    });
  }

  unusedCandidates.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const unusedHeavyTotalBytes = unusedCandidates.reduce((sum, item) => sum + item.sizeBytes, 0);
  const unusedHeavyApps = unusedCandidates.slice(0, UNUSED_APPS_LIMIT);

  const highImpactStartupApps = startupApps
    .filter((entry) => entry.enabled && entry.impact === 'high')
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      scope: entry.scope,
    }));

  let pendingJunkBytes = 0;
  let pendingJunkFiles = 0;
  if (input.junkScan && Array.isArray(input.junkScan.categories)) {
    for (const category of input.junkScan.categories) {
      if (!category.group || category.group === 'standard') {
        pendingJunkBytes += Math.max(0, Number(category.totalSizeBytes) || 0);
        pendingJunkFiles += Math.max(0, Number(category.fileCount) || 0);
      }
    }
  }

  let status: PcHealthSummary['status'] = 'good';
  if (
    pendingJunkBytes >= JUNK_WARNING_BYTES ||
    highImpactStartupApps.length >= 4
  ) {
    status = 'warning';
  } else if (
    pendingJunkBytes >= JUNK_ATTENTION_BYTES ||
    highImpactStartupApps.length >= 2 ||
    unusedHeavyApps.length >= 1
  ) {
    status = 'attention';
  }

  return {
    status,
    unusedHeavyApps,
    unusedHeavyTotalBytes,
    highImpactStartupApps,
    pendingJunkBytes,
    pendingJunkFiles,
    lastJunkCleanedAt: input.lastJunkCleanedAt ?? null,
    computedAt: new Date(nowMs).toISOString(),
  };
}
