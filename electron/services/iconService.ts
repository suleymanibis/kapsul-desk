import { app } from 'electron';
import fs from 'node:fs/promises';

const iconCache = new Map<string, string | null>();

export async function getFileIconDataUrl(targetPath: string): Promise<string | null> {
  if (!targetPath) return null;
  const normalized = targetPath.trim();
  if (iconCache.has(normalized)) {
    return iconCache.get(normalized) ?? null;
  }

  try {
    await fs.access(normalized);
    const nativeImg = await app.getFileIcon(normalized, { size: 'normal' });
    if (nativeImg.isEmpty()) {
      iconCache.set(normalized, null);
      return null;
    }
    const dataUrl = nativeImg.toDataURL();
    iconCache.set(normalized, dataUrl);
    return dataUrl;
  } catch {
    iconCache.set(normalized, null);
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
