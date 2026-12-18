import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DesktopGroupRect } from '../../shared/types';
import { getDataDir } from './storageService';

/**
 * Pure helper converting CSS-pixel group bounding boxes into a physical-pixel
 * stdin command for the persistent Win32 SetWindowRgn bridge.
 */
export function formatRegionCommand(rects: DesktopGroupRect[], scaleFactor = 1): string {
  const s = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const valid = rects.filter((r) => r.width > 0 && r.height > 0);
  if (valid.length === 0) return 'RGN EMPTY';
  const parts = valid.map((r) => {
    const x = Math.max(0, Math.round(r.x * s));
    const y = Math.max(0, Math.round(r.y * s));
    const w = Math.max(1, Math.round(r.width * s));
    const h = Math.max(1, Math.round(r.height * s));
    const rad = Math.max(0, Math.round((r.radius ?? 14) * s));
    return `${x},${y},${w},${h},${rad}`;
  });
  return `RGN ${parts.join(';')}`;
}

export function extractNativeHwndDecimal(handleBuffer: Buffer): string {
  if (handleBuffer.length >= 8) {
    return handleBuffer.readBigUInt64LE(0).toString();
  }
  return handleBuffer.readUInt32LE(0).toString();
}

const BRIDGE_CS_SOURCE = `
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class KapsulOverlayWin32 {
    const int GWL_STYLE = -16;
    const int GWL_HWNDPARENT = -8;
    const int GWL_EXSTYLE = -20;
    const long WS_EX_TOPMOST    = 0x00000008L;
    const long WS_EX_TOOLWINDOW = 0x00000080L;
    const long WS_EX_APPWINDOW  = 0x00040000L;
    const long WS_EX_NOACTIVATE = 0x08000000L;
    const int DWMWA_CLOAKED = 14;

    static readonly IntPtr HWND_TOP = IntPtr.Zero;
    static readonly IntPtr HWND_BOTTOM = new IntPtr(1);
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_NOACTIVATE = 0x0010;
    const uint SWP_SHOWWINDOW = 0x0040;
    const uint SWP_FRAMECHANGED = 0x0020;
    const int RGN_OR = 2;
    const uint GW_HWNDPREV = 3;

    const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
    const uint EVENT_SYSTEM_CAPTURESTART = 0x0008;
    const uint EVENT_SYSTEM_SWITCHEND  = 0x0015;
    const uint EVENT_SYSTEM_MINIMIZESTART = 0x0016;
    const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
    const uint WINEVENT_OUTOFCONTEXT = 0x0000;

    delegate void WinEventDelegate(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("user32.dll")]
    static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

    [DllImport("gdi32.dll")]
    static extern IntPtr CreateRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect);

    [DllImport("gdi32.dll")]
    static extern IntPtr CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse);

    [DllImport("gdi32.dll")]
    static extern int CombineRgn(IntPtr hrgnDest, IntPtr hrgnSrc1, IntPtr hrgnSrc2, int fnCombineMode);

    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr hObject);

    [DllImport("user32.dll")]
    static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventDelegate lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

    [DllImport("user32.dll")]
    static extern bool UnhookWinEvent(IntPtr hWinEventHook);

    [StructLayout(LayoutKind.Sequential)]
    struct MSG {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
    }

    [DllImport("user32.dll")]
    static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

    [DllImport("user32.dll")]
    static extern bool TranslateMessage(ref MSG lpMsg);

    [DllImport("user32.dll")]
    static extern IntPtr DispatchMessage(ref MSG lpMsg);

    [DllImport("user32.dll")]
    static extern bool PostThreadMessage(uint idThread, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll")]
    static extern uint GetCurrentThreadId();

    static IntPtr _targetHwnd = IntPtr.Zero;
    static IntPtr _desktopHostHwnd = IntPtr.Zero;
    static WinEventDelegate _hookDelegate;
    static uint _pumpThreadId = 0;
    static readonly object _winLock = new object();
    static int _repinGen = 0;

    static string GetWindowClass(IntPtr h) {
        if (h == IntPtr.Zero) return "";
        var sb = new StringBuilder(64);
        GetClassName(h, sb, sb.Capacity);
        return sb.ToString();
    }

    static IntPtr FindDesktopShellHost() {
        IntPtr progman = FindWindow("Progman", null);
        if (progman != IntPtr.Zero && FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) {
            return progman;
        }
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) => {
            if (FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found != IntPtr.Zero ? found : progman;
    }

    static void EnsureDesktopOwner() {
        if (_targetHwnd == IntPtr.Zero || !IsWindow(_targetHwnd)) return;
        IntPtr host = FindDesktopShellHost();
        if (host != IntPtr.Zero && IsWindow(host)) {
            if (_desktopHostHwnd != host) {
                _desktopHostHwnd = host;
                SetWindowLongPtr64(_targetHwnd, GWL_HWNDPARENT, host);
            }
        }
    }

    static bool IsWindowCloaked(IntPtr hWnd) {
        int cloaked = 0;
        if (DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int))) == 0) {
            return cloaked != 0;
        }
        return false;
    }

    static bool IsShellOrSystemHelperClass(string cls) {
        if (string.IsNullOrEmpty(cls)) return true;
        return cls == "Progman"
            || cls == "WorkerW"
            || cls == "Shell_TrayWnd"
            || cls == "Shell_SecondaryTrayWnd"
            || cls == "NotifyIconOverflowWindow"
            || cls == "EdgeUiInputTopWndClass"
            || cls == "ForegroundStaging"
            || cls == "ApplicationManager_DesktopShellWindow"
            || cls == "Windows.UI.Core.CoreWindow"
            || cls == "DV2ControlHost"
            || cls == "MsgrIMEWindowClass"
            || cls == "SysShadow";
    }

    static bool IsNormalVisibleAppWindow(IntPtr hWnd) {
        if (hWnd == IntPtr.Zero || hWnd == _targetHwnd || hWnd == _desktopHostHwnd) return false;
        if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return false;
        long exStyle = GetWindowLongPtr64(hWnd, GWL_EXSTYLE).ToInt64();
        if ((exStyle & WS_EX_TOPMOST) != 0) return false;
        if ((exStyle & WS_EX_TOOLWINDOW) != 0) return false;
        if (IsWindowCloaked(hWnd)) return false;
        string cls = GetWindowClass(hWnd);
        if (IsShellOrSystemHelperClass(cls)) return false;
        RECT r;
        if (!GetWindowRect(hWnd, out r)) return false;
        if ((r.Right - r.Left) < 20 || (r.Bottom - r.Top) < 20) return false;
        return true;
    }

    static void SetNoActivateStyle(bool noActivate) {
        lock (_winLock) {
            if (_targetHwnd == IntPtr.Zero || !IsWindow(_targetHwnd)) return;
            EnsureDesktopOwner();
            long exStyle = GetWindowLongPtr64(_targetHwnd, GWL_EXSTYLE).ToInt64();
            exStyle = (exStyle | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW & ~WS_EX_TOPMOST;
            if (noActivate) {
                exStyle |= WS_EX_NOACTIVATE;
            } else {
                exStyle &= ~WS_EX_NOACTIVATE;
            }
            SetWindowLongPtr64(_targetHwnd, GWL_EXSTYLE, new IntPtr(exStyle));
            PinToBottom();
        }
    }

    static void PinToBottom() {
        lock (_winLock) {
            if (_targetHwnd == IntPtr.Zero || !IsWindow(_targetHwnd)) return;
            EnsureDesktopOwner();
            if (IsIconic(_targetHwnd) || !IsWindowVisible(_targetHwnd)) {
                ShowWindow(_targetHwnd, 4); // SW_SHOWNOACTIVATE
            }

            // Walk top-level Z-order (top -> bottom) to determine two exact facts:
            // 1. bottomNormalApp: lowest visible, non-minimized, non-topmost application window.
            // 2. desktopRaisedAboveApps: true ONLY during Win+D / Show Desktop when Windows raises
            //    Progman/WorkerW above all normal app windows.
            IntPtr bottomNormalApp = IntPtr.Zero;
            int targetOrder = -1;
            int desktopOrder = -1;
            int lastAppOrder = -1;
            int firstAppOrder = -1;
            int idx = 0;

            EnumWindows((hWnd, lParam) => {
                if (hWnd == _targetHwnd) {
                    targetOrder = idx;
                } else if (hWnd == _desktopHostHwnd) {
                    desktopOrder = idx;
                } else if (IsNormalVisibleAppWindow(hWnd)) {
                    if (firstAppOrder < 0) firstAppOrder = idx;
                    lastAppOrder = idx;
                    bottomNormalApp = hWnd;
                }
                idx++;
                return true;
            }, IntPtr.Zero);

            bool desktopRaisedAboveApps =
                desktopOrder >= 0 && (firstAppOrder < 0 || desktopOrder < firstAppOrder);

            // Case 1: Normal state — at least one normal app window is visible above the Desktop.
            // Insert strictly AFTER bottomNormalApp so desktop groups can NEVER appear above ANY
            // application window (including during screenshots, Snipping Tool, or Kapsul focus changes).
            if (bottomNormalApp != IntPtr.Zero && !desktopRaisedAboveApps) {
                if (targetOrder >= 0 && lastAppOrder >= 0 && targetOrder > lastAppOrder && (desktopOrder < 0 || targetOrder < desktopOrder)) {
                    return;
                }
                SetWindowPos(_targetHwnd, bottomNormalApp, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                return;
            }

            // Case 2: Genuine Show Desktop / Win+D (no normal apps above Desktop shell host).
            // Position strictly directly above _desktopHostHwnd so groups remain visible on bare Desktop.
            if (_desktopHostHwnd != IntPtr.Zero && IsWindow(_desktopHostHwnd)) {
                IntPtr aboveHost = GetWindow(_desktopHostHwnd, GW_HWNDPREV);
                if (aboveHost == _targetHwnd) {
                    return;
                }
                // Never insert directly after a topmost window unless genuinely in Show Desktop with no non-topmost peer
                if (aboveHost != IntPtr.Zero) {
                    long aboveEx = GetWindowLongPtr64(aboveHost, GWL_EXSTYLE).ToInt64();
                    if ((aboveEx & WS_EX_TOPMOST) == 0) {
                        SetWindowPos(_targetHwnd, aboveHost, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                        return;
                    }
                }
                if (desktopRaisedAboveApps) {
                    SetWindowPos(_targetHwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                    return;
                }
            }
            SetWindowPos(_targetHwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    static void ScheduleDelayedRepin(int delayMs) {
        int gen = Interlocked.Increment(ref _repinGen);
        ThreadPool.QueueUserWorkItem(_ => {
            Thread.Sleep(delayMs);
            if (Volatile.Read(ref _repinGen) != gen) return;
            lock (_winLock) {
                if (_targetHwnd != IntPtr.Zero && IsWindow(_targetHwnd)) {
                    EnsureDesktopOwner();
                    if (IsIconic(_targetHwnd) || !IsWindowVisible(_targetHwnd)) {
                        ShowWindow(_targetHwnd, 4);
                    }
                    PinToBottom();
                }
            }
        });
    }

    static void ApplyRegionSpec(string spec) {
        lock (_winLock) {
            if (_targetHwnd == IntPtr.Zero || !IsWindow(_targetHwnd)) return;
            if (spec == "FULL") {
                SetWindowRgn(_targetHwnd, IntPtr.Zero, true);
                PinToBottom();
                return;
            }
            if (spec == "EMPTY" || string.IsNullOrWhiteSpace(spec)) {
                IntPtr empty = CreateRectRgn(0, 0, 0, 0);
                if (SetWindowRgn(_targetHwnd, empty, true) == 0) {
                    DeleteObject(empty);
                }
                return;
            }

            IntPtr combined = CreateRectRgn(0, 0, 0, 0);
            string[] parts = spec.Split(';');
            foreach (string part in parts) {
                if (string.IsNullOrWhiteSpace(part)) continue;
                string[] nums = part.Split(',');
                if (nums.Length < 4) continue;
                int x, y, w, h, rad = 14;
                if (!int.TryParse(nums[0], out x)) continue;
                if (!int.TryParse(nums[1], out y)) continue;
                if (!int.TryParse(nums[2], out w)) continue;
                if (!int.TryParse(nums[3], out h)) continue;
                if (nums.Length >= 5) int.TryParse(nums[4], out rad);
                if (w <= 0 || h <= 0) continue;

                IntPtr box = rad > 0
                    ? CreateRoundRectRgn(x, y, x + w + 1, y + h + 1, rad * 2, rad * 2)
                    : CreateRectRgn(x, y, x + w, y + h);
                CombineRgn(combined, combined, box, RGN_OR);
                DeleteObject(box);
            }
            // OS takes ownership of 'combined' only when SetWindowRgn returns non-zero
            if (SetWindowRgn(_targetHwnd, combined, true) == 0) {
                DeleteObject(combined);
            }
            PinToBottom();
        }
    }

    public static void Run(long hwndLong) {
        _targetHwnd = new IntPtr(hwndLong);
        if (!IsWindow(_targetHwnd)) return;

        // 1. Attach owner to Desktop SHELLDLL_DefView host (Progman/WorkerW) & mark tool window
        EnsureDesktopOwner();
        SetNoActivateStyle(true);

        _pumpThreadId = GetCurrentThreadId();

        // 2. Event-driven WinEventHook: survives bottom-right Show Desktop button, Win+D,
        //    Alt+Tab, and window minimize storms while staying strictly beneath normal apps.
        _hookDelegate = (hHook, evType, hwnd, idObj, idChild, thread, time) => {
            if (_targetHwnd == IntPtr.Zero || !IsWindow(_targetHwnd)) return;
            if (evType == EVENT_SYSTEM_FOREGROUND) {
                string cls = GetWindowClass(hwnd);
                if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd") {
                    EnsureDesktopOwner();
                    ShowWindow(_targetHwnd, 4); // SW_SHOWNOACTIVATE
                    PinToBottom();
                    ScheduleDelayedRepin(65);
                } else {
                    PinToBottom();
                    ScheduleDelayedRepin(55);
                }
            } else if (evType == EVENT_SYSTEM_SWITCHEND || evType == EVENT_SYSTEM_MINIMIZESTART || evType == EVENT_SYSTEM_MINIMIZEEND || evType == EVENT_SYSTEM_CAPTURESTART) {
                if (IsIconic(_targetHwnd) || !IsWindowVisible(_targetHwnd)) {
                    ShowWindow(_targetHwnd, 4); // SW_SHOWNOACTIVATE
                }
                PinToBottom();
                if (evType == EVENT_SYSTEM_MINIMIZESTART || evType == EVENT_SYSTEM_MINIMIZEEND) {
                    ScheduleDelayedRepin(65);
                }
            }
        };
        IntPtr hFg = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _hookDelegate, 0, 0, WINEVENT_OUTOFCONTEXT);
        IntPtr hCap = SetWinEventHook(EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_CAPTURESTART, IntPtr.Zero, _hookDelegate, 0, 0, WINEVENT_OUTOFCONTEXT);
        IntPtr hSw = SetWinEventHook(EVENT_SYSTEM_SWITCHEND, EVENT_SYSTEM_SWITCHEND, IntPtr.Zero, _hookDelegate, 0, 0, WINEVENT_OUTOFCONTEXT);
        IntPtr hMinStart = SetWinEventHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZESTART, IntPtr.Zero, _hookDelegate, 0, 0, WINEVENT_OUTOFCONTEXT);
        IntPtr hMinEnd = SetWinEventHook(EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZEEND, IntPtr.Zero, _hookDelegate, 0, 0, WINEVENT_OUTOFCONTEXT);

        // 3. Stdin command reader on background thread (<1ms per command)
        Thread reader = new Thread(() => {
            try {
                string line;
                while ((line = Console.ReadLine()) != null) {
                    string trimmed = line.Trim();
                    if (trimmed == "QUIT") break;
                    if (trimmed == "BOTTOM") {
                        PinToBottom();
                    } else if (trimmed == "FOCUSABLE 1") {
                        SetNoActivateStyle(false);
                        SetForegroundWindow(_targetHwnd);
                        PinToBottom();
                    } else if (trimmed == "FOCUSABLE 0") {
                        SetNoActivateStyle(true);
                        PinToBottom();
                    } else if (trimmed.StartsWith("RGN ")) {
                        ApplyRegionSpec(trimmed.Substring(4).Trim());
                    }
                }
            } catch {
                // pipe closed
            } finally {
                if (_pumpThreadId != 0) {
                    PostThreadMessage(_pumpThreadId, 0x0012 /* WM_QUIT */, IntPtr.Zero, IntPtr.Zero);
                }
            }
        });
        reader.IsBackground = true;
        reader.Start();

        Console.WriteLine("READY");
        Console.Out.Flush();

        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
            TranslateMessage(ref msg);
            DispatchMessage(ref msg);
        }

        if (hFg != IntPtr.Zero) UnhookWinEvent(hFg);
        if (hCap != IntPtr.Zero) UnhookWinEvent(hCap);
        if (hSw != IntPtr.Zero) UnhookWinEvent(hSw);
        if (hMinStart != IntPtr.Zero) UnhookWinEvent(hMinStart);
        if (hMinEnd != IntPtr.Zero) UnhookWinEvent(hMinEnd);
    }
}
`;

