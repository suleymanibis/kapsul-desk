import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import type { AutoLaunchMode, AutoLaunchState, AutoLaunchStatus } from '../../shared/types';

const execFileAsync = promisify(execFile);

export const STARTUP_TASK_ID = 'KapsulStartupTask';
export const REGISTRY_RUN_VALUE_NAME = 'Kapsul';
export const LEGACY_ELECTRON_RUN_VALUE_NAME = 'electron.app.Kapsul';

const REG_RUN_PATH = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const REG_APPROVED_RUN_PATH =
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';

export interface AutoLaunchRuntimeOptions {
  isPackaged: boolean;
  execPath: string;
  isWindowsStore?: boolean;
  env?: NodeJS.ProcessEnv;
}

export function detectAutoLaunchMode(opts: AutoLaunchRuntimeOptions): AutoLaunchMode {
  if (!opts.isPackaged) return 'dev';
  if (opts.isWindowsStore || /[\\/]WindowsApps[\\/]/i.test(opts.execPath || '')) {
    return 'store';
  }
  return 'registry';
}

export function resolvePersistentExecPath(
  execPath: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const portable = (env.PORTABLE_EXECUTABLE_FILE || '').trim();
  if (portable) return portable;
  return (execPath || '').trim();
}

export function formatStartupRunCommand(
  execPath: string,
  args: string[] = ['--autostart']
): string {
  const cleanExe = (execPath || '').trim().replace(/^"+|"+$/g, '');
  if (!cleanExe) return '';
  const quoted = `"${cleanExe}"`;
  const cleanArgs = args.map((a) => a.trim()).filter(Boolean);
  return cleanArgs.length > 0 ? `${quoted} ${cleanArgs.join(' ')}` : quoted;
}

export function isStartupApprovedBytesEnabled(bytes?: number[] | null): boolean {
  if (!bytes || bytes.length === 0) return true;
  // Windows Task Manager StartupApproved format: even first byte (0x02/0x06) = enabled, odd (0x03/0x07) = disabled
  return (bytes[0] % 2) === 0;
}

export function parseStoreStartupTaskState(rawState: string): {
  enabled: boolean;
  state: AutoLaunchState;
} {
  const normalized = (rawState || '').trim().toLowerCase();
  if (normalized === 'enabled' || normalized === 'enabled_by_policy' || normalized === 'enabledbypolicy') {
    return { enabled: true, state: 'enabled' };
  }
  if (normalized === 'disabledbyuser' || normalized === 'disabled_by_user') {
    return { enabled: false, state: 'disabled-by-user' };
  }
  if (normalized === 'disabledbypolicy' || normalized === 'disabled_by_policy') {
    return { enabled: false, state: 'disabled-by-policy' };
  }
  if (normalized === 'disabled') {
    return { enabled: false, state: 'disabled' };
  }
  return { enabled: false, state: 'unsupported' };
}

