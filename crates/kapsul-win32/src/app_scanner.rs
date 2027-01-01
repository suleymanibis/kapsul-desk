use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use kapsul_core::{
    AppLaunchType, AppScanResult, AppSource, PersistedUserData, RawAppEntry, clean_icon_path,
    is_noise_app_entry, merge_raw_apps, parse_registry_install_date,
};
use regex::Regex;
use walkdir::WalkDir;

use crate::shell_links::resolve_shortcut_info_batch;

const APP_SCAN_CACHE_TTL: Duration = Duration::from_secs(30);

struct CachedScan {
    result: AppScanResult,
    fetched_at: Instant,
}

static APP_SCAN_CACHE: OnceLock<Mutex<Option<CachedScan>>> = OnceLock::new();

fn cache_mutex() -> &'static Mutex<Option<CachedScan>> {
    APP_SCAN_CACHE.get_or_init(|| Mutex::new(None))
}

pub fn invalidate_app_scan_cache() {
    if let Ok(mut guard) = cache_mutex().lock() {
        *guard = None;
    }
}

/// Scans installed Windows applications natively (Registry Uninstall 64+32+HKCU, Start Menu `.lnk`,
/// COM `FOLDERID_AppsFolder` UWP/Appx, Steam, Epic, Riot) with a 30-second cache. Zero PowerShell.
pub fn scan_installed_apps_win32(
    user_data: &PersistedUserData,
    force: bool,
) -> AppScanResult {
    if !force {
        if let Ok(guard) = cache_mutex().lock() {
            if let Some(ref cached) = *guard {
                if cached.fetched_at.elapsed() < APP_SCAN_CACHE_TTL {
                    return cached.result.clone();
                }
            }
        }
    }

    let started = Instant::now();
    let mut all_raw: Vec<RawAppEntry> = Vec::new();
    all_raw.extend(scan_steam_games());
    all_raw.extend(scan_epic_games());
    all_raw.extend(scan_riot_games());
    all_raw.extend(scan_registry_uninstall());
    all_raw.extend(scan_start_menu_shortcuts());
    all_raw.extend(scan_uwp_apps_folder());

    let result = merge_raw_apps(all_raw, user_data, started.elapsed().as_millis() as u64);

    if let Ok(mut guard) = cache_mutex().lock() {
        *guard = Some(CachedScan {
            result: result.clone(),
            fetched_at: Instant::now(),
        });
    }
    result
}

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

#[cfg(windows)]
fn read_reg_string(hkey: windows::Win32::System::Registry::HKEY, name: &str) -> Option<String> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE, RegQueryValueExW};
    use windows::core::PCWSTR;

    let name_w = to_wide_null(name);
    let mut val_type = REG_VALUE_TYPE(0);
    let mut byte_len = 0u32;
    let rc = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut val_type),
            None,
            Some(&mut byte_len),
        )
    };
    if rc != ERROR_SUCCESS || byte_len == 0 || (val_type != REG_SZ && val_type != REG_EXPAND_SZ) {
        return None;
    }
    let mut buf = vec![0u8; byte_len as usize];
    let rc2 = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut val_type),
            Some(buf.as_mut_ptr()),
            Some(&mut byte_len),
        )
    };
    if rc2 != ERROR_SUCCESS {
        return None;
    }
    let used = (byte_len as usize).min(buf.len());
    let u16s: Vec<u16> = buf[..used]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_le_bytes(*c))
        .collect();
    let len = u16s.iter().position(|&c| c == 0).unwrap_or(u16s.len());
    let raw_str = String::from_utf16_lossy(&u16s[..len]).trim().to_string();
    if raw_str.is_empty() {
        return None;
    }
    let s = if val_type == REG_EXPAND_SZ {
        crate::paths::expand_windows_env_vars(&raw_str)
    } else {
        raw_str
    };
    (!s.is_empty()).then_some(s)
}

