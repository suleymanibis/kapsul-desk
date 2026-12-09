import path from 'node:path';
import type {
  AppUsageSummary,
  InstalledApp,
  JunkScanResult,
  PcHealthSummary,
  StartupAppEntry,
  UnusedHeavyAppEntry,
} from '../../shared/types';

const DAY_MS = 86_400_000;
const HEAVY_APP_MIN_BYTES = 500 * 1024 * 1024; // 500 MB
const UNUSED_DAYS_THRESHOLD = 60;
const UNUSED_APPS_LIMIT = 12;

const JUNK_WARNING_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const JUNK_ATTENTION_BYTES = 500 * 1024 * 1024; // 500 MB

function normalizeName(input: string): string {
  return (input || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/\u0307/g, '')
    .replace(/[^a-z0-9ğüşıöç]+/g, ' ')
    .trim();
}

function normalizePath(input: string | undefined): string {
  if (!input) return '';
  return input.trim().replace(/^"+|"+$/g, '').replace(/\//g, '\\').toLowerCase();
}

function extractExeStem(filePathOrName: string | undefined): string {
  const norm = normalizePath(filePathOrName);
  if (!norm) return '';
  const base = path.win32.basename(norm);
  if (!base) return '';
  return base.endsWith('.exe') ? base.slice(0, -4) : base;
}

function isSpecificInstallDir(dirPath: string): boolean {
  if (!dirPath || dirPath.length < 6) return false;
  const segments = dirPath.replace(/\\+$/, '').split('\\').filter(Boolean);
  // Require at least drive + parent + app folder (e.g. C:\Program Files\AppName)
  return segments.length >= 3;
}

function pickMostRecentUsage(matches: AppUsageSummary[]): AppUsageSummary | null {
  if (matches.length === 0) return null;
  let best = matches[0];
  let bestTs = Date.parse(best.lastSeenAt);
  for (let i = 1; i < matches.length; i++) {
    const candidate = matches[i];
    if (candidate.isRunningNow && !best.isRunningNow) {
      best = candidate;
      bestTs = Date.parse(candidate.lastSeenAt);
      continue;
    }
    if (!candidate.isRunningNow && best.isRunningNow) continue;
    const candidateTs = Date.parse(candidate.lastSeenAt);
    if (Number.isFinite(candidateTs) && (!Number.isFinite(bestTs) || candidateTs > bestTs)) {
      best = candidate;
      bestTs = candidateTs;
    }
  }
  return best;
}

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

  // Index usage items for fast normalized lookup
  const byExePath = new Map<string, AppUsageSummary[]>();
  const byExeStem = new Map<string, AppUsageSummary[]>();
  const byDisplayName = new Map<string, AppUsageSummary[]>();
  const normalizedUsagePaths: Array<{ exePath: string; item: AppUsageSummary }> = [];

  const pushMap = (map: Map<string, AppUsageSummary[]>, key: string, item: AppUsageSummary) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  };

  for (const usage of usageItems) {
    const exePath = normalizePath(usage.executablePath);
    if (exePath) {
      pushMap(byExePath, exePath, usage);
      normalizedUsagePaths.push({ exePath, item: usage });
      const exeStem = extractExeStem(exePath);
      if (exeStem.length >= 2) pushMap(byExeStem, exeStem, usage);
    }

    const procStem = extractExeStem(usage.processName);
    if (procStem.length >= 2) {
      pushMap(byExeStem, procStem, usage);
    }

    const normDisplay = normalizeName(usage.displayName);
    if (normDisplay.length >= 2) {
      pushMap(byDisplayName, normDisplay, usage);
    }
  }

  const unusedCandidates: UnusedHeavyAppEntry[] = [];

  for (const app of apps) {
    const sizeBytes = app.sizeBytes ?? 0;
    if (sizeBytes < HEAVY_APP_MIN_BYTES) continue;
    if (app.systemCriticalLevel === 'critical') continue;

    const matchedSet = new Set<AppUsageSummary>();

    const launchPath = normalizePath(app.launchTarget);
    if (launchPath) {
      for (const u of byExePath.get(launchPath) ?? []) matchedSet.add(u);
      if (launchPath.endsWith('.exe')) {
        const stem = extractExeStem(launchPath);
        if (stem.length >= 2) {
          for (const u of byExeStem.get(stem) ?? []) matchedSet.add(u);
        }
      }
    }

    const normAppName = normalizeName(app.name);
    if (normAppName.length >= 2) {
      for (const u of byDisplayName.get(normAppName) ?? []) matchedSet.add(u);
      for (const u of byExeStem.get(normAppName) ?? []) matchedSet.add(u);
    }

    const installDir = normalizePath(app.installLocation).replace(/\\+$/, '');
    if (isSpecificInstallDir(installDir)) {
      const prefix = `${installDir}\\`;
      for (const entry of normalizedUsagePaths) {
        if (entry.exePath.startsWith(prefix)) {
          matchedSet.add(entry.item);
        }
      }
    }

    const matchedUsage = pickMostRecentUsage(Array.from(matchedSet));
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

  const unusedHeavyApps = unusedCandidates
    .sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, 'tr'))
    .slice(0, UNUSED_APPS_LIMIT);

  const unusedHeavyTotalBytes = unusedHeavyApps.reduce((sum, item) => sum + item.sizeBytes, 0);

  const highImpactStartupApps = startupApps
    .filter((entry) => entry.enabled === true && entry.impact === 'high')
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
    highImpactStartupApps.length >= 4 ||
    unusedHeavyApps.length >= 4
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
