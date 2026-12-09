import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AppLanguage } from '../../shared/types';

const execFileAsync = promisify(execFile);

export const CONTEXT_MENU_REG_PATH =
  'HKCU:\\Software\\Classes\\DesktopBackground\\Shell\\KapsulNewGroup';

export function buildContextMenuCommand(params: {
  isPackaged: boolean;
  execPath: string;
  appPath: string;
}): string {
  const exe = params.execPath.replace(/"/g, '');
  if (params.isPackaged) {
    return `"${exe}" --new-desktop-group`;
  }
  const appDir = params.appPath.replace(/"/g, '');
  return `"${exe}" "${appDir}" --new-desktop-group`;
}

export async function registerDesktopContextMenu(params: {
  isPackaged: boolean;
  execPath: string;
  appPath: string;
  iconPath: string;
  language: AppLanguage;
}): Promise<{ ok: boolean; error?: string }> {
  const label =
    params.language === 'en' ? 'Add New Kapsül Group' : 'Yeni Kapsül Grubu Ekle';
  const command = buildContextMenuCommand(params);
  const iconVal = params.isPackaged ? `${params.execPath},0` : params.iconPath;

  const psScript = `
$ErrorActionPreference = 'Stop'
$base = $env:KAPSUL_CTX_REG
$cmdKey = "$base\\command"
New-Item -Path $cmdKey -Force | Out-Null
Set-ItemProperty -Path $base -Name '(Default)' -Value $env:KAPSUL_CTX_LABEL
Set-ItemProperty -Path $base -Name 'Icon' -Value $env:KAPSUL_CTX_ICON
Set-ItemProperty -Path $cmdKey -Name '(Default)' -Value $env:KAPSUL_CTX_CMD
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 8000,
        windowsHide: true,
        env: {
          ...process.env,
          KAPSUL_CTX_REG: CONTEXT_MENU_REG_PATH,
          KAPSUL_CTX_LABEL: label,
          KAPSUL_CTX_ICON: iconVal,
          KAPSUL_CTX_CMD: command,
        },
      }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function unregisterDesktopContextMenu(): Promise<{ ok: boolean; error?: string }> {
  const psScript = `
$base = $env:KAPSUL_CTX_REG
if (Test-Path -LiteralPath $base) {
  Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction Stop
}
`;
  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 8000,
        windowsHide: true,
        env: { ...process.env, KAPSUL_CTX_REG: CONTEXT_MENU_REG_PATH },
      }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