#[cfg(windows)]
fn read_reg_dword(hkey: windows::Win32::System::Registry::HKEY, name: &str) -> Option<u32> {
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{REG_DWORD, REG_VALUE_TYPE, RegQueryValueExW};
    use windows::core::PCWSTR;

    let name_w = to_wide_null(name);
    let mut val_type = REG_VALUE_TYPE(0);
    let mut data = 0u32;
    let mut byte_len = 4u32;
    let rc = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            Some(&mut val_type),
            Some((&mut data as *mut u32).cast()),
            Some(&mut byte_len),
        )
    };
    if rc == ERROR_SUCCESS && val_type == REG_DWORD {
        Some(data)
    } else {
        None
    }
}

#[cfg(windows)]
fn scan_registry_uninstall() -> Vec<RawAppEntry> {
    use windows::Win32::Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    let sources = [
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            KEY_READ | KEY_WOW64_64KEY,
        ),
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            KEY_READ | KEY_WOW64_32KEY,
        ),
        (
            HKEY_CURRENT_USER,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            KEY_READ,
        ),
    ];

    let mut out = Vec::new();
    let mut sub_name = vec![0u16; 512];

    for (root_hive, subkey_path, access) in sources {
        let sub_w = to_wide_null(subkey_path);
        let mut parent_key = HKEY::default();
        if unsafe { RegOpenKeyExW(root_hive, PCWSTR(sub_w.as_ptr()), Some(0), access, &mut parent_key) }
            != ERROR_SUCCESS
        {
            continue;
        }

        let mut index = 0u32;
        loop {
            let mut len = sub_name.len() as u32;
            let rc = unsafe {
                RegEnumKeyExW(
                    parent_key,
                    index,
                    Some(PWSTR(sub_name.as_mut_ptr())),
                    &mut len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if rc == ERROR_NO_MORE_ITEMS {
                break;
            }
            index += 1;
            if rc != ERROR_SUCCESS || len == 0 {
                continue;
            }

            let child_name = String::from_utf16_lossy(&sub_name[..len as usize]);
            let child_w = to_wide_null(&child_name);
            let mut child_key = HKEY::default();
            if unsafe {
                RegOpenKeyExW(parent_key, PCWSTR(child_w.as_ptr()), Some(0), access, &mut child_key)
            } != ERROR_SUCCESS
            {
                continue;
            }

            let sys_comp = read_reg_dword(child_key, "SystemComponent").unwrap_or(0);
            let parent_key_name = read_reg_string(child_key, "ParentKeyName");
            let release_type = read_reg_string(child_key, "ReleaseType");
            let display_name = read_reg_string(child_key, "DisplayName");

            if sys_comp != 1
                && parent_key_name.is_none()
                && !matches!(
                    release_type.as_deref(),
                    Some("Update") | Some("Security Update")
                )
            {
                if let Some(name) = display_name {
                    if !is_noise_app_entry(&name) {
                        let publisher =
                            read_reg_string(child_key, "Publisher").unwrap_or_default();
                        let version =
                            read_reg_string(child_key, "DisplayVersion").unwrap_or_default();
                        let install_location =
                            read_reg_string(child_key, "InstallLocation").unwrap_or_default();
                        let raw_icon =
                            read_reg_string(child_key, "DisplayIcon").unwrap_or_default();
                        let icon = clean_icon_path(&raw_icon);
                        let uninstall_string = read_reg_string(child_key, "UninstallString");
                        let quiet_uninstall_string =
                            read_reg_string(child_key, "QuietUninstallString");
                        let install_date = read_reg_string(child_key, "InstallDate")
                            .and_then(|d| parse_registry_install_date(&d));
                        let size_bytes = read_reg_dword(child_key, "EstimatedSize")
                            .filter(|&kb| kb > 0)
                            .map(|kb| u64::from(kb) * 1024);

                        let icon_lower = icon.to_ascii_lowercase();
                        let launch_target = if icon_lower.ends_with(".exe")
                            && !icon_lower.contains("unins")
                        {
                            icon.clone()
                        } else if !install_location.is_empty() {
                            install_location.clone()
                        } else {
                            String::new()
                        };

                        out.push(RawAppEntry {
                            name,
                            publisher,
                            version,
                            install_location,
                            launch_target,
                            launch_type: AppLaunchType::Exe,
                            icon_path: icon,
                            size_bytes,
                            install_date,
                            source: AppSource::Registry,
                            platform_badge: None,
                            uninstall_string,
                            quiet_uninstall_string,
                            steam_app_id: None,
                        });
                    }
                }
            }

            let _ = unsafe { RegCloseKey(child_key) };
        }

        let _ = unsafe { RegCloseKey(parent_key) };
    }

    out
}

#[cfg(not(windows))]
fn scan_registry_uninstall() -> Vec<RawAppEntry> {
    Vec::new()
}

fn scan_start_menu_shortcuts() -> Vec<RawAppEntry> {
    let mut menu_dirs: Vec<PathBuf> = Vec::new();
    if let Ok(pd) = std::env::var("ProgramData") {
        menu_dirs.push(
            PathBuf::from(pd)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        menu_dirs.push(
            PathBuf::from(ad)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }

    let mut lnk_paths: Vec<String> = Vec::new();
    for dir in menu_dirs {
        if !dir.is_dir() {
            continue;
        }
        for entry in WalkDir::new(dir)
            .max_depth(5)
            .follow_links(false)
            .into_iter()
            .flatten()
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("lnk"))
                .unwrap_or(false)
            {
                lnk_paths.push(path.to_string_lossy().into_owned());
            }
        }
    }

    let resolved_map = resolve_shortcut_info_batch(&lnk_paths);
    let mut out = Vec::new();

    for lnk_str in lnk_paths {
        let Some(info) = resolved_map.get(&lnk_str) else {
            continue;
        };
        let target = info.target_path.trim();
        let target_lower = target.to_ascii_lowercase();
        if !(target_lower.ends_with(".exe")
            || target_lower.ends_with(".cmd")
            || target_lower.ends_with(".bat")
            || target_lower.ends_with(".msc"))
        {
            continue;
        }
        let pb = Path::new(&lnk_str);
        let name = pb
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if name.is_empty() || is_noise_app_entry(&name) {
            continue;
        }
        // Ignore dev-only Electron shortcut pointing inside node_modules\electron\dist\electron.exe
        if name.eq_ignore_ascii_case("electron")
            && target_lower.ends_with("\\node_modules\\electron\\dist\\electron.exe")
        {
            continue;
        }

        let raw_icon = if !info.icon_location.is_empty() && !info.icon_location.starts_with(',') {
            info.icon_location.as_str()
        } else {
            target
        };
        let icon = clean_icon_path(raw_icon);
        let install_location = Path::new(target)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        out.push(RawAppEntry {
            name,
            publisher: String::new(),
            version: String::new(),
            install_location,
            launch_target: lnk_str,
            launch_type: AppLaunchType::Lnk,
            icon_path: icon,
            size_bytes: None,
            install_date: None,
            source: AppSource::StartMenu,
            platform_badge: None,
            uninstall_string: None,
            quiet_uninstall_string: None,
            steam_app_id: None,
        });
    }

    out
}

/// Enumerates UWP / Microsoft Store apps natively via COM `FOLDERID_AppsFolder` + `PKEY_AppUserModel_ID`.
/// Zero PowerShell (`Get-StartApps` removed).
#[cfg(windows)]
fn scan_uwp_apps_folder() -> Vec<RawAppEntry> {
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, IShellItem2,
        SHGetKnownFolderItem, SIGDN_NORMALDISPLAY,
    };
    use windows::core::{GUID, Interface};

    // PKEY_AppUserModel_ID = {9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}, 5
    const PKEY_AUMID: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
        pid: 5,
    };

    std::thread::spawn(|| -> Vec<RawAppEntry> {
        let mut out = Vec::new();
        let com_ok = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };
        let _ = (|| -> Option<()> {
            let folder: IShellItem = unsafe {
                SHGetKnownFolderItem(&FOLDERID_AppsFolder, Default::default(), None).ok()?
            };
            let enum_items: IEnumShellItems =
                unsafe { folder.BindToHandler(None, &BHID_EnumItems).ok()? };

            let mut slot: [Option<IShellItem>; 1] = [None];
            loop {
                let mut fetched = 0u32;
                let hr = unsafe { enum_items.Next(&mut slot, Some(&mut fetched)) };
                if hr.is_err() || fetched == 0 {
                    break;
                }
                let Some(item) = slot[0].take() else {
                    continue;
                };
                let Ok(item2) = item.cast::<IShellItem2>() else {
                    continue;
                };
                let app_id = unsafe {
                    item2.GetString(&PKEY_AUMID).ok().and_then(|pw| {
                        let s = pw.to_string().ok();
                        CoTaskMemFree(Some(pw.0.cast()));
                        s
                    })
                };
                let Some(app_id) = app_id else {
                    continue;
                };
                if !app_id.contains('!') {
                    continue;
                }
                let name = unsafe {
                    item.GetDisplayName(SIGDN_NORMALDISPLAY)
                        .ok()
                        .and_then(|pw| {
                            let s = pw.to_string().ok();
                            CoTaskMemFree(Some(pw.0.cast()));
                            s
                        })
                        .unwrap_or_default()
                };
                let trimmed = name.trim();
                if trimmed.is_empty() || is_noise_app_entry(trimmed) {
                    continue;
                }
                out.push(RawAppEntry {
                    name: trimmed.to_string(),
                    publisher: "Microsoft Store".to_string(),
                    version: String::new(),
                    install_location: String::new(),
                    launch_target: app_id,
                    launch_type: AppLaunchType::Uwp,
                    icon_path: String::new(),
                    size_bytes: None,
                    install_date: None,
                    source: AppSource::Uwp,
                    platform_badge: Some("Store".to_string()),
                    uninstall_string: None,
                    quiet_uninstall_string: None,
                    steam_app_id: None,
                });
            }
            Some(())
        })();
        if com_ok {
            unsafe { CoUninitialize() };
        }
        out
    })
    .join()
    .unwrap_or_default()
}

