use std::fs;
use std::path::{Path, PathBuf};

use kapsul_core::{
    AddStartupAppInput, AutoLaunchMode, AutoLaunchState, AutoLaunchStatus, StartupAppEntry,
    StartupImpact, StartupOpResult, StartupScope, estimate_startup_impact,
    extract_command_arguments, extract_executable_from_command, format_startup_run_command,
    get_startup_source_detail, is_startup_approved_bytes_enabled, make_startup_id,
    parse_store_startup_task_state, turkish_lowercase,
};

use crate::shell_links::resolve_shortcut_target;

pub const STARTUP_TASK_ID: &str = "KapsulStartupTask";
pub const REGISTRY_RUN_VALUE_NAME: &str = "Kapsul";
pub const LEGACY_ELECTRON_RUN_VALUE_NAME: &str = "electron.app.Kapsul";

const REG_RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const REG_RUN32_SUBKEY: &str =
    "Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run";
const REG_APPROVED_RUN_SUBKEY: &str =
    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
const REG_APPROVED_RUN32_SUBKEY: &str =
    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32";
const REG_APPROVED_FOLDER_SUBKEY: &str =
    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder";

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

/// Checks if the current process is running elevated (Administrator) via Win32 token inspection.
#[cfg(windows)]
pub fn is_process_elevated_win32() -> bool {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    let mut token = HANDLE::default();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.is_err() {
        return false;
    }
    let mut elevation = TOKEN_ELEVATION::default();
    let mut ret_len = 0u32;
    let ok = unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        )
        .is_ok()
    };
    let _ = unsafe { CloseHandle(token) };
    ok && elevation.TokenIsElevated != 0
}

#[cfg(not(windows))]
pub fn is_process_elevated_win32() -> bool {
    false
}

/// Reads a Windows PE VersionInfo string (`CompanyName` or `FileDescription`) natively via `version.dll`.
#[cfg(windows)]
pub fn read_pe_version_string_win32(file_path: &str, field: &str) -> String {
    use windows::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    };
    use windows::core::PCWSTR;

    if file_path.is_empty() || !Path::new(file_path).is_file() {
        return String::new();
    }
    let wide_path = to_wide_null(file_path);
    let mut handle = 0u32;
    let size = unsafe { GetFileVersionInfoSizeW(PCWSTR(wide_path.as_ptr()), Some(&mut handle)) };
    if size == 0 || size > 2 * 1024 * 1024 {
        return String::new();
    }

    // Allocate 4-byte aligned buffer so VerQueryValueW u16 pointers are properly aligned.
    let mut buf = vec![0u32; (size as usize).div_ceil(4)];
    let buf_start = buf.as_ptr() as usize;
    let buf_end = buf_start + buf.len() * 4;
    if unsafe {
        GetFileVersionInfoW(
            PCWSTR(wide_path.as_ptr()),
            Some(handle),
            size,
            buf.as_mut_ptr().cast(),
        )
    }
    .is_err()
    {
        return String::new();
    }

    // Query \VarFileInfo\Translation to find the actual lang-codepage pair
    let mut lang_cp: Vec<(u16, u16)> = Vec::new();
    let trans_q = to_wide_null("\\VarFileInfo\\Translation");
    let mut ptr: *mut std::ffi::c_void = std::ptr::null_mut();
    let mut len = 0u32;
    if unsafe {
        VerQueryValueW(
            buf.as_ptr().cast(),
            PCWSTR(trans_q.as_ptr()),
            &mut ptr,
            &mut len,
        )
    }
    .as_bool()
        && !ptr.is_null()
        && len >= 4
    {
        let p_addr = ptr as usize;
        let pair_count = (len as usize) / 4;
        let byte_span = pair_count * 4;
        if p_addr >= buf_start
            && p_addr.is_multiple_of(std::mem::align_of::<u16>())
            && p_addr.checked_add(byte_span).is_some_and(|end| end <= buf_end)
        {
            let words = unsafe { std::slice::from_raw_parts(ptr.cast::<u16>(), pair_count * 2) };
            for pair in words.as_chunks::<2>().0 {
                lang_cp.push((pair[0], pair[1]));
            }
        }
    }
    // Common fallbacks
    lang_cp.push((0x0409, 0x04B0));
    lang_cp.push((0x0409, 0x04E4));
    lang_cp.push((0x0000, 0x04B0));

    for (lang, cp) in lang_cp {
        let sub_block = format!("\\StringFileInfo\\{lang:04x}{cp:04x}\\{field}");
        let sub_w = to_wide_null(&sub_block);
        let mut val_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
        let mut val_len = 0u32;
        if unsafe {
            VerQueryValueW(
                buf.as_ptr().cast(),
                PCWSTR(sub_w.as_ptr()),
                &mut val_ptr,
                &mut val_len,
            )
        }
        .as_bool()
            && !val_ptr.is_null()
            && val_len > 0
        {
            let p_addr = val_ptr as usize;
            let byte_span = (val_len as usize).saturating_mul(2);
            if p_addr < buf_start
                || !p_addr.is_multiple_of(std::mem::align_of::<u16>())
                || p_addr.checked_add(byte_span).is_none_or(|end| end > buf_end)
            {
                continue;
            }
            let slice =
                unsafe { std::slice::from_raw_parts(val_ptr.cast::<u16>(), val_len as usize) };
            let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
            let text = String::from_utf16_lossy(&slice[..end]).trim().to_string();
            if !text.is_empty() {
                return text;
            }
        }
    }

    String::new()
}

