import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AppLanguage } from '../../shared/types';

const execFileAsync = promisify(execFile);

export const CONTEXT_MENU_REG_PATH =
  'HKCU:\\Software\\Classes\\DesktopBackground\\Shell\\KapsulMenu';
export const LEGACY_CONTEXT_MENU_REG_PATH =
  'HKCU:\\Software\\Classes\\DesktopBackground\\Shell\\KapsulNewGroup';

export type ContextMenuActionFlag =
  | '--new-desktop-group'
  | '--new-todo-group'
  | '--new-weather-group'
  | '';

export function buildContextMenuCommand(
  params: {
    isPackaged: boolean;
    execPath: string;
    appPath: string;
  },
  flag: ContextMenuActionFlag = '--new-desktop-group'
): string {
  const exe = params.execPath.replace(/"/g, '');
  const suffix = flag ? ` ${flag}` : '';
  if (params.isPackaged) {
    return `"${exe}"${suffix}`;
  }
  const appDir = params.appPath.replace(/"/g, '');
  return `"${exe}" "${appDir}"${suffix}`;
}

export async function registerDesktopContextMenu(params: {
  isPackaged: boolean;
  execPath: string;
  appPath: string;
  iconPath: string;
  language: AppLanguage;
}): Promise<{ ok: boolean; error?: string }> {
  const labelsByLang: Record<
    AppLanguage,
    { newGroup: string; newTodo: string; newWeather: string; openKapsul: string }
  > = {
    tr: {
      newGroup: 'Yeni Grup Ekle',
      newTodo: 'Yapılacaklar Grubu Ekle',
      newWeather: 'Hava Durumu Grubu Ekle',
      openKapsul: "Kapsül'ü Aç",
    },
    en: {
      newGroup: 'Add New Group',
      newTodo: 'Add To-Do List Group',
      newWeather: 'Add Weather Group',
      openKapsul: 'Open Kapsül',
    },
    de: {
      newGroup: 'Neue Gruppe hinzufügen',
      newTodo: 'Aufgabenliste hinzufügen',
      newWeather: 'Wetter-Gruppe hinzufügen',
      openKapsul: 'Kapsül öffnen',
    },
    es: {
      newGroup: 'Agregar nuevo grupo',
      newTodo: 'Agregar grupo de tareas',
      newWeather: 'Agregar grupo del clima',
      openKapsul: 'Abrir Kapsül',
    },
    fr: {
      newGroup: 'Ajouter un groupe',
      newTodo: 'Ajouter un groupe de tâches',
      newWeather: 'Ajouter un groupe météo',
      openKapsul: 'Ouvrir Kapsül',
    },
    pt: {
      newGroup: 'Adicionar novo grupo',
      newTodo: 'Adicionar grupo de tarefas',
      newWeather: 'Adicionar grupo de clima',
      openKapsul: 'Abrir Kapsül',
    },
  };
  const labels = labelsByLang[params.language] ?? labelsByLang.en;
  const rootLabel = 'Kapsül';
  const subItems = [
    {
      key: '01_NewGroup',
      label: labels.newGroup,
      cmd: buildContextMenuCommand(params, '--new-desktop-group'),
    },
    {
      key: '02_NewTodo',
      label: labels.newTodo,
      cmd: buildContextMenuCommand(params, '--new-todo-group'),
    },
    {
      key: '03_NewWeather',
      label: labels.newWeather,
      cmd: buildContextMenuCommand(params, '--new-weather-group'),
    },
    {
      key: '04_OpenKapsul',
      label: labels.openKapsul,
      cmd: buildContextMenuCommand(params, ''),
    },
  ];

  const iconVal = params.isPackaged ? `${params.execPath},0` : params.iconPath;

  const psScript = `
$ErrorActionPreference = 'Stop'
$legacy = $env:KAPSUL_CTX_LEGACY
if ($legacy -and (Test-Path -LiteralPath $legacy)) {
  Remove-Item -LiteralPath $legacy -Recurse -Force -ErrorAction SilentlyContinue
}
$base = $env:KAPSUL_CTX_REG
if (Test-Path -LiteralPath $base) {
  Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -Path $base -Force | Out-Null
Set-ItemProperty -Path $base -Name 'MUIVerb' -Value $env:KAPSUL_CTX_ROOT_LABEL
Set-ItemProperty -Path $base -Name 'SubCommands' -Value ''
Set-ItemProperty -Path $base -Name 'Icon' -Value $env:KAPSUL_CTX_ICON

$items = $env:KAPSUL_CTX_ITEMS | ConvertFrom-Json
foreach ($it in @($items)) {
  $sub = "$base\\shell\\$($it.key)"
  $cmdKey = "$sub\\command"
  New-Item -Path $cmdKey -Force | Out-Null
  Set-ItemProperty -Path $sub -Name '(Default)' -Value $it.label
  Set-ItemProperty -Path $sub -Name 'Icon' -Value $env:KAPSUL_CTX_ICON
  Set-ItemProperty -Path $cmdKey -Name '(Default)' -Value $it.cmd
}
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
          KAPSUL_CTX_LEGACY: LEGACY_CONTEXT_MENU_REG_PATH,
          KAPSUL_CTX_REG: CONTEXT_MENU_REG_PATH,
          KAPSUL_CTX_ROOT_LABEL: rootLabel,
          KAPSUL_CTX_ICON: iconVal,
          KAPSUL_CTX_ITEMS: JSON.stringify(subItems),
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
foreach ($p in @($env:KAPSUL_CTX_REG, $env:KAPSUL_CTX_LEGACY)) {
  if ($p -and (Test-Path -LiteralPath $p)) {
    Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction Stop
  }
}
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
          KAPSUL_CTX_LEGACY: LEGACY_CONTEXT_MENU_REG_PATH,
        },
      }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
