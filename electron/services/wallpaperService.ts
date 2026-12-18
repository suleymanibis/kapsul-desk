import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { nativeImage } from 'electron';
import type { ActiveWallpaperInfo } from '../../shared/types';

const execFileAsync = promisify(execFile);

interface WallpaperCacheEntry {
  key: string;
  info: ActiveWallpaperInfo;
}

let cachedWallpaper: WallpaperCacheEntry | null = null;
let themesWatcher: fsSync.FSWatcher | null = null;
let watcherDebounce: NodeJS.Timeout | null = null;
let regPollTimer: NodeJS.Timeout | null = null;
let lastRegSignature: string | null = null;
let pollInFlight = false;

async function queryRegKeyValues(
  keyPath: string,
  valueNames: string[]
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const name of valueNames) result[name] = '';
  try {
    const { stdout } = await execFileAsync('reg.exe', ['query', keyPath], {
      timeout: 3000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    for (const name of valueNames) {
      const re = new RegExp(`^\\s*${name}\\s+REG_(?:SZ|EXPAND_SZ|DWORD|BINARY)\\s*(.*)$`, 'im');
      const m = re.exec(stdout);
      if (m) result[name] = m[1].trim();
    }
  } catch {
    // key unreadable
  }
  return result;
}

export function parseWindowsRgbToHex(rgbString: string): string | null {
  const parts = (rgbString || '').trim().split(/\s+/).map((n) => Number.parseInt(n, 10));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return null;
  }
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(parts[0])}${toHex(parts[1])}${toHex(parts[2])}`;
}

export function decodeTranscodedImageCacheHex(hexStr: string): string | null {
  const clean = (hexStr || '').replace(/[^0-9a-f]/gi, '');
  if (clean.length < 56) return null; // 24-byte header + at least 4 bytes UTF-16LE
  try {
    const buf = Buffer.from(clean, 'hex');
    if (buf.length <= 24) return null;
    const raw = buf.subarray(24).toString('utf16le');
    const nul = raw.indexOf('\0');
    const decoded = (nul >= 0 ? raw.slice(0, nul) : raw).trim();
    if (/^[a-z]:\\/i.test(decoded) || decoded.startsWith('\\\\')) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export function mapWallpaperStyleToObjectFit(
  wallpaperStyle: string,
  tileWallpaper: string
): 'cover' | 'contain' | 'fill' | 'none' {
  if (tileWallpaper === '1') return 'none';
  switch ((wallpaperStyle || '10').trim()) {
    case '6': // Fit
      return 'contain';
    case '2': // Stretch
      return 'fill';
    case '0': // Center
      return 'none';
    case '10': // Fill
    case '22': // Span
    default:
      return 'cover';
  }
}

export function makeSolidColorSvgDataUrl(hex: string): string {
  const safe = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#0b0c10';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${safe}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

async function findNewestCachedWallpaperFile(themesDir: string): Promise<string | null> {
  const dirs = [
    path.join(themesDir, 'CachedFiles'),
    path.join(themesDir, 'TranscodedWallpaperCache'),
  ];
  let bestPath: string | null = null;
  let bestMtime = 0;

  for (const dir of dirs) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isFile()) continue;
        const full = path.join(dir, ent.name);
        try {
          const st = await fs.stat(full);
          if (st.size > 4096 && st.mtimeMs > bestMtime) {
            bestMtime = st.mtimeMs;
            bestPath = full;
          }
        } catch {
          // ignore unreadable entry
        }
      }
    } catch {
      // dir doesn't exist
    }
  }
  return bestPath;
}

async function decodeImageFileToJpegDataUrl(filePath: string, maxWidth = 1440): Promise<string | null> {
  try {
    const buf = await fs.readFile(filePath);
    if (!buf || buf.length < 16) return null;
    // createFromBuffer decodes by magic bytes so extensionless TranscodedWallpaper works reliably
    let img = nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) {
      img = nativeImage.createFromPath(filePath);
    }
    if (img.isEmpty()) return null;
    const sz = img.getSize();
    if (sz.width <= 0 || sz.height <= 0) return null;
    const resized = sz.width > maxWidth ? img.resize({ width: maxWidth, quality: 'good' }) : img;
    return `data:image/jpeg;base64,${resized.toJPEG(82).toString('base64')}`;
  } catch {
    return null;
  }
}

async function readQuickRegistrySignature(): Promise<string> {
  const [wpKey, deskKey, colorKey] = await Promise.all([
    queryRegKeyValues('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Wallpapers', [
      'BackgroundType',
    ]),
    queryRegKeyValues('HKCU\\Control Panel\\Desktop', [
      'WallPaper',
      'WallpaperStyle',
      'TileWallpaper',
    ]),
    queryRegKeyValues('HKCU\\Control Panel\\Colors', ['Background']),
  ]);
  return `${wpKey.BackgroundType}|${deskKey.WallPaper}|${colorKey.Background}|${deskKey.WallpaperStyle}|${deskKey.TileWallpaper}`;
}

export function invalidateWallpaperCache(): void {
  cachedWallpaper = null;
}

export async function getActiveWallpaperInfo(force = false, maxWidth = 1440): Promise<ActiveWallpaperInfo> {
  const [wpKey, deskKey, colorKey] = await Promise.all([
    queryRegKeyValues('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Wallpapers', [
      'BackgroundType',
    ]),
    queryRegKeyValues('HKCU\\Control Panel\\Desktop', [
      'WallPaper',
      'WallpaperStyle',
      'TileWallpaper',
      'TranscodedImageCache',
    ]),
    queryRegKeyValues('HKCU\\Control Panel\\Colors', ['Background']),
  ]);
  const bgTypeRaw = wpKey.BackgroundType;
  const regWallpaper = deskKey.WallPaper;
  const regStyle = deskKey.WallpaperStyle;
  const regTile = deskKey.TileWallpaper;
  const regColor = colorKey.Background;
  const regTic = deskKey.TranscodedImageCache;

  lastRegSignature = `${bgTypeRaw}|${regWallpaper}|${regColor}|${regStyle}|${regTile}`;

  const bgType = bgTypeRaw ? Number.parseInt(bgTypeRaw, 16) : 0; // reg.exe outputs 0x0 / 0x1 / 0x2 / 0x3
  const objectFit = mapWallpaperStyleToObjectFit(regStyle, regTile);
  const solidHex = parseWindowsRgbToHex(regColor) || '#0b0c10';

  // Windows BackgroundType === 1 is Solid Color, or empty WallPaper when not Slideshow/Spotlight
  if (bgType === 1 || (!regWallpaper && bgType !== 2 && bgType !== 3)) {
    const cacheKey = `solid:${solidHex}`;
    if (!force && cachedWallpaper && cachedWallpaper.key === cacheKey) {
      return cachedWallpaper.info;
    }
    const info: ActiveWallpaperInfo = {
      dataUrl: makeSolidColorSvgDataUrl(solidHex),
      sourcePath: null,
      isSolidColor: true,
      solidColorHex: solidHex,
      objectFit: 'fill',
    };
    cachedWallpaper = { key: cacheKey, info };
    return info;
  }

  const appData = process.env.APPDATA || '';
  const themesDir = appData ? path.join(appData, 'Microsoft', 'Windows', 'Themes') : '';
  const transcodedPath = themesDir ? path.join(themesDir, 'TranscodedWallpaper') : '';
  const ticPath = decodeTranscodedImageCacheHex(regTic);
  const newestCached = themesDir ? await findNewestCachedWallpaperFile(themesDir) : null;

  const orderedCandidates: string[] = [];
  const pushUnique = (p?: string | null) => {
    if (!p) return;
    const norm = p.trim();
    if (!norm) return;
    if (!orderedCandidates.some((c) => c.toLowerCase() === norm.toLowerCase())) {
      orderedCandidates.push(norm);
    }
  };

  if (bgType === 2 || bgType === 3) {
    pushUnique(transcodedPath);
    pushUnique(newestCached);
    pushUnique(regWallpaper);
    pushUnique(ticPath);
  } else {
    pushUnique(transcodedPath);
    pushUnique(regWallpaper);
    pushUnique(ticPath);
    pushUnique(newestCached);
  }

  for (const filePath of orderedCandidates) {
    try {
      const st = await fs.stat(filePath);
      if (!st.isFile() || st.size <= 0) continue;
      const cacheKey = `img:${filePath.toLowerCase()}:${st.mtimeMs}:${st.size}:${objectFit}:${maxWidth}`;
      if (!force && cachedWallpaper && cachedWallpaper.key === cacheKey) {
        return cachedWallpaper.info;
      }
      const dataUrl = await decodeImageFileToJpegDataUrl(filePath, maxWidth);
      if (!dataUrl) continue;
      const info: ActiveWallpaperInfo = {
        dataUrl,
        sourcePath: regWallpaper || filePath,
        isSolidColor: false,
        solidColorHex: solidHex,
        objectFit,
      };
      cachedWallpaper = { key: cacheKey, info };
      return info;
    } catch {
      // try next candidate
    }
  }

  return {
    dataUrl: makeSolidColorSvgDataUrl(solidHex),
    sourcePath: null,
    isSolidColor: true,
    solidColorHex: solidHex,
    objectFit: 'fill',
  };
}

export async function getActiveWallpaperDataUrl(force = false, maxWidth = 1440): Promise<string | null> {
  const info = await getActiveWallpaperInfo(force, maxWidth);
  return info.dataUrl;
}

export function startWallpaperWatcher(onChanged: (info: ActiveWallpaperInfo) => void): void {
  stopWallpaperWatcher();

  const triggerReload = () => {
    if (watcherDebounce) clearTimeout(watcherDebounce);
    watcherDebounce = setTimeout(() => {
      invalidateWallpaperCache();
      void getActiveWallpaperInfo(true)
        .then((info) => onChanged(info))
        .catch(() => {});
    }, 350);
  };

  // 1. Watch Themes directory for picture / slideshow / spotlight updates
  const appData = process.env.APPDATA || '';
  if (appData) {
    const themesDir = path.join(appData, 'Microsoft', 'Windows', 'Themes');
    if (fsSync.existsSync(themesDir)) {
      try {
        themesWatcher = fsSync.watch(themesDir, { persistent: false }, (_eventType, filename) => {
          if (filename && !/TranscodedWallpaper|Cached/i.test(String(filename))) return;
          triggerReload();
        });
        themesWatcher.on('error', () => {});
      } catch {
        // ignore
      }
    }
  }

  // 2. Poll registry signature every 15s (only while watcher is active) to detect Solid Color switches
  //    (Windows does not touch TranscodedWallpaper when changing Solid Color backgrounds;
  //     picture/slideshow/spotlight updates are already caught immediately by themesWatcher above.)
  regPollTimer = setInterval(() => {
    if (pollInFlight) return;
    pollInFlight = true;
    void readQuickRegistrySignature()
      .then((sig) => {
        if (lastRegSignature !== null && sig !== lastRegSignature) {
          lastRegSignature = sig;
          triggerReload();
        } else if (lastRegSignature === null) {
          lastRegSignature = sig;
        }
      })
      .catch(() => {})
      .finally(() => {
        pollInFlight = false;
      });
  }, 15_000);
}

export function isWallpaperWatcherRunning(): boolean {
  return themesWatcher !== null || regPollTimer !== null;
}

export function stopWallpaperWatcher(): void {
  if (watcherDebounce) {
    clearTimeout(watcherDebounce);
    watcherDebounce = null;
  }
  if (regPollTimer) {
    clearInterval(regPollTimer);
    regPollTimer = null;
  }
  if (themesWatcher) {
    try {
      themesWatcher.close();
    } catch {
      // ignore
    }
    themesWatcher = null;
  }
}
