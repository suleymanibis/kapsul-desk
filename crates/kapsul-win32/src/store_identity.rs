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

    let install_mode = if is_portable_execution() {
        UpdateInstallMode::Portable
    } else {
        UpdateInstallMode::Installer
    };

    ProcessIdentity {
        is_store_package: false,
        install_mode,
        aumid: Some(aumid.to_string()),
    }
}

fn is_portable_execution() -> bool {
    if std::env::var_os("PORTABLE_EXECUTABLE_DIR").is_some() {
        return true;
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(name) = exe.file_name().and_then(|n| n.to_str()) {
            if name.to_ascii_lowercase().contains("portable") {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn non_store_test_runner_detects_non_msix() {
        assert!(!is_running_as_msix_package());
    }
}