#[cfg(not(windows))]
pub fn read_pe_version_string_win32(_file_path: &str, _field: &str) -> String {
    String::new()
}

#[cfg(windows)]
fn read_reg_binary(
    hive: windows::Win32::System::Registry::HKEY,
    subkey: &str,
    value_name: &str,
) -> Option<Vec<u8>> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, KEY_READ, REG_BINARY, REG_VALUE_TYPE, RegCloseKey, RegOpenKeyExW, RegQueryValueExW,
    };
    use windows::core::PCWSTR;

    let sub_w = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    if unsafe { RegOpenKeyExW(hive, PCWSTR(sub_w.as_ptr()), Some(0), KEY_READ, &mut hkey) }
        != ERROR_SUCCESS
    {
        return None;
    }

    let val_w = to_wide_null(value_name);
    let mut vtype = REG_VALUE_TYPE(0);
    let mut len = 0u32;
    let res = unsafe {
        if RegQueryValueExW(
            hkey,
            PCWSTR(val_w.as_ptr()),
            None,
            Some(&mut vtype),
            None,
            Some(&mut len),
        ) == ERROR_SUCCESS
            && vtype == REG_BINARY
            && len > 0
            && len <= 256
        {
            let mut buf = vec![0u8; len as usize];
            if RegQueryValueExW(
                hkey,
                PCWSTR(val_w.as_ptr()),
                None,
                Some(&mut vtype),
                Some(buf.as_mut_ptr()),
                Some(&mut len),
            ) == ERROR_SUCCESS
            {
                Some(buf)
            } else {
                None
            }
        } else {
            None
        }
    };
    let _ = unsafe { RegCloseKey(hkey) };
    res
}

#[cfg(windows)]
fn read_reg_string_value(
    hive: windows::Win32::System::Registry::HKEY,
    subkey: &str,
    value_name: &str,
) -> Option<String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, KEY_READ, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows::core::PCWSTR;

    let sub_w = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    if unsafe { RegOpenKeyExW(hive, PCWSTR(sub_w.as_ptr()), Some(0), KEY_READ, &mut hkey) }
        != ERROR_SUCCESS
    {
        return None;
    }

    let val_w = to_wide_null(value_name);
    let mut vtype = REG_VALUE_TYPE(0);
    let mut len = 0u32;
    let res = unsafe {
        if RegQueryValueExW(
            hkey,
            PCWSTR(val_w.as_ptr()),
            None,
            Some(&mut vtype),
            None,
            Some(&mut len),
        ) == ERROR_SUCCESS
            && (vtype == REG_SZ || vtype == REG_EXPAND_SZ)
            && len > 0
        {
            let mut buf = vec![0u8; len as usize];
            if RegQueryValueExW(
                hkey,
                PCWSTR(val_w.as_ptr()),
                None,
                Some(&mut vtype),
                Some(buf.as_mut_ptr()),
                Some(&mut len),
            ) == ERROR_SUCCESS
            {
                let used = (len as usize).min(buf.len());
                let u16s: Vec<u16> = buf[..used]
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|c| u16::from_le_bytes(*c))
                    .collect();
                let end = u16s.iter().position(|&c| c == 0).unwrap_or(u16s.len());
                let raw_s = String::from_utf16_lossy(&u16s[..end]).trim().to_string();
                let s = if vtype == REG_EXPAND_SZ {
                    crate::paths::expand_windows_env_vars(&raw_s)
                } else {
                    raw_s
                };
                (!s.is_empty()).then_some(s)
            } else {
                None
            }
        } else {
            None
        }
    };
    let _ = unsafe { RegCloseKey(hkey) };
    res
}

