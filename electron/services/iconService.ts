import { app, nativeImage, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';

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

export function evictIconCachePaths(paths: string[]): void {
  for (const p of paths) {
    if (p) iconCache.delete(p.trim());
  }
}

export function expandWindowsEnvVars(rawPath: string): string {
  return rawPath.replace(/%([^%]+)%/g, (_m, varName: string) => {
    const key = Object.keys(process.env).find((k) => k.toLowerCase() === varName.toLowerCase());
    return key ? process.env[key] || '' : `%${varName}%`;
  });
}

function sanitizeIconCandidate(raw: string): string {
  const expanded = expandWindowsEnvVars(raw.trim()).replace(/^"+|"+$/g, '').trim();
  // Strip Windows Registry / Shell icon resource index suffix like ",0" or ",-101"
  return expanded.replace(/,\s*-?\d+$/, '').replace(/^"+|"+$/g, '').trim();
}

async function fileExists(p: string): Promise<boolean> {
  try {
    const st = await fs.stat(p);
    return st.isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves .lnk / .url shortcut files to their real icon source (.ico / .png / target .exe)
 * so Windows apps (VS Code, IntelliJ, Docker, Postman, Steam games, etc.) render their crisp
 * colorful native icons instead of Electron's generic white .lnk sheet icon.
 */
async function resolveIconSourcePath(targetPath: string): Promise<string> {
  const ext = path.extname(targetPath).toLowerCase();

  if (ext === '.lnk') {
    try {
      const details = shell.readShortcutLink(targetPath);
      const candidates: string[] = [];

      if (details.icon) {
        const cleanIcon = sanitizeIconCandidate(details.icon);
        // Prefer direct .ico/.png or .exe icon resources (skip generic system .dll with non-zero index)
        const iconExt = path.extname(cleanIcon).toLowerCase();
        if (iconExt === '.ico' || iconExt === '.png' || iconExt === '.exe') {
          candidates.push(cleanIcon);
        }
      }
      if (details.target) {
        const cleanTarget = sanitizeIconCandidate(details.target);
        if (cleanTarget) candidates.push(cleanTarget);
      }

      for (const candidate of candidates) {
        if (await fileExists(candidate)) {
          return candidate;
        }
      }
    } catch {
      // fall through to targetPath
    }
    return targetPath;
  }

  if (ext === '.url') {
    try {
      const raw = await fs.readFile(targetPath, 'utf-8');
      const match = /^IconFile=(.+)$/im.exec(raw);
      if (match) {
        const cleanIcon = sanitizeIconCandidate(match[1]);
        if (await fileExists(cleanIcon)) {
          return cleanIcon;
        }
      }
    } catch {
      // fall through
    }
    return targetPath;
  }

  return targetPath;
}

export async function getFileIconDataUrl(
  targetPath: string,
  forceRefresh = false
): Promise<string | null> {
  if (!targetPath) return null;
  const normalized = sanitizeIconCandidate(targetPath);
  if (!normalized) return null;
  if (!forceRefresh) {
    const cached = iconCache.get(normalized);
    if (cached) {
      if (cached.dataUrl !== null || Date.now() - cached.cachedAt < NEGATIVE_TTL_MS) {
        return cached.dataUrl;
      }
      iconCache.delete(normalized);
    }
  }

  try {
    await fs.access(normalized);
    const iconSource = await resolveIconSourcePath(normalized);
    const sourceExt = path.extname(iconSource).toLowerCase();

    // Direct .ico / .png files render sharpest via nativeImage.createFromPath
    if (sourceExt === '.ico' || sourceExt === '.png') {
      const direct = nativeImage.createFromPath(iconSource);
      if (!direct.isEmpty()) {
        const resized = direct.getSize().width > 64 ? direct.resize({ width: 48, height: 48 }) : direct;
        const dataUrl = resized.toDataURL();
        setCacheEntry(normalized, dataUrl);
        return dataUrl;
      }
    }

    const nativeImg = await app.getFileIcon(iconSource, { size: 'large' });
    if (!nativeImg.isEmpty()) {
      const dataUrl = nativeImg.toDataURL();
      setCacheEntry(normalized, dataUrl);
      return dataUrl;
    }

    // Fallback to original path / normal size if large or resolved target returned empty
    const fallbackTargets = iconSource !== normalized ? [normalized, iconSource] : [normalized];
    for (const fallbackTarget of fallbackTargets) {
      const fallbackImg = await app.getFileIcon(fallbackTarget, { size: 'normal' });
      if (!fallbackImg.isEmpty()) {
        const dataUrl = fallbackImg.toDataURL();
        setCacheEntry(normalized, dataUrl);
        return dataUrl;
      }
    }

    setCacheEntry(normalized, null);
    return null;
  } catch {
    setCacheEntry(normalized, null);
    return null;
  }
}

export async function getFileIconsBatch(
  items: Array<{ id: string; iconPath?: string }>,
  forceRefresh = false
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const CONCURRENCY = 12;
  let index = 0;

  async function worker(): Promise<void> {
    while (index < items.length) {
      const current = items[index++];
      if (!current?.iconPath) continue;
      const dataUrl = await getFileIconDataUrl(current.iconPath, forceRefresh);
      if (dataUrl) {
        result[current.id] = dataUrl;
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker());
  await Promise.all(workers);
  return result;
}
