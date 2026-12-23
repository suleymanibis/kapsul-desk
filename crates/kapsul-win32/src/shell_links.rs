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
        if trimmed.len() >= 4 && trimmed[..4].eq_ignore_ascii_case("url=") {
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