#[cfg(windows)]
fn write_reg_binary(
    hive: windows::Win32::System::Registry::HKEY,
    subkey: &str,
    value_name: &str,
    bytes: &[u8],
) -> Result<(), String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, KEY_SET_VALUE, REG_BINARY, REG_OPTION_NON_VOLATILE, RegCloseKey, RegCreateKeyExW,
        RegSetValueExW,
    };
    use windows::core::PCWSTR;

    let sub_w = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    let rc = unsafe {
        RegCreateKeyExW(
            hive,
            PCWSTR(sub_w.as_ptr()),
            Some(0),
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        )
    };
    if rc != ERROR_SUCCESS {
        return Err(format!("RegCreateKeyExW failed: {:?}", rc));
    }
    let val_w = to_wide_null(value_name);
    let set_rc = unsafe { RegSetValueExW(hkey, PCWSTR(val_w.as_ptr()), Some(0), REG_BINARY, Some(bytes)) };
    let _ = unsafe { RegCloseKey(hkey) };
    if set_rc == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!("RegSetValueExW failed: {:?}", set_rc))
    }
}

#[cfg(windows)]
fn write_reg_string(
    hive: windows::Win32::System::Registry::HKEY,
    subkey: &str,
    value_name: &str,
    data: &str,
) -> Result<(), String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey, RegCreateKeyExW,
        RegSetValueExW,
    };
    use windows::core::PCWSTR;

    let sub_w = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    let rc = unsafe {
        RegCreateKeyExW(
            hive,
            PCWSTR(sub_w.as_ptr()),
            Some(0),
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        )
    };
    if rc != ERROR_SUCCESS {
        return Err(format!("RegCreateKeyExW failed: {:?}", rc));
    }
    let val_w = to_wide_null(value_name);
    let data_w = to_wide_null(data);
    let raw_bytes: &[u8] =
        unsafe { std::slice::from_raw_parts(data_w.as_ptr().cast::<u8>(), data_w.len() * 2) };
    let set_rc = unsafe { RegSetValueExW(hkey, PCWSTR(val_w.as_ptr()), Some(0), REG_SZ, Some(raw_bytes)) };
    let _ = unsafe { RegCloseKey(hkey) };
    if set_rc == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!("RegSetValueExW failed: {:?}", set_rc))
    }
}

#[cfg(windows)]
fn delete_reg_value(
    hive: windows::Win32::System::Registry::HKEY,
    subkey: &str,
    value_name: &str,
) -> Result<(), String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        HKEY, KEY_SET_VALUE, RegCloseKey, RegDeleteValueW, RegOpenKeyExW,
    };
    use windows::core::PCWSTR;

    let sub_w = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    let rc = unsafe { RegOpenKeyExW(hive, PCWSTR(sub_w.as_ptr()), Some(0), KEY_SET_VALUE, &mut hkey) };
    if rc != ERROR_SUCCESS {
        return Err(format!("RegOpenKeyExW failed: {:?}", rc));
    }
    let val_w = to_wide_null(value_name);
    let del_rc = unsafe { RegDeleteValueW(hkey, PCWSTR(val_w.as_ptr())) };
    let _ = unsafe { RegCloseKey(hkey) };
    if del_rc == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!("RegDeleteValueW failed: {:?}", del_rc))
    }
}

#[cfg(windows)]
fn approved_hive_and_subkey(
    scope: StartupScope,
) -> (windows::Win32::System::Registry::HKEY, &'static str) {
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    match scope {
        StartupScope::HkcuRun => (HKEY_CURRENT_USER, REG_APPROVED_RUN_SUBKEY),
        StartupScope::HklmRun => (HKEY_LOCAL_MACHINE, REG_APPROVED_RUN_SUBKEY),
        StartupScope::HklmRun32 => (HKEY_LOCAL_MACHINE, REG_APPROVED_RUN32_SUBKEY),
        StartupScope::UserFolder => (HKEY_CURRENT_USER, REG_APPROVED_FOLDER_SUBKEY),
        StartupScope::CommonFolder => (HKEY_LOCAL_MACHINE, REG_APPROVED_FOLDER_SUBKEY),
    }
}

