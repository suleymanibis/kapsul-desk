import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDataDir } from './storageService';

const execFileAsync = promisify(execFile);

export interface WindowsTaskbarIdentityOptions {
  hwndDecimal: string;
  icoPath: string;
  aumid: string;
  displayName: string;
  relaunchCommand?: string;
  isStorePackage: boolean;
  isPackaged: boolean;
}

const WIN32_TASKBAR_CS = `
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class KapsulTaskbarIconWin32 {
    const uint IMAGE_ICON = 1;
    const uint LR_LOADFROMFILE = 0x0010;
    const uint WM_SETICON = 0x0080;
    const int ICON_SMALL = 0;
    const int ICON_BIG = 1;
    const int GCLP_HICON = -14;
    const int GCLP_HICONSM = -34;
    const int SM_CXICON = 11;
    const int SM_CYICON = 12;
    const int SM_CXSMICON = 49;
    const int SM_CYSMICON = 50;
    const int GPS_READWRITE = 0x2;

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    struct PROPERTYKEY {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct PROPVARIANT {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr pwszVal;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
        int Commit();
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadImageW(IntPtr hInst, string lpszName, uint uType, int cxDesired, int cyDesired, uint fuLoad);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessageW(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", EntryPoint = "SetClassLongPtrW")]
    static extern IntPtr SetClassLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll", EntryPoint = "SetClassLongW")]
    static extern IntPtr SetClassLong32(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll")]
    static extern bool IsWindow(IntPtr hWnd);

    [DllImport("shell32.dll")]
    static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid riid, out IPropertyStore propertyStore);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHGetPropertyStoreFromParsingName(string pszPath, IntPtr pbc, int flags, ref Guid riid, out IPropertyStore ppv);

    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PROPVARIANT pvar);

    static IntPtr SetClassLongPtrCompat(IntPtr hWnd, int nIndex, IntPtr val) {
        if (IntPtr.Size == 8) return SetClassLongPtr64(hWnd, nIndex, val);
        return SetClassLong32(hWnd, nIndex, val);
    }

    static void SetStringProp(IPropertyStore store, Guid fmtid, uint pid, string value) {
        if (string.IsNullOrEmpty(value)) return;
        var key = new PROPERTYKEY { fmtid = fmtid, pid = pid };
        var pv = new PROPVARIANT { vt = 31, pwszVal = Marshal.StringToCoTaskMemUni(value) };
        try {
            store.SetValue(ref key, ref pv);
        } finally {
            PropVariantClear(ref pv);
        }
    }

    public static string Apply(long hwndValue, string icoPath, string aumid, string displayName, string relaunchCmd, bool isStore, bool syncShortcut) {
        IntPtr hwnd = new IntPtr(hwndValue);
        if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return "NO_WINDOW";

        bool iconApplied = false;
        if (!string.IsNullOrEmpty(icoPath) && File.Exists(icoPath)) {
            int cxBig = Math.Max(32, GetSystemMetrics(SM_CXICON));
            int cyBig = Math.Max(32, GetSystemMetrics(SM_CYICON));
            int cxSmall = Math.Max(16, GetSystemMetrics(SM_CXSMICON));
            int cySmall = Math.Max(16, GetSystemMetrics(SM_CYSMICON));

            IntPtr hBig = LoadImageW(IntPtr.Zero, icoPath, IMAGE_ICON, cxBig, cyBig, LR_LOADFROMFILE);
            IntPtr hSmall = LoadImageW(IntPtr.Zero, icoPath, IMAGE_ICON, cxSmall, cySmall, LR_LOADFROMFILE);

            if (hBig != IntPtr.Zero) {
                SendMessageW(hwnd, WM_SETICON, new IntPtr(ICON_BIG), hBig);
                SetClassLongPtrCompat(hwnd, GCLP_HICON, hBig);
                iconApplied = true;
            }
            if (hSmall != IntPtr.Zero) {
                SendMessageW(hwnd, WM_SETICON, new IntPtr(ICON_SMALL), hSmall);
                SetClassLongPtrCompat(hwnd, GCLP_HICONSM, hSmall);
                iconApplied = true;
            }
        }

        bool propApplied = false;
        if (!isStore) {
            Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
            Guid pkeyAppUserModel = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
            IPropertyStore store;
            if (SHGetPropertyStoreForWindow(hwnd, ref iid, out store) == 0 && store != null) {
                try {
                    if (!string.IsNullOrEmpty(aumid)) {
                        SetStringProp(store, pkeyAppUserModel, 5, aumid);
                    }
                    if (!string.IsNullOrEmpty(icoPath) && File.Exists(icoPath)) {
                        SetStringProp(store, pkeyAppUserModel, 3, icoPath + ",0");
                    }
                    if (!string.IsNullOrEmpty(displayName)) {
                        SetStringProp(store, pkeyAppUserModel, 4, displayName);
                    }
                    if (!string.IsNullOrEmpty(relaunchCmd)) {
                        SetStringProp(store, pkeyAppUserModel, 2, relaunchCmd);
                    }
                    store.Commit();
                    propApplied = true;
                } finally {
                    Marshal.ReleaseComObject(store);
                }
            }

            if (syncShortcut && !string.IsNullOrEmpty(aumid)) {
                try {
                    string userStartMenu = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                        "Kapsul.lnk"
                    );
                    if (File.Exists(userStartMenu)) {
                        IPropertyStore lnkStore;
                        if (SHGetPropertyStoreFromParsingName(userStartMenu, IntPtr.Zero, GPS_READWRITE, ref iid, out lnkStore) == 0 && lnkStore != null) {
                            try {
                                SetStringProp(lnkStore, pkeyAppUserModel, 5, aumid);
                                lnkStore.Commit();
                            } finally {
                                Marshal.ReleaseComObject(lnkStore);
                            }
                        }
                    }
                } catch {
                    // non-fatal if shortcut is read-only or locked
                }
            }
        }

        return (iconApplied ? "ICON_OK" : "ICON_SKIP") + "|" + (propApplied ? "PROP_OK" : "PROP_SKIP");
    }
}
`;

