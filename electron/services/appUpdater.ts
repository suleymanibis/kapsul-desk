import fs from 'node:fs/promises';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import type {
  StoreUpdateAvailability,
  UpdateInstallMode,
  UpdateReleaseInfo,
  UpdateState,
} from '../../shared/types';
import { updateAppSettings } from './storageService';

export const GITHUB_OWNER = 'suleymanibis';
export const GITHUB_REPO = 'kapsul-desk';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const LATEST_RELEASE_WEB_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
export const MICROSOFT_STORE_PRODUCT_ID = '9NHKP673L85Z';
export const MICROSOFT_STORE_PFN_PREFIX = 'SuleymanIbis.Kapsl';
export const MICROSOFT_STORE_DEEP_LINK = `ms-windows-store://pdp/?productid=${MICROSOFT_STORE_PRODUCT_ID}`;
export const MICROSOFT_STORE_UPDATES_URI = 'ms-windows-store://downloadsandupdates';
export const MICROSOFT_STORE_WEB_URL = `https://apps.microsoft.com/detail/${MICROSOFT_STORE_PRODUCT_ID}`;
export const MICROSOFT_STORE_CATALOG_API = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${MICROSOFT_STORE_PRODUCT_ID}&market=US&languages=en-US&MS-CV=DGU1mcuYo0WMMp+F.1`;
export const UPDATE_CACHE_DIR = path.join(os.tmpdir(), 'kapsul-updates');

const DOWNLOAD_STALL_TIMEOUT_MS = 60_000;
const MAX_CHECKSUM_BYTES = 64 * 1024;
const DEFAULT_DOWNLOAD_RETRY_DELAYS_MS = [1500, 3000, 5000];

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`.toLowerCase();
  return (
    msg.includes('terminated') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('epipe') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('socket') ||
    msg.includes('other side closed') ||
    msg.includes('premature close') ||
    msg.includes('network') ||
    msg.includes('und_err')
  );
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 403 || status === 404 || status === 408 || status === 410 || status === 429 || (status >= 500 && status <= 599);
}

function formatFriendlyDownloadError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/^terminated$/i.test(raw.trim()) || /other side closed|econnreset|premature close/i.test(raw)) {
    return 'Connection was interrupted during download. Please retry.';
  }
  if (/Download failed \(HTTP 404\)/i.test(raw)) {
    return 'Update package is still propagating on GitHub CDN (HTTP 404). Please retry in a few seconds.';
  }
  return raw;
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Download aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Download aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseContentRangeStart(header: string | null): { start: number; total: number } | null {
  if (!header) return null;
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!m) return null;
  const start = Number(m[1]);
  const total = m[3] === '*' ? 0 : Number(m[3]);
  if (!Number.isFinite(start) || start < 0) return null;
  return { start, total: Number.isFinite(total) ? total : 0 };
}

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
  revision: number;
  prerelease: string | null;
}

export interface StoreCatalogResult {
  version: string;
  packageFullName: string;
  lastModifiedDate: string | null;
}

function readBundledPackageVersion(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'package.json'),
    path.resolve(__dirname, '..', '..', '..', 'package.json'),
  ];
  for (const candidate of candidates) {
    try {
      const raw = readFileSync(candidate, 'utf-8');
      const parsed = JSON.parse(raw) as { name?: string; version?: string };
      if (parsed.name === 'kapsul-desk' && typeof parsed.version === 'string' && parsed.version.trim()) {
        return normalizeVersion(parsed.version);
      }
    } catch {
      // try next path
    }
  }
  return '1.0.0';
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw);
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    revision: match[4] !== undefined ? Number(match[4]) : 0,
    prerelease: match[5] ?? null,
  };
}

function comparePrereleaseIdentifiers(a: string, b: string): number {
  const partsA = a.split('.');
  const partsB = b.split('.');
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const ia = partsA[i];
    const ib = partsB[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    if (ia === ib) continue;

    const aNum = /^\d+$/.test(ia);
    const bNum = /^\d+$/.test(ib);
    if (aNum && bNum) {
      const diff = Number(ia) - Number(ib);
      if (diff !== 0) return diff > 0 ? 1 : -1;
      continue;
    }
    // SemVer 2.0.0: numeric identifiers always have lower precedence than non-numeric
    if (aNum && !bNum) return -1;
    if (!aNum && bNum) return 1;
    return ia > ib ? 1 : -1;
  }
  return 0;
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
  if (pa.revision !== pb.revision) return pa.revision > pb.revision ? 1 : -1;

  // Release version is newer than prerelease of same core version (1.5.0 > 1.5.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    return comparePrereleaseIdentifiers(pa.prerelease, pb.prerelease);
  }
  return 0;
}

export function normalizeStoreVersion(raw: string): string {
  const parsed = parseSemver(raw);
  if (!parsed) return normalizeVersion(raw);
  return parsed.revision > 0
    ? `${parsed.major}.${parsed.minor}.${parsed.patch}.${parsed.revision}`
    : `${parsed.major}.${parsed.minor}.${parsed.patch}`;
}

