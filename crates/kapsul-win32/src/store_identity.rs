use std::path::{Path, PathBuf};

use kapsul_core::UpdateInstallMode;

pub const AUMID_DEV: &str = "com.kapsul.desk.dev";
pub const AUMID_RELEASE: &str = "com.kapsul.desk";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessIdentity {
    pub is_store_package: bool,
    pub install_mode: UpdateInstallMode,
    pub aumid: Option<String>,
}

/// Detects whether the current process is running inside a Windows Store MSIX/APPX package
/// using native `GetCurrentPackageFullName`.
pub fn is_running_as_msix_package() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
        use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;

        let mut len: u32 = 0;
        let rc = unsafe { GetCurrentPackageFullName(&mut len, windows::core::PWSTR::null()) };
        rc == ERROR_SUCCESS || rc == ERROR_INSUFFICIENT_BUFFER
    }

    #[cfg(not(windows))]
    {
        false
    }
}

/// Unified install-mode detector shared by AUMID setup and the auto-updater.
/// Priority:
/// 1. MSIX Store package (`GetCurrentPackageFullName` or `\WindowsApps\`)
/// 2. Explicit `portable` in executable filename
/// 3. Installed NSIS layout (sibling `uninstall.exe` or standard Windows install directories)
/// 4. Standalone Portable executable
pub fn detect_install_mode_for_exe(
    exe: Option<&Path>,
    is_store_package: bool,
) -> (UpdateInstallMode, Option<PathBuf>) {
    if is_store_package {
        return (UpdateInstallMode::Store, None);
    }

    let Some(exe_path) = exe else {
        return (UpdateInstallMode::Installer, None);
    };

    let full_lower = exe_path
        .to_string_lossy()
        .replace('/', "\\")
        .to_ascii_lowercase();
    if full_lower.contains("\\windowsapps\\") {
        return (UpdateInstallMode::Store, None);
    }

    let file_name_lower = exe_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if file_name_lower.contains("portable") {
        return (UpdateInstallMode::Portable, Some(exe_path.to_path_buf()));
    }

    // Tauri NSIS installs place `uninstall.exe` beside the main executable.
    if let Some(parent) = exe_path.parent() {
        if parent.join("uninstall.exe").is_file() {
            return (UpdateInstallMode::Installer, None);
        }
    }

    // Standard per-machine / per-user installer locations (and Cargo dev target dirs).
    let mut install_roots: Vec<String> = Vec::new();
    for var in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(val) = std::env::var(var) {
            let norm = val.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
            if !norm.is_empty() {
                install_roots.push(format!("{norm}\\"));
            }
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let norm = local.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
        if !norm.is_empty() {
            install_roots.push(format!("{norm}\\programs\\"));
            install_roots.push(format!("{norm}\\kapsul\\"));
        }
    }
    if install_roots.iter().any(|root| full_lower.starts_with(root))
        || full_lower.contains("\\target\\debug\\")
        || full_lower.contains("\\target\\release\\")
    {
        return (UpdateInstallMode::Installer, None);
    }

    (UpdateInstallMode::Portable, Some(exe_path.to_path_buf()))
}

pub fn detect_current_install_mode() -> (UpdateInstallMode, Option<PathBuf>) {
    let is_store = is_running_as_msix_package();
    let exe = std::env::current_exe().ok();
    detect_install_mode_for_exe(exe.as_deref(), is_store)
}

/// Launches a Windows executable (e.g. NSIS setup installer) via `ShellExecuteW("open")`
/// so UAC elevation prompts work cleanly without `ERROR_ELEVATION_REQUIRED` (OS error 740).
pub fn shell_execute_open(file_path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::PCWSTR;

        let verb: Vec<u16> = "open\0".encode_utf16().collect();
        let file_w: Vec<u16> = file_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let dir_w: Option<Vec<u16>> = file_path.parent().map(|p| {
            p.as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect()
        });
        let hinst = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(file_w.as_ptr()),
                PCWSTR::null(),
                dir_w
                    .as_ref()
                    .map(|d| PCWSTR(d.as_ptr()))
                    .unwrap_or(PCWSTR::null()),
                SW_SHOWNORMAL,
            )
        };
        if (hinst.0 as isize) <= 32 {
            return Err(format!(
                "ShellExecuteW failed with code {} while launching {}",
                hinst.0 as isize,
                file_path.display()
            ));
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = file_path;
        Err("ShellExecuteW is only supported on Windows.".into())
    }
}

/// Waits for another Windows process (`pid`) to terminate using `OpenProcess(SYNCHRONIZE)`
/// + `WaitForSingleObject`, used during pure-Rust Portable self-update handoff.
pub fn wait_for_pid_exit(pid: u32, timeout_ms: u32) {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{
            OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject,
        };

        if pid == 0 {
            return;
        }
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                let _ = WaitForSingleObject(handle, timeout_ms);
                let _ = CloseHandle(handle);
            }
        }
    }

    #[cfg(not(windows))]
    {
        let _ = (pid, timeout_ms);
    }
}

/// Configures the explicit Windows AppUserModelID for taskbar icon grouping and toast notifications.
/// Must be called BEFORE creating any window.
/// Per Store policy and Windows 11 taskbar rules, MSIX packages NEVER override their package AUMID.
pub fn configure_process_aumid(is_dev: bool) -> ProcessIdentity {
    let is_store = is_running_as_msix_package();
    if is_store {
        return ProcessIdentity {
            is_store_package: true,
            install_mode: UpdateInstallMode::Store,
            aumid: None,
        };
    }

    let aumid = if is_dev { AUMID_DEV } else { AUMID_RELEASE };

    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        use windows::core::HSTRING;
        let wide = HSTRING::from(aumid);
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&wide) };
    }

    let (install_mode, _) = detect_current_install_mode();

    ProcessIdentity {
        is_store_package: false,
        install_mode,
        aumid: Some(aumid.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn non_store_test_runner_detects_non_msix() {
        assert!(!is_running_as_msix_package());
    }

    #[test]
    fn install_mode_distinguishes_store_portable_and_nsis() {
        let (mode, _) = detect_install_mode_for_exe(Some(Path::new(r"C:\Tools\Kapsul.exe")), true);
        assert_eq!(mode, UpdateInstallMode::Store);

        let (mode, _) = detect_install_mode_for_exe(
            Some(Path::new(r"C:\Program Files\WindowsApps\SuleymanIbis.Kapsl_2.0.1.0_x64__abc\Kapsul.exe")),
            false,
        );
        assert_eq!(mode, UpdateInstallMode::Store);

        // Renamed standalone portable outside Program Files / LocalAppData\Kapsul
        let (mode, target) =
            detect_install_mode_for_exe(Some(Path::new(r"D:\Apps\Kapsul.exe")), false);
        assert_eq!(mode, UpdateInstallMode::Portable);
        assert_eq!(target, Some(PathBuf::from(r"D:\Apps\Kapsul.exe")));

        // Standard Program Files install is Installer even if parent path mentions "Portable"
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("uninstall.exe"), b"MZ").unwrap();
        let nsis_exe = tmp.path().join("Kapsul.exe");
        let (mode, target) = detect_install_mode_for_exe(Some(&nsis_exe), false);
        assert_eq!(mode, UpdateInstallMode::Installer);
        assert_eq!(target, None);
    }
}
