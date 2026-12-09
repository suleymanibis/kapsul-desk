import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  WingetBatchUpgradeResult,
  WingetCheckResult,
  WingetUpgradeItem,
  WingetUpgradeProgress,
  WingetUpgradeResult,
} from '../../shared/types';
export { matchWingetUpgradeToApp } from '../../shared/wingetMatch';

const execFileAsync = promisify(execFile);

const SAFE_WINGET_ID_REGEX = /^[A-Za-z0-9._+\-\\]{2,140}$/;

let cachedWingetAvailable: boolean | null = null;
let cachedWingetVersion: string | undefined;
let batchCancelRequested = false;

export function cancelWingetBatchUpgrade(): void {
  batchCancelRequested = true;
}

/**
 * Strips ANSI escape sequences and carriage-return spinner noise from winget CLI output.
 */
function sanitizeWingetOutput(raw: string): string {
  // Remove ANSI CSI / OSC escape sequences
  const noAnsi = raw.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, '');
  // Split lines, keeping only the final segment after \r (winget draws spinners with \r)
  return noAnsi
    .split('\n')
    .map((line) => {
      const parts = line.split('\r');
      return parts[parts.length - 1];
    })
    .join('\n');
}

function isLikelyVersionToken(token: string): boolean {
  if (!token) return false;
  if (/^<\s*\d/.test(token)) return true;
  if (/^unknown$/i.test(token) || /^bilinmiyor$/i.test(token)) return true;
  return /\d/.test(token) && token.length <= 48;
}

/**
 * Parses `winget upgrade --accept-source-agreements` tabular output in both English and Turkish Windows locales.
 * Uses column header offsets derived from the header line directly above the `-----` divider.
 */
export function parseWingetUpgradeOutput(rawStdout: string): WingetUpgradeItem[] {
  const cleaned = sanitizeWingetOutput(rawStdout);
  const lines = cleaned.split('\n');

  // Locate the dashed divider line (e.g., "-------------------------------------------------------")
  const sepIndex = lines.findIndex((line) => /^\s*-{20,}\s*$/.test(line));
  if (sepIndex <= 0) return [];

  const headerLine = lines[sepIndex - 1];
  // Extract column start indices from non-space runs in the header line
  const headerMatches = Array.from(headerLine.matchAll(/\S+/g));
  if (headerMatches.length < 4) return [];

  const colStarts = headerMatches.map((m) => m.index ?? 0);
  // Expect at least 4 columns: Name | Id | Version | Available [| Source]
  const idStart = colStarts[1];
  const verStart = colStarts[2];
  const availStart = colStarts[3];
  const srcStart = colStarts.length >= 5 ? colStarts[4] : -1;

  const items: WingetUpgradeItem[] = [];
  const seenIds = new Set<string>();

  for (let i = sepIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Stop at summary footer lines (e.g. "5 upgrades available." / "5 yükseltme kullanılabilir.")
    if (/^\d+\s+(upgrade|yükseltme|package|paket)/i.test(trimmed)) break;
    if (/^(the following|aşağıdaki|not all|bazı)/i.test(trimmed)) break;

    let name = '';
    let id = '';
    let currentVersion = '';
    let availableVersion = '';
    let source = 'winget';

    if (line.length > availStart) {
      name = line.slice(0, idStart).trim();
      id = line.slice(idStart, verStart).trim();
      currentVersion = line.slice(verStart, availStart).trim();
      if (srcStart > availStart && line.length > srcStart) {
        availableVersion = line.slice(availStart, srcStart).trim();
        source = line.slice(srcStart).trim() || 'winget';
      } else {
        availableVersion = line.slice(availStart).trim();
      }
    }

    // Fallback when truncated unicode ellipsis shifts fixed-width offsets
    if (!id || /\s/.test(id) || !isLikelyVersionToken(availableVersion)) {
      const tokens = trimmed.split(/\s{2,}/).map((t) => t.trim()).filter(Boolean);
      if (tokens.length >= 4) {
        const last = tokens[tokens.length - 1];
        const hasSource = /^(winget|msstore)$/i.test(last);
        if (hasSource && tokens.length >= 5) {
          source = last;
          availableVersion = tokens[tokens.length - 2];
          currentVersion = tokens[tokens.length - 3];
          id = tokens[tokens.length - 4];
          name = tokens.slice(0, tokens.length - 4).join(' ');
        } else {
          availableVersion = tokens[tokens.length - 1];
          currentVersion = tokens[tokens.length - 2];
          id = tokens[tokens.length - 3];
          name = tokens.slice(0, tokens.length - 3).join(' ');
        }
      }
    }

    name = name.replace(/…+$/, '').trim();
    id = id.replace(/…+$/, '').trim();
    currentVersion = currentVersion.replace(/^<\s*/, '').trim();
    availableVersion = availableVersion.trim();

    if (!name || !id || !SAFE_WINGET_ID_REGEX.test(id)) continue;
    if (!availableVersion || !isLikelyVersionToken(availableVersion)) continue;
    if (/^(unknown|bilinmiyor)$/i.test(availableVersion)) continue;
    if (currentVersion && currentVersion.toLowerCase() === availableVersion.toLowerCase()) continue;
    if (seenIds.has(id.toLowerCase())) continue;

    seenIds.add(id.toLowerCase());
    items.push({
      id,
      name,
      currentVersion: currentVersion || '—',
      availableVersion,
      source: source || 'winget',
    });
  }

  return items;
}

