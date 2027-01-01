use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::process::Command;

use kapsul_core::{
    SystemDesktopIconId, resolve_visible_system_icon_ids, system_icon_meta,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const HIDE_ICONS_NEW_START_PANEL: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\HideDesktopIcons\NewStartPanel";
const HIDE_ICONS_CLASSIC_START_MENU: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\HideDesktopIcons\ClassicStartMenu";

/// Reads `HKCU\...\HideDesktopIcons\NewStartPanel` (falling back to `ClassicStartMenu`)
/// natively via Win32 Registry API (0 PowerShell).
pub fn read_visible_system_desktop_icons() -> Vec<SystemDesktopIconId> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::ERROR_MORE_DATA;
        use windows::Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD, RegCloseKey, RegEnumValueW, RegOpenKeyExW,
        };
        use windows::core::HSTRING;

        let read_subkey = |subkey: &str| -> HashMap<String, u32> {
            let mut map = HashMap::new();
            unsafe {
                let mut hkey = HKEY::default();
                if RegOpenKeyExW(
                    HKEY_CURRENT_USER,
                    &HSTRING::from(subkey),
                    Some(0),
                    KEY_READ,
                    &mut hkey,
                )
                .is_ok()
                {
                    let mut idx = 0u32;
                    let mut name_buf = [0u16; 128];
                    let mut data = 0u32;
                    loop {
                        let mut name_len = name_buf.len() as u32;
                        let mut val_type = 0u32;
                        let mut data_len = std::mem::size_of::<u32>() as u32;
                        let res = RegEnumValueW(
                            hkey,
                            idx,
                            Some(windows::core::PWSTR(name_buf.as_mut_ptr())),
                            &mut name_len,
                            None,
                            Some(&mut val_type),
                            Some(&mut data as *mut u32 as *mut u8),
                            Some(&mut data_len),
                        );
                        if res == ERROR_MORE_DATA {
                            idx += 1;
                            continue;
                        }
                        if res.is_err() {
                            break;
                        }
                        if val_type == REG_DWORD.0 {
                            let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
                            if name.starts_with('{') && name.ends_with('}') {
                                map.insert(name, data);
                            }
                        }
                        idx += 1;
                    }
                    let _ = RegCloseKey(hkey);
                }
            }
            map
        };

        let mut values = read_subkey(HIDE_ICONS_NEW_START_PANEL);
        if values.is_empty() {
            values = read_subkey(HIDE_ICONS_CLASSIC_START_MENU);
        }
        resolve_visible_system_icon_ids(&values)
    }

    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Hides or shows Windows System Desktop Icons natively in HKCU and triggers an immediate