/// Lists all Windows startup entries natively via Win32 Registry + Startup folders (0 PowerShell).
#[cfg(windows)]
pub fn list_startup_apps_win32() -> Vec<StartupAppEntry> {
    use windows::Win32::Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY, REG_EXPAND_SZ,
        REG_SZ, REG_VALUE_TYPE, RegCloseKey, RegEnumValueW, RegOpenKeyExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    let is_elevated = is_process_elevated_win32();
    let mut rows: Vec<StartupAppEntry> = Vec::new();

    let reg_sources = [
        (HKEY_CURRENT_USER, REG_RUN_SUBKEY, KEY_READ, StartupScope::HkcuRun),
        (
            HKEY_LOCAL_MACHINE,
            REG_RUN_SUBKEY,
            KEY_READ | KEY_WOW64_64KEY,
            StartupScope::HklmRun,
        ),
        (
            HKEY_LOCAL_MACHINE,
            REG_RUN32_SUBKEY,
            KEY_READ,
            StartupScope::HklmRun32,
        ),
    ];

    let mut name_buf = vec![0u16; 512];
    let mut data_buf = vec![0u8; 4096];

    for (hive, subkey, access, scope) in reg_sources {
        let sub_w = to_wide_null(subkey);
        let mut hkey = HKEY::default();
        if unsafe { RegOpenKeyExW(hive, PCWSTR(sub_w.as_ptr()), Some(0), access, &mut hkey) }
            != ERROR_SUCCESS
        {
            continue;
        }

        let (app_hive, app_subkey) = approved_hive_and_subkey(scope);
        let is_user_scope = matches!(scope, StartupScope::HkcuRun | StartupScope::UserFolder);

        let mut index = 0u32;
        loop {
            let mut name_len = name_buf.len() as u32;
            let mut data_len = data_buf.len() as u32;
            let mut vtype = 0u32;
            let rc = unsafe {
                RegEnumValueW(
                    hkey,
                    index,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    Some(&mut vtype),
                    Some(data_buf.as_mut_ptr()),
                    Some(&mut data_len),
                )
            };
            if rc == ERROR_NO_MORE_ITEMS {
                break;
            }
            index += 1;
            if rc != ERROR_SUCCESS {
                continue;
            }
            let rt = REG_VALUE_TYPE(vtype);
            if (rt != REG_SZ && rt != REG_EXPAND_SZ) || name_len == 0 || data_len == 0 {
                continue;
            }
            let safe_name_len = (name_len as usize).min(name_buf.len());
            let safe_data_len = (data_len as usize).min(data_buf.len());
            let name = String::from_utf16_lossy(&name_buf[..safe_name_len]);
            let u16s: Vec<u16> = data_buf[..safe_data_len]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| u16::from_le_bytes(*c))
                .collect();
            let end = u16s.iter().position(|&c| c == 0).unwrap_or(u16s.len());
            let raw_cmd = String::from_utf16_lossy(&u16s[..end]).trim().to_string();
            let command = if rt == REG_EXPAND_SZ {
                crate::paths::expand_windows_env_vars(&raw_cmd)
            } else {
                raw_cmd
            };
            if command.is_empty() {
                continue;
            }

            let target_path = extract_executable_from_command(&command);
            let args = extract_command_arguments(&command, &target_path);
            let approved_bytes = read_reg_binary(app_hive, app_subkey, &name);
            let enabled = is_startup_approved_bytes_enabled(approved_bytes.as_deref());
            let publisher = read_pe_version_string_win32(&target_path, "CompanyName");
            let impact = estimate_startup_impact(&name, &target_path);

            rows.push(StartupAppEntry {
                id: make_startup_id(scope, &name),
                name,
                command,
                icon_path: (!target_path.is_empty()).then(|| target_path.clone()),
                target_path,
                args: (!args.is_empty()).then_some(args),
                scope,
                source_detail: Some(get_startup_source_detail(scope).to_string()),
                enabled,
                can_toggle: is_user_scope || is_elevated,
                can_delete: is_user_scope || is_elevated,
                publisher,
                impact,
                impact_estimated: Some(impact != StartupImpact::Unknown),
            });
        }

        let _ = unsafe { RegCloseKey(hkey) };
    }

    // Startup Folders
    let mut folder_sources: Vec<(PathBuf, StartupScope)> = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        folder_sources.push((
            PathBuf::from(appdata)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs")
                .join("Startup"),
            StartupScope::UserFolder,
        ));
    }
    let progdata = std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".into());
    folder_sources.push((
        PathBuf::from(progdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup"),
        StartupScope::CommonFolder,
    ));

    for (dir, scope) in folder_sources {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        let (app_hive, app_subkey) = approved_hive_and_subkey(scope);
        let is_user_scope = scope == StartupScope::UserFolder;

        for entry in entries.flatten() {
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.eq_ignore_ascii_case("desktop.ini") {
                continue;
            }
            let full = entry.path();
            let full_str = full.to_string_lossy().into_owned();
            let target_path = if full
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("lnk"))
                .unwrap_or(false)
            {
                resolve_shortcut_target(&full).unwrap_or_else(|| full_str.clone())
            } else {
                full_str.clone()
            };

            let approved_bytes = read_reg_binary(app_hive, app_subkey, &name);
            let enabled = is_startup_approved_bytes_enabled(approved_bytes.as_deref());
            let publisher = read_pe_version_string_win32(&target_path, "CompanyName");
            let impact = estimate_startup_impact(&name, &target_path);

            rows.push(StartupAppEntry {
                id: make_startup_id(scope, &name),
                name,
                command: full_str,
                icon_path: (!target_path.is_empty()).then(|| target_path.clone()),
                target_path,
                args: None,
                scope,
                source_detail: Some(get_startup_source_detail(scope).to_string()),
                enabled,
                can_toggle: is_user_scope || is_elevated,
                can_delete: is_user_scope || is_elevated,
                publisher,
                impact,
                impact_estimated: Some(impact != StartupImpact::Unknown),
            });
        }
    }

    rows.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| turkish_lowercase(&a.name).cmp(&turkish_lowercase(&b.name)))
    });
    rows
}

