import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const BATCH_SIZE = 40;

/**
 * Resolves Windows `.lnk` shortcut TargetPath values in batches via WScript.Shell COM.
 * Failed batches are skipped without throwing so partial results are always preserved.
 */
export async function resolveShortcutTargetsBatch(lnkPaths: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (lnkPaths.length === 0) return result;

  const uniquePaths = Array.from(new Set(lnkPaths.filter((p) => typeof p === 'string' && p.length > 0)));
  if (uniquePaths.length === 0) return result;

  for (let i = 0; i < uniquePaths.length; i += BATCH_SIZE) {
    const batch = uniquePaths.slice(i, i + BATCH_SIZE);
    try {
      const escapedList = batch.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
      const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wsh = New-Object -ComObject WScript.Shell
$out = @{}
foreach ($p in @(${escapedList})) {
  try {
    $sc = $wsh.CreateShortcut($p)
    $out[$p] = [string]$sc.TargetPath
  } catch {}
}
$out | ConvertTo-Json -Compress
`;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { maxBuffer: 5 * 1024 * 1024, timeout: 12000, windowsHide: true }
      );
      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'string') {
              result.set(key, value);
            }
          }
        }
      }
    } catch {
      // continue remaining batches
    }
  }

  return result;
}

/**
 * Reads the `URL=` target from an Internet Shortcut (`.url`) file.
 */
export async function readUrlShortcutTarget(urlFilePath: string): Promise<string> {
  try {
    const content = await fs.readFile(urlFilePath, 'utf-8');
    const match = /^URL=(.+)$/im.exec(content);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}
