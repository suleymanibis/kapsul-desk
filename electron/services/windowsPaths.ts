import os from 'node:os';
import path from 'node:path';

export interface KnownWindowsPaths {
  desktop: string;
  downloads: string;
  documents: string;
  pictures: string;
}

type ElectronAppLike = {
  getPath?: (name: 'desktop' | 'downloads' | 'documents' | 'pictures') => string;
};

let cachedElectronApp: ElectronAppLike | null | undefined;

function getElectronApp(): ElectronAppLike | null {
  if (cachedElectronApp !== undefined) return cachedElectronApp;
  try {
    // Only resolves when running inside Electron main process (never crashes Vitest/Node)
    if (process.versions?.electron) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('electron') as { app?: ElectronAppLike };
      cachedElectronApp = mod?.app ?? null;
      return cachedElectronApp;
    }
  } catch {
    // ignore outside Electron
  }
  cachedElectronApp = null;
  return null;
}

function resolveKnown(
  name: 'desktop' | 'downloads' | 'documents' | 'pictures',
  fallbackFolder: string
): string {
  const electronApp = getElectronApp();
  if (electronApp?.getPath) {
    try {
      const p = electronApp.getPath(name);
      if (p && p.trim()) return p;
    } catch {
      // fallback below
    }
  }
  return path.join(os.homedir(), fallbackFolder);
}

/**
 * Resolves real Windows Known Folder paths (correctly supports OneDrive Known Folder Move
 * and custom user folder locations when running inside Electron, with Node fallback for tests).
 */
export function getKnownWindowsPaths(): KnownWindowsPaths {
  return {
    desktop: resolveKnown('desktop', 'Desktop'),
    downloads: resolveKnown('downloads', 'Downloads'),
    documents: resolveKnown('documents', 'Documents'),
    pictures: resolveKnown('pictures', 'Pictures'),
  };
}