export async function checkWingetAvailability(): Promise<{ available: boolean; version?: string }> {
  if (cachedWingetAvailable !== null) {
    return { available: cachedWingetAvailable, version: cachedWingetVersion };
  }
  try {
    const { stdout } = await execFileAsync('winget.exe', ['--version'], {
      timeout: 5000,
      windowsHide: true,
    });
    const ver = stdout.trim();
    if (ver) {
      cachedWingetAvailable = true;
      cachedWingetVersion = ver;
      return { available: true, version: ver };
    }
  } catch {
    // winget not installed on this Windows machine
  }
  cachedWingetAvailable = false;
  return { available: false };
}

export async function checkWingetUpgrades(): Promise<WingetCheckResult> {
  const checkedAt = new Date().toISOString();
  const avail = await checkWingetAvailability();
  if (!avail.available) {
    return {
      available: false,
      upgrades: [],
      checkedAt,
    };
  }

  try {
    const { stdout } = await execFileAsync(
      'winget.exe',
      ['upgrade', '--accept-source-agreements', '--disable-interactivity'],
      {
        timeout: 45000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, WINGET_DISABLE_PROGRESS: '1' },
      }
    );
    const upgrades = parseWingetUpgradeOutput(stdout);
    return {
      available: true,
      wingetVersion: avail.version,
      upgrades,
      checkedAt,
    };
  } catch (err) {
    // Some winget versions return non-zero even with partial stdout; parse stdout if present
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    if (typeof execErr?.stdout === 'string' && execErr.stdout.includes('---')) {
      return {
        available: true,
        wingetVersion: avail.version,
        upgrades: parseWingetUpgradeOutput(execErr.stdout),
        checkedAt,
      };
    }

    // Retry once without --disable-interactivity for older winget builds
    try {
      const { stdout } = await execFileAsync(
        'winget.exe',
        ['upgrade', '--accept-source-agreements'],
        {
          timeout: 45000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        }
      );
      return {
        available: true,
        wingetVersion: avail.version,
        upgrades: parseWingetUpgradeOutput(stdout),
        checkedAt,
      };
    } catch (retryErr) {
      const rErr = retryErr as { stdout?: string; message?: string };
      if (typeof rErr?.stdout === 'string' && rErr.stdout.includes('---')) {
        return {
          available: true,
          wingetVersion: avail.version,
          upgrades: parseWingetUpgradeOutput(rErr.stdout),
          checkedAt,
        };
      }
      return {
        available: true,
        wingetVersion: avail.version,
        upgrades: [],
        checkedAt,
        error: rErr?.message || 'WinGet güncelleme kontrolü başarısız oldu.',
      };
    }
  }
}

export async function upgradeWingetPackage(
  id: string,
  name?: string
): Promise<WingetUpgradeResult> {
  const cleanId = (id || '').trim();
  const displayName = name || cleanId;

  if (!SAFE_WINGET_ID_REGEX.test(cleanId)) {
    return { ok: false, id: cleanId, name: displayName, message: 'Geçersiz WinGet paket kimliği.' };
  }

  const avail = await checkWingetAvailability();
  if (!avail.available) {
    return { ok: false, id: cleanId, name: displayName, message: 'Bu sistemde WinGet bulunamadı.' };
  }

  try {
    await execFileAsync(
      'winget.exe',
      [
        'upgrade',
        '--id',
        cleanId,
        '--exact',
        '--silent',
        '--accept-package-agreements',
        '--accept-source-agreements',
        '--disable-interactivity',
      ],
      {
        timeout: 180000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      }
    );
    return { ok: true, id: cleanId, name: displayName };
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${execErr?.stdout || ''}\n${execErr?.stderr || ''}`;
    if (/successfully installed|başarıyla yüklendi|no available upgrade found/i.test(combined)) {
      return { ok: true, id: cleanId, name: displayName };
    }
    const shortMsg =
      sanitizeWingetOutput(combined)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-2)
        .join(' ') ||
      execErr?.message ||
      'Paket güncellenemedi.';
    return {
      ok: false,
      id: cleanId,
      name: displayName,
      message: shortMsg.slice(0, 220),
    };
  }
}

export async function upgradeWingetPackagesBatch(
  packages: Array<{ id: string; name: string }>,
  onProgress?: (progress: WingetUpgradeProgress) => void
): Promise<WingetBatchUpgradeResult> {
  batchCancelRequested = false;
  const results: WingetUpgradeResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < packages.length; i++) {
    if (batchCancelRequested) {
      return {
        total: packages.length,
        succeeded,
        failed,
        cancelled: true,
        results,
      };
    }
    const pkg = packages[i];
    onProgress?.({
      activeId: pkg.id,
      activeName: pkg.name,
      completed: i,
      total: packages.length,
      status: 'running',
    });

    const res = await upgradeWingetPackage(pkg.id, pkg.name);
    results.push(res);
    if (res.ok) succeeded++;
    else failed++;

    onProgress?.({
      activeId: pkg.id,
      activeName: pkg.name,
      completed: i + 1,
      total: packages.length,
      status: res.ok ? 'success' : 'failed',
      message: res.message,
    });
  }

  return {
    total: packages.length,
    succeeded,
    failed,
    cancelled: false,
    results,
  };
}
