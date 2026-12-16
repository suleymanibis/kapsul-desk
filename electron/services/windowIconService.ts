import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDataDir } from './storageService';

const execFileAsync = promisify(execFile);

export interface WindowsStartMenuAumidOptions {
  aumid: string;
  execPath: string;
  icoPath: string;
  displayName: string;
  isStorePackage: boolean;
  isPackaged: boolean;
}

const WIN32_SHELL_LINK_CS = `
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class KapsulShellLinkWin32 {
    const uint STGM_READ = 0x00000000;
    const uint STGM_READWRITE = 0x00000002;
    const int SHCNE_ASSOCCHANGED = 0x08000000;
    const uint SHCNF_IDLIST = 0x0000;

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    struct PROPERTYKEY {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    struct PROPVARIANT {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr pwszVal;
    }

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink { }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW {
        int GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);
        int GetIDList(out IntPtr ppidl);
        int SetIDList(IntPtr pidl);
        int GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
        int SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        int GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
        int SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
        int GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
        int SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
        int GetHotkey(out short pwHotkey);
        int SetHotkey(short wHotkey);
        int GetShowCmd(out int piShowCmd);
        int SetShowCmd(int iShowCmd);
        int GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
        int SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
        int SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
        int Resolve(IntPtr hwnd, uint fFlags);
        int SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
    }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010B-0000-0000-C000-000000000046")]
    interface IPersistFile {
        int GetClassID(out Guid pClassID);
        int IsDirty();
        int Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
        int Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, [MarshalAs(UnmanagedType.Bool)] bool fRemember);
        int SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
        int GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
    }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    interface IPropertyStore {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
        int Commit();
    }

    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PROPVARIANT pvar);

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

    static readonly Guid PKEY_APPUSERMODEL_FMTID = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

    static string ReadShortcutAumid(string lnkPath, out string targetPath) {
        targetPath = "";
        object obj = null;
        try {
            obj = new ShellLink();
            var pf = (IPersistFile)obj;
            if (pf.Load(lnkPath, STGM_READ) != 0) return "";
            var sl = (IShellLinkW)obj;
            var sb = new StringBuilder(1024);
            sl.GetPath(sb, sb.Capacity, IntPtr.Zero, 0);
            targetPath = sb.ToString();

            var ps = (IPropertyStore)obj;
            var key = new PROPERTYKEY { fmtid = PKEY_APPUSERMODEL_FMTID, pid = 5 };
            PROPVARIANT pv;
            ps.GetValue(ref key, out pv);
            string aumid = (pv.vt == 31 && pv.pwszVal != IntPtr.Zero) ? Marshal.PtrToStringUni(pv.pwszVal) : "";
            PropVariantClear(ref pv);
            return aumid ?? "";
        } catch {
            return "";
        } finally {
            if (obj != null) Marshal.ReleaseComObject(obj);
        }
    }

    static bool WriteShortcutIdentity(string lnkPath, string targetExe, string iconLocation, string aumid, string displayName) {
        object obj = null;
        try {
            obj = new ShellLink();
            var pf = (IPersistFile)obj;
            var sl = (IShellLinkW)obj;
            bool exists = File.Exists(lnkPath);
            if (exists) {
                pf.Load(lnkPath, STGM_READWRITE);
            }
            if (!string.IsNullOrEmpty(targetExe)) {
                sl.SetPath(targetExe);
                string workDir = Path.GetDirectoryName(targetExe);
                if (!string.IsNullOrEmpty(workDir)) sl.SetWorkingDirectory(workDir);
            }
            if (!string.IsNullOrEmpty(iconLocation)) {
                sl.SetIconLocation(iconLocation, 0);
            }
            if (!string.IsNullOrEmpty(displayName)) {
                sl.SetDescription(displayName);
            }

            var ps = (IPropertyStore)obj;
            var keyId = new PROPERTYKEY { fmtid = PKEY_APPUSERMODEL_FMTID, pid = 5 };
            var pvId = new PROPVARIANT { vt = 31, pwszVal = Marshal.StringToCoTaskMemUni(aumid) };
            try {
                ps.SetValue(ref keyId, ref pvId);
            } finally {
                PropVariantClear(ref pvId);
            }
            ps.Commit();

            int hr = pf.Save(lnkPath, true);
            return hr == 0;
        } catch {
            return false;
        } finally {
            if (obj != null) Marshal.ReleaseComObject(obj);
        }
    }

    public static string ReconcileStartMenuShortcuts(string aumid, string execPath, string icoPath, string displayName) {
        if (string.IsNullOrEmpty(aumid) || string.IsNullOrEmpty(execPath)) return "SKIP";
        bool changed = false;
        int removedStale = 0;

        string userPrograms = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        if (!string.IsNullOrEmpty(userPrograms) && Directory.Exists(userPrograms)) {
            // 1. Remove any stale Electron dev shortcut that hijacked our production AUMID
            try {
                foreach (string lnk in Directory.GetFiles(userPrograms, "*.lnk", SearchOption.TopDirectoryOnly)) {
                    string tgt;
                    string existingAumid = ReadShortcutAumid(lnk, out tgt);
                    bool sameAumid = string.Equals(existingAumid, aumid, StringComparison.OrdinalIgnoreCase);
                    bool pointsToElectron = !string.IsNullOrEmpty(tgt) &&
                        string.Equals(Path.GetFileName(tgt), "electron.exe", StringComparison.OrdinalIgnoreCase);
                    if (sameAumid && pointsToElectron) {
                        try {
                            File.Delete(lnk);
                            removedStale++;
                            changed = true;
                        } catch {
                            // non-fatal
                        }
                    }
                }
            } catch {
                // non-fatal
            }

            // 2. Ensure user Start Menu Kapsul.lnk carries the exact AUMID and icon
            string userKapsulLnk = Path.Combine(userPrograms, "Kapsul.lnk");
            string iconTarget = File.Exists(execPath) ? execPath : icoPath;
            string curTarget = "";
            string curAumid = File.Exists(userKapsulLnk) ? ReadShortcutAumid(userKapsulLnk, out curTarget) : "";
            bool needsUpdate = !File.Exists(userKapsulLnk) ||
                !string.Equals(curAumid, aumid, StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(curTarget, execPath, StringComparison.OrdinalIgnoreCase);

            if (needsUpdate) {
                if (WriteShortcutIdentity(userKapsulLnk, execPath, iconTarget, aumid, displayName)) {
                    changed = true;
                }
            } else if (removedStale > 0 && File.Exists(userKapsulLnk)) {
                try {
                    File.SetLastWriteTimeUtc(userKapsulLnk, DateTime.UtcNow);
                } catch {
                    // non-fatal
                }
            }
        }

        if (changed) {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, IntPtr.Zero, IntPtr.Zero);
        }
        return "OK|stale=" + removedStale + "|changed=" + (changed ? "1" : "0");
    }
}
`;

