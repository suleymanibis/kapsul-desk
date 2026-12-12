import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveShortcutTargetsBatch } from './shortcutResolver';

const execFileAsync = promisify(execFile);

const GENERIC_WRAPPERS = new Set([
  'update',
  'updater',
  'launcher',
  'bootstrapper',
  'cmd',
  'powershell',
  'pwsh',
  'explorer',
  'rundll32',
  'msiexec',
  'wscript',
  'cscript',
  'conhost',
  'svchost',
  'javaw',
  'java',
]);

const KNOWN_APP_NAME_PROCESS_HINTS: Array<{ pattern: RegExp; procs: string[] }> = [
  { pattern: /visual studio code|vs\s?code/i, procs: ['Code'] },
  { pattern: /google chrome/i, procs: ['chrome'] },
  { pattern: /microsoft edge/i, procs: ['msedge'] },
  { pattern: /mozilla firefox|firefox/i, procs: ['firefox'] },
  { pattern: /opera gx/i, procs: ['opera'] },
  { pattern: /\bbrave\b/i, procs: ['brave'] },
  { pattern: /\bdiscord\b/i, procs: ['Discord'] },
  { pattern: /\bspotify\b/i, procs: ['Spotify'] },
  { pattern: /\btelegram\b/i, procs: ['Telegram'] },
  { pattern: /\bwhatsapp\b/i, procs: ['WhatsApp'] },
  { pattern: /\bslack\b/i, procs: ['slack'] },
  { pattern: /\bsteam\b/i, procs: ['steam'] },
  { pattern: /\bobsidian\b/i, procs: ['Obsidian'] },
  { pattern: /\bnotion\b/i, procs: ['Notion'] },
  { pattern: /\bfigma\b/i, procs: ['Figma'] },
  { pattern: /docker desktop/i, procs: ['Docker Desktop'] },
  { pattern: /windows terminal/i, procs: ['WindowsTerminal'] },
  { pattern: /\bpostman\b/i, procs: ['Postman'] },
  { pattern: /\bcursor\b/i, procs: ['Cursor'] },
  { pattern: /intellij/i, procs: ['idea64'] },
  { pattern: /pycharm/i, procs: ['pycharm64'] },
  { pattern: /webstorm/i, procs: ['webstorm64'] },
];

export function extractProcessCandidates(opts: {
  launchTarget: string;
  launchType: string;
  appName?: string;
  resolvedTarget?: string;
}): string[] {
  const candidates = new Set<string>();
  const target = (opts.resolvedTarget || opts.launchTarget || '').trim();

  if (target && /\.exe$/i.test(target)) {
    const base = path.basename(target, path.extname(target)).trim();
    if (base && !GENERIC_WRAPPERS.has(base.toLowerCase())) {
      candidates.add(base);
    }
  }

  const name = (opts.appName || '').trim();
  if (name) {
    for (const hint of KNOWN_APP_NAME_PROCESS_HINTS) {
      if (hint.pattern.test(name)) {
        for (const p of hint.procs) candidates.add(p);
      }
    }
    // Single clean word app name fallback (e.g. "Notepad++", "Blender", "VLC")
    if (candidates.size === 0) {
      const compact = name.replace(/\s+\d[\d.]*.*$/, '').trim();
      if (/^[a-z0-9._+-]{3,32}$/i.test(compact) && !GENERIC_WRAPPERS.has(compact.toLowerCase())) {
        candidates.add(compact);
      }
    }
  }

  return Array.from(candidates).slice(0, 4);
}

