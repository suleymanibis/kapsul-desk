use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

/// Reads the `URL=` target from an Internet Shortcut (`.url`) file.
pub fn read_url_shortcut_target(url_path: &Path) -> String {
    let Ok(content) = fs::read_to_string(url_path) else {
        return String::new();
    };
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed
            .get(..4)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("url="))
        {
            return trimmed[4..].trim().to_string();
        }
    }
    String::new()
}

/// Resolves Windows `.lnk` shortcut `TargetPath` values natively via COM `IShellLinkW` + `IPersistFile`.
/// Broken or unreadable shortcuts return an empty string without aborting the batch.
pub fn resolve_shortcut_targets_batch(lnk_paths: &[String]) -> BTreeMap<String, String> {
    let mut unique: Vec<String> = Vec::new();
    for p in lnk_paths {
        if !p.is_empty() && !unique.contains(p) {
            unique.push(p.clone());
        }
    }
    if unique.is_empty() {
        return BTreeMap::new();
    }

    #[cfg(windows)]
    {
        resolve_batch_windows(unique)
    }

    #[cfg(not(windows))]
    {
        let _ = unique;
        BTreeMap::new()
    }
}

#[cfg(windows)]
fn resolve_batch_windows(paths: Vec<String>) -> BTreeMap<String, String> {
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize,
    };

    // Always try STA on the current thread first; if the caller is already on an MTA thread
    // (RPC_E_CHANGED_MODE), spawn a short-lived dedicated STA thread for COM shell link safety.
    unsafe {
        let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        if hr.is_ok() {
            let result = resolve_on_initialized_thread(&paths);
            CoUninitialize();
            return result;
        }
        // RPC_E_CHANGED_MODE (0x80010106)
        std::thread::spawn(move || {
            let hr_sta = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let result = resolve_on_initialized_thread(&paths);
            if hr_sta.is_ok() {
                CoUninitialize();
            }
            result
        })
        .join()
        .unwrap_or_default()
    }
}

#[cfg(windows)]
unsafe fn resolve_on_initialized_thread(paths: &[String]) -> BTreeMap<String, String> {
    use windows::Win32::Foundation::MAX_PATH;
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, IPersistFile, STGM_READ};
    use windows::Win32::UI::Shell::{IShellLinkW, SLGP_RAWPATH, ShellLink};
    use windows::core::{HSTRING, Interface};

    let mut out = BTreeMap::new();
    let Ok(shell_link) = (unsafe { CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER) })
    else {
        return out;
    };
    let Ok(persist_file) = shell_link.cast::<IPersistFile>() else {
        return out;
    };

    // Extended buffer to avoid silent truncation on paths > 260 chars.
    let mut buf = vec![0u16; (MAX_PATH as usize) * 4];
    for p in paths {
        let hpath = HSTRING::from(p.as_str());
        if unsafe { persist_file.Load(&hpath, STGM_READ) }.is_err() {
            continue;
        }
        buf.fill(0);
        let mut target = String::new();
        if unsafe { shell_link.GetPath(&mut buf, std::ptr::null_mut(), 0) }.is_ok() {
            target = utf16_cstr_to_string(&buf);
        }
        if target.is_empty() {
            buf.fill(0);
            if unsafe { shell_link.GetPath(&mut buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32) }
                .is_ok()
            {
                target = utf16_cstr_to_string(&buf);
            }
        }
        out.insert(p.clone(), target);
    }
    out
}

#[cfg(windows)]
fn utf16_cstr_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len]).trim().to_string()
}

/// Resolved target path and icon location from a Windows `.lnk` shortcut.
#[derive(Debug, Clone, Default)]
pub struct ShortcutInfo {
    pub target_path: String,
    pub icon_location: String,
}