/// Explorer desktop refresh via `SHChangeNotify` (`SHCNE_UPDATEDIR` on Desktop PIDL +
/// `SHCNE_ASSOCCHANGED`) and `SHELLDLL_DefView` `WM_COMMAND 0x7103`.
pub fn set_system_desktop_icons_hidden(ids: &[SystemDesktopIconId], hidden: bool) -> bool {
    if ids.is_empty() {
        return true;
    }

    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_DWORD, REG_OPTION_NON_VOLATILE, RegCloseKey,
            RegCreateKeyExW, RegSetValueExW,
        };
        use windows::Win32::UI::Shell::{
            FOLDERID_Desktop, KF_FLAG_DEFAULT, SHCNE_ASSOCCHANGED, SHCNE_UPDATEDIR, SHCNF_IDLIST,
            SHChangeNotify, SHGetKnownFolderIDList,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumWindows, FindWindowExW, FindWindowW, SMTO_ABORTIFHUNG, SendMessageTimeoutW,
            WM_COMMAND,
        };
        use windows::core::{BOOL, HSTRING, PCWSTR, w};

        let val: u32 = if hidden { 1 } else { 0 };
        let val_bytes = val.to_le_bytes();

        unsafe {
            for subkey in [HIDE_ICONS_NEW_START_PANEL, HIDE_ICONS_CLASSIC_START_MENU] {
                let mut hkey = HKEY::default();
                if RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    &HSTRING::from(subkey),
                    Some(0),
                    None,
                    REG_OPTION_NON_VOLATILE,
                    KEY_WRITE,
                    None,
                    &mut hkey,
                    None,
                )
                .is_ok()
                {
                    for &id in ids {
                        let clsid = system_icon_meta(id).clsid;
                        let name = HSTRING::from(clsid);
                        let _ = RegSetValueExW(
                            hkey,
                            PCWSTR(name.as_ptr()),
                            Some(0),
                            REG_DWORD,
                            Some(&val_bytes),
                        );
                    }
                    let _ = RegCloseKey(hkey);
                }
            }

            if let Ok(desktop_pidl) = SHGetKnownFolderIDList(&FOLDERID_Desktop, KF_FLAG_DEFAULT.0 as u32, None) {
                SHChangeNotify(
                    SHCNE_UPDATEDIR,
                    SHCNF_IDLIST,
                    Some(desktop_pidl as *const std::ffi::c_void),
                    None,
                );
                CoTaskMemFree(Some(desktop_pidl as *const std::ffi::c_void));
            }
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);

            let progman = FindWindowW(w!("Progman"), PCWSTR::null()).unwrap_or_default();
            let mut def_view = if !progman.0.is_null() {
                FindWindowExW(
                    Some(progman),
                    None,
                    w!("SHELLDLL_DefView"),
                    PCWSTR::null(),
                )
                .unwrap_or_default()
            } else {
                HWND::default()
            };

            if def_view.0.is_null() {
                unsafe extern "system" fn enum_find(hwnd: HWND, lparam: LPARAM) -> BOOL {
                    let child = FindWindowExW(
                        Some(hwnd),
                        None,
                        w!("SHELLDLL_DefView"),
                        PCWSTR::null(),
                    )
                    .unwrap_or_default();
                    if !child.0.is_null() {
                        let out = lparam.0 as *mut HWND;
                        if !out.is_null() {
                            *out = child;
                        }
                        return BOOL(0);
                    }
                    BOOL(1)
                }
                let _ = EnumWindows(
                    Some(enum_find),
                    LPARAM(&mut def_view as *mut HWND as isize),
                );
            }

            if !def_view.0.is_null() {
                let mut res = 0usize;
                let _ = SendMessageTimeoutW(
                    def_view,
                    WM_COMMAND,
                    WPARAM(0x7103),
                    LPARAM(0),
                    SMTO_ABORTIFHUNG,
                    500,
                    Some(&mut res),
                );
            }
        }
        true
    }

    #[cfg(not(windows))]
    {
        let _ = (ids, hidden);
        false
    }
}

pub fn launch_system_desktop_icon(id: SystemDesktopIconId) -> Result<(), String> {
    let mut cmd = match id {
        SystemDesktopIconId::ThisPc => {
            let mut c = Command::new("explorer.exe");
            c.arg("shell:MyComputerFolder");
            c
        }
        SystemDesktopIconId::RecycleBin => {
            let mut c = Command::new("explorer.exe");
            c.arg("shell:RecycleBinFolder");
            c
        }
        SystemDesktopIconId::ControlPanel => Command::new("control.exe"),
        SystemDesktopIconId::UserFiles => {
            let home = std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\".into());
            let mut c = Command::new("explorer.exe");
            c.arg(home);
            c
        }
        SystemDesktopIconId::Network => {
            let mut c = Command::new("explorer.exe");
            c.arg("shell:NetworkPlacesFolder");
            c
        }
    };
    cmd.creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

pub fn show_item_in_explorer(item_path: &str) -> Result<(), String> {
    let trimmed = item_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Empty or invalid path".into());
    }
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows::Win32::System::Com::{
            COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
        };
        use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems};
        use windows::core::PCWSTR;

        let normalized = trimmed.replace('/', "\\");
        let wide: Vec<u16> = OsStr::new(&normalized)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let com_ok = unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).is_ok()
        };
        let result = unsafe {
            let pidl = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
            if pidl.is_null() {
                Err(format!("Item not found: {normalized}"))
            } else {
                let hr = SHOpenFolderAndSelectItems(pidl, None, 0);
                ILFree(Some(pidl as *const _));
                hr.map_err(|e| format!("SHOpenFolderAndSelectItems failed: {e}"))
            }
        };
        if com_ok {
            unsafe { CoUninitialize() };
        }
        result
    }
    #[cfg(not(windows))]
    {
        Err("Windows only".into())
    }
}