export function parseStoreCatalogVersion(
  payload: unknown,
  expectedPfnPrefix = MICROSOFT_STORE_PFN_PREFIX
): StoreCatalogResult | null {
  if (!payload || typeof payload !== 'object') return null;
  const products = (payload as { Products?: unknown[] }).Products;
  if (!Array.isArray(products) || products.length === 0) return null;

  let best: StoreCatalogResult | null = null;
  const prefixLower = expectedPfnPrefix.toLowerCase();

  for (const product of products) {
    if (!product || typeof product !== 'object') continue;
    const prod = product as {
      LastModifiedDate?: string;
      DisplaySkuAvailabilities?: Array<{
        Sku?: {
          Properties?: {
            Packages?: Array<{
              PackageFullName?: string;
              Architecture?: string;
              Architectures?: string[];
            }>;
          };
        };
      }>;
    };
    const lastModified = typeof prod.LastModifiedDate === 'string' ? prod.LastModifiedDate : null;
    const availabilities = Array.isArray(prod.DisplaySkuAvailabilities)
      ? prod.DisplaySkuAvailabilities
      : [];

    for (const avail of availabilities) {
      const packages = avail?.Sku?.Properties?.Packages;
      if (!Array.isArray(packages)) continue;

      for (const pkg of packages) {
        const fullName = typeof pkg?.PackageFullName === 'string' ? pkg.PackageFullName.trim() : '';
        if (!fullName) continue;
        if (prefixLower && !fullName.toLowerCase().startsWith(`${prefixLower}_`)) continue;

        // PackageFullName format: <IdentityName>_<Major.Minor.Patch.Rev>_<Arch>_<ResourceId>_<PublisherId>
        const match = /^[^_]+_(\d+\.\d+\.\d+(?:\.\d+)?)_([^_]+)_/i.exec(fullName);
        if (!match) continue;
        const arch = match[2].toLowerCase();
        if (arch !== 'x64' && arch !== 'neutral' && arch !== 'arm64') continue;

        const version = normalizeStoreVersion(match[1]);
        if (!best || compareSemver(version, best.version) > 0) {
          best = {
            version,
            packageFullName: fullName,
            lastModifiedDate: lastModified,
          };
        }
      }
    }
  }

  return best;
}

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const fileName = path.basename(match[2].trim()).toLowerCase();
    if (fileName) {
      map.set(fileName, hash);
    }
  }
  return map;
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
  if (mode === 'store') return null;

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

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function verifyWindowsExecutable(
  filePath: string,
  expectedSize?: number,
  minBytes = 65536,
  expectedSha256?: string | null
): Promise<{ ok: boolean; reason?: string; sha256Verified?: boolean }> {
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

    if (expectedSha256 && /^[a-f0-9]{64}$/i.test(expectedSha256)) {
      const actualHash = await computeFileSha256(filePath);
      if (actualHash.toLowerCase() !== expectedSha256.toLowerCase()) {
        return {
          ok: false,
          reason: `SHA-256 checksum mismatch (expected ${expectedSha256.slice(0, 12)}..., got ${actualHash.slice(0, 12)}...).`,
        };
      }
      return { ok: true, sha256Verified: true };
    }

    return { ok: true, sha256Verified: false };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function cleanupUpdateCache(
  currentVersion: string,
  cacheDir = UPDATE_CACHE_DIR,
  keepFileName?: string | null
): Promise<number> {
  let removed = 0;
  let entries;
  try {
    entries = await fs.readdir(cacheDir, { withFileTypes: true });
  } catch {
    return 0;
  }

  const now = Date.now();
  const keepLower = keepFileName ? keepFileName.toLowerCase() : null;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const nameLower = entry.name.toLowerCase();
    if (keepLower && nameLower === keepLower) continue;

    const fullPath = path.join(cacheDir, entry.name);
    if (nameLower.endsWith('.part')) {
      try {
        const st = await fs.stat(fullPath);
        if (now - st.mtimeMs > 10 * 60 * 1000) {
          await fs.rm(fullPath, { force: true });
          removed++;
        }
      } catch {
        // ignore
      }
      continue;
    }

    if (/^apply-kapsul-update.*\.ps1$/i.test(entry.name)) {
      try {
        const st = await fs.stat(fullPath);
        if (now - st.mtimeMs > 60 * 1000) {
          await fs.rm(fullPath, { force: true });
          removed++;
        }
      } catch {
        // ignore
      }
      continue;
    }

    if (nameLower.endsWith('.exe')) {
      const stripped = entry.name.replace(/(?:-portable)?\.exe$/i, '');
      const verMatch = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(stripped);
      if (verMatch && compareSemver(verMatch[1], currentVersion) <= 0) {
        try {
          await fs.rm(fullPath, { force: true });
          removed++;
        } catch {
          // ignore locked files
        }
      }
    }
  }

  return removed;
}