#[cfg(not(windows))]
pub fn list_startup_apps_win32() -> Vec<StartupAppEntry> {
    Vec::new()
}

/// Toggles a Windows startup entry by writing its 12-byte `StartupApproved` binary flag natively.
#[cfg(windows)]
pub fn toggle_startup_app_win32(
    name: &str,
    scope: StartupScope,
    enabled: bool,
) -> StartupOpResult {
    let (hive, subkey) = approved_hive_and_subkey(scope);
    let mut bytes = [0u8; 12];
    bytes[0] = if enabled { 0x02 } else { 0x03 };
    match write_reg_binary(hive, subkey, name, &bytes) {
        Ok(()) => StartupOpResult {
            ok: true,
            error: None,
        },
        Err(err) => {
            let msg = if matches!(
                scope,
                StartupScope::HklmRun | StartupScope::HklmRun32 | StartupScope::CommonFolder
            ) {
                "Sistem geneli başlangıç kaydı için yönetici izni gerekir.".to_string()
            } else {
                err
            };
            StartupOpResult {
                ok: false,
                error: Some(msg),
            }
        }
    }
}

#[cfg(not(windows))]
pub fn toggle_startup_app_win32(
    _name: &str,
    _scope: StartupScope,
    _enabled: bool,
) -> StartupOpResult {
    StartupOpResult {
        ok: false,
        error: Some("Windows only".into()),
    }
}