function encodePowerShellScript(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

async function runPowerShellJson<T>(
  script: string,
  extraEnv?: Record<string, string>
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encodePowerShellScript(script),
      ],
      {
        timeout: 12000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return { ok: false, error: 'Empty PowerShell response' };
    return { ok: true, data: JSON.parse(trimmed) as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

interface RawStoreTaskPayload {
  ok: boolean;
  state?: string;
  error?: string;
}

async function invokeStoreStartupTask(
  action: 'status' | 'enable' | 'disable'
): Promise<AutoLaunchStatus> {
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
try {
  [Windows.ApplicationModel.StartupTask, Windows.ApplicationModel, ContentType=WindowsRuntime] | Out-Null
  [Windows.Foundation.AsyncStatus, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null

  function Await-WinRtOp($op) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    while ($op.Status -eq [Windows.Foundation.AsyncStatus]::Started) {
      if ([DateTime]::UtcNow -gt $deadline) { throw 'WinRT StartupTask operation timed out' }
      Start-Sleep -Milliseconds 15
    }
    if ($op.Status -ne [Windows.Foundation.AsyncStatus]::Completed) {
      throw ("WinRT operation failed: " + [string]$op.ErrorCode)
    }
    return $op.GetResults()
  }

  $task = Await-WinRtOp ([Windows.ApplicationModel.StartupTask]::GetAsync($env:KAPSUL_TASK_ID))
  $act = $env:KAPSUL_TASK_ACTION
  if ($act -eq 'enable') {
    $state = Await-WinRtOp ($task.RequestEnableAsync())
    [PSCustomObject]@{ ok = $true; state = [string]$state } | ConvertTo-Json -Compress
  } elseif ($act -eq 'disable') {
    $task.Disable()
    [PSCustomObject]@{ ok = $true; state = [string]$task.State } | ConvertTo-Json -Compress
  } else {
    [PSCustomObject]@{ ok = $true; state = [string]$task.State } | ConvertTo-Json -Compress
  }
} catch {
  [PSCustomObject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

  const res = await runPowerShellJson<RawStoreTaskPayload>(psScript, {
    KAPSUL_TASK_ID: STARTUP_TASK_ID,
    KAPSUL_TASK_ACTION: action,
  });

  if (!res.ok || !res.data.ok) {
    return {
      mode: 'store',
      supported: true,
      enabled: false,
      state: 'unsupported',
      error: res.ok ? res.data.error : res.error,
    };
  }

  const parsed = parseStoreStartupTaskState(res.data.state || '');
  return {
    mode: 'store',
    supported: true,
    enabled: parsed.enabled,
    state: parsed.state,
  };
}

interface RawRegistryStatusPayload {
  ok: boolean;
  canonicalCommand?: string;
  canonicalApproved?: number[] | null;
  legacyCommand?: string;
  legacyApproved?: number[] | null;
  error?: string;
}

async function pathExists(p: string): Promise<boolean> {
  if (!p) return false;
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function extractExePathFromCommand(cmd: string): string {
  const trimmed = (cmd || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    if (end > 1) return trimmed.slice(1, end);
  }
  const m = /^(.+?\.exe)\b/i.exec(trimmed);
  return m ? m[1].trim() : trimmed.split(/\s+/)[0] || '';
}

async function queryRegistryAutoLaunch(expectedExecPath: string): Promise<{
  status: AutoLaunchStatus;
  needsSelfHeal: boolean;
}> {
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
function Read-RegStr([string]$p, [string]$n) {
  $obj = Get-ItemProperty -LiteralPath $p -Name $n -ErrorAction SilentlyContinue
  if ($obj -and $obj.PSObject.Properties[$n]) { return [string]$obj.PSObject.Properties[$n].Value }
  return ''
}
function Read-RegBytes([string]$p, [string]$n) {
  $obj = Get-ItemProperty -LiteralPath $p -Name $n -ErrorAction SilentlyContinue
  if ($obj -and $obj.PSObject.Properties[$n] -and $obj.PSObject.Properties[$n].Value -is [byte[]]) {
    return @($obj.PSObject.Properties[$n].Value | ForEach-Object { [int]$_ })
  }
  return $null
}
$runPath = '${REG_RUN_PATH}'
$appPath = '${REG_APPROVED_RUN_PATH}'
[PSCustomObject]@{
  ok = $true
  canonicalCommand = Read-RegStr $runPath '${REGISTRY_RUN_VALUE_NAME}'
  canonicalApproved = Read-RegBytes $appPath '${REGISTRY_RUN_VALUE_NAME}'
  legacyCommand = Read-RegStr $runPath '${LEGACY_ELECTRON_RUN_VALUE_NAME}'
  legacyApproved = Read-RegBytes $appPath '${LEGACY_ELECTRON_RUN_VALUE_NAME}'
} | ConvertTo-Json -Depth 4 -Compress
`;

  const res = await runPowerShellJson<RawRegistryStatusPayload>(psScript);
  if (!res.ok || !res.data.ok) {
    return {
      status: {
        mode: 'registry',
        supported: true,
        enabled: false,
        state: 'disabled',
        error: res.ok ? res.data.error : res.error,
      },
      needsSelfHeal: false,
    };
  }

  const canonicalCmd = (res.data.canonicalCommand || '').trim();
  const legacyCmd = (res.data.legacyCommand || '').trim();
  const expectedCmd = formatStartupRunCommand(expectedExecPath, ['--autostart']);

  if (canonicalCmd) {
    const approvedEnabled = isStartupApprovedBytesEnabled(res.data.canonicalApproved);
    if (!approvedEnabled) {
      return {
        status: {
          mode: 'registry',
          supported: true,
          enabled: false,
          state: 'disabled-by-user',
          registeredCommand: canonicalCmd,
        },
        needsSelfHeal: false,
      };
    }

    const exeOnDisk = await pathExists(extractExePathFromCommand(canonicalCmd));
    const exactMatch = canonicalCmd.toLowerCase() === expectedCmd.toLowerCase();
    return {
      status: {
        mode: 'registry',
        supported: true,
        enabled: exeOnDisk,
        state: exeOnDisk ? 'enabled' : 'disabled',
        registeredCommand: canonicalCmd,
      },
      needsSelfHeal: !exeOnDisk || !exactMatch || Boolean(legacyCmd),
    };
  }

  if (legacyCmd) {
    const legacyApproved = isStartupApprovedBytesEnabled(res.data.legacyApproved);
    const exeOnDisk = await pathExists(extractExePathFromCommand(legacyCmd));
    return {
      status: {
        mode: 'registry',
        supported: true,
        enabled: legacyApproved && exeOnDisk,
        state: !legacyApproved ? 'disabled-by-user' : exeOnDisk ? 'enabled' : 'disabled',
        registeredCommand: legacyCmd,
      },
      needsSelfHeal: true,
    };
  }

  return {
    status: {
      mode: 'registry',
      supported: true,
      enabled: false,
      state: 'disabled',
    },
    needsSelfHeal: false,
  };
}

async function applyRegistryAutoLaunch(
  enabled: boolean,
  execPath: string
): Promise<AutoLaunchStatus> {
  const command = formatStartupRunCommand(execPath, ['--autostart']);
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
try {
  $runPath = '${REG_RUN_PATH}'
  $appPath = '${REG_APPROVED_RUN_PATH}'
  $enable = ($env:KAPSUL_AUTOSTART_ENABLE -eq '1')
  $cmd = $env:KAPSUL_AUTOSTART_CMD

  if (-not (Test-Path -LiteralPath $runPath)) { New-Item -Path $runPath -Force | Out-Null }
  if (-not (Test-Path -LiteralPath $appPath)) { New-Item -Path $appPath -Force | Out-Null }

  # Always remove legacy Electron Run entry so Windows never runs stale or disabled duplicates
  Remove-ItemProperty -LiteralPath $runPath -Name '${LEGACY_ELECTRON_RUN_VALUE_NAME}' -ErrorAction SilentlyContinue
  Remove-ItemProperty -LiteralPath $appPath -Name '${LEGACY_ELECTRON_RUN_VALUE_NAME}' -ErrorAction SilentlyContinue

  if ($enable) {
    if (-not $cmd) { throw 'Empty startup command' }
    New-ItemProperty -LiteralPath $runPath -Name '${REGISTRY_RUN_VALUE_NAME}' -Value $cmd -PropertyType String -Force | Out-Null
    $approvedBytes = [byte[]](2,0,0,0,0,0,0,0,0,0,0,0)
    New-ItemProperty -LiteralPath $appPath -Name '${REGISTRY_RUN_VALUE_NAME}' -Value $approvedBytes -PropertyType Binary -Force | Out-Null
  } else {
    Remove-ItemProperty -LiteralPath $runPath -Name '${REGISTRY_RUN_VALUE_NAME}' -ErrorAction SilentlyContinue
    Remove-ItemProperty -LiteralPath $appPath -Name '${REGISTRY_RUN_VALUE_NAME}' -ErrorAction SilentlyContinue
  }

  [PSCustomObject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [PSCustomObject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

  const res = await runPowerShellJson<{ ok: boolean; error?: string }>(psScript, {
    KAPSUL_AUTOSTART_ENABLE: enabled ? '1' : '0',
    KAPSUL_AUTOSTART_CMD: command,
  });

  if (!res.ok || !res.data.ok) {
    return {
      mode: 'registry',
      supported: true,
      enabled: false,
      state: 'disabled',
      error: res.ok ? res.data.error : res.error,
    };
  }

  return {
    mode: 'registry',
    supported: true,
    enabled,
    state: enabled ? 'enabled' : 'disabled',
    registeredCommand: enabled ? command : undefined,
  };
}

export async function getAutoLaunchStatus(
  opts: AutoLaunchRuntimeOptions
): Promise<AutoLaunchStatus> {
  const mode = detectAutoLaunchMode(opts);
  if (mode === 'dev') {
    return { mode: 'dev', supported: false, enabled: false, state: 'unsupported' };
  }
  if (mode === 'store') {
    return invokeStoreStartupTask('status');
  }
  const persistentExe = resolvePersistentExecPath(opts.execPath, opts.env);
  const { status } = await queryRegistryAutoLaunch(persistentExe);
  return status;
}

export async function applyAutoLaunch(
  enabled: boolean,
  opts: AutoLaunchRuntimeOptions
): Promise<AutoLaunchStatus> {
  const mode = detectAutoLaunchMode(opts);
  if (mode === 'dev') {
    return { mode: 'dev', supported: false, enabled, state: 'unsupported' };
  }
  if (mode === 'store') {
    return invokeStoreStartupTask(enabled ? 'enable' : 'disable');
  }
  const persistentExe = resolvePersistentExecPath(opts.execPath, opts.env);
  return applyRegistryAutoLaunch(enabled, persistentExe);
}

export async function reconcileAutoLaunchOnBoot(
  savedEnabled: boolean,
  opts: AutoLaunchRuntimeOptions
): Promise<{ status: AutoLaunchStatus; syncedEnabled: boolean; shouldPersistSetting: boolean }> {
  const mode = detectAutoLaunchMode(opts);
  if (mode === 'dev') {
    return {
      status: { mode: 'dev', supported: false, enabled: savedEnabled, state: 'unsupported' },
      syncedEnabled: savedEnabled,
      shouldPersistSetting: false,
    };
  }

  if (mode === 'store') {
    const current = await invokeStoreStartupTask('status');
    // Respect explicit Windows Settings / Task Manager disable
    if (current.state === 'disabled-by-user' || current.state === 'disabled-by-policy') {
      return {
        status: current,
        syncedEnabled: false,
        shouldPersistSetting: savedEnabled !== false,
      };
    }
    if (current.state === 'enabled' && !savedEnabled) {
      return {
        status: current,
        syncedEnabled: true,
        shouldPersistSetting: true,
      };
    }
    if (savedEnabled && current.state === 'disabled') {
      const applied = await invokeStoreStartupTask('enable');
      return {
        status: applied,
        syncedEnabled: applied.enabled,
        shouldPersistSetting: applied.enabled !== savedEnabled,
      };
    }
    return {
      status: current,
      syncedEnabled: current.state === 'unsupported' ? savedEnabled : current.enabled,
      shouldPersistSetting: false,
    };
  }

  // Registry mode (NSIS / Portable)
  const persistentExe = resolvePersistentExecPath(opts.execPath, opts.env);
  const { status, needsSelfHeal } = await queryRegistryAutoLaunch(persistentExe);

  // If user manually disabled the entry in Windows Task Manager, always respect it
  if (status.state === 'disabled-by-user') {
    if (needsSelfHeal) {
      // Remove stale legacy Run value without re-enabling startup
      await applyRegistryAutoLaunch(false, persistentExe).catch(() => {});
    }
    return {
      status,
      syncedEnabled: false,
      shouldPersistSetting: savedEnabled !== false,
    };
  }

  // If saved setting is ON, ensure Run entry points to the current persistent exe and is approved
  if (savedEnabled) {
    if (!status.enabled || needsSelfHeal) {
      const healed = await applyRegistryAutoLaunch(true, persistentExe);
      return {
        status: healed,
        syncedEnabled: healed.enabled,
        shouldPersistSetting: false,
      };
    }
    return { status, syncedEnabled: true, shouldPersistSetting: false };
  }

  // Saved setting is OFF, but Windows Run entry is active -> reflect reality if valid
  if (status.enabled) {
    return { status, syncedEnabled: true, shouldPersistSetting: true };
  }

  return { status, syncedEnabled: false, shouldPersistSetting: false };
}