const FOCUS_CS = `
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class KapsulWindowActivator {
    const int SW_RESTORE = 9;
    const int SW_SHOW = 5;

    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();

    static void ForceForeground(IntPtr hWnd) {
        if (IsIconic(hWnd)) {
            ShowWindow(hWnd, SW_RESTORE);
        } else {
            ShowWindow(hWnd, SW_SHOW);
        }
        IntPtr fg = GetForegroundWindow();
        uint dummy;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
        uint myThread = GetCurrentThreadId();
        bool attached = false;
        if (fgThread != 0 && fgThread != myThread) {
            attached = AttachThreadInput(myThread, fgThread, true);
        }
        BringWindowToTop(hWnd);
        SetForegroundWindow(hWnd);
        if (attached) {
            AttachThreadInput(myThread, fgThread, false);
        }
    }

    public static string FocusAny(string[] procNames) {
        foreach (string rawName in procNames) {
            if (string.IsNullOrWhiteSpace(rawName)) continue;
            Process[] procs;
            try {
                procs = Process.GetProcessesByName(rawName.Trim());
            } catch {
                continue;
            }
            if (procs == null || procs.Length == 0) continue;

            // First try MainWindowHandle directly
            foreach (Process p in procs) {
                try {
                    if (p.MainWindowHandle != IntPtr.Zero && IsWindowVisible(p.MainWindowHandle)) {
                        ForceForeground(p.MainWindowHandle);
                        return p.ProcessName + "|" + (p.MainWindowTitle ?? "");
                    }
                } catch {}
            }

            // Fallback: enumerate visible top-level windows belonging to any matching PID
            var pidSet = new System.Collections.Generic.HashSet<uint>();
            foreach (Process p in procs) {
                try { pidSet.Add((uint)p.Id); } catch {}
            }

            IntPtr matchedHwnd = IntPtr.Zero;
            string matchedTitle = "";
            EnumWindows((hWnd, lParam) => {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (!pidSet.Contains(pid)) return true;
                if (!IsWindowVisible(hWnd)) return true;
                int len = GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                var sb = new StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                matchedHwnd = hWnd;
                matchedTitle = sb.ToString();
                return false;
            }, IntPtr.Zero);

            if (matchedHwnd != IntPtr.Zero) {
                ForceForeground(matchedHwnd);
                return rawName.Trim() + "|" + matchedTitle;
            }
        }
        return "";
    }
}
`;

export async function tryFocusRunningAppWindow(opts: {
  launchTarget: string;
  launchType: string;
  appName?: string;
}): Promise<{ focused: boolean; processName?: string; windowTitle?: string }> {
  let resolvedTarget = opts.launchTarget;
  if (/\.lnk$/i.test(opts.launchTarget)) {
    try {
      const map = await resolveShortcutTargetsBatch([opts.launchTarget]);
      const lowerTarget = opts.launchTarget.toLowerCase();
      let target = map.get(opts.launchTarget) ?? map.get(lowerTarget);
      if (!target) {
        for (const [k, v] of map.entries()) {
          if (k.toLowerCase() === lowerTarget) {
            target = v;
            break;
          }
        }
      }
      if (target) resolvedTarget = target;
    } catch {
      // keep raw launchTarget
    }
  }

  const candidates = extractProcessCandidates({
    launchTarget: opts.launchTarget,
    launchType: opts.launchType,
    appName: opts.appName,
    resolvedTarget,
  });
  if (candidates.length === 0) return { focused: false };

  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$src = @'
${FOCUS_CS}
'@
if (-not ('KapsulWindowActivator' -as [type])) {
  Add-Type -TypeDefinition $src -Language CSharp
}
$names = @($env:KAPSUL_PROC_NAMES -split ';;')
$res = [KapsulWindowActivator]::FocusAny($names)
Write-Output $res
`;

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        timeout: 4500,
        maxBuffer: 512 * 1024,
        windowsHide: true,
        env: { ...process.env, KAPSUL_PROC_NAMES: candidates.join(';;') },
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) return { focused: false };
    const [processName, ...rest] = trimmed.split('|');
    return {
      focused: true,
      processName: processName || candidates[0],
      windowTitle: rest.join('|'),
    };
  } catch {
    return { focused: false };
  }
}
