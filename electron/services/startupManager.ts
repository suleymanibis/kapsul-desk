import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddStartupAppInput, StartupAppEntry, StartupImpact, StartupScope } from '../../shared/types';

const execFileAsync = promisify(execFile);

function makeStartupId(scope: StartupScope, name: string): string {
  return crypto.createHash('sha1').update(`${scope}:${name.toLowerCase()}`).digest('hex').slice(0, 14);
}

export function extractExecutableFromCommand(command: string): string {
  const trimmed = (command || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    if (end > 1) return trimmed.slice(1, end);
  }
  const exeMatch = /^(.+?\.(?:exe|lnk|bat|cmd|vbs|ps1))/i.exec(trimmed);
  if (exeMatch) return exeMatch[1].trim();
  return trimmed.split(/\s+/)[0] || trimmed;
}

export function extractCommandArguments(command: string, targetPath: string): string {
  const trimmed = (command || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    if (end > 1) return trimmed.slice(end + 1).trim();
  }
  if (targetPath && trimmed.toLowerCase().startsWith(targetPath.toLowerCase())) {
    return trimmed.slice(targetPath.length).trim();
  }
  const exeMatch = /^.+?\.(?:exe|lnk|bat|cmd|vbs|ps1)\s+(.+)$/i.exec(trimmed);
  if (exeMatch) return exeMatch[1].trim();
  return '';
}

export function getStartupSourceDetail(scope: StartupScope): string {
  switch (scope) {
    case 'hkcu-run':
      return 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'hklm-run':
      return 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'hklm-run32':
      return 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'user-folder':
      return '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
    case 'common-folder':
      return '%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
  }
}

export function estimateStartupImpact(name: string, targetPath: string): StartupImpact {
  const combined = `${name} ${targetPath}`.toLowerCase();
  if (/(docker|steam|epic|riot|discord|teams|adobe|creative cloud|vmware|virtualbox|spotify|onedrive|chrome|edge|opera|overwolf|curseforge|icue|razer|lghub|battle\.net|ubisoft|ea desktop|origin|obs)/i.test(combined)) {
    return 'high';
  }
  if (/(nvidia|amd|intel|realtek|powertoys|sharex|everything|telegram|whatsapp|slack|dropbox|google|logi|msi|asus|armoury|steelseries|corsair|zoom|notion)/i.test(combined)) {
    return 'medium';
  }
  if (/(kapsul|securityhealth|windowsdefender|ctfmon|autohotkey|ditto|translucenttb|flux|f\.lux|earTrumpet|eartrumpet|lightshot|greenshot|7-zip|notepad)/i.test(combined)) {
    return 'low';
  }
  return 'unknown';
}

interface RawStartupRow {
  Name: string;
  Command: string;
  TargetPath: string;
  Scope: StartupScope;
  Enabled: boolean;
  Publisher: string;
}

interface RawStartupPayload {
  isElevated?: boolean;
  rows?: RawStartupRow[];
}

