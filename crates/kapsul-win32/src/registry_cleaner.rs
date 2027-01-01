use kapsul_core::cleaner::WinregKeyInfo;
use kapsul_core::safety::is_protected_registry_path;

#[cfg(windows)]
fn strip_hkcu_prefix(reg_path: &str) -> Option<String> {
    let trimmed = reg_path.trim().replace('/', "\\");
    let lower = trimmed.to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix("hkey_current_user\\") {
        let offset = trimmed.len() - rest.len();
        Some(trimmed[offset..].trim_matches('\\').to_string())
    } else if let Some(rest) = lower.strip_prefix("hkcu\\") {
        let offset = trimmed.len() - rest.len();
        Some(trimmed[offset..].trim_matches('\\').to_string())
    } else {
        None
    }
}

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

/// Queries an allowlisted HKCU Windows Explorer MRU Registry key natively (0 `reg.exe`).
#[cfg(windows)]
pub fn inspect_winreg_key_win32(reg_path: &str, value_name: Option<&str>) -> WinregKeyInfo {
    use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, RegCloseKey, RegEnumValueW, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    if is_protected_registry_path(reg_path) {
        return WinregKeyInfo::default();
    }
    let Some(subkey) = strip_hkcu_prefix(reg_path) else {
        return WinregKeyInfo::default();
    };

    let subkey_w = to_wide_null(&subkey);
    let mut hkey = HKEY::default();
    let open_res = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey_w.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
    };
    if open_res != ERROR_SUCCESS {
        return WinregKeyInfo::default();
    }

    let info = if let Some(val_name) = value_name {
        let val_w = to_wide_null(val_name);
        let q = unsafe {
            RegQueryValueExW(hkey, PCWSTR(val_w.as_ptr()), None, None, None, None)
        };
        if q == ERROR_SUCCESS || q == ERROR_MORE_DATA {
            WinregKeyInfo {
                exists: true,
                value_count: 1,
            }
        } else {
            WinregKeyInfo::default()
        }
    } else {
        let mut count = 0usize;
        let mut index = 0u32;
        let mut name_buf = vec![0u16; 512];
        loop {
            let mut name_len = name_buf.len() as u32;
            let rc = unsafe {
                RegEnumValueW(
                    hkey,
                    index,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if rc == ERROR_NO_MORE_ITEMS {
                break;
            }
            if rc == ERROR_SUCCESS || rc == ERROR_MORE_DATA {
                if name_len > 0 {
                    count += 1;
                }
                index += 1;
            } else {
                break;
            }
        }
        WinregKeyInfo {
            exists: count > 0,
            value_count: count,
        }
    };

    let _ = unsafe { RegCloseKey(hkey) };
    info
}

#[cfg(not(windows))]
pub fn inspect_winreg_key_win32(_reg_path: &str, _value_name: Option<&str>) -> WinregKeyInfo {
    WinregKeyInfo::default()
}

/// Deletes an allowlisted HKCU Explorer MRU registry value (or all values under key) natively.
/// Strictly enforces default-deny `is_protected_registry_path`.
#[cfg(windows)]
pub fn delete_winreg_win32(reg_path: &str, value_name: Option<&str>) -> Result<(), String> {
    use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, RegCloseKey, RegDeleteValueW,
        RegEnumValueW, RegOpenKeyExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    if is_protected_registry_path(reg_path) {
        return Err("Protected registry path blocked.".into());
    }
    let subkey = strip_hkcu_prefix(reg_path)
        .ok_or_else(|| "Only HKCU allowlisted paths are permitted.".to_string())?;

    let subkey_w = to_wide_null(&subkey);
    let mut hkey = HKEY::default();
    let open_res = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey_w.as_ptr()),
            Some(0),
            KEY_QUERY_VALUE | KEY_SET_VALUE,
            &mut hkey,
        )
    };
    if open_res != ERROR_SUCCESS {
        return Err(format!("RegOpenKeyExW failed: {:?}", open_res));
    }

    let result = if let Some(val_name) = value_name {
        let val_w = to_wide_null(val_name);
        let rc = unsafe { RegDeleteValueW(hkey, PCWSTR(val_w.as_ptr())) };
        if rc == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(format!("RegDeleteValueW failed: {:?}", rc))
        }
    } else {
        // Collect all value names first, then delete each value cleanly
        let mut names: Vec<Vec<u16>> = Vec::new();
        let mut index = 0u32;
        let mut name_buf = vec![0u16; 512];
        loop {
            let mut name_len = name_buf.len() as u32;
            let rc = unsafe {
                RegEnumValueW(
                    hkey,
                    index,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if rc == ERROR_NO_MORE_ITEMS {
                break;
            }
            if rc == ERROR_MORE_DATA {
                let needed = (name_len as usize).saturating_add(16).min(32_768);
                if needed > name_buf.len() {
                    name_buf.resize(needed, 0);
                    continue;
                }
                index += 1;
                continue;
            }
            if rc == ERROR_SUCCESS {
                let safe_len = (name_len as usize).min(name_buf.len());
                let mut v = name_buf[..safe_len].to_vec();
                v.push(0);
                names.push(v);
                index += 1;
            } else {
                break;
            }
        }
        let mut last_err: Option<String> = None;
        for name_w in names {
            let rc = unsafe { RegDeleteValueW(hkey, PCWSTR(name_w.as_ptr())) };
            if rc != ERROR_SUCCESS {
                last_err = Some(format!("RegDeleteValueW failed: {:?}", rc));
            }
        }
        match last_err {
            Some(e) => Err(e),
            None => Ok(()),
        }
    };

    let _ = unsafe { RegCloseKey(hkey) };
    result
}

#[cfg(not(windows))]
pub fn delete_winreg_win32(_reg_path: &str, _value_name: Option<&str>) -> Result<(), String> {
    Err("Windows only".into())
}
