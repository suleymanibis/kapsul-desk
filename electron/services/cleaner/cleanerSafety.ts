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

function normalizeForProtectionCheck(targetPath: string): string {
  let cleaned = targetPath.trim();
  // Strip Windows extended-length and device prefixes (\\?\, \\.\, \\?\UNC\)
  if (/^\\\\\?\\unc\\/i.test(cleaned)) {
    cleaned = '\\\\' + cleaned.slice(8);
  } else if (/^\\\\[?.]\\/.test(cleaned)) {
    cleaned = cleaned.slice(4);
  }
  const resolved = path.resolve(cleaned).toLowerCase();
  // Strip trailing separators, dots, and spaces (Windows path canonicalization quirks)
  return resolved
    .split('\\')
    .map((seg, idx) => (idx === 0 ? seg : seg.replace(/[. ]+$/, '')))
    .join('\\')
    .replace(/[\\/]+$/, '');
}

export function isSafeSteamRedistPath(targetPath: string): boolean {
  if (!targetPath || targetPath.includes('\0')) return false;
  const normalized = normalizeForProtectionCheck(targetPath);
  return /\\steamapps\\common\\[^\\]+\\_commonredist(?:\\|$)/i.test(normalized);
}

const ALLOWED_WINDOWS_SUBDIRS = [
  'temp',
  'logs\\cbs',
  'logs\\dism',
  'softwaredistribution\\download',
  'minidump',
  'prefetch',
];

function isUnderWindowsRoot(normalized: string, winRoot: string): boolean {
  return normalized === winRoot || normalized.startsWith(winRoot + '\\');
}

function isAllowedWindowsTempSubpath(normalized: string, winRoot: string): boolean {
  for (const sub of ALLOWED_WINDOWS_SUBDIRS) {
    // Only paths strictly INSIDE the allowlisted subdir are permitted (never the subdir itself)
    if (normalized.startsWith(`${winRoot}\\${sub}\\`)) {
      return true;
    }
  }
  return false;
}

export function isProtectedPath(targetPath: string): boolean {
  if (!targetPath || typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) {
    return true;
  }
  const normalized = normalizeForProtectionCheck(targetPath);
  const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase().replace(/[\\/]+$/, '');
  const homeDir = os.homedir().toLowerCase().replace(/[\\/]+$/, '');
  const usersDir = path.dirname(homeDir).toLowerCase().replace(/[\\/]+$/, '');
  if (!normalized || /^[a-z]:$/.test(normalized)) return true;
  if (normalized === homeDir || normalized === usersDir) return true;
  // Default-deny everything under SystemRoot / C:\Windows except explicit safe temp/log subdirectories
  for (const winRoot of Array.from(new Set([sysRoot, 'c:\\windows']))) {
    if (isUnderWindowsRoot(normalized, winRoot)) {
      return !isAllowedWindowsTempSubpath(normalized, winRoot);
    }
  }
  if (normalized.includes('\\.git\\') || normalized.endsWith('\\.git')) return true;
  for (const prefix of getProtectedPrefixes()) {
    if (normalized === prefix || normalized.startsWith(prefix + '\\')) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a user-supplied regex body to reject syntax errors and catastrophic
 * backtracking (ReDoS) constructs such as nested quantifiers `(a+)+` or `(.*)*`.
 */
export function isSafeRegexPattern(pattern: string, maxLength = 160): boolean {
  if (typeof pattern !== 'string') return false;
  const trimmed = pattern.trim();
  if (!trimmed || trimmed.length > maxLength || trimmed.includes('\0')) return false;

  // Reject backreferences (\1 .. \9) which can cause exponential backtracking
  if (/\\[1-9]/.test(trimmed)) return false;

  // Reject directly stacked quantifiers (e.g. a++, a*+, a?*) outside char classes
  if (/(?:^|[^\\])(?:[*+?]|\{\d+,\d*\})[*+]/.test(trimmed)) return false;

  // Reject nested quantifiers inside a quantified group: ( ... +/*/{n,} ... )+/*/{n,}
  let groupDepth = 0;
  const groupHasQuantifier: boolean[] = [];
  let inCharClass = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === ']' && inCharClass) {
      inCharClass = false;
      continue;
    }
    if (inCharClass) continue;

    if (ch === '(') {
      groupDepth++;
      if (groupDepth > 6) return false;
      groupHasQuantifier.push(false);
    } else if (ch === ')') {
      if (groupDepth === 0) return false;
      const hadInnerQuantifier = groupHasQuantifier.pop() ?? false;
      groupDepth--;
      const next = trimmed[i + 1];
      const groupIsQuantified = next === '+' || next === '*' || next === '{';
      if (hadInnerQuantifier && groupIsQuantified) {
        return false;
      }
      if (groupDepth > 0 && (hadInnerQuantifier || groupIsQuantified)) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
    } else if ((ch === '+' || ch === '*' || ch === '{') && groupDepth > 0) {
      groupHasQuantifier[groupHasQuantifier.length - 1] = true;
    }
  }

  try {
    new RegExp(trimmed, 'i');
    return true;
  } catch {
    return false;
  }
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
    if (typeof rawPattern !== 'string') continue;
    const trimmed = rawPattern.trim();
    if (!trimmed || trimmed.length > 260 || trimmed.includes('\0')) continue;

    if (trimmed.includes('*') || trimmed.includes('?')) {
      const collapsed = trimmed.replace(/\*+/g, '*');
      const escaped = collapsed
        .toLowerCase()
        .replace(/[\\/]+/g, '\\')
        .replace(/[.+^${}()|[\]\\*?]/g, '\\$&')
        .replace(/\\\*/g, '.*')
        .replace(/\\\?/g, '.');
      try {
        if (new RegExp(`^${escaped}$`, 'i').test(normalized)) {
          return true;
        }
      } catch {
        continue;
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