/// Resolves both `TargetPath` and `IconLocation` from a batch of `.lnk` files via COM `IShellLinkW`.
pub fn resolve_shortcut_info_batch(lnk_paths: &[String]) -> BTreeMap<String, ShortcutInfo> {
    let mut unique: Vec<String> = Vec::new();
    for p in lnk_paths {
        if !p.is_empty() && !unique.contains(p) {
            unique.push(p.clone());
        }
    }
    if unique.is_empty() {
        return BTreeMap::new();
    }

    #[cfg(windows)]
    {
        use windows::Win32::System::Com::{
            COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize,
        };
        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            if hr.is_ok() {
                let result = resolve_info_on_initialized_thread(&unique);
                CoUninitialize();
                return result;
            }
            std::thread::spawn(move || {
                let hr_sta = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
                let result = resolve_info_on_initialized_thread(&unique);
                if hr_sta.is_ok() {
                    CoUninitialize();
                }
                result
            })
            .join()
            .unwrap_or_default()
        }
    }

    #[cfg(not(windows))]
    {
        let _ = unique;
        BTreeMap::new()
    }
}

#[cfg(windows)]
unsafe fn resolve_info_on_initialized_thread(paths: &[String]) -> BTreeMap<String, ShortcutInfo> {
    use windows::Win32::Foundation::MAX_PATH;
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, IPersistFile, STGM_READ};
    use windows::Win32::UI::Shell::{IShellLinkW, SLGP_RAWPATH, ShellLink};
    use windows::core::{HSTRING, Interface};

    let mut out = BTreeMap::new();
    let Ok(shell_link) =
        (unsafe { CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER) })
    else {
        return out;
    };
    let Ok(persist_file) = shell_link.cast::<IPersistFile>() else {
        return out;
    };

    let mut buf = vec![0u16; (MAX_PATH as usize) * 4];
    let mut icon_buf = vec![0u16; (MAX_PATH as usize) * 4];
    for p in paths {
        let hpath = HSTRING::from(p.as_str());
        if unsafe { persist_file.Load(&hpath, STGM_READ) }.is_err() {
            continue;
        }
        buf.fill(0);
        let mut target = String::new();
        if unsafe { shell_link.GetPath(&mut buf, std::ptr::null_mut(), 0) }.is_ok() {
            target = utf16_cstr_to_string(&buf);
        }
        if target.is_empty() {
            buf.fill(0);
            if unsafe { shell_link.GetPath(&mut buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32) }
                .is_ok()
            {
                target = utf16_cstr_to_string(&buf);
            }
        }
        icon_buf.fill(0);
        let mut icon_idx: i32 = 0;
        let icon_location =
            if unsafe { shell_link.GetIconLocation(&mut icon_buf, &mut icon_idx) }.is_ok() {
                let raw_icon = utf16_cstr_to_string(&icon_buf);
                if raw_icon.is_empty() {
                    String::new()
                } else {
                    format!("{raw_icon},{icon_idx}")
                }
            } else {
                String::new()
            };
        out.insert(
            p.clone(),
            ShortcutInfo {
                target_path: target,
                icon_location,
            },
        );
    }
    out
}

/// Convenience helper for resolving a single `.lnk` target path.
pub fn resolve_shortcut_target(lnk_path: &Path) -> Option<String> {
    let key = lnk_path.to_string_lossy().into_owned();
    let map = resolve_shortcut_targets_batch(std::slice::from_ref(&key));
    map.get(&key).filter(|s| !s.is_empty()).cloned()
}

/// Registers `HKCU\Software\Classes\AppUserModelId\<aumid>` natively so Windows Toast notifications
/// and Taskbar grouping display Kapsül's icon and name without spawning `reg.exe`.
pub fn register_windows_aumid_registry(
    aumid: &str,
    display_name: &str,
    ico_path: &str,
    is_store_package: bool,
) {
    if is_store_package || aumid.is_empty() || ico_path.is_empty() {
        return;
    }
    if std::env::var("KAPSUL_SMOKE_TEST").ok().as_deref() == Some("1") {
        return;
    }

    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
            RegCreateKeyExW, RegSetValueExW,
        };
        use windows::core::{HSTRING, PCWSTR};

        let subkey = format!(r"Software\Classes\AppUserModelId\{aumid}");
        unsafe {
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
                for (name, val) in [("DisplayName", display_name), ("IconUri", ico_path)] {
                    let wide: Vec<u16> = val.encode_utf16().chain(std::iter::once(0)).collect();
                    let bytes =
                        std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                    let _ = RegSetValueExW(
                        hkey,
                        PCWSTR(HSTRING::from(name).as_ptr()),
                        Some(0),
                        REG_SZ,
                        Some(bytes),
                    );
                }
                let _ = RegCloseKey(hkey);
            }
        }
    }
}

