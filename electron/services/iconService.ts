import { app } from 'electron';
import fs from 'node:fs/promises';

interface IconCacheEntry {
  dataUrl: string | null;
  cachedAt: number;
}

const MAX_ICON_CACHE = 600;
const NEGATIVE_TTL_MS = 60_000;
const iconCache = new Map<string, IconCacheEntry>();

function setCacheEntry(key: string, dataUrl: string | null): void {
  if (iconCache.size >= MAX_ICON_CACHE && !iconCache.has(key)) {
    const oldestKey = iconCache.keys().next().value;
    if (oldestKey !== undefined) iconCache.delete(oldestKey);
  }
  iconCache.set(key, { dataUrl, cachedAt: Date.now() });
}

export function clearIconCache(): void {
  iconCache.clear();
}

export async function getFileIconDataUrl(targetPath: string): Promise<string | null> {
  if (!targetPath) return null;
  const normalized = targetPath.trim();
  const cached = iconCache.get(normalized);
  if (cached) {
    if (cached.dataUrl !== null || Date.now() - cached.cachedAt < NEGATIVE_TTL_MS) {
      return cached.dataUrl;
    }
    iconCache.delete(normalized);
  }

  try {
    await fs.access(normalized);
    const nativeImg = await app.getFileIcon(normalized, { size: 'normal' });
    if (nativeImg.isEmpty()) {
      setCacheEntry(normalized, null);
      return null;
    }
    const dataUrl = nativeImg.toDataURL();
    setCacheEntry(normalized, dataUrl);
    return dataUrl;
  } catch {
    setCacheEntry(normalized, null);
    return null;
  }
}

export async function getFileIconsBatch(
  items: Array<{ id: string; iconPath?: string }>
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const CONCURRENCY = 12;
  let index = 0;

  async function worker(): Promise<void> {
    while (index < items.length) {
      const current = items[index++];
      if (!current?.iconPath) continue;
      const dataUrl = await getFileIconDataUrl(current.iconPath);
      if (dataUrl) {
        result[current.id] = dataUrl;
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker());
  await Promise.all(workers);
  return result;
}