const DLL_HASH = crypto.createHash('sha1').update(WIN32_TASKBAR_CS).digest('hex').slice(0, 10);

export function resolveWindowsAumid(isPackaged: boolean): string {
  return isPackaged ? 'com.kapsul.desk' : 'com.kapsul.desk.dev';
}

export function buildRelaunchCommand(isPackaged: boolean, execPath: string, appPath?: string): string {
  const cleanExec = (execPath || '').trim();
  if (!cleanExec) return '';
  if (isPackaged) {
    return `"${cleanExec}"`;
  }
  const cleanApp = (appPath || '').trim();
  return cleanApp ? `"${cleanExec}" "${cleanApp}"` : `"${cleanExec}"`;
}

export function registerWindowsAppUserModelRegistry(opts: {
  aumid: string;
  displayName: string;
  icoPath: string;
  isStorePackage: boolean;
}): void {
  if (process.platform !== 'win32' || opts.isStorePackage) return;
  if (process.env.KAPSUL_SMOKE_TEST === '1') return;
  if (!opts.aumid || !opts.icoPath) return;

  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${opts.aumid}`;
  execFile('reg.exe', ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', opts.displayName, '/f'], { windowsHide: true }, () => {});
  execFile('reg.exe', ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', opts.icoPath, '/f'], { windowsHide: true }, () => {});
}

let cachedDllPath: string | null = null;
let ensureDllPromise: Promise<string | null> | null = null;

async function ensureCompiledDll(): Promise<string | null> {
  if (cachedDllPath) return cachedDllPath;
  if (ensureDllPromise) return ensureDllPromise;

  ensureDllPromise = (async () => {
    try {
      const cacheDir = path.join(getDataDir(), 'native-cache');
      await fs.mkdir(cacheDir, { recursive: true });
      const dllPath = path.join(cacheDir, `kapsul-taskbar-icon-${DLL_HASH}.dll`);
      try {
        await fs.access(dllPath);
        cachedDllPath = dllPath;
        return dllPath;
      } catch {
        // compile once
      }

      const csPath = path.join(cacheDir, `kapsul-taskbar-icon-${DLL_HASH}.cs`);
      await fs.writeFile(csPath, WIN32_TASKBAR_CS, 'utf-8');
      const psCmd = `Add-Type -Path '${csPath.replace(/'/g, "''")}' -OutputAssembly '${dllPath.replace(/'/g, "''")}' -OutputType Library -ErrorAction Stop`;
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
        { timeout: 15000, windowsHide: true }
      );
      cachedDllPath = dllPath;
      return dllPath;
    } catch {
      return null;
    } finally {
      ensureDllPromise = null;
    }
  })();

  return ensureDllPromise;
}

function escapePsSingle(value: string): string {
  return value.replace(/'/g, "''");
}

export async function applyWindowsTaskbarIdentity(opts: WindowsTaskbarIdentityOptions): Promise<string> {
  if (process.platform !== 'win32') return 'SKIP_PLATFORM';
  if (process.env.KAPSUL_SMOKE_TEST === '1') return 'SKIP_SMOKE';
  if (!/^\d+$/.test(opts.hwndDecimal) || opts.hwndDecimal === '0') return 'SKIP_HWND';

  try {
    const dllPath = await ensureCompiledDll();
    if (!dllPath) return 'SKIP_DLL';

    const psCmd = [
      `Add-Type -Path '${escapePsSingle(dllPath)}'`,
      `[KapsulTaskbarIconWin32]::Apply([int64]${opts.hwndDecimal}, '${escapePsSingle(opts.icoPath)}', '${escapePsSingle(opts.aumid)}', '${escapePsSingle(opts.displayName)}', '${escapePsSingle(opts.relaunchCommand || '')}', $${opts.isStorePackage ? 'true' : 'false'}, $${opts.isPackaged ? 'true' : 'false'})`,
    ].join('; ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 8000, windowsHide: true }
    );
    return stdout.trim() || 'OK';
  } catch {
    return 'ERROR';
  }
}