export class DesktopWindowBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private scriptPath: string | null = null;
  private ready = false;
  private pendingCommands: string[] = [];
  private generation = 0;

  public async attach(hwndDecimal: string): Promise<void> {
    this.detach();
    const myGen = ++this.generation;

    const dir = getDataDir();
    await fs.mkdir(dir, { recursive: true });
    if (this.generation !== myGen) return;

    const bridgeHash = crypto.createHash('sha256').update(BRIDGE_CS_SOURCE).digest('hex').slice(0, 10);
    const dllFile = path.join(dir, `kapsul-overlay-bridge-${bridgeHash}.dll`);
    const scriptFile = path.join(dir, `kapsul-overlay-bridge-${crypto.randomBytes(3).toString('hex')}.ps1`);
    this.scriptPath = scriptFile;

    const ps = `
$ErrorActionPreference = 'Stop'
$dllPath = '${dllFile.replace(/'/g, "''")}'
if (-not ('KapsulOverlayWin32' -as [type])) {
  if (Test-Path -LiteralPath $dllPath) {
    try { [void][System.Reflection.Assembly]::LoadFrom($dllPath) } catch {}
  }
}
if (-not ('KapsulOverlayWin32' -as [type])) {
  $src = @'
${BRIDGE_CS_SOURCE}
'@
  try {
    Add-Type -TypeDefinition $src -Language CSharp -OutputAssembly $dllPath
    [void][System.Reflection.Assembly]::LoadFrom($dllPath)
  } catch {
    Add-Type -TypeDefinition $src -Language CSharp
  }
}
[KapsulOverlayWin32]::Run([Int64]$env:KAPSUL_OVERLAY_HWND)
`;

    await fs.writeFile(scriptFile, `\uFEFF${ps}`, 'utf-8');
    if (this.generation !== myGen) {
      void fs.rm(scriptFile, { force: true }).catch(() => {});
      return;
    }

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, KAPSUL_OVERLAY_HWND: hwndDecimal },
      }
    );

    this.proc = child;
    this.ready = false;

    // Drain stderr so OS pipe buffer never stalls the PowerShell bridge
    child.stderr.resume();
    child.on('error', () => {
      if (this.proc === child) {
        this.proc = null;
        this.ready = false;
      }
      void fs.rm(scriptFile, { force: true }).catch(() => {});
    });

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      if (!this.ready && text.includes('READY')) {
        this.ready = true;
        for (const cmd of this.pendingCommands) {
          this.writeLine(cmd);
        }
        this.pendingCommands = [];
      }
    });

    child.on('exit', () => {
      if (this.proc === child) {
        this.proc = null;
        this.ready = false;
      }
      if (this.scriptPath === scriptFile) {
        this.scriptPath = null;
      }
      void fs.rm(scriptFile, { force: true }).catch(() => {});
    });
  }

  private writeLine(line: string): void {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) return;
    if (!this.ready) {
      if (line.startsWith('RGN ')) {
        this.pendingCommands = this.pendingCommands.filter((c) => !c.startsWith('RGN '));
      }
      this.pendingCommands.push(line);
      return;
    }
    try {
      this.proc.stdin.write(`${line}\n`);
    } catch {
      // ignore broken pipe on shutdown
    }
  }

  public setRegions(rects: DesktopGroupRect[], scaleFactor = 1): void {
    this.writeLine(formatRegionCommand(rects, scaleFactor));
  }

  public setFullInteractive(): void {
    this.writeLine('RGN FULL');
  }

  public setFocusable(focusable: boolean): void {
    this.writeLine(focusable ? 'FOCUSABLE 1' : 'FOCUSABLE 0');
  }

  public sendToBottom(): void {
    this.writeLine('BOTTOM');
  }

  public detach(): void {
    this.generation++;
    const child = this.proc;
    this.proc = null;
    this.ready = false;
    this.pendingCommands = [];
    if (child && !child.killed) {
      try {
        if (child.stdin.writable) child.stdin.write('QUIT\n');
      } catch {
        // ignore
      }
      const killTimer = setTimeout(() => {
        try {
          if (!child.killed) child.kill();
        } catch {
          // ignore
        }
      }, 300);
      child.once('exit', () => clearTimeout(killTimer));
    } else if (this.scriptPath) {
      const f = this.scriptPath;
      this.scriptPath = null;
      void fs.rm(f, { force: true }).catch(() => {});
    }
  }
}

export const desktopWindowBridge = new DesktopWindowBridge();