/// Adds a user startup entry to `HKCU\...\Run` and approves it in `StartupApproved\Run`.
#[cfg(windows)]
pub fn add_startup_app_win32(input: &AddStartupAppInput) -> StartupOpResult {
    use windows::Win32::System::Registry::HKEY_CURRENT_USER;

    let clean_name: String = input
        .name
        .trim()
        .chars()
        .filter(|c| {
            !matches!(
                c,
                '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\r' | '\n' | '\0'
            )
        })
        .collect();
    let clean_path: String = input
        .target_path
        .trim()
        .chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\0'))
        .collect();
    let clean_args: String = input
        .args
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\0'))
        .collect();

    if clean_name.is_empty() {
        return StartupOpResult {
            ok: false,
            error: Some("Uygulama adı boş olamaz.".into()),
        };
    }
    if clean_path.is_empty() {
        return StartupOpResult {
            ok: false,
            error: Some("Çalıştırılabilir dosya yolu seçilmelidir.".into()),
        };
    }
    match fs::metadata(&clean_path) {
        Ok(m) if m.is_file() => {}
        Ok(_) => {
            return StartupOpResult {
                ok: false,
                error: Some(
                    "Klasör yerine çalıştırılabilir bir dosya (.exe / .lnk) seçilmelidir.".into(),
                ),
            };
        }
        Err(_) => {
            return StartupOpResult {
                ok: false,
                error: Some("Seçilen dosya yolu bulunamadı.".into()),
            };
        }
    }

    let command = if clean_args.is_empty() {
        format!("\"{clean_path}\"")
    } else {
        format!("\"{clean_path}\" {clean_args}")
    };

    if let Err(err) = write_reg_string(HKEY_CURRENT_USER, REG_RUN_SUBKEY, &clean_name, &command) {
        return StartupOpResult {
            ok: false,
            error: Some(err),
        };
    }
    let approved = [0x02u8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    let _ = write_reg_binary(
        HKEY_CURRENT_USER,
        REG_APPROVED_RUN_SUBKEY,
        &clean_name,
        &approved,
    );
    StartupOpResult {
        ok: true,
        error: None,
    }
}

#[cfg(not(windows))]
pub fn add_startup_app_win32(_input: &AddStartupAppInput) -> StartupOpResult {
    StartupOpResult {
        ok: false,
        error: Some("Windows only".into()),
    }
}

/// Removes a startup entry from Registry or Startup folder natively.
#[cfg(windows)]
pub fn remove_startup_app_win32(
    name: &str,
    scope: StartupScope,
    command: &str,
) -> StartupOpResult {
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    if matches!(scope, StartupScope::UserFolder | StartupScope::CommonFolder) {
        let allowed_dir = if scope == StartupScope::UserFolder {
            PathBuf::from(std::env::var("APPDATA").unwrap_or_default())
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs")
                .join("Startup")
        } else {
            PathBuf::from(
                std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".into()),
            )
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
        };
        let trimmed = command.trim();
        let target_path = Path::new(trimmed);
        // Reject parent-dir traversal, symlinks/reparse points, and anything outside canonical Startup dir.
        let has_parent_dir = target_path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir));
        if has_parent_dir
            || trimmed.is_empty()
            || kapsul_core::is_symlink_or_reparse_point(target_path)
            || kapsul_core::is_protected_path(trimmed)
        {
            return StartupOpResult {
                ok: false,
                error: Some("Geçersiz başlangıç klasörü yolu.".into()),
            };
        }
        let Ok(canon_allowed) = fs::canonicalize(&allowed_dir) else {
            return StartupOpResult {
                ok: false,
                error: Some("Başlangıç klasörü bulunamadı.".into()),
            };
        };
        let Ok(canon_target) = fs::canonicalize(target_path) else {
            return StartupOpResult {
                ok: false,
                error: Some("Geçersiz başlangıç klasörü yolu.".into()),
            };
        };
        let allowed_norm = canon_allowed
            .to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase();
        let target_norm = canon_target.to_string_lossy().replace('/', "\\").to_lowercase();
        if !target_norm.starts_with(&format!("{allowed_norm}\\")) {
            return StartupOpResult {
                ok: false,
                error: Some("Geçersiz başlangıç klasörü yolu.".into()),
            };
        }
        return match fs::remove_file(&canon_target) {
            Ok(()) => {
                let (hive, app_sub) = approved_hive_and_subkey(scope);
                let _ = delete_reg_value(hive, app_sub, name);
                StartupOpResult {
                    ok: true,
                    error: None,
                }
            }
            Err(err) => StartupOpResult {
                ok: false,
                error: Some(err.to_string()),
            },
        };
    }

    let (run_hive, run_sub) = match scope {
        StartupScope::HkcuRun => (HKEY_CURRENT_USER, REG_RUN_SUBKEY),
        StartupScope::HklmRun => (HKEY_LOCAL_MACHINE, REG_RUN_SUBKEY),
        StartupScope::HklmRun32 => (HKEY_LOCAL_MACHINE, REG_RUN32_SUBKEY),
        _ => unreachable!(),
    };
    let (app_hive, app_sub) = approved_hive_and_subkey(scope);

    match delete_reg_value(run_hive, run_sub, name) {
        Ok(()) => {
            let _ = delete_reg_value(app_hive, app_sub, name);
            StartupOpResult {
                ok: true,
                error: None,
            }
        }
        Err(err) => {
            let msg = if matches!(scope, StartupScope::HklmRun | StartupScope::HklmRun32) {
                "Sistem geneli başlangıç kayıtları yalnızca yönetici yetkisiyle silinebilir."
                    .to_string()
            } else {
                err
            };
            StartupOpResult {
                ok: false,
                error: Some(msg),
            }
        }
    }
}

#[cfg(not(windows))]
pub fn remove_startup_app_win32(
    _name: &str,
    _scope: StartupScope,
    _command: &str,
) -> StartupOpResult {
    StartupOpResult {
        ok: false,
        error: Some("Windows only".into()),
    }
}

// ============================================================================
// Auto-Launch (Native HKCU Run + StartupApproved & WinRT MSIX StartupTask)
// ============================================================================