#[cfg(not(windows))]
fn scan_uwp_apps_folder() -> Vec<RawAppEntry> {
    Vec::new()
}

fn get_steam_install_path() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from("C:\\Program Files (x86)\\Steam"),
        PathBuf::from("C:\\Program Files\\Steam"),
        PathBuf::from("D:\\Steam"),
        PathBuf::from("E:\\Steam"),
    ];

    #[cfg(windows)]
    {
        use windows::Win32::Foundation::ERROR_SUCCESS;
        use windows::Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_READ, RegCloseKey, RegOpenKeyExW,
        };
        use windows::core::PCWSTR;

        let sub_w = to_wide_null("Software\\Valve\\Steam");
        let mut hkey = HKEY::default();
        if unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(sub_w.as_ptr()),
                Some(0),
                KEY_READ,
                &mut hkey,
            )
        } == ERROR_SUCCESS
        {
            if let Some(p) = read_reg_string(hkey, "SteamPath") {
                candidates.insert(0, PathBuf::from(p.replace('/', "\\")));
            }
            let _ = unsafe { RegCloseKey(hkey) };
        }
    }

    candidates
        .into_iter()
        .find(|dir| dir.join("steamapps").is_dir())
}

fn parse_acf_field(content: &str, field: &str) -> String {
    let Ok(rx) = Regex::new(&format!(r#"(?i)"{}"\s+"([^"]*)""#, regex::escape(field))) else {
        return String::new();
    };
    rx.captures(content)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default()
}

fn scan_steam_games() -> Vec<RawAppEntry> {
    let Some(steam_path) = get_steam_install_path() else {
        return Vec::new();
    };

    let mut libraries: HashSet<PathBuf> = HashSet::new();
    libraries.insert(steam_path.clone());

    if let Ok(vdf) = fs::read_to_string(steam_path.join("steamapps").join("libraryfolders.vdf")) {
        let rx = Regex::new(r#"(?i)"path"\s+"([^"]+)""#).expect("valid vdf rx");
        for cap in rx.captures_iter(&vdf) {
            if let Some(m) = cap.get(1) {
                let p = m.as_str().replace("\\\\", "\\");
                if !p.is_empty() {
                    libraries.insert(PathBuf::from(p));
                }
            }
        }
    }

    let acf_rx = Regex::new(r"(?i)^appmanifest_\d+\.acf$").expect("valid acf rx");
    let mut results = Vec::new();

    for lib in libraries {
        let steamapps = lib.join("steamapps");
        let Ok(entries) = fs::read_dir(&steamapps) else {
            continue;
        };
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().into_owned();
            if !acf_rx.is_match(&fname) {
                continue;
            }
            let Ok(content) = fs::read_to_string(entry.path()) else {
                continue;
            };
            let app_id = parse_acf_field(&content, "appid");
            let name = parse_acf_field(&content, "name");
            if app_id.is_empty() || name.is_empty() || is_noise_app_entry(&name) {
                continue;
            }
            let installdir = parse_acf_field(&content, "installdir");
            let size_on_disk = parse_acf_field(&content, "SizeOnDisk")
                .parse::<u64>()
                .ok()
                .filter(|&v| v > 0);
            let full_install = if !installdir.is_empty() {
                steamapps
                    .join("common")
                    .join(installdir)
                    .to_string_lossy()
                    .into_owned()
            } else {
                String::new()
            };

            results.push(RawAppEntry {
                name,
                publisher: "Steam".to_string(),
                version: String::new(),
                install_location: full_install,
                launch_target: format!("steam://rungameid/{app_id}"),
                launch_type: AppLaunchType::Uri,
                icon_path: String::new(),
                size_bytes: size_on_disk,
                install_date: None,
                source: AppSource::Steam,
                platform_badge: Some("Steam".to_string()),
                uninstall_string: None,
                quiet_uninstall_string: None,
                steam_app_id: Some(app_id),
            });
        }
    }

    results
}

fn scan_epic_games() -> Vec<RawAppEntry> {
    let manifest_dir = Path::new("C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests");
    let Ok(entries) = fs::read_dir(manifest_dir) else {
        return Vec::new();
    };
    let mut results = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("item") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        let Some(display_name) = val
            .get("DisplayName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let install_loc = val
            .get("InstallLocation")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let launch_exe = val
            .get("LaunchExecutable")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let app_name = val.get("AppName").and_then(|v| v.as_str()).unwrap_or("");
        let exe_path = if !install_loc.is_empty() && !launch_exe.is_empty() {
            Path::new(&install_loc)
                .join(launch_exe)
                .to_string_lossy()
                .into_owned()
        } else {
            String::new()
        };
        let (launch_target, launch_type) = if !app_name.is_empty() {
            (
                format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"),
                AppLaunchType::Uri,
            )
        } else {
            (exe_path.clone(), AppLaunchType::Exe)
        };
        results.push(RawAppEntry {
            name: display_name.to_string(),
            publisher: "Epic Games".to_string(),
            version: val
                .get("AppVersionString")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            install_location: install_loc,
            launch_target,
            launch_type,
            icon_path: exe_path,
            size_bytes: val.get("InstallSize").and_then(|v| v.as_u64()),
            install_date: None,
            source: AppSource::Epic,
            platform_badge: Some("Epic".to_string()),
            uninstall_string: None,
            quiet_uninstall_string: None,
            steam_app_id: None,
        });
    }
    results
}

fn scan_riot_games() -> Vec<RawAppEntry> {
    let riot_path = Path::new("C:\\ProgramData\\Riot Games\\RiotClientInstalls.json");
    let Ok(raw) = fs::read_to_string(riot_path) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Vec::new();
    };
    let client_exe = val
        .get("rc_live")
        .and_then(|v| v.as_str())
        .or_else(|| val.get("rc_default").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();

    let known = [
        ("VALORANT", "C:\\Riot Games\\VALORANT"),
        ("League of Legends", "C:\\Riot Games\\League of Legends"),
    ];
    let mut results = Vec::new();
    for (name, folder) in known {
        if Path::new(folder).exists() {
            results.push(RawAppEntry {
                name: name.to_string(),
                publisher: "Riot Games".to_string(),
                version: String::new(),
                install_location: folder.to_string(),
                launch_target: if !client_exe.is_empty() {
                    client_exe.clone()
                } else {
                    folder.to_string()
                },
                launch_type: AppLaunchType::Exe,
                icon_path: client_exe.clone(),
                size_bytes: None,
                install_date: None,
                source: AppSource::Riot,
                platform_badge: Some("Riot".to_string()),
                uninstall_string: None,
                quiet_uninstall_string: None,
                steam_app_id: None,
            });
        }
    }
    results
}
