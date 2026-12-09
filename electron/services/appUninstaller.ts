import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { shell } from 'electron';
import type {
  InstalledApp,
  SystemCriticalLevel,
  SystemCriticalReasonKey,
} from '../../shared/types';

const execFileAsync = promisify(execFile);

const CRITICAL_DRIVER_PATTERNS = [
  /\bnvidia\b.*(driver|graphics|physx|audio|app|geforce|broadcast)/i,
  /\bamd\b.*(software|adrenalin|chipset|driver|radeon)/i,
  /\bintel\b.*(graphics|grafik|driver|chipset|wifi|wi-fi|bluetooth|network|proset|audio)/i,
  /\brealtek\b/i,
  /\bbluetooth\b.*\bdriver\b/i,
  /\baudio\b.*\b(driver|processing|console)\b/i,
  /\bdts audio\b/i,
  /\bchipset\b/i,
  /\bvulkan\b/i,
  /\bdirectx\b/i,
];

const CRITICAL_WINDOWS_PATTERNS = [
  /^windows (security|güvenliği|defender|terminal|backup|yedekleme)/i,
  /^microsoft store$/i,
  /^microsoft edge$/i,
  /^settings$|^ayarlar$/i,
  /^file explorer$|^dosya gezgini$/i,
  /^task manager$|^görev yöneticisi$/i,
  /^control panel$|^denetim masası$/i,
  /^powershell/i,
  /^command prompt$/i,
  /^registry editor$/i,
  /^system (information|configuration)$/i,
  /^device manager$/i,
  /^disk cleanup$/i,
  /^event viewer$/i,
  /^task scheduler$/i,
  /^services$/i,
  /^resource monitor$|^performance monitor$/i,
  /\bwindows defender\b/i,
  /\b\.net\b.*\b(sdk|runtime)\b/i,
  /\bvisual c\+\+\b/i,
];

const CRITICAL_SECURITY_PATTERNS = [
  /\bkaspersky\b/i,
  /\bbitdefender\b/i,
  /\beset\b/i,
  /\bmalwarebytes\b/i,
  /\bavast\b/i,
  /\bnorton\b/i,
  /\bmcafee\b/i,
  /\bveracrypt\b/i,
  /\b1password\b/i,
  /\bbitwarden\b/i,
  /\bkeepass\b/i,
  /\btailscale\b/i,
  /\bwireguard\b/i,
  /\bopenvpn\b/i,
];

const WARNING_RUNTIME_PATTERNS = [
  /\bgit\b/i,
  /\bnode\.?js\b/i,
  /\bpython\b/i,
  /\bjava\b/i,
  /\bopenjdk\b/i,
  /\bdocker\b/i,
  /\bwsl\b/i,
  /\bmysql\b/i,
  /\bpostgresql\b/i,
  /\bsql server\b/i,
  /\bonedrive\b/i,
  /\bgoogle drive\b/i,
  /\bdropbox\b/i,
  /\bpowertoys\b/i,
  /\b7-zip\b/i,
  /\bwinrar\b/i,
];

const WARNING_OEM_PUBLISHERS = [
  /microsoft corporation/i,
  /^msi\b/i,
  /\basus\b/i,
  /\bdell\b/i,
  /\bhp inc/i,
  /\blenovo\b/i,
  /\bacer\b/i,
  /\blogitech\b/i,
  /\brazer\b/i,
  /\bcorsair\b/i,
  /\bsteelseries\b/i,
];

export function classifySystemCriticality(input: {
  name: string;
  publisher?: string;
  launchType?: string;
}): { level: SystemCriticalLevel; reasonKey?: SystemCriticalReasonKey } {
  const name = (input.name || '').trim();
  const publisher = (input.publisher || '').trim();

  if (CRITICAL_DRIVER_PATTERNS.some((rx) => rx.test(name))) {
    return { level: 'critical', reasonKey: 'driver-hardware' };
  }
  if (CRITICAL_WINDOWS_PATTERNS.some((rx) => rx.test(name))) {
    return { level: 'critical', reasonKey: 'windows-core' };
  }
  if (CRITICAL_SECURITY_PATTERNS.some((rx) => rx.test(name))) {
    return { level: 'critical', reasonKey: 'security-av' };
  }
  if (WARNING_RUNTIME_PATTERNS.some((rx) => rx.test(name))) {
    return { level: 'warning', reasonKey: 'runtime-dev' };
  }
  if (WARNING_OEM_PUBLISHERS.some((rx) => rx.test(publisher))) {
    // Games or IDE apps by Microsoft shouldn't warn unless core; VS Code is fine to warn lightly
    if (/visual studio code|cursor/i.test(name)) {
      return { level: 'none' };
    }
    return { level: 'warning', reasonKey: 'oem-vendor' };
  }
  return { level: 'none' };
}