#[cfg(windows)]
fn invoke_store_startup_task(action: &str) -> AutoLaunchStatus {
    use windows::ApplicationModel::StartupTask;
    use windows::core::HSTRING;

    let res = (|| -> Result<String, String> {
        let task = StartupTask::GetAsync(&HSTRING::from(STARTUP_TASK_ID))
            .map_err(|e| e.to_string())?
            .join()
            .map_err(|e| e.to_string())?;
        let state = match action {
            "enable" => task
                .RequestEnableAsync()
                .map_err(|e| e.to_string())?
                .join()
                .map_err(|e| e.to_string())?,
            "disable" => {
                task.Disable().map_err(|e| e.to_string())?;
                task.State().map_err(|e| e.to_string())?
            }
            _ => task.State().map_err(|e| e.to_string())?,
        };
        // WinRT StartupTaskState is a transparent i32 enum; Debug prints "StartupTaskState(N)",
        // so map the ABI discriminants explicitly instead of relying on `{:?}`.
        let state_name = match state.0 {
            0 => "Disabled",
            1 => "DisabledByUser",
            2 => "Enabled",
            3 => "DisabledByPolicy",
            4 => "EnabledByPolicy",
            _ => "Unsupported",
        };
        Ok(state_name.to_string())
    })();

    match res {
        Ok(raw_state) => {
            let (enabled, state) = parse_store_startup_task_state(&raw_state);
            AutoLaunchStatus {
                mode: AutoLaunchMode::Store,
                supported: true,
                enabled,
                state,
                registered_command: None,
                error: None,
            }
        }
        Err(err) => AutoLaunchStatus {
            mode: AutoLaunchMode::Store,
            supported: true,
            enabled: false,
            state: AutoLaunchState::Unsupported,
            registered_command: None,
            error: Some(err),
        },
    }
}