/// Native COM `IShellLinkW` + `IPropertyStore` (`PKEY_AppUserModel_ID`) Start Menu reconciliation:
/// 1. Removes any stale `electron.exe` shortcut hijacking our production AUMID.
/// 2. Ensures `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Kapsul.lnk` carries exact AUMID & icon.
///
/// Zero PowerShell, zero runtime C# compilation.
pub fn reconcile_start_menu_aumid(
    aumid: &str,
    exec_path: &str,
    ico_path: &str,
    display_name: &str,
    is_store_package: bool,
    is_packaged: bool,
) -> String {
    if is_store_package || !is_packaged || aumid.is_empty() || exec_path.is_empty() {
        return "SKIP_MODE".into();
    }
    if std::env::var("KAPSUL_SMOKE_TEST").ok().as_deref() == Some("1") {
        return "SKIP_SMOKE".into();
    }

    #[cfg(windows)]
    {
        let aumid_s = aumid.to_string();
        let exec_s = exec_path.to_string();
        let ico_s = ico_path.to_string();
        let name_s = display_name.to_string();

        std::thread::spawn(move || {
            use windows::Win32::System::Com::{
                COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize,
            };
            unsafe {
                let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
                let out = reconcile_start_menu_sta(&aumid_s, &exec_s, &ico_s, &name_s);
                if hr.is_ok() {
                    CoUninitialize();
                }
                out
            }
        })
        .join()
        .unwrap_or_else(|_| "ERROR".into())
    }

    #[cfg(not(windows))]
    {
        "SKIP_PLATFORM".into()
    }
}

