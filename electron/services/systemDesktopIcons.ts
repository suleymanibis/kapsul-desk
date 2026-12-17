import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import type { AppLanguage, SystemDesktopIconId } from '../../shared/types';

const execFileAsync = promisify(execFile);

export interface SystemDesktopIconMeta {
  id: SystemDesktopIconId;
  clsid: string;
  nameTr: string;
  nameEn: string;
  /** Windows defaults Recycle Bin to visible when registry value is absent; others default hidden */
  defaultVisibleWhenUnset: boolean;
}

export const SYSTEM_DESKTOP_ICONS: SystemDesktopIconMeta[] = [
  {
    id: 'this-pc',
    clsid: '{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
    nameTr: 'Bu Bilgisayar',
    nameEn: 'This PC',
    defaultVisibleWhenUnset: false,
  },
  {
    id: 'control-panel',
    clsid: '{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}',
    nameTr: 'Denetim Masası',
    nameEn: 'Control Panel',
    defaultVisibleWhenUnset: false,
  },
  {
    id: 'recycle-bin',
    clsid: '{645FF040-5081-101B-9F08-00AA002F954E}',
    nameTr: 'Geri Dönüşüm Kutusu',
    nameEn: 'Recycle Bin',
    defaultVisibleWhenUnset: true,
  },
  {
    id: 'user-files',
    clsid: '{59031a47-3f72-44a7-89c5-5595fe6b30ee}',
    nameTr: 'Kullanıcı Dosyaları',
    nameEn: "User's Files",
    defaultVisibleWhenUnset: false,
  },
  {
    id: 'network',
    clsid: '{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}',
    nameTr: 'Ağ',
    nameEn: 'Network',
    defaultVisibleWhenUnset: false,
  },
];

export const SYSTEM_ICON_BY_ID = new Map<SystemDesktopIconId, SystemDesktopIconMeta>(
  SYSTEM_DESKTOP_ICONS.map((m) => [m.id, m])
);

const SYSTEM_ICON_LABELS: Record<SystemDesktopIconId, Record<AppLanguage, string>> = {
  'this-pc': {
    tr: 'Bu Bilgisayar',
    en: 'This PC',
    de: 'Dieser PC',
    es: 'Este equipo',
    fr: 'Ce PC',
    pt: 'Este Computador',
  },
  'control-panel': {
    tr: 'Denetim Masası',
    en: 'Control Panel',
    de: 'Systemsteuerung',
    es: 'Panel de control',
    fr: 'Panneau de configuration',
    pt: 'Painel de Controle',
  },
  'recycle-bin': {
    tr: 'Geri Dönüşüm Kutusu',
    en: 'Recycle Bin',
    de: 'Papierkorb',
    es: 'Papelera de reciclaje',
    fr: 'Corbeille',
    pt: 'Lixeira',
  },
  'user-files': {
    tr: 'Kullanıcı Dosyaları',
    en: "User's Files",
    de: 'Benutzerdateien',
    es: 'Archivos de usuario',
    fr: 'Fichiers utilisateur',
    pt: 'Arquivos do Usuário',
  },
  network: {
    tr: 'Ağ',
    en: 'Network',
    de: 'Netzwerk',
    es: 'Red',
    fr: 'Réseau',
    pt: 'Rede',
  },
};

export function getSystemIconLabel(id: SystemDesktopIconId, lang: AppLanguage): string {
  const labels = SYSTEM_ICON_LABELS[id];
  if (labels) return labels[lang] ?? labels.en;
  const meta = SYSTEM_ICON_BY_ID.get(id);
  if (!meta) return id;
  return lang === 'tr' ? meta.nameTr : meta.nameEn;
}

/**
 * Pure helper evaluating which system icons are currently visible on the Windows Desktop
 * given the HKCU HideDesktopIcons\NewStartPanel values (0 = visible, 1 = hidden).
 */