fn resolve_persistent_exec_path() -> String {
    if let Ok(portable) = std::env::var("PORTABLE_EXECUTABLE_FILE") {
        let trimmed = portable.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Reads native auto-launch status for Store (WinRT `StartupTask`), Registry (`HKCU\...\Run`), or Dev mode.
pub fn get_auto_launch_status_win32(is_store_package: bool) -> AutoLaunchStatus {
    if is_store_package {
        #[cfg(windows)]
        return invoke_store_startup_task("status");
    }
    if cfg!(debug_assertions) {
        return AutoLaunchStatus {
            mode: AutoLaunchMode::Dev,
            supported: false,
            enabled: false,
            state: AutoLaunchState::Unsupported,
            registered_command: None,
            error: None,
        };
    }

    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::HKEY_CURRENT_USER;

        let canonical_cmd =
            read_reg_string_value(HKEY_CURRENT_USER, REG_RUN_SUBKEY, REGISTRY_RUN_VALUE_NAME);
        let canonical_approved = read_reg_binary(
            HKEY_CURRENT_USER,
            REG_APPROVED_RUN_SUBKEY,
            REGISTRY_RUN_VALUE_NAME,
        );
        let legacy_cmd = read_reg_string_value(
            HKEY_CURRENT_USER,
            REG_RUN_SUBKEY,
            LEGACY_ELECTRON_RUN_VALUE_NAME,
        );
        let legacy_approved = read_reg_binary(
            HKEY_CURRENT_USER,
            REG_APPROVED_RUN_SUBKEY,
            LEGACY_ELECTRON_RUN_VALUE_NAME,
        );

        if let Some(cmd) = canonical_cmd {
            if !is_startup_approved_bytes_enabled(canonical_approved.as_deref()) {
                return AutoLaunchStatus {
                    mode: AutoLaunchMode::Registry,
                    supported: true,
                    enabled: false,
                    state: AutoLaunchState::DisabledByUser,
                    registered_command: Some(cmd),
                    error: None,
                };
            }
            let exe = extract_executable_from_command(&cmd);
            let exists = !exe.is_empty() && Path::new(&exe).exists();
            return AutoLaunchStatus {
                mode: AutoLaunchMode::Registry,
                supported: true,
                enabled: exists,
                state: if exists {
                    AutoLaunchState::Enabled
                } else {
                    AutoLaunchState::Disabled
                },
                registered_command: Some(cmd),
                error: None,
            };
        }

        if let Some(cmd) = legacy_cmd {
            let approved = is_startup_approved_bytes_enabled(legacy_approved.as_deref());
            let exe = extract_executable_from_command(&cmd);
            let exists = !exe.is_empty() && Path::new(&exe).exists();
            return AutoLaunchStatus {
                mode: AutoLaunchMode::Registry,
                supported: true,
                enabled: approved && exists,
                state: if !approved {
                    AutoLaunchState::DisabledByUser
                } else if exists {
                    AutoLaunchState::Enabled
                } else {
                    AutoLaunchState::Disabled
                },
                registered_command: Some(cmd),
                error: None,
            };
        }

        AutoLaunchStatus {
            mode: AutoLaunchMode::Registry,
            supported: true,
            enabled: false,
            state: AutoLaunchState::Disabled,
            registered_command: None,
            error: None,
        }
    }

    #[cfg(not(windows))]
    AutoLaunchStatus {
        mode: AutoLaunchMode::Dev,
        supported: false,
        enabled: false,
        state: AutoLaunchState::Unsupported,
        registered_command: None,
        error: None,
    }
}

/// Applies auto-launch preference natively (writes/removes `HKCU\...\Run\Kapsul` `--autostart`
/// and cleans legacy `electron.app.Kapsul`, or calls WinRT `StartupTask` in Store mode).
pub fn apply_auto_launch_win32(enabled: bool, is_store_package: bool) -> AutoLaunchStatus {
    if is_store_package {
        #[cfg(windows)]
        return invoke_store_startup_task(if enabled { "enable" } else { "disable" });
    }
    if cfg!(debug_assertions) {
        return AutoLaunchStatus {
            mode: AutoLaunchMode::Dev,
            supported: false,
            enabled,
            state: AutoLaunchState::Unsupported,
            registered_command: None,
            error: None,
        };
    }

    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::HKEY_CURRENT_USER;

        let exe_path = resolve_persistent_exec_path();
        let command = format_startup_run_command(&exe_path, &["--autostart"]);

        // Always remove legacy Electron Run entry
        let _ = delete_reg_value(
            HKEY_CURRENT_USER,
            REG_RUN_SUBKEY,
            LEGACY_ELECTRON_RUN_VALUE_NAME,
        );
        let _ = delete_reg_value(
            HKEY_CURRENT_USER,
            REG_APPROVED_RUN_SUBKEY,
            LEGACY_ELECTRON_RUN_VALUE_NAME,
        );

        if enabled {
            if command.is_empty() {
                return AutoLaunchStatus {
                    mode: AutoLaunchMode::Registry,
                    supported: true,
                    enabled: false,
                    state: AutoLaunchState::Disabled,
                    registered_command: None,
                    error: Some("Empty startup command".into()),
                };
            }
            if let Err(err) =
                write_reg_string(HKEY_CURRENT_USER, REG_RUN_SUBKEY, REGISTRY_RUN_VALUE_NAME, &command)
            {
                return AutoLaunchStatus {
                    mode: AutoLaunchMode::Registry,
                    supported: true,
                    enabled: false,
                    state: AutoLaunchState::Disabled,
                    registered_command: None,
                    error: Some(err),
                };
            }
            let approved = [0x02u8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            let _ = write_reg_binary(
                HKEY_CURRENT_USER,
                REG_APPROVED_RUN_SUBKEY,
                REGISTRY_RUN_VALUE_NAME,
                &approved,
            );
            AutoLaunchStatus {
                mode: AutoLaunchMode::Registry,
                supported: true,
                enabled: true,
                state: AutoLaunchState::Enabled,
                registered_command: Some(command),
                error: None,
            }
        } else {
            let _ = delete_reg_value(HKEY_CURRENT_USER, REG_RUN_SUBKEY, REGISTRY_RUN_VALUE_NAME);
            let _ = delete_reg_value(
                HKEY_CURRENT_USER,
                REG_APPROVED_RUN_SUBKEY,
                REGISTRY_RUN_VALUE_NAME,
            );
            AutoLaunchStatus {
                mode: AutoLaunchMode::Registry,
                supported: true,
                enabled: false,
                state: AutoLaunchState::Disabled,
                registered_command: None,
                error: None,
            }
        }
    }

    #[cfg(not(windows))]
    AutoLaunchStatus {
        mode: AutoLaunchMode::Dev,
        supported: false,
        enabled,
        state: AutoLaunchState::Unsupported,
        registered_command: None,
        error: None,
    }
}

/// Ensures Windows startup registration matches `desired_enabled` on app launch (for example after
/// upgrading from `v1.9.x`, reinstalling into a new folder, or moving a Portable binary), while
/// strictly respecting Windows Task Manager / Settings `DisabledByUser` and `DisabledByPolicy` states.
pub fn reconcile_auto_launch_on_startup_win32(
    desired_enabled: bool,
    is_store_package: bool,
) -> AutoLaunchStatus {
    let current = get_auto_launch_status_win32(is_store_package);
    if !desired_enabled || !current.supported {
        return current;
    }
    if matches!(
        current.state,
        AutoLaunchState::DisabledByUser | AutoLaunchState::DisabledByPolicy
    ) {
        return current;
    }

    if is_store_package {
        if !current.enabled && current.state == AutoLaunchState::Disabled {
            return apply_auto_launch_win32(true, true);
        }
        return current;
    }

    let current_exe = resolve_persistent_exec_path();
    let expected_cmd = format_startup_run_command(&current_exe, &["--autostart"]);
    let registered_matches = current
        .registered_command
        .as_deref()
        .is_some_and(|cmd| cmd.eq_ignore_ascii_case(&expected_cmd));

    if !current.enabled || !registered_matches {
        return apply_auto_launch_win32(true, false);
    }
    current
}