function escapePsSingle(str: string): string {
  return str.replace(/'/g, "''");
}

export function buildUpdaterPowerShellScript(opts: {
  pid: number;
  mode: UpdateInstallMode;
  downloadedPath: string;
  portableExePath?: string | null;
  installDir?: string | null;
  scriptPath: string;
}): string {
  const downloaded = escapePsSingle(opts.downloadedPath);
  const scriptSelf = escapePsSingle(opts.scriptPath);
  const logFile = escapePsSingle(path.join(path.dirname(opts.scriptPath), 'last-update.log'));

  if (opts.mode === 'portable' && opts.portableExePath) {
    const targetPortable = escapePsSingle(opts.portableExePath);
    const stagedPortable = escapePsSingle(`${opts.portableExePath}.kapsul-new`);
    return [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$parentPid = ${Math.floor(opts.pid)}`,
      `$downloaded = '${downloaded}'`,
      `$targetPortable = '${targetPortable}'`,
      `$stagedPortable = '${stagedPortable}'`,
      `$selfScript = '${scriptSelf}'`,
      `$logFile = '${logFile}'`,
      `Wait-Process -Id $parentPid -Timeout 25 -ErrorAction SilentlyContinue`,
      `$deadline = (Get-Date).AddSeconds(15)`,
      `while ((Get-Date) -lt $deadline) {`,
      `  $holders = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {`,
      `    try { $_.MainModule.FileName -ieq $targetPortable } catch { $false }`,
      `  })`,
      `  if ($holders.Count -eq 0) { break }`,
      `  Start-Sleep -Milliseconds 400`,
      `}`,
      `Start-Sleep -Milliseconds 500`,
      `$replaced = $false`,
      `for ($i = 0; $i -lt 20; $i++) {`,
      `  try {`,
      `    Copy-Item -LiteralPath $downloaded -Destination $stagedPortable -Force -ErrorAction Stop`,
      `    Move-Item -LiteralPath $stagedPortable -Destination $targetPortable -Force -ErrorAction Stop`,
      `    $replaced = $true`,
      `    break`,
      `  } catch {`,
      `    Remove-Item -LiteralPath $stagedPortable -Force -ErrorAction SilentlyContinue`,
      `    Start-Sleep -Milliseconds 600`,
      `  }`,
      `}`,
      `if ($replaced) {`,
      `  Remove-Item -LiteralPath $downloaded -Force -ErrorAction SilentlyContinue`,
      `  Start-Process -FilePath $targetPortable`,
      `} else {`,
      `  "$(Get-Date -Format o) Portable in-place swap failed; launching downloaded copy directly." | Out-File -LiteralPath $logFile -Encoding utf8 -Append`,
      `  Start-Process -FilePath $downloaded`,
      `}`,
      `Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue`,
      ``,
    ].join('\r\n');
  }

  const installDirEsc = opts.installDir ? escapePsSingle(opts.installDir) : '';
  const siblingWaitLines = installDirEsc
    ? [
        `$installDir = '${installDirEsc}'`,
        `$deadline = (Get-Date).AddSeconds(15)`,
        `while ((Get-Date) -lt $deadline) {`,
        `  $siblings = @(Get-Process -Name 'Kapsul' -ErrorAction SilentlyContinue | Where-Object {`,
        `    try { $_.MainModule.FileName -and $_.MainModule.FileName.StartsWith($installDir, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }`,
        `  })`,
        `  if ($siblings.Count -eq 0) { break }`,
        `  Start-Sleep -Milliseconds 350`,
        `}`,
      ]
    : [];

  return [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `$parentPid = ${Math.floor(opts.pid)}`,
    `$downloaded = '${downloaded}'`,
    `$selfScript = '${scriptSelf}'`,
    `$logFile = '${logFile}'`,
    `Wait-Process -Id $parentPid -Timeout 25 -ErrorAction SilentlyContinue`,
    ...siblingWaitLines,
    `Start-Sleep -Milliseconds 600`,
    `try {`,
    `  Start-Process -FilePath $downloaded -WorkingDirectory (Split-Path -Parent $downloaded) -ErrorAction Stop`,
    `} catch {`,
    `  "$(Get-Date -Format o) Installer launch failed: $($_.Exception.Message)" | Out-File -LiteralPath $logFile -Encoding utf8 -Append`,
    `}`,
    `Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue`,
    ``,
  ].join('\r\n');
}

function sanitizeAssetFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.toLowerCase().endsWith('.exe') ? base : `${base}.exe`;
}

async function waitForStreamDrain(
  stream: ReturnType<typeof createWriteStream>,
  signal: AbortSignal
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Download aborted', 'AbortError'));
      return;
    }
    if (stream.destroyed || stream.writableEnded) {
      reject(new Error('Write stream closed before draining.'));
      return;
    }

    const cleanup = () => {
      stream.off('drain', onDrain);
      stream.off('error', onError);
      stream.off('close', onClose);
      signal.removeEventListener('abort', onAbort);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Write stream closed before draining.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Download aborted', 'AbortError'));
    };

    stream.once('drain', onDrain);
    stream.once('error', onError);
    stream.once('close', onClose);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function safelyDestroyWriteStream(
  stream: ReturnType<typeof createWriteStream>,
  timeoutMs = 1500
): Promise<void> {
  if (stream.closed) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.off('close', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    stream.once('close', done);
    try {
      if (!stream.destroyed) {
        stream.destroy();
      }
    } catch {
      done();
    }
  });
}

async function fetchSha256ForAsset(
  assets: GitHubReleaseAsset[],
  targetAssetName: string,
  userAgent: string
): Promise<string | null> {
  const sumAsset = assets.find(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      /^sha256sums(\.txt)?$/i.test(a.name) &&
      typeof a.browser_download_url === 'string' &&
      isTrustedDownloadUrl(a.browser_download_url) &&
      (a.size === 0 || a.size <= MAX_CHECKSUM_BYTES)
  );
  if (!sumAsset) return null;

  try {
    const res = await fetch(sumAsset.browser_download_url, {
      headers: { 'User-Agent': userAgent, Accept: 'text/plain' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    if (res.url && !isTrustedDownloadUrl(res.url)) return null;
    const text = await res.text();
    if (text.length > MAX_CHECKSUM_BYTES) return null;
    const map = parseSha256Sums(text);
    return map.get(path.basename(targetAssetName).toLowerCase()) ?? null;
  } catch {
    return null;
  }
}

async function fetchStoreCatalogLive(
  catalogUrl: string,
  userAgent: string
): Promise<StoreCatalogResult | null> {
  try {
    const res = await fetch(catalogUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    return parseStoreCatalogVersion(json);
  } catch {
    return null;
  }
}

async function resolveLatestReleaseViaWebFallback(
  mode: UpdateInstallMode,
  userAgent: string
): Promise<GitHubReleaseApiResponse | null> {
  try {
    const res = await fetch(LATEST_RELEASE_WEB_URL, {
      headers: { 'User-Agent': userAgent },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    });
    const finalUrl = res.url || '';
    const tagMatch = /\/releases\/tag\/(v?[^/?#]+)/i.exec(finalUrl);
    if (!tagMatch) return null;

    const tagName = tagMatch[1];
    const ver = normalizeVersion(tagName);
    const baseDownload = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${encodeURIComponent(tagName)}`;
    const setupName = `Kapsul-Setup-${ver}.exe`;
    const portableName = `Kapsul-${ver}-Portable.exe`;
    const targetName = mode === 'portable' ? portableName : setupName;
    const targetUrl = `${baseDownload}/${targetName}`;
    const sumsUrl = `${baseDownload}/SHA256SUMS.txt`;

    let assetSize = 0;
    let assetExists = false;
    if (mode !== 'store') {
      try {
        const head = await fetch(targetUrl, {
          method: 'HEAD',
          headers: { 'User-Agent': userAgent },
          redirect: 'follow',
          signal: AbortSignal.timeout(8_000),
        });
        if (head.ok) {
          assetExists = true;
          assetSize = Number(head.headers.get('content-length') || 0);
        }
      } catch {
        // leave assetExists = false so UI falls back to GitHub Releases link
      }
    }

    const assets: GitHubReleaseAsset[] = [];
    if (assetExists) {
      assets.push({ name: targetName, browser_download_url: targetUrl, size: assetSize });
      assets.push({ name: 'SHA256SUMS.txt', browser_download_url: sumsUrl, size: 0 });
    }

    return {
      tag_name: tagName,
      name: `Kapsül ${tagName}`,
      body: '',
      draft: false,
      prerelease: false,
      published_at: new Date().toISOString(),
      html_url: finalUrl,
      assets,
    };
  } catch {
    return null;
  }
}

export class AppUpdaterService {
  private state: UpdateState;
  private portableExePath: string | null = null;
  private installDir: string | null = null;
  private listeners = new Set<(state: UpdateState) => void>();
  private downloadAbort: AbortController | null = null;
  private onQuitForInstall: (() => void) | null = null;
  private checkInFlight: Promise<UpdateState> | null = null;
  private checkPromotedToVerbose = false;
  private cachedReleaseEtag: string | null = null;
  private cachedReleasePayload: GitHubReleaseApiResponse | null = null;

  constructor() {
    const detected = detectInstallMode();
    this.portableExePath = detected.portableExePath;
    this.state = {
      status: 'idle',
      currentVersion: readBundledPackageVersion(),
      installMode: detected.mode,
      release: null,
      skippedVersion: null,
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      bytesPerSec: 0,
      downloadedPath: null,
      verifiedSha256: false,
      pendingStoreVersion: null,
      lastCheckedAt: null,
      errorMessage: null,
    };
  }

  init(opts: {
    currentVersion: string;
    skippedVersion: string | null;
    onQuitForInstall: () => void;
    installDir?: string | null;
    installModeOverride?: UpdateInstallMode;
    portableExePathOverride?: string | null;
  }): void {
    const detected = detectInstallMode();
    this.portableExePath =
      opts.portableExePathOverride !== undefined ? opts.portableExePathOverride : detected.portableExePath;
    this.installDir = opts.installDir ?? null;
    const simulated = process.env.KAPSUL_SIMULATE_VERSION?.trim();
    const version = normalizeVersion(simulated || opts.currentVersion);
    this.state = {
      ...this.state,
      currentVersion: version,
      installMode: opts.installModeOverride ?? detected.mode,
      skippedVersion: opts.skippedVersion ? normalizeVersion(opts.skippedVersion) : null,
    };
    this.onQuitForInstall = opts.onQuitForInstall;

    // Quietly prune stale installer/portable caches from previous versions on startup
    if (this.state.installMode !== 'store') {
      void cleanupUpdateCache(version).catch(() => {});
    }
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

  private async fetchLatestGitHubRelease(
    apiUrl: string,
    userAgent: string
  ): Promise<GitHubReleaseApiResponse | null> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': userAgent,
    };
    if (this.cachedReleaseEtag && this.cachedReleasePayload && apiUrl === LATEST_RELEASE_API) {
      headers['If-None-Match'] = this.cachedReleaseEtag;
    }

    let response: Response;
    try {
      response = await fetch(apiUrl, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (firstErr) {
      if (!isTransientNetworkError(firstErr)) throw firstErr;
      await sleepWithAbort(1000);
      response = await fetch(apiUrl, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
    }

    if (response.status === 304 && this.cachedReleasePayload) {
      return this.cachedReleasePayload;
    }

    if (response.status === 404) {
      return null;
    }

    if ((response.status === 403 || response.status === 429) && apiUrl === LATEST_RELEASE_API) {
      if (this.state.installMode === 'store') {
        return null;
      }
      // Rate-limited on shared IP / NAT -> fallback to redirect-based check (0 API quota cost)
      const fallback = await resolveLatestReleaseViaWebFallback(this.state.installMode, userAgent);
      if (fallback) return fallback;
      throw new Error(`GitHub API rate limited (HTTP ${response.status}). Try again later.`);
    }

    if (!response.ok) {
      throw new Error(`GitHub API HTTP ${response.status}`);
    }

    const payload = (await response.json()) as GitHubReleaseApiResponse;
    if (payload.draft || payload.prerelease) {
      return null;
    }

    const etag = response.headers.get('etag');
    const hasExpectedAsset =
      this.state.installMode === 'store' ||
      Boolean(selectReleaseAsset(payload.assets ?? [], this.state.installMode));
    if (etag && apiUrl === LATEST_RELEASE_API && hasExpectedAsset) {
      this.cachedReleaseEtag = etag;
      this.cachedReleasePayload = payload;
    }

    return payload;
  }

  async checkForUpdates(opts?: {
    silent?: boolean;
    apiUrl?: string;
    storeCatalogUrl?: string;
  }): Promise<UpdateState> {
    if (this.state.status === 'downloading' || this.state.status === 'installing') {
      return this.getState();
    }

    const silent = Boolean(opts?.silent);
    if (this.checkInFlight) {
      if (!silent && !this.checkPromotedToVerbose) {
        this.checkPromotedToVerbose = true;
        this.emit({ status: 'checking', errorMessage: null });
      }
      return this.checkInFlight;
    }

    this.checkPromotedToVerbose = !silent;
    const prevState = this.getState();

    if (!silent) {
      this.emit({ status: 'checking', errorMessage: null });
    }

    const task = this.performCheck(prevState, opts);
    this.checkInFlight = task;
    try {
      return await task;
    } finally {
      this.checkInFlight = null;
      this.checkPromotedToVerbose = false;
    }
  }

  private async performCheck(
    prevState: UpdateState,
    opts?: { silent?: boolean; apiUrl?: string; storeCatalogUrl?: string }
  ): Promise<UpdateState> {
    const userAgent = `Kapsul-Desktop/${this.state.currentVersion}`;
    const apiUrl = opts?.apiUrl || LATEST_RELEASE_API;
    const isStoreMode = this.state.installMode === 'store';

    try {
      const [payload, storeCatalog] = await Promise.all([
        this.fetchLatestGitHubRelease(apiUrl, userAgent).catch((err) => {
          if (isStoreMode) return null;
          throw err;
        }),
        isStoreMode
          ? fetchStoreCatalogLive(opts?.storeCatalogUrl || MICROSOFT_STORE_CATALOG_API, userAgent)
          : Promise.resolve(null),
      ]);

      const checkedAt = new Date().toISOString();

      // Microsoft Store Policy 10.2.5 compliance:
      // Store builds MUST update exclusively via Microsoft Store (notify-only, never download/install outside Store,
      // and never direct users to GitHub Releases or advertise versions not yet live in the Microsoft Store catalog).
      if (isStoreMode) {
        const ghVersion = payload?.tag_name ? normalizeVersion(payload.tag_name) : null;
        const storeVersion = storeCatalog?.version ?? null;
        const storeNewer = Boolean(storeVersion && compareSemver(storeVersion, this.state.currentVersion) > 0);
        const ghNewer = Boolean(ghVersion && compareSemver(ghVersion, this.state.currentVersion) > 0);

        if (storeVersion) {
          if (storeNewer) {
            const notesMatch = Boolean(ghVersion && compareSemver(ghVersion, storeVersion) === 0);
            const releaseInfo: UpdateReleaseInfo = {
              version: storeVersion,
              tagName: `v${storeVersion}`,
              name: notesMatch && payload?.name?.trim() ? payload.name.trim() : `Kapsül v${storeVersion}`,
              notes: notesMatch ? (payload?.body ?? '').trim() : '',
              publishedAt: storeCatalog?.lastModifiedDate || payload?.published_at || checkedAt,
              releaseUrl: MICROSOFT_STORE_WEB_URL,
              assetName: null,
              downloadUrl: null,
              assetSize: 0,
              expectedSha256: null,
              installMode: 'store',
              storeAvailability: 'live',
              storeLiveVersion: storeVersion,
            };

            return this.emit({
              status: 'available',
              release: releaseInfo,
              downloadedPath: null,
              verifiedSha256: false,
              pendingStoreVersion: ghVersion && compareSemver(ghVersion, storeVersion) > 0 ? ghVersion : null,
              percent: 0,
              downloadedBytes: 0,
              totalBytes: 0,
              bytesPerSec: 0,
              lastCheckedAt: checkedAt,
              errorMessage: null,
            });
          }

          // Store catalog confirms current version is the latest published in Store
          const pendingVer = ghNewer ? ghVersion : null;
          const releaseInfo: UpdateReleaseInfo | null = payload?.tag_name
            ? {
                version: ghVersion || this.state.currentVersion,
                tagName: payload.tag_name,
                name: payload.name?.trim() || `Kapsül v${ghVersion}`,
                notes: (payload.body ?? '').trim(),
                publishedAt: payload.published_at || checkedAt,
                releaseUrl: MICROSOFT_STORE_WEB_URL,
                assetName: null,
                downloadUrl: null,
                assetSize: 0,
                expectedSha256: null,
                installMode: 'store',
                storeAvailability: pendingVer ? 'pending-certification' : 'live',
                storeLiveVersion: storeVersion,
              }
            : null;

          return this.emit({
            status: 'up-to-date',
            release: releaseInfo,
            downloadedPath: null,
            verifiedSha256: false,
            pendingStoreVersion: pendingVer,
            percent: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            bytesPerSec: 0,
            lastCheckedAt: checkedAt,
            errorMessage: null,
          });
        }

        // DisplayCatalog unreachable in Store mode -> never fall back to advertising GitHub Releases
        if (!this.checkPromotedToVerbose) {
          return this.emit({
            status: prevState.status === 'checking' ? 'idle' : prevState.status,
            errorMessage: null,
          });
        }
        throw new Error('Could not reach Microsoft Store catalog.');
      }

      if (!payload || !payload.tag_name) {
        return this.emit({
          status: 'up-to-date',
          release: null,
          pendingStoreVersion: null,
          lastCheckedAt: checkedAt,
          errorMessage: null,
        });
      }

      const latestVersion = normalizeVersion(payload.tag_name);
      const isNewer = compareSemver(latestVersion, this.state.currentVersion) > 0;
      const chosenAsset = isStoreMode
        ? null
        : selectReleaseAsset(payload.assets ?? [], this.state.installMode);

      const expectedSha256 =
        isNewer && chosenAsset
          ? await fetchSha256ForAsset(payload.assets ?? [], chosenAsset.name, userAgent)
          : null;

      const storeAvailability: StoreUpdateAvailability | undefined = isStoreMode ? 'unknown' : undefined;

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
        expectedSha256,
        installMode: this.state.installMode,
        storeAvailability,
        storeLiveVersion: null,
      };

      if (!isNewer) {
        return this.emit({
          status: 'up-to-date',
          release: releaseInfo,
          downloadedPath: null,
          verifiedSha256: false,
          pendingStoreVersion: null,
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
        const verified = await verifyWindowsExecutable(
          cachedPath,
          releaseInfo.assetSize || undefined,
          65536,
          releaseInfo.expectedSha256
        );
        if (verified.ok) {
          return this.emit({
            status: 'downloaded',
            release: releaseInfo,
            downloadedPath: cachedPath,
            verifiedSha256: Boolean(verified.sha256Verified),
            pendingStoreVersion: null,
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
        verifiedSha256: false,
        pendingStoreVersion: null,
        percent: 0,
        downloadedBytes: 0,
        totalBytes: releaseInfo.assetSize,
        bytesPerSec: 0,
        lastCheckedAt: checkedAt,
        errorMessage: null,
      });
    } catch (err) {
      if (!this.checkPromotedToVerbose) {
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

  async downloadUpdate(opts?: {
    retryDelaysMs?: number[];
    refreshApiUrl?: string;
    allowLocalTestUrl?: boolean;
  }): Promise<UpdateState> {
    if (this.state.installMode === 'store') {
      return this.emit({
        status: this.state.release && this.state.status === 'available' ? 'available' : 'up-to-date',
        errorMessage: null,
      });
    }
    if (this.state.status === 'downloading' || this.state.status === 'installing') {
      return this.getState();
    }

    let release = this.state.release;
    if (!release || !release.downloadUrl || !release.assetName) {
      return this.emit({
        status: 'error',
        errorMessage: 'No downloadable Windows package found for this release.',
      });
    }

    const isLocalTestUrl =
      opts?.allowLocalTestUrl === true && /^http:\/\/127\.0\.0\.1:\d+\//i.test(release.downloadUrl);
    if (!isTrustedDownloadUrl(release.downloadUrl) && !isLocalTestUrl) {
      return this.emit({
        status: 'error',
        errorMessage: 'Refused untrusted update download URL.',
      });
    }

    await fs.mkdir(UPDATE_CACHE_DIR, { recursive: true });
    let sanitizedName = sanitizeAssetFilename(release.assetName);
    let finalPath = path.join(UPDATE_CACHE_DIR, sanitizedName);
    let partPath = `${finalPath}.part`;

    // Reuse cached file if already complete and cryptographically valid
    const existing = await verifyWindowsExecutable(
      finalPath,
      release.assetSize || undefined,
      65536,
      release.expectedSha256
    );
    if (existing.ok) {
      return this.emit({
        status: 'downloaded',
        downloadedPath: finalPath,
        verifiedSha256: Boolean(existing.sha256Verified),
        percent: 100,
        downloadedBytes: release.assetSize,
        totalBytes: release.assetSize,
        bytesPerSec: 0,
        errorMessage: null,
      });
    }

    this.downloadAbort = new AbortController();
    const signal = this.downloadAbort.signal;
    const retryDelays = opts?.retryDelaysMs ?? DEFAULT_DOWNLOAD_RETRY_DELAYS_MS;
    const maxAttempts = retryDelays.length + 1;
    let stallTimer: NodeJS.Timeout | null = null;
    let timedOut = false;

    const clearStallTimer = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const resetStallTimer = () => {
      clearStallTimer();
      stallTimer = setTimeout(() => {
        timedOut = true;
        this.downloadAbort?.abort();
      }, DOWNLOAD_STALL_TIMEOUT_MS);
    };

    this.emit({
      status: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: release.assetSize,
      bytesPerSec: 0,
      downloadedPath: null,
      verifiedSha256: false,
      errorMessage: null,
    });

    try {
      let totalBytes = release.assetSize;
      let downloadedBytes = 0;
      const startedAt = Date.now();
      let lastEmitAt = 0;
      let lastError: unknown = null;
      let completed = false;
      let refreshedMetadata = false;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (signal.aborted) {
          throw new DOMException('Download aborted', 'AbortError');
        }

        if (attempt > 0) {
          clearStallTimer();
          const delayMs = retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? 1500;
          await sleepWithAbort(delayMs, signal);
        }

        // Inspect existing .part file to resume seamlessly via HTTP Range when possible
        let resumeOffset = 0;
        try {
          const st = await fs.stat(partPath);
          if (st.isFile() && st.size > 0 && (totalBytes === 0 || st.size < totalBytes)) {
            resumeOffset = st.size;
          } else if (st.isFile() && totalBytes > 0 && st.size >= totalBytes) {
            await fs.rm(partPath, { force: true }).catch(() => {});
          }
        } catch {
          resumeOffset = 0;
        }

        const reqHeaders: Record<string, string> = {
          'User-Agent': `Kapsul-Desktop/${this.state.currentVersion}`,
          Accept: 'application/octet-stream',
        };
        if (resumeOffset > 0) {
          reqHeaders.Range = `bytes=${resumeOffset}-`;
        }

        try {
          resetStallTimer();
          const response = await fetch(release.downloadUrl!, {
            headers: reqHeaders,
            redirect: 'follow',
            signal,
          });

          // Handle 416 Range Not Satisfiable by discarding partial file and retrying from byte 0
          if (response.status === 416 && resumeOffset > 0) {
            await fs.rm(partPath, { force: true }).catch(() => {});
            lastError = new Error('Download range mismatch (HTTP 416)');
            continue;
          }

          if (!response.ok || !response.body) {
            const httpErr = new Error(`Download failed (HTTP ${response.status})`);
            lastError = httpErr;

            // On 404/403/410 (CDN propagation lag or expired signed redirect URL), refresh release metadata once
            if (
              (response.status === 404 || response.status === 403 || response.status === 410) &&
              !refreshedMetadata &&
              attempt < maxAttempts - 1
            ) {
              refreshedMetadata = true;
              this.cachedReleaseEtag = null;
              try {
                const freshApiUrl = opts?.refreshApiUrl || LATEST_RELEASE_API;
                const freshPayload = await this.fetchLatestGitHubRelease(
                  freshApiUrl,
                  `Kapsul-Desktop/${this.state.currentVersion}`
                );
                if (freshPayload?.tag_name) {
                  const freshAsset = selectReleaseAsset(freshPayload.assets ?? [], this.state.installMode);
                  const fallbackAsset =
                    !freshAsset && isLocalTestUrl
                      ? (freshPayload.assets ?? []).find((a) => /\.exe$/i.test(a.name)) ?? null
                      : null;
                  const chosen = freshAsset ?? fallbackAsset;
                  if (chosen) {
                    const freshSha = await fetchSha256ForAsset(
                      freshPayload.assets ?? [],
                      chosen.name,
                      `Kapsul-Desktop/${this.state.currentVersion}`
                    );
                    release = {
                      ...release,
                      assetName: chosen.name,
                      downloadUrl: chosen.browser_download_url,
                      assetSize: chosen.size || release.assetSize,
                      expectedSha256: freshSha ?? release.expectedSha256,
                    };
                    sanitizedName = sanitizeAssetFilename(chosen.name);
                    finalPath = path.join(UPDATE_CACHE_DIR, sanitizedName);
                    partPath = `${finalPath}.part`;
                    totalBytes = release.assetSize;
                    this.emit({ release });
                  }
                }
              } catch {
                // keep existing release URL and retry
              }
            }

            if (isRetryableHttpStatus(response.status) && attempt < maxAttempts - 1) {
              continue;
            }
            throw httpErr;
          }

          if (response.url && !isTrustedDownloadUrl(response.url) && !isLocalTestUrl) {
            throw new Error('Redirected to untrusted download host.');
          }

          let appendMode = false;
          if (response.status === 206 && resumeOffset > 0) {
            const parsedRange = parseContentRangeStart(response.headers.get('content-range'));
            if (parsedRange && parsedRange.start === resumeOffset) {
              appendMode = true;
              downloadedBytes = resumeOffset;
              if (parsedRange.total > 0) {
                totalBytes = parsedRange.total;
              }
            } else {
              // Unexpected Content-Range -> restart cleanly from byte 0
              await response.body.cancel().catch(() => {});
              await fs.rm(partPath, { force: true }).catch(() => {});
              lastError = new Error('Unexpected Content-Range header.');
              continue;
            }
          } else {
            appendMode = false;
            downloadedBytes = 0;
            const contentLenHeader = Number(response.headers.get('content-length') || 0);
            if (contentLenHeader > 0) {
              totalBytes = contentLenHeader;
            }
          }

          const outStream = createWriteStream(partPath, { flags: appendMode ? 'a' : 'w' });
          let streamError: Error | null = null;
          // Always attach a persistent error listener so in-flight fs.write callbacks
          // racing with destroy()/abort() never surface as an uncaught main-process exception.
          outStream.on('error', (err) => {
            if (!streamError) streamError = err;
          });
          const reader = response.body.getReader();

          try {
            while (true) {
              resetStallTimer();
              const { done, value } = await reader.read();
              if (done) break;
              if (!value) continue;

              if (signal.aborted) {
                throw new DOMException('Download aborted', 'AbortError');
              }
              if (streamError) {
                throw streamError;
              }
              if (outStream.destroyed || outStream.writableEnded) {
                throw new Error('Download write stream closed unexpectedly.');
              }

              downloadedBytes += value.byteLength;

              if (!outStream.write(value)) {
                await waitForStreamDrain(outStream, signal);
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

            clearStallTimer();

            if (streamError) {
              throw streamError;
            }

            await new Promise<void>((resolve, reject) => {
              if (outStream.destroyed) {
                reject(streamError || new Error('Download write stream closed unexpectedly.'));
                return;
              }
              const onFinish = () => {
                outStream.off('error', onError);
                outStream.off('close', onClose);
                resolve();
              };
              const onError = (err: Error) => {
                outStream.off('finish', onFinish);
                outStream.off('close', onClose);
                reject(err);
              };
              const onClose = () => {
                outStream.off('finish', onFinish);
                outStream.off('error', onError);
                if (outStream.writableFinished) resolve();
                else reject(streamError || new Error('Download write stream closed unexpectedly.'));
              };
              outStream.once('finish', onFinish);
              outStream.once('error', onError);
              outStream.once('close', onClose);
              outStream.end();
            });
          } catch (streamErr) {
            await reader.cancel().catch(() => {});
            await safelyDestroyWriteStream(outStream);
            throw streamErr;
          }

          // Guard against silent truncated stream (server closed early without throwing)
          if (totalBytes > 0 && downloadedBytes < totalBytes) {
            lastError = new Error('terminated');
            if (attempt < maxAttempts - 1) {
              continue;
            }
            throw lastError;
          }

          // Full-file integrity + MZ header + SHA-256 verification (works across resumed chunks too)
          const verification = await verifyWindowsExecutable(
            partPath,
            totalBytes > 0 ? totalBytes : undefined,
            isLocalTestUrl ? 16 : 65536,
            release.expectedSha256
          );
          if (!verification.ok) {
            await fs.rm(partPath, { force: true }).catch(() => {});
            lastError = new Error(verification.reason || 'Downloaded package failed integrity check.');
            if (attempt < maxAttempts - 1) {
              continue;
            }
            throw lastError;
          }

          await fs.rm(finalPath, { force: true }).catch(() => {});
          await fs.rename(partPath, finalPath);
          void cleanupUpdateCache(this.state.currentVersion, UPDATE_CACHE_DIR, sanitizedName).catch(() => {});

          completed = true;
          return this.emit({
            status: 'downloaded',
            downloadedPath: finalPath,
            verifiedSha256: Boolean(verification.sha256Verified),
            downloadedBytes,
            totalBytes: totalBytes || downloadedBytes,
            percent: 100,
            bytesPerSec: 0,
            errorMessage: null,
          });
        } catch (attemptErr) {
          clearStallTimer();
          lastError = attemptErr;
          if (signal.aborted || timedOut) {
            throw attemptErr;
          }
          if (isTransientNetworkError(attemptErr) && attempt < maxAttempts - 1) {
            continue;
          }
          throw attemptErr;
        }
      }

      if (!completed) {
        throw lastError || new Error('Download failed after retries.');
      }
      return this.getState();
    } catch (err) {
      clearStallTimer();
      await fs.rm(partPath, { force: true }).catch(() => {});

      if (timedOut) {
        return this.emit({
          status: 'error',
          bytesPerSec: 0,
          errorMessage: 'Download timed out after 60 seconds of inactivity. Please retry.',
        });
      }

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
          verifiedSha256: false,
          errorMessage: null,
        });
      }

      return this.emit({
        status: 'error',
        bytesPerSec: 0,
        errorMessage: formatFriendlyDownloadError(err),
      });
    } finally {
      clearStallTimer();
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
    if (this.state.installMode === 'store') {
      return { ok: false, error: 'Microsoft Store builds must be updated through Microsoft Store.' };
    }
    if (this.state.status === 'installing') {
      return { ok: true };
    }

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
      this.state.release?.assetSize || undefined,
      65536,
      this.state.release?.expectedSha256
    );
    if (!verified.ok) {
      // Recover cleanly so user can immediately re-download if cache file was removed or corrupted
      this.emit({
        status: this.state.release ? 'available' : 'idle',
        downloadedPath: null,
        verifiedSha256: false,
        percent: 0,
        downloadedBytes: 0,
        errorMessage: verified.reason || 'Update binary verification failed.',
      });
      return { ok: false, error: verified.reason || 'Update binary verification failed.' };
    }

    const scriptPath = path.join(UPDATE_CACHE_DIR, 'apply-kapsul-update.ps1');
    const scriptContent = buildUpdaterPowerShellScript({
      pid: process.pid,
      mode: this.state.installMode,
      downloadedPath: resolvedFile,
      portableExePath: this.portableExePath,
      installDir: this.installDir,
      scriptPath,
    });

    // Write UTF-8 with BOM so Windows PowerShell 5.1 handles Turkish/Unicode paths reliably
    await fs.writeFile(scriptPath, `\uFEFF${scriptContent}`, 'utf-8');

    // Pass scriptPath through KAPSUL_UPDATER_SCRIPT env var so cmd.exe never parses
    // spaces, quotes, &, (), or Unicode characters in %TEMP% paths.
    const child = spawn(
      'cmd.exe',
      [
        '/d',
        '/c',
        'start',
        '"KapsulUpdater"',
        '/min',
        'powershell.exe',
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        '"& ([string]$env:KAPSUL_UPDATER_SCRIPT)"',
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: true,
        env: {
          ...process.env,
          KAPSUL_UPDATER_SCRIPT: scriptPath,
        },
      }
    );
    child.on('error', () => {
      // Prevent uncaught error crash if cmd.exe spawn fails
    });
    child.unref();

    this.emit({ status: 'installing', errorMessage: null });

    if (this.onQuitForInstall) {
      setTimeout(() => {
        this.onQuitForInstall?.();
      }, 450);
    }

    return { ok: true };
  }
}

export const appUpdater = new AppUpdaterService();