export function resolveVisibleSystemIconIds(
  registryValues: Record<string, number | undefined>
): SystemDesktopIconId[] {
  const lowerMap = new Map<string, number>();
  for (const [k, v] of Object.entries(registryValues)) {
    if (typeof v === 'number') lowerMap.set(k.toLowerCase(), v);
  }
  const visible: SystemDesktopIconId[] = [];
  for (const meta of SYSTEM_DESKTOP_ICONS) {
    const val = lowerMap.get(meta.clsid.toLowerCase());
    if (val === 0 || (val === undefined && meta.defaultVisibleWhenUnset)) {
      visible.push(meta.id);
    }
  }
  return visible;
}

/**
 * Reads HKCU HideDesktopIcons\NewStartPanel to determine which Windows System Desktop Icons
 * (This PC, Control Panel, Recycle Bin, User's Files, Network) are currently shown on Desktop.
 */
export async function readVisibleSystemDesktopIcons(): Promise<SystemDesktopIconId[]> {
  const psScript = `
$path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel'
$out = @{}
if (Test-Path -LiteralPath $path) {
  $props = Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue
  if ($props) {
    foreach ($p in $props.PSObject.Properties) {
      if ($p.Name -match '^\\{[0-9A-Fa-f-]+\\}$') {
        $out[$p.Name] = [int]$p.Value
      }
    }
  }
}
$out | ConvertTo-Json -Compress
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 8000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    const parsed = trimmed ? (JSON.parse(trimmed) as Record<string, number>) : {};
    return resolveVisibleSystemIconIds(parsed);
  } catch {
    return [];
  }
}

/**
 * Hides (hidden=true -> DWORD 1) or restores (hidden=false -> DWORD 0) one or more Windows
 * System Desktop Icons in HKCU and triggers an immediate Explorer desktop refresh via SHChangeNotify.
 * Zero admin rights required.
 */
export async function setSystemDesktopIconsHidden(
  ids: SystemDesktopIconId[],
  hidden: boolean
): Promise<boolean> {
  const clsids = ids
    .map((id) => SYSTEM_ICON_BY_ID.get(id)?.clsid)
    .filter((c): c is string => Boolean(c));
  if (clsids.length === 0) return true;

  const val = hidden ? 1 : 0;
  const clsidList = clsids.map((c) => `'${c}'`).join(',');

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$paths = @(
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\ClassicStartMenu'
)
foreach ($p in $paths) {
  if (-not (Test-Path -LiteralPath $p)) {
    New-Item -Path $p -Force | Out-Null
  }
  foreach ($clsid in @(${clsidList})) {
    New-ItemProperty -Path $p -Name $clsid -Value ${val} -PropertyType DWord -Force | Out-Null
  }
}
$cs = @'
using System;
using System.Runtime.InteropServices;
public static class KapsulShellNotify {
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")]
    public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);
    public static void RefreshDesktop() {
        SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
        IntPtr progman = FindWindow("Progman", null);
        IntPtr defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (defView == IntPtr.Zero) {
            EnumWindows((hWnd, lParam) => {
                IntPtr child = FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (child != IntPtr.Zero) {
                    defView = child;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
        }
        if (defView != IntPtr.Zero) {
            IntPtr r;
            SendMessageTimeout(defView, 0x0111 /* WM_COMMAND */, new IntPtr(0x7103), IntPtr.Zero, 2, 500, out r);
        }
    }
}
'@
if (-not ('KapsulShellNotify' -as [type])) {
  Add-Type -TypeDefinition $cs -Language CSharp
}
[KapsulShellNotify]::RefreshDesktop()
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true }
    );
    return true;
  } catch {
    return false;
  }
}

export function launchSystemDesktopIcon(id: SystemDesktopIconId): { ok: boolean; error?: string } {
  try {
    switch (id) {
      case 'this-pc': {
        const c = spawn('explorer.exe', ['shell:MyComputerFolder'], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      case 'recycle-bin': {
        const c = spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      case 'control-panel': {
        const c = spawn('control.exe', [], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      case 'user-files': {
        const c = spawn('explorer.exe', [os.homedir()], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      case 'network': {
        const c = spawn('explorer.exe', ['shell:NetworkPlacesFolder'], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      default:
        return { ok: false, error: 'Bilinmeyen sistem simgesi.' };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
