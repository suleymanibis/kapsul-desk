import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Explicit allowlist of safe HKCU Windows Explorer MRU/history registry keys.
 * Default-deny: any registry key outside this allowlist is strictly blocked.
 */
const ALLOWED_HKCU_REGISTRY_PREFIXES = [
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\runmru',
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\typedpaths',
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\wordwheelquery',
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\recentdocs',
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\comdlg32\\opensavepidlmru',
  'hkcu\\software\\microsoft\\windows\\currentversion\\explorer\\comdlg32\\lastvisitedpidlmru',
  'hkcu\\software\\microsoft\\windows\\currentversion\\search\\recentapps',
];

function getProtectedPrefixes(): string[] {
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/[\\/]+$/, '');
  const sysDrive = (process.env.SystemDrive || 'C:').toLowerCase().replace(/[\\/]+$/, '');
  return Array.from(
    new Set([
      `${sysRoot}\\system32`,
      `${sysRoot}\\syswow64`,
      `${sysRoot}\\winsxs`,
      `${sysDrive}\\program files`,
      `${sysDrive}\\program files (x86)`,
      `${sysDrive}\\boot`,
      `${sysDrive}\\recovery`,
      'c:\\windows\\system32',
      'c:\\windows\\syswow64',
      'c:\\windows\\winsxs',
      'c:\\program files',
      'c:\\program files (x86)',
      'c:\\boot',
      'c:\\recovery',
    ])
  );
}

export function isSafeSteamRedistPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).toLowerCase();
  return /\\steamapps\\common\\[^\\]+\\_commonredist(?:\\|$)/i.test(normalized);
}

export function isProtectedPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).toLowerCase().replace(/[\\/]+$/, '');
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/[\\/]+$/, '');
  if (/^[a-z]:$/.test(normalized)) return true;
  if (normalized === os.homedir().toLowerCase().replace(/[\\/]+$/, '')) return true;
  if (normalized === sysRoot || normalized === 'c:\\windows') return true;
  if (normalized === `${sysRoot}\\explorer.exe` || normalized === 'c:\\windows\\explorer.exe') return true;
  if (normalized.includes('\\.git\\') || normalized.endsWith('\\.git')) return true;
  for (const prefix of getProtectedPrefixes()) {
    if (normalized === prefix || normalized.startsWith(prefix + '\\')) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if the registry path is NOT in the explicit safe HKCU MRU allowlist.
 */
export function isProtectedRegistryPath(regPath: string): boolean {
  const normalized = regPath
    .trim()
    .replace(/^HKEY_CURRENT_USER\\/i, 'HKCU\\')
    .replace(/[\\/]+/g, '\\')
    .replace(/\\+$/, '')
    .toLowerCase();

  if (!normalized.startsWith('hkcu\\')) return true;
  if (normalized.includes('..')) return true;

  for (const allowed of ALLOWED_HKCU_REGISTRY_PREFIXES) {
    if (normalized === allowed || normalized.startsWith(allowed + '\\')) {
      return false;
    }
  }
  return true;
}

/**
 * Whitelist matcher: supports exact paths, directory prefixes, and * / ? wildcards.
 */
export function matchesWhitelist(targetPath: string, whitelistPatterns: string[] | undefined): boolean {
  if (!whitelistPatterns || whitelistPatterns.length === 0) return false;
  const normalized = path.resolve(targetPath).toLowerCase().replace(/[\\/]+$/, '');

  for (const rawPattern of whitelistPatterns) {
    const trimmed = rawPattern.trim();
    if (!trimmed) continue;

    if (trimmed.includes('*') || trimmed.includes('?')) {
      const escaped = trimmed
        .toLowerCase()
        .replace(/[\\/]+/g, '\\')
        .replace(/[.+^${}()|[\]\\*?]/g, '\\$&')
        .replace(/\\\*/g, '.*')
        .replace(/\\\?/g, '.');
      if (new RegExp(`^${escaped}$`, 'i').test(normalized)) {
        return true;
      }
      continue;
    }

    const normPattern = path.resolve(trimmed).toLowerCase().replace(/[\\/]+$/, '');
    if (normalized === normPattern || normalized.startsWith(normPattern + '\\')) {
      return true;
    }
  }

  return false;
}

/**
 * Active process detector for pre-clean running application warnings.
 * Single fast tasklist call returning lowercase executable names.
 */
export async function detectRunningProcesses(): Promise<Set<string>> {
  const running = new Set<string>();
  if (process.platform !== 'win32') return running;
  try {
    const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('"')) continue;
      const endQuote = trimmed.indexOf('"', 1);
      if (endQuote > 1) {
        running.add(trimmed.slice(1, endQuote).toLowerCase());
      }
    }
  } catch {
    // Non-fatal: process detection is advisory
  }
  return running;
}
