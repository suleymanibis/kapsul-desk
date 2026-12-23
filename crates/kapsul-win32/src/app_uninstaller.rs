use std::path::Path;
use std::process::Command;

use kapsul_core::{
    AppLaunchResult, AppLaunchType, AppUninstallMethod, AppUninstallResult,
    parse_uninstall_command,
};

use crate::window_activator::try_focus_running_app_window;

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

/// Opens a file, folder, or URI using native Win32 `ShellExecuteW`.
#[cfg(windows)]
pub fn shell_open_win32(target: &str) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::PCWSTR;

    let verb = to_wide_null("open");
    let file = to_wide_null(target);
    let hinst = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (hinst.0 as isize) > 32 {
        Ok(())
    } else {
        Err(format!(
            "ShellExecuteW failed with code {} for {target}",
            hinst.0 as isize
        ))
    }
}

#[cfg(not(windows))]
pub fn shell_open_win32(_target: &str) -> Result<(), String> {
    Err("Windows only".into())
}

/// Opens a folder or selects a file in Windows Explorer natively.
pub fn open_folder_or_select_win32(target_path: &str) -> Result<(), String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let pb = Path::new(trimmed);
    if pb.is_dir() {
        return shell_open_win32(trimmed);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = Command::new("explorer.exe")
            .arg(format!("/select,{trimmed}"))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Windows only".into())
    }
}

/// Launches an installed application (or focuses its already-running window first).
pub fn launch_application_win32(
    launch_target: &str,
    launch_type: AppLaunchType,
    name: Option<&str>,
    prefer_focus_existing: bool,
) -> AppLaunchResult {
    let target = launch_target.trim();
    if target.is_empty() {
        return AppLaunchResult {
            ok: false,
            focused_existing: None,
            error: Some("Bu uygulama için başlatma yolu bulunamadı.".into()),
        };
    }

    if prefer_focus_existing && launch_type != AppLaunchType::Uri {
        let focus = try_focus_running_app_window(target, name);
        if focus.focused {
            return AppLaunchResult {
                ok: true,
                focused_existing: Some(true),
                error: None,
            };
        }
    }

    match launch_type {
        AppLaunchType::Uri => match shell_open_win32(target) {
            Ok(()) => AppLaunchResult {
                ok: true,
                focused_existing: None,
                error: None,
            },
            Err(e) => AppLaunchResult {
                ok: false,
                focused_existing: None,
                error: Some(e),
            },
        },
        AppLaunchType::Uwp => {
            let arg = format!("shell:AppsFolder\\{target}");
            match Command::new("explorer.exe").arg(arg).spawn() {
                Ok(_) => AppLaunchResult {
                    ok: true,
                    focused_existing: None,
                    error: None,
                },
                Err(e) => AppLaunchResult {
                    ok: false,
                    focused_existing: None,
                    error: Some(e.to_string()),
                },
            }
        }
        AppLaunchType::Exe | AppLaunchType::Lnk => match shell_open_win32(target) {
            Ok(()) => AppLaunchResult {
                ok: true,
                focused_existing: None,
                error: None,
            },
            Err(e) => AppLaunchResult {
                ok: false,
                focused_existing: None,
                error: Some(e),
            },
        },
    }
}

#[cfg(windows)]
fn run_uninstaller_and_wait_win32(file: &str, args: &str) -> Result<bool, (bool, String)> {
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, GetLastError};
    use windows::Win32::System::Threading::WaitForSingleObject;
    use windows::Win32::UI::Shell::{SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::PCWSTR;

    let file_w = to_wide_null(file);
    let args_w = (!args.is_empty()).then(|| to_wide_null(args));

    let mut sei = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpFile: PCWSTR(file_w.as_ptr()),
        lpParameters: args_w
            .as_ref()
            .map(|w| PCWSTR(w.as_ptr()))
            .unwrap_or(PCWSTR::null()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };

    if unsafe { ShellExecuteExW(&mut sei) }.is_err() {
        let code = unsafe { GetLastError() };
        let user_cancelled = code == ERROR_CANCELLED;
        return Err((user_cancelled, format!("ShellExecuteExW error: {:?}", code)));
    }

    if !sei.hProcess.is_invalid() && !sei.hProcess.0.is_null() {
        // Wait up to 10 minutes for uninstaller process to finish so leftover scanner triggers right after
        let _ = unsafe { WaitForSingleObject(sei.hProcess, 10 * 60 * 1000) };
        let _ = unsafe { CloseHandle(sei.hProcess) };
        return Ok(true);
    }

    Ok(false)
}