const DLL_HASH = crypto.createHash('sha1').update(WIN32_SHELL_LINK_CS).digest('hex').slice(0, 10);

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
      const dllPath = path.join(cacheDir, `kapsul-shell-link-${DLL_HASH}.dll`);
      try {
        await fs.access(dllPath);
        cachedDllPath = dllPath;
        return dllPath;
      } catch {
        // compile once
      }

      const csPath = path.join(cacheDir, `kapsul-shell-link-${DLL_HASH}.cs`);
      await fs.writeFile(csPath, WIN32_SHELL_LINK_CS, 'utf-8');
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

/**
 * Ensures the packaged Windows Start Menu shortcut carries our production
 * AppUserModelId and removes any stale dev Electron.lnk hijacking that AUMID
 * in shell:AppsFolder so the Windows 11 Taskbar always binds to Kapsül's icon.
 */
export async function reconcileWindowsStartMenuAumid(
  opts: WindowsStartMenuAumidOptions
): Promise<string> {
  if (process.platform !== 'win32') return 'SKIP_PLATFORM';
  if (process.env.KAPSUL_SMOKE_TEST === '1') return 'SKIP_SMOKE';
  if (opts.isStorePackage || !opts.isPackaged) return 'SKIP_MODE';

  try {
    const dllPath = await ensureCompiledDll();
    if (!dllPath) return 'SKIP_DLL';

    const psCmd = [
      `Add-Type -Path '${escapePsSingle(dllPath)}'`,
      `[KapsulShellLinkWin32]::ReconcileStartMenuShortcuts('${escapePsSingle(opts.aumid)}', '${escapePsSingle(opts.execPath)}', '${escapePsSingle(opts.icoPath)}', '${escapePsSingle(opts.displayName)}')`,
    ].join('; ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 10000, windowsHide: true }
    );
    return stdout.trim() || 'OK';
  } catch {
    return 'ERROR';
  }
}
