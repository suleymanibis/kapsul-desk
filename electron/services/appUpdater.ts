import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type {
  UpdateInstallMode,
  UpdateReleaseInfo,
  UpdateState,
} from '../../shared/types';
import { updateAppSettings } from './storageService';

export const GITHUB_OWNER = 'suleymanibis';
export const GITHUB_REPO = 'kapsul-desk';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
export const MICROSOFT_STORE_PRODUCT_ID = '9NHKP673L85Z';
export const MICROSOFT_STORE_DEEP_LINK = `ms-windows-store://pdp/?productid=${MICROSOFT_STORE_PRODUCT_ID}`;
export const MICROSOFT_STORE_WEB_URL = `https://apps.microsoft.com/detail/${MICROSOFT_STORE_PRODUCT_ID}`;
export const UPDATE_CACHE_DIR = path.join(os.tmpdir(), 'kapsul-updates');

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  content_type?: string;
}

interface GitHubReleaseApiResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw);
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return normalizeVersion(a).localeCompare(normalizeVersion(b));
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  // Release version is newer than prerelease of same core version (1.5.0 > 1.5.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    if (pa.prerelease === pb.prerelease) return 0;
    return pa.prerelease > pb.prerelease ? 1 : -1;
  }
  return 0;
}

export function detectInstallMode(
  env: NodeJS.ProcessEnv = process.env,
  opts?: { isWindowsStore?: boolean; execPath?: string }
): { mode: UpdateInstallMode; portableExePath: string | null } {
  const isStore =
    opts?.isWindowsStore ??
    (Boolean((process as NodeJS.Process & { windowsStore?: boolean }).windowsStore) ||
      /\\WindowsApps\\/i.test(opts?.execPath ?? process.execPath));
  if (isStore) {
    return { mode: 'store', portableExePath: null };
  }
  const portablePath = env.PORTABLE_EXECUTABLE_FILE?.trim();
  if (portablePath && /\.exe$/i.test(portablePath)) {
    return { mode: 'portable', portableExePath: portablePath };
  }
  return { mode: 'installer', portableExePath: null };
}

export function isTrustedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function selectReleaseAsset(
  assets: GitHubReleaseAsset[],
  mode: UpdateInstallMode
): GitHubReleaseAsset | null {
  const exeAssets = assets.filter(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      /\.exe$/i.test(a.name) &&
      !/uninstaller/i.test(a.name) &&
      typeof a.browser_download_url === 'string' &&
      isTrustedDownloadUrl(a.browser_download_url)
  );
  if (exeAssets.length === 0) return null;

  if (mode === 'portable') {
    return (
      exeAssets.find((a) => /portable/i.test(a.name)) ??
      exeAssets.find((a) => !/setup/i.test(a.name)) ??
      exeAssets[0]
    );
  }

  return (
    exeAssets.find((a) => /setup/i.test(a.name)) ??
    exeAssets.find((a) => !/portable/i.test(a.name)) ??
    exeAssets[0]
  );
}