export async function listStartupApps(): Promise<StartupAppEntry[]> {
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$rows = [System.Collections.Generic.List[object]]::new()
$isElevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

function Get-ApprovedState([string]$approvedPath, [string]$itemName) {
  try {
    $props = Get-ItemProperty -LiteralPath $approvedPath -ErrorAction Stop
    $prop = $props.PSObject.Properties[$itemName]
    if ($prop -and $prop.Value -is [byte[]] -and $prop.Value.Length -ge 1) {
      # Odd first byte (e.g. 0x03, 0x07) means disabled in Windows Task Manager
      return (($prop.Value[0] % 2) -eq 0)
    }
  } catch {}
  return $true
}

function Get-FilePublisher([string]$filePath) {
  try {
    if ($filePath -and (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $vi = (Get-Item -LiteralPath $filePath).VersionInfo
      if ($vi.CompanyName) { return [string]$vi.CompanyName }
    }
  } catch {}
  return ''
}

function Extract-Exe([string]$cmd) {
  if (-not $cmd) { return '' }
  $t = $cmd.Trim()
  if ($t.StartsWith('"')) {
    $idx = $t.IndexOf('"', 1)
    if ($idx -gt 1) { return $t.Substring(1, $idx - 1) }
  }
  if ($t -match '^(.+?\\.(?:exe|lnk|bat|cmd|vbs))') { return $Matches[1].Trim() }
  return ($t -split '\\s+')[0]
}

$regSources = @(
  @{ Path='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; Scope='hkcu-run' },
  @{ Path='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; Scope='hklm-run' },
  @{ Path='HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; Approved='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32'; Scope='hklm-run32' }
)

foreach ($src in $regSources) {
  $item = Get-ItemProperty -LiteralPath $src.Path -ErrorAction SilentlyContinue
  if ($item) {
    foreach ($prop in $item.PSObject.Properties) {
      if ($prop.Name -match '^PS(Path|ParentPath|ChildName|Drive|Provider)$') { continue }
      $cmd = [string]$prop.Value
      if (-not $cmd) { continue }
      $exe = Extract-Exe $cmd
      $enabled = Get-ApprovedState $src.Approved $prop.Name
      $rows.Add([PSCustomObject]@{
        Name = $prop.Name
        Command = $cmd
        TargetPath = $exe
        Scope = $src.Scope
        Enabled = $enabled
        Publisher = Get-FilePublisher $exe
      })
    }
  }
}

$wsh = New-Object -ComObject WScript.Shell
$folderSources = @(
  @{ Dir="$env:AppData\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"; Approved='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'; Scope='user-folder' },
  @{ Dir="$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"; Approved='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'; Scope='common-folder' }
)

foreach ($fsrc in $folderSources) {
  if (Test-Path -LiteralPath $fsrc.Dir) {
    Get-ChildItem -LiteralPath $fsrc.Dir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object {
      $target = $_.FullName
      if ($_.Extension -ieq '.lnk') {
        try {
          $sc = $wsh.CreateShortcut($_.FullName)
          if ($sc.TargetPath) { $target = [string]$sc.TargetPath }
        } catch {}
      }
      $enabled = Get-ApprovedState $fsrc.Approved $_.Name
      $rows.Add([PSCustomObject]@{
        Name = $_.Name
        Command = $_.FullName
        TargetPath = $target
        Scope = $fsrc.Scope
        Enabled = $enabled
        Publisher = Get-FilePublisher $target
      })
    }
  }
}

[PSCustomObject]@{ isElevated = $isElevated; rows = $rows } | ConvertTo-Json -Depth 4 -Compress
`;

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { maxBuffer: 10 * 1024 * 1024, timeout: 15000, windowsHide: true }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed) as RawStartupPayload;
    const isElevated = Boolean(parsed.isElevated);
    const list: RawStartupRow[] = Array.isArray(parsed.rows)
      ? parsed.rows
      : parsed.rows
        ? [parsed.rows as unknown as RawStartupRow]
        : [];

    return list
      .map((r) => {
        const targetPath = r.TargetPath || extractExecutableFromCommand(r.Command);
        const isUserScope = r.Scope === 'hkcu-run' || r.Scope === 'user-folder';
        const impact = estimateStartupImpact(r.Name, targetPath);
        return {
          id: makeStartupId(r.Scope, r.Name),
          name: r.Name,
          command: r.Command,
          targetPath,
          args: extractCommandArguments(r.Command, targetPath),
          scope: r.Scope,
          sourceDetail: getStartupSourceDetail(r.Scope),
          enabled: Boolean(r.Enabled),
          canToggle: isUserScope || isElevated,
          canDelete: isUserScope || isElevated,
          publisher: r.Publisher || '',
          iconPath: targetPath || undefined,
          impact,
          impactEstimated: impact !== 'unknown',
        };
      })
      .sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return a.name.localeCompare(b.name, 'tr');
      });
  } catch {
    return [];
  }
}

function getApprovedRegPath(scope: StartupScope): string {
  switch (scope) {
    case 'hkcu-run':
      return 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
    case 'hklm-run':
      return 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
    case 'hklm-run32':
      return 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32';
    case 'user-folder':
      return 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder';
    case 'common-folder':
      return 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder';
  }
}

export async function toggleStartupApp(
  entry: Pick<StartupAppEntry, 'name' | 'scope'>,
  enabled: boolean
): Promise<{ ok: boolean; error?: string }> {
  const approvedPath = getApprovedRegPath(entry.scope);
  const safeName = entry.name.replace(/'/g, "''");
  const flagByte = enabled ? '0x02' : '0x03';

  const psScript = `
$ErrorActionPreference = 'Stop'
$regPath = '${approvedPath}'
if (-not (Test-Path -LiteralPath $regPath)) {
  New-Item -Path $regPath -Force | Out-Null
}
$bytes = [byte[]]@(${flagByte}, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
Set-ItemProperty -LiteralPath $regPath -Name '${safeName}' -Value $bytes -Type Binary
Write-Output 'OK'
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        entry.scope.startsWith('hklm') || entry.scope === 'common-folder'
          ? 'Sistem geneli başlangıç kaydı için yönetici izni gerekir.'
          : err instanceof Error
            ? err.message
            : String(err),
    };
  }
}

export async function addStartupApp(input: AddStartupAppInput): Promise<{ ok: boolean; error?: string }> {
  const cleanName = input.name.trim().replace(/[\\/:*?"<>|\r\n]/g, '');
  const cleanPath = input.targetPath.trim().replace(/[\r\n]/g, '');
  const cleanArgs = (input.args ?? '').trim().replace(/[\r\n]/g, '');
  if (!cleanName) return { ok: false, error: 'Uygulama adı boş olamaz.' };
  if (!cleanPath) return { ok: false, error: 'Çalıştırılabilir dosya yolu seçilmelidir.' };

  try {
    const stat = await fs.stat(cleanPath);
    if (!stat.isFile()) {
      return { ok: false, error: 'Klasör yerine çalıştırılabilir bir dosya (.exe / .lnk) seçilmelidir.' };
    }
  } catch {
    return { ok: false, error: 'Seçilen dosya yolu bulunamadı.' };
  }

  const command = cleanArgs ? `"${cleanPath}" ${cleanArgs}` : `"${cleanPath}"`;

  const safeName = cleanName.replace(/'/g, "''");
  const safeCmd = command.replace(/'/g, "''");

  const psScript = `
$ErrorActionPreference = 'Stop'
$runPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
$appPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'
if (-not (Test-Path -LiteralPath $runPath)) { New-Item -Path $runPath -Force | Out-Null }
if (-not (Test-Path -LiteralPath $appPath)) { New-Item -Path $appPath -Force | Out-Null }
Set-ItemProperty -LiteralPath $runPath -Name '${safeName}' -Value '${safeCmd}' -Type String
$bytes = [byte[]]@(0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
Set-ItemProperty -LiteralPath $appPath -Name '${safeName}' -Value $bytes -Type Binary
Write-Output 'OK'
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true }
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function removeStartupApp(
  entry: Pick<StartupAppEntry, 'name' | 'scope' | 'command'>
): Promise<{ ok: boolean; error?: string }> {
  if (entry.scope === 'user-folder' || entry.scope === 'common-folder') {
    const allowedDir =
      entry.scope === 'user-folder'
        ? path.resolve(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
        : path.resolve(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    const resolvedTarget = path.resolve(entry.command || '');
    if (!resolvedTarget.toLowerCase().startsWith(allowedDir.toLowerCase() + path.sep)) {
      return { ok: false, error: 'Geçersiz başlangıç klasörü yolu.' };
    }
    try {
      await fs.unlink(resolvedTarget);
      const safeName = entry.name.replace(/'/g, "''");
      const approved = getApprovedRegPath(entry.scope);
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Remove-ItemProperty -LiteralPath '${approved}' -Name '${safeName}' -ErrorAction SilentlyContinue`,
        ],
        { timeout: 8000, windowsHide: true }
      ).catch(() => {});
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  const regRunPath =
    entry.scope === 'hkcu-run'
      ? 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
      : entry.scope === 'hklm-run'
        ? 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
        : 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run';
  const approvedPath = getApprovedRegPath(entry.scope);

  const safeName = entry.name.replace(/'/g, "''");
  const psScript = `
$ErrorActionPreference = 'Stop'
Remove-ItemProperty -LiteralPath '${regRunPath}' -Name '${safeName}' -ErrorAction Stop
Remove-ItemProperty -LiteralPath '${approvedPath}' -Name '${safeName}' -ErrorAction SilentlyContinue
Write-Output 'OK'
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        entry.scope.startsWith('hklm')
          ? 'Sistem geneli başlangıç kayıtları yalnızca yönetici yetkisiyle silinebilir.'
          : err instanceof Error
            ? err.message
            : String(err),
    };
  }
}