#[cfg(windows)]
unsafe fn reconcile_start_menu_sta(
    aumid: &str,
    exec_path: &str,
    ico_path: &str,
    display_name: &str,
) -> String {
    use windows::Win32::Foundation::{MAX_PATH, PROPERTYKEY};
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, CoCreateInstance, IPersistFile, STGM_READ, STGM_READWRITE,
    };
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{
        IShellLinkW, SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify, ShellLink,
    };
    use windows::core::{GUID, HSTRING, Interface};

    const PKEY_APP_USER_MODEL_ID: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3),
        pid: 5,
    };

    let read_lnk_aumid = |lnk_path: &Path| -> (String, String) {
        let Ok(sl) = CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER)
        else {
            return (String::new(), String::new());
        };
        let Ok(pf) = sl.cast::<IPersistFile>() else {
            return (String::new(), String::new());
        };
        if pf
            .Load(&HSTRING::from(lnk_path.to_string_lossy().as_ref()), STGM_READ)
            .is_err()
        {
            return (String::new(), String::new());
        }
        let mut buf = vec![0u16; (MAX_PATH as usize) * 4];
        let target = if sl.GetPath(&mut buf, std::ptr::null_mut(), 0).is_ok() {
            utf16_cstr_to_string(&buf)
        } else {
            String::new()
        };
        let aumid_val = sl
            .cast::<IPropertyStore>()
            .ok()
            .and_then(|ps| ps.GetValue(&PKEY_APP_USER_MODEL_ID).ok())
            .map(|pv| pv.to_string())
            .unwrap_or_default();
        (aumid_val, target)
    };

    let write_lnk = |lnk_path: &Path, target_exe: &str, icon_loc: &str| -> bool {
        let Ok(sl) = CoCreateInstance::<_, IShellLinkW>(&ShellLink, None, CLSCTX_INPROC_SERVER)
        else {
            return false;
        };
        let Ok(pf) = sl.cast::<IPersistFile>() else {
            return false;
        };
        if lnk_path.exists() {
            let _ = pf.Load(
                &HSTRING::from(lnk_path.to_string_lossy().as_ref()),
                STGM_READWRITE,
            );
        }
        if sl.SetPath(&HSTRING::from(target_exe)).is_err() {
            return false;
        }
        if let Some(dir) = Path::new(target_exe).parent() {
            let _ = sl.SetWorkingDirectory(&HSTRING::from(dir.to_string_lossy().as_ref()));
        }
        if !icon_loc.is_empty() {
            let _ = sl.SetIconLocation(&HSTRING::from(icon_loc), 0);
        }
        if !display_name.is_empty() {
            let _ = sl.SetDescription(&HSTRING::from(display_name));
        }
        if let Ok(ps) = sl.cast::<IPropertyStore>() {
            let pv = PROPVARIANT::from(aumid);
            let _ = ps.SetValue(&PKEY_APP_USER_MODEL_ID, &pv);
            let _ = ps.Commit();
        }
        pf.Save(&HSTRING::from(lnk_path.to_string_lossy().as_ref()), true)
            .is_ok()
    };

    let Some(app_data) = std::env::var_os("APPDATA") else {
        return "SKIP_APPDATA".into();
    };
    let user_programs = Path::new(&app_data)
        .join("Microsoft")
        .join("Windows")
        .join("Start Menu")
        .join("Programs");
    if !user_programs.exists() {
        return "SKIP_DIR".into();
    }

    let mut changed = false;
    let mut removed_stale = 0usize;

    if let Ok(entries) = fs::read_dir(&user_programs) {
        for ent in entries.flatten() {
            let p = ent.path();
            if !p
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
            {
                continue;
            }
            let (existing_aumid, tgt) = read_lnk_aumid(&p);
            let same_aumid = existing_aumid.eq_ignore_ascii_case(aumid);
            let points_to_electron = Path::new(&tgt)
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("electron.exe"));
            if same_aumid && points_to_electron && fs::remove_file(&p).is_ok() {
                removed_stale += 1;
                changed = true;
            }
        }
    }

    let user_kapsul_lnk = user_programs.join("Kapsul.lnk");
    let icon_target = if Path::new(exec_path).exists() {
        exec_path
    } else {
        ico_path
    };
    let (cur_aumid, cur_target) = if user_kapsul_lnk.exists() {
        read_lnk_aumid(&user_kapsul_lnk)
    } else {
        (String::new(), String::new())
    };
    let needs_update = !user_kapsul_lnk.exists()
        || !cur_aumid.eq_ignore_ascii_case(aumid)
        || !cur_target.eq_ignore_ascii_case(exec_path);

    if needs_update && write_lnk(&user_kapsul_lnk, exec_path, icon_target) {
        changed = true;
    }

    if changed {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
    }

    format!(
        "OK|stale={removed_stale}|changed={}",
        if changed { 1 } else { 0 }
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_url_shortcut_target_case_insensitively() {
        let dir = std::env::temp_dir().join(format!("kapsul-url-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("site.url");
        fs::write(&file, "[InternetShortcut]\r\nurl=https://example.com/path\r\n").unwrap();
        assert_eq!(read_url_shortcut_target(&file), "https://example.com/path");
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn creates_and_resolves_real_lnk_via_com_ishelllinkw() {
        use windows::Win32::System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize, IPersistFile,
        };
        use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
        use windows::core::{HSTRING, Interface};

        let dir = std::env::temp_dir().join(format!("kapsul-lnk-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let target_exe = std::env::var("SystemRoot")
            .map(|r| Path::new(&r).join("notepad.exe"))
            .unwrap_or_else(|_| Path::new("C:\\Windows\\notepad.exe").to_path_buf());
        let lnk_path = dir.join("notepad-test.lnk");

        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let link: IShellLinkW =
                CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            link.SetPath(&HSTRING::from(target_exe.to_string_lossy().as_ref()))
                .unwrap();
            let pf: IPersistFile = link.cast().unwrap();
            pf.Save(&HSTRING::from(lnk_path.to_string_lossy().as_ref()), true)
                .unwrap();
            if hr.is_ok() {
                CoUninitialize();
            }
        }

        let resolved = resolve_shortcut_target(&lnk_path).expect("should resolve .lnk target");
        assert!(resolved.to_ascii_lowercase().ends_with("notepad.exe"));

        // Broken / missing shortcut returns empty without erroring
        let missing = dir.join("nonexistent.lnk");
        assert!(resolve_shortcut_target(&missing).is_none());

        let _ = fs::remove_dir_all(&dir);
    }
}