#[cfg(windows)]
fn remove_uwp_package_winrt(aumid: &str) -> Result<bool, String> {
    use windows::ApplicationModel::PackageSignatureKind;
    use windows::Management::Deployment::PackageManager;
    use windows::core::HSTRING;

    let pfn = aumid.split('!').next().unwrap_or("").trim();
    if pfn.is_empty() {
        return Ok(false);
    }
    let family_prefix = pfn.split('_').next().unwrap_or(pfn);

    let pm = PackageManager::new().map_err(|e| e.to_string())?;
    let packages = pm
        .FindPackagesByUserSecurityId(&HSTRING::new())
        .map_err(|e| e.to_string())?;

    for pkg in packages {
        let Ok(id) = pkg.Id() else {
            continue;
        };
        let pkg_pfn = id.FamilyName().map(|s| s.to_string()).unwrap_or_default();
        let pkg_name = id.Name().map(|s| s.to_string()).unwrap_or_default();
        if !pkg_pfn.eq_ignore_ascii_case(pfn) && !pkg_name.eq_ignore_ascii_case(family_prefix) {
            continue;
        }

        let is_framework = pkg.IsFramework().unwrap_or(false);
        let sig_kind = pkg.SignatureKind().ok();
        if is_framework || sig_kind == Some(PackageSignatureKind::System) {
            return Err("Windows sistem korumalı çekirdek paketi kaldırılamaz.".into());
        }

        let full_name = id.FullName().map_err(|e| e.to_string())?;
        let op = pm.RemovePackageAsync(&full_name).map_err(|e| e.to_string())?;
        let deploy_res = op.get().map_err(|e| e.to_string())?;
        let err_text = deploy_res
            .ErrorText()
            .map(|s| s.to_string())
            .unwrap_or_default();
        if !err_text.is_empty() {
            return Err(err_text);
        }
        return Ok(true);
    }

    Ok(false)
}

/// Uninstalls an application natively via Steam URI, Win32 `ShellExecuteExW` + `WaitForSingleObject`,
/// WinRT `PackageManager`, or Windows Installed Apps settings fallback. Zero PowerShell.
pub fn uninstall_application_win32(
    launch_type: AppLaunchType,
    launch_target: &str,
    uninstall_string: Option<&str>,
    steam_app_id: Option<&str>,
) -> AppUninstallResult {
    // 1. Steam native uninstall URI (strictly numeric app ID)
    if let Some(app_id) = steam_app_id.map(str::trim) {
        if !app_id.is_empty() && app_id.bytes().all(|b| b.is_ascii_digit()) {
            let uri = format!("steam://uninstall/{app_id}");
            let ok = shell_open_win32(&uri).is_ok();
            return AppUninstallResult {
                ok,
                method: AppUninstallMethod::Steam,
                waited: Some(false),
                message: None,
            };
        }
    }

    // 2. Standard Win32 Registry UninstallString via native ShellExecuteExW + WaitForSingleObject
    #[cfg(windows)]
    if let Some(raw_uninst) = uninstall_string {
        if let Some((file, args)) = parse_uninstall_command(raw_uninst) {
            if !file.is_empty() {
                match run_uninstaller_and_wait_win32(&file, &args) {
                    Ok(waited) => {
                        return AppUninstallResult {
                            ok: true,
                            method: AppUninstallMethod::Registry,
                            waited: Some(waited),
                            message: None,
                        };
                    }
                    Err((true, _)) => {
                        return AppUninstallResult {
                            ok: false,
                            method: AppUninstallMethod::Registry,
                            waited: None,
                            message: Some(
                                "Kaldırma işlemi kullanıcı tarafından iptal edildi.".into(),
                            ),
                        };
                    }
                    Err((false, err_msg)) => {
                        return AppUninstallResult {
                            ok: false,
                            method: AppUninstallMethod::Registry,
                            waited: None,
                            message: Some(err_msg),
                        };
                    }
                }
            }
        }
    }

    // 3. UWP / Microsoft Store package removal via native WinRT PackageManager
    #[cfg(windows)]
    if launch_type == AppLaunchType::Uwp && launch_target.contains('!') {
        match remove_uwp_package_winrt(launch_target) {
            Ok(true) => {
                return AppUninstallResult {
                    ok: true,
                    method: AppUninstallMethod::Uwp,
                    waited: None,
                    message: None,
                };
            }
            Ok(false) => {
                // Fall through to Windows Settings
            }
            Err(msg) => {
                return AppUninstallResult {
                    ok: false,
                    method: AppUninstallMethod::Uwp,
                    waited: None,
                    message: Some(msg),
                };
            }
        }
    }

    #[cfg(not(windows))]
    {
        let _ = (launch_type, launch_target, uninstall_string);
    }

    // 4. Fallback: open Windows native Installed Apps settings page
    let _ = shell_open_win32("ms-settings:appsfeatures");
    AppUninstallResult {
        ok: true,
        method: AppUninstallMethod::Settings,
        waited: None,
        message: None,
    }
}