export function parseUninstallCommand(raw: string): { file: string; args: string } | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  // Handle MsiExec /I{GUID} or /I {GUID} -> convert /I to /X for uninstall
  if (/^msiexec(\.exe)?\s+/i.test(trimmed)) {
    const rest = trimmed.replace(/^msiexec(\.exe)?\s+/i, '').replace(/\/I\s*(\{[^}]+\})/i, '/X$1');
    return { file: 'msiexec.exe', args: rest };
  }

  // Quoted executable path: "C:\Program Files\App\unins000.exe" /arg1
  if (trimmed.startsWith('"')) {
    const endQuote = trimmed.indexOf('"', 1);
    if (endQuote > 1) {
      return {
        file: trimmed.slice(1, endQuote),
        args: trimmed.slice(endQuote + 1).trim(),
      };
    }
  }

  // Unquoted path containing .exe
  const exeMatch = /^(.+?\.exe)(?:\s+(.*))?$/i.exec(trimmed);
  if (exeMatch) {
    return {
      file: exeMatch[1].trim(),
      args: (exeMatch[2] || '').trim(),
    };
  }

  return { file: trimmed, args: '' };
}

function tokenizeWinArgs(argStr: string): string[] {
  const args: string[] = [];
  const regex = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(argStr)) !== null) {
    args.push(match[1] ?? match[2]);
  }
  return args;
}

export async function uninstallApplication(app: Pick<
  InstalledApp,
  'name' | 'launchType' | 'launchTarget' | 'uninstallString' | 'steamAppId'
>): Promise<{ ok: boolean; method: 'registry' | 'steam' | 'uwp' | 'settings'; waited?: boolean; message?: string }> {
  // 1. Steam native uninstall URI (strictly numeric app ID)
  if (app.steamAppId && /^\d+$/.test(app.steamAppId.trim())) {
    await shell.openExternal(`steam://uninstall/${app.steamAppId.trim()}`);
    return { ok: true, method: 'steam', waited: false };
  }

  // 2. Standard Win32 Registry UninstallString (waits for uninstaller exit so leftover scan triggers right after)
  if (app.uninstallString) {
    const parsed = parseUninstallCommand(app.uninstallString);
    if (parsed && parsed.file) {
      try {
        const fileEsc = parsed.file.replace(/'/g, "''");
        const argsEsc = parsed.args.replace(/'/g, "''");
        const psCmd = parsed.args
          ? `Start-Process -FilePath '${fileEsc}' -ArgumentList '${argsEsc}' -Wait`
          : `Start-Process -FilePath '${fileEsc}' -Wait`;
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
          { timeout: 10 * 60 * 1000, windowsHide: true }
        );
        return { ok: true, method: 'registry', waited: true };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        // Do not retry if user explicitly cancelled UAC prompt
        if (/canceled by the user|kullanıcı tarafından iptal|1223/i.test(errMsg)) {
          return { ok: false, method: 'registry', message: 'Kaldırma işlemi kullanıcı tarafından iptal edildi.' };
        }
        // Safe direct spawn fallback without shell splitting on spaces in file path
        try {
          const child = spawn(parsed.file, parsed.args ? tokenizeWinArgs(parsed.args) : [], {
            detached: true,
            stdio: 'ignore',
            shell: false,
          });
          child.unref();
          return { ok: true, method: 'registry', waited: false };
        } catch {
          return {
            ok: false,
            method: 'registry',
            message: errMsg,
          };
        }
      }
    }
  }

  // 3. Microsoft Store / UWP package removal (strictly blocks Framework / NonRemovable system packages)
  if (app.launchType === 'uwp' && app.launchTarget && app.launchTarget.includes('!')) {
    const pfn = app.launchTarget.split('!')[0];
    const familyPrefix = pfn.split('_')[0];
    const safePrefix = familyPrefix.replace(/'/g, "''");
    try {
      const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$pkg = Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq '${pfn.replace(/'/g, "''")}' -or $_.Name -eq '${safePrefix}' } | Select-Object -First 1
if (-not $pkg) { Write-Output 'NOT_FOUND'; exit 0 }
if ($pkg.IsFramework -or $pkg.NonRemovable -or $pkg.SignatureKind -eq 'System') {
  Write-Output 'NON_REMOVABLE'
  exit 0
}
Remove-AppxPackage -Package $pkg.PackageFullName -ErrorAction Stop
Write-Output 'REMOVED'
`;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { timeout: 30000, windowsHide: true }
      );
      const out = stdout.trim();
      if (out === 'REMOVED') return { ok: true, method: 'uwp' };
      if (out === 'NON_REMOVABLE') {
        return {
          ok: false,
          method: 'uwp',
          message: 'Windows sistem korumalı çekirdek paketi kaldırılamaz.',
        };
      }
    } catch (err) {
      return {
        ok: false,
        method: 'uwp',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // 4. Fallback: open Windows native Installed Apps settings page
  await shell.openExternal('ms-settings:appsfeatures');
  return { ok: true, method: 'settings' };
}