export async function verifyWindowsExecutable(
  filePath: string,
  expectedSize?: number,
  minBytes = 65536
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const st = await fs.stat(filePath);
    if (!st.isFile()) return { ok: false, reason: 'Downloaded target is not a file.' };
    if (st.size < minBytes) {
      return { ok: false, reason: 'Downloaded file is incomplete or too small.' };
    }
    if (expectedSize && expectedSize > 0 && st.size !== expectedSize) {
      return {
        ok: false,
        reason: `File size mismatch (expected ${expectedSize}, got ${st.size}).`,
      };
    }

    const fh = await fs.open(filePath, 'r');
    try {
      const header = Buffer.alloc(2);
      const { bytesRead } = await fh.read(header, 0, 2, 0);
      if (bytesRead < 2 || header[0] !== 0x4d || header[1] !== 0x5a) {
        return { ok: false, reason: 'Invalid Windows executable header (expected MZ).' };
      }
    } finally {
      await fh.close();
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

function escapePsSingle(str: string): string {
  return str.replace(/'/g, "''");
}

export function buildUpdaterPowerShellScript(opts: {
  pid: number;
  mode: UpdateInstallMode;
  downloadedPath: string;
  portableExePath?: string | null;
  scriptPath: string;
}): string {
  const downloaded = escapePsSingle(opts.downloadedPath);
  const scriptSelf = escapePsSingle(opts.scriptPath);

  if (opts.mode === 'portable' && opts.portableExePath) {
    const targetPortable = escapePsSingle(opts.portableExePath);
    return [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$parentPid = ${Math.floor(opts.pid)}`,
      `$downloaded = '${downloaded}'`,
      `$targetPortable = '${targetPortable}'`,
      `$selfScript = '${scriptSelf}'`,
      `Wait-Process -Id $parentPid -Timeout 20 -ErrorAction SilentlyContinue`,
      `Start-Sleep -Milliseconds 700`,
      `$replaced = $false`,
      `for ($i = 0; $i -lt 10; $i++) {`,
      `  try {`,
      `    Copy-Item -LiteralPath $downloaded -Destination $targetPortable -Force -ErrorAction Stop`,
      `    $replaced = $true`,
      `    break`,
      `  } catch {`,
      `    Start-Sleep -Milliseconds 600`,
      `  }`,
      `}`,
      `if ($replaced) {`,
      `  Remove-Item -LiteralPath $downloaded -Force -ErrorAction SilentlyContinue`,
      `  Start-Process -FilePath $targetPortable`,
      `} else {`,
      `  Start-Process -FilePath $downloaded`,
      `}`,
      `Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue`,
      ``,
    ].join('\r\n');
  }

  return [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `$parentPid = ${Math.floor(opts.pid)}`,
    `$downloaded = '${downloaded}'`,
    `$selfScript = '${scriptSelf}'`,
    `Wait-Process -Id $parentPid -Timeout 20 -ErrorAction SilentlyContinue`,
    `Start-Sleep -Milliseconds 600`,
    `Start-Process -FilePath $downloaded`,
    `Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue`,
    ``,
  ].join('\r\n');
}

function sanitizeAssetFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.toLowerCase().endsWith('.exe') ? base : `${base}.exe`;
}

export class AppUpdaterService {
  private state: UpdateState;
  private portableExePath: string | null = null;
  private listeners = new Set<(state: UpdateState) => void>();
  private downloadAbort: AbortController | null = null;
  private onQuitForInstall: (() => void) | null = null;

  constructor() {
    const detected = detectInstallMode();
    this.portableExePath = detected.portableExePath;
    this.state = {
      status: 'idle',
      currentVersion: '1.5.5',
      installMode: detected.mode,
      release: null,
      skippedVersion: null,
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      bytesPerSec: 0,
      downloadedPath: null,
      lastCheckedAt: null,
      errorMessage: null,
    };
  }

  init(opts: {
    currentVersion: string;
    skippedVersion: string | null;
    onQuitForInstall: () => void;
  }): void {
    const detected = detectInstallMode();
    this.portableExePath = detected.portableExePath;
    const simulated = process.env.KAPSUL_SIMULATE_VERSION?.trim();
    this.state = {
      ...this.state,
      currentVersion: normalizeVersion(simulated || opts.currentVersion),
      installMode: detected.mode,
      skippedVersion: opts.skippedVersion ? normalizeVersion(opts.skippedVersion) : null,
    };
    this.onQuitForInstall = opts.onQuitForInstall;
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  onStateChange(cb: (state: UpdateState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    const snapshot = this.getState();
    for (const cb of this.listeners) {
      try {
        cb(snapshot);
      } catch {
        // ignore listener errors
      }
    }
    return snapshot;
  }

  async skipVersion(version: string | null): Promise<UpdateState> {
    const normalized = version ? normalizeVersion(version) : null;
    await updateAppSettings({ skippedUpdateVersion: normalized });
    return this.emit({ skippedVersion: normalized });
  }

  async checkForUpdates(opts?: { silent?: boolean; apiUrl?: string }): Promise<UpdateState> {
    if (
      this.state.status === 'checking' ||
      this.state.status === 'downloading' ||
      this.state.status === 'installing'
    ) {
      return this.getState();
    }

    const silent = Boolean(opts?.silent);
    const prevState = this.getState();

    if (!silent) {
      this.emit({ status: 'checking', errorMessage: null });
    }

    try {
      const url = opts?.apiUrl || LATEST_RELEASE_API;
      const response = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Kapsul-Desktop/${this.state.currentVersion}`,
        },
        signal: AbortSignal.timeout(15000),
      });

      const checkedAt = new Date().toISOString();

      if (response.status === 404) {
        return this.emit({
          status: 'up-to-date',
          release: null,
          lastCheckedAt: checkedAt,
          errorMessage: null,
        });
      }

      if (!response.ok) {
        throw new Error(`GitHub API HTTP ${response.status}`);
      }

      const payload = (await response.json()) as GitHubReleaseApiResponse;
      if (!payload.tag_name) {
        return this.emit({
          status: 'up-to-date',
          release: null,
          lastCheckedAt: checkedAt,
          errorMessage: null,
        });
      }

      const latestVersion = normalizeVersion(payload.tag_name);
      const isNewer = compareSemver(latestVersion, this.state.currentVersion) > 0;
      const isStoreMode = this.state.installMode === 'store';
      // In Microsoft Store (MSIX) builds, never download external .exe binaries (Store policy 10.2.5);
      // still report newer versions accurately and route users to Microsoft Store to update.
      const chosenAsset = isStoreMode
        ? null
        : selectReleaseAsset(payload.assets ?? [], this.state.installMode);

      const releaseInfo: UpdateReleaseInfo = {
        version: latestVersion,
        tagName: payload.tag_name,
        name: payload.name?.trim() || `Kapsül v${latestVersion}`,
        notes: (payload.body ?? '').trim(),
        publishedAt: payload.published_at || checkedAt,
        releaseUrl:
          payload.html_url && isTrustedDownloadUrl(payload.html_url)
            ? payload.html_url
            : RELEASES_PAGE_URL,
        assetName: chosenAsset?.name ?? null,
        downloadUrl: chosenAsset?.browser_download_url ?? null,
        assetSize: chosenAsset?.size ?? 0,
        installMode: this.state.installMode,
      };

      if (!isNewer) {
        return this.emit({
          status: 'up-to-date',
          release: releaseInfo,
          downloadedPath: null,
          percent: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          bytesPerSec: 0,
          lastCheckedAt: checkedAt,
          errorMessage: null,
        });
      }

      // Check if verified installer/portable for this version is already cached
      if (releaseInfo.assetName) {
        const cachedPath = path.join(UPDATE_CACHE_DIR, sanitizeAssetFilename(releaseInfo.assetName));
        const verified = await verifyWindowsExecutable(cachedPath, releaseInfo.assetSize || undefined);
        if (verified.ok) {
          return this.emit({
            status: 'downloaded',
            release: releaseInfo,
            downloadedPath: cachedPath,
            percent: 100,
            downloadedBytes: releaseInfo.assetSize,
            totalBytes: releaseInfo.assetSize,
            bytesPerSec: 0,
            lastCheckedAt: checkedAt,
            errorMessage: null,
          });
        }
      }

      return this.emit({
        status: 'available',
        release: releaseInfo,
        downloadedPath: null,
        percent: 0,
        downloadedBytes: 0,
        totalBytes: releaseInfo.assetSize,
        bytesPerSec: 0,
        lastCheckedAt: checkedAt,
        errorMessage: null,
      });
    } catch (err) {
      if (silent) {
        // Stay completely quiet when background check fails (e.g. offline)
        return this.emit({
          status: prevState.status === 'checking' ? 'idle' : prevState.status,
          errorMessage: null,
        });
      }
      return this.emit({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
        lastCheckedAt: new Date().toISOString(),
      });
    }
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (this.state.installMode === 'store') {
      return this.emit({
        status: this.state.release ? 'available' : 'up-to-date',
        errorMessage: null,
      });
    }
    if (this.state.status === 'downloading') {
      return this.getState();
    }

    const release = this.state.release;
    if (!release || !release.downloadUrl || !release.assetName) {
      return this.emit({
        status: 'error',
        errorMessage: 'No downloadable Windows package found for this release.',
      });
    }

    if (!isTrustedDownloadUrl(release.downloadUrl)) {
      return this.emit({
        status: 'error',
        errorMessage: 'Refused untrusted update download URL.',
      });
    }

    await fs.mkdir(UPDATE_CACHE_DIR, { recursive: true });
    const finalPath = path.join(UPDATE_CACHE_DIR, sanitizeAssetFilename(release.assetName));
    const partPath = `${finalPath}.part`;

    // Reuse cached file if already complete and valid
    const existing = await verifyWindowsExecutable(finalPath, release.assetSize || undefined);
    if (existing.ok) {
      return this.emit({
        status: 'downloaded',
        downloadedPath: finalPath,
        percent: 100,
        downloadedBytes: release.assetSize,
        totalBytes: release.assetSize,
        bytesPerSec: 0,
        errorMessage: null,
      });
    }

    this.downloadAbort = new AbortController();
    const signal = this.downloadAbort.signal;

    this.emit({
      status: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: release.assetSize,
      bytesPerSec: 0,
      downloadedPath: null,
      errorMessage: null,
    });

    try {
      const response = await fetch(release.downloadUrl, {
        headers: {
          'User-Agent': `Kapsul-Desktop/${this.state.currentVersion}`,
          Accept: 'application/octet-stream',
        },
        redirect: 'follow',
        signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`Download failed (HTTP ${response.status})`);
      }

      if (response.url && !isTrustedDownloadUrl(response.url)) {
        throw new Error('Redirected to untrusted download host.');
      }

      const contentLenHeader = Number(response.headers.get('content-length') || 0);
      const totalBytes = contentLenHeader > 0 ? contentLenHeader : release.assetSize;

      const outStream = createWriteStream(partPath);
      const reader = response.body.getReader();

      let downloadedBytes = 0;
      const startedAt = Date.now();
      let lastEmitAt = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;

          downloadedBytes += value.byteLength;
          if (!outStream.write(value)) {
            await new Promise<void>((resolve, reject) => {
              outStream.once('drain', resolve);
              outStream.once('error', reject);
            });
          }

          const now = Date.now();
          if (now - lastEmitAt >= 100) {
            lastEmitAt = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const percent =
              totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            this.emit({
              status: 'downloading',
              downloadedBytes,
              totalBytes,
              percent,
              bytesPerSec: Math.round(downloadedBytes / elapsedSec),
            });
          }
        }

        await new Promise<void>((resolve, reject) => {
          outStream.end(() => resolve());
          outStream.once('error', reject);
        });
      } catch (streamErr) {
        outStream.destroy();
        await fs.rm(partPath, { force: true }).catch(() => {});
        throw streamErr;
      }

      const verification = await verifyWindowsExecutable(
        partPath,
        totalBytes > 0 ? totalBytes : undefined
      );
      if (!verification.ok) {
        await fs.rm(partPath, { force: true }).catch(() => {});
        throw new Error(verification.reason || 'Downloaded package failed integrity check.');
      }

      await fs.rm(finalPath, { force: true }).catch(() => {});
      await fs.rename(partPath, finalPath);

      return this.emit({
        status: 'downloaded',
        downloadedPath: finalPath,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 100,
        bytesPerSec: 0,
        errorMessage: null,
      });
    } catch (err) {
      await fs.rm(partPath, { force: true }).catch(() => {});
      const aborted =
        signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || /aborted/i.test(err.message)));

      if (aborted) {
        return this.emit({
          status: 'available',
          percent: 0,
          downloadedBytes: 0,
          bytesPerSec: 0,
          downloadedPath: null,
          errorMessage: null,
        });
      }

      return this.emit({
        status: 'error',
        bytesPerSec: 0,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this.downloadAbort = null;
    }
  }

  cancelDownload(): UpdateState {
    if (this.downloadAbort) {
      this.downloadAbort.abort();
    }
    return this.getState();
  }

  async installUpdate(): Promise<{ ok: boolean; error?: string }> {
    const filePath = this.state.downloadedPath;
    if (!filePath) {
      return { ok: false, error: 'No downloaded update file found.' };
    }

    // Security check: ensure file lives strictly inside UPDATE_CACHE_DIR
    const resolvedCache = path.resolve(UPDATE_CACHE_DIR);
    const resolvedFile = path.resolve(filePath);
    if (!resolvedFile.toLowerCase().startsWith(resolvedCache.toLowerCase() + path.sep)) {
      return { ok: false, error: 'Update path outside cache directory.' };
    }

    const verified = await verifyWindowsExecutable(
      resolvedFile,
      this.state.release?.assetSize || undefined
    );
    if (!verified.ok) {
      return { ok: false, error: verified.reason || 'Update binary verification failed.' };
    }

    const scriptPath = path.join(UPDATE_CACHE_DIR, 'apply-kapsul-update.ps1');
    const scriptContent = buildUpdaterPowerShellScript({
      pid: process.pid,
      mode: this.state.installMode,
      downloadedPath: resolvedFile,
      portableExePath: this.portableExePath,
      scriptPath,
    });

    // Write UTF-8 with BOM so Windows PowerShell 5.1 handles Turkish/Unicode paths reliably
    await fs.writeFile(scriptPath, `\uFEFF${scriptContent}`, 'utf-8');

    // On Windows, spawning powershell.exe directly with detached:true fails to execute
    // once the parent Electron process exits; launching via `cmd.exe /d /c start "" /min`
    // cleanly detaches PowerShell into its own session and works with spaces/Unicode paths.
    const child = spawn(
      'cmd.exe',
      [
        '/d',
        '/c',
        'start',
        '""',
        '/min',
        'powershell.exe',
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    child.unref();

    this.emit({ status: 'installing', errorMessage: null });

    if (this.onQuitForInstall) {
      setTimeout(() => {
        this.onQuitForInstall?.();
      }, 400);
    }

    return { ok: true };
  }
}

export const appUpdater = new AppUpdaterService();
