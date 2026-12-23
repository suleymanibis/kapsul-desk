use std::collections::HashSet;
use std::path::Path;

use kapsul_core::cleaner::{CleanerHost, RecycleBinInfo, RecycleBinSample, WinregKeyInfo};
use kapsul_core::safety::is_protected_path;

use crate::process_list::detect_running_processes_win32;
use crate::registry_cleaner::{delete_winreg_win32, inspect_winreg_key_win32};

/// Fast batched native Win32 Recycle Bin mover via `SHFileOperationW` (`FO_DELETE | FOF_ALLOWUNDO`).
/// Zero PowerShell, zero runtime C# DLL.
#[cfg(windows)]
pub fn trash_paths_batch_win32(paths: &[String]) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::UI::Shell::{
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW,
        SHFileOperationW,
    };
    use windows::core::PCWSTR;

    let mut double_null: Vec<u16> = Vec::new();
    let mut existing_count = 0usize;

    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() || is_protected_path(trimmed) {
            continue;
        }
        if !Path::new(trimmed).exists() {
            continue;
        }
        double_null.extend(OsStr::new(trimmed).encode_wide());
        double_null.push(0);
        existing_count += 1;
    }

    if existing_count == 0 {
        return true;
    }
    double_null.push(0);

    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(double_null.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI).0 as u16,
        ..Default::default()
    };

    let rc = unsafe { SHFileOperationW(&mut op) };
    rc == 0 && !op.fAnyOperationsAborted.as_bool()
}

#[cfg(not(windows))]
pub fn trash_paths_batch_win32(_paths: &[String]) -> bool {
    false
}

/// Moves a single path to the Windows Recycle Bin via `SHFileOperationW`.
pub fn trash_single_path_win32(path: &str) -> Result<(), String> {
    if is_protected_path(path) {
        return Err("Protected path blocked.".into());
    }
    if trash_paths_batch_win32(&[path.to_string()]) && !Path::new(path).exists() {
        Ok(())
    } else {
        Err(format!("Failed to move path to Recycle Bin: {path}"))
    }
}

/// Schedules locked files for deletion on next Windows reboot via native `MoveFileExW(MOVEFILE_DELAY_UNTIL_REBOOT)`.
/// Requires administrator privileges on Windows; safely returns count of successfully queued items (0 if non-admin).
#[cfg(windows)]
pub fn schedule_delete_on_reboot_win32(paths: &[String]) -> usize {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    use windows::Win32::Storage::FileSystem::{MOVEFILE_DELAY_UNTIL_REBOOT, MoveFileExW};
    use windows::core::PCWSTR;

    let mut scheduled = 0usize;
    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() || is_protected_path(trimmed) {
            continue;
        }
        let wide: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();
        let ok = unsafe {
            MoveFileExW(
                PCWSTR(wide.as_ptr()),
                PCWSTR::null(),
                MOVEFILE_DELAY_UNTIL_REBOOT,
            )
            .is_ok()
        };
        if ok {
            scheduled += 1;
        }
    }
    scheduled
}

#[cfg(not(windows))]
pub fn schedule_delete_on_reboot_win32(_paths: &[String]) -> usize {
    0
}

/// Queries Windows Recycle Bin count, total size, and up to 50 sample items using native
/// `SHQueryRecycleBinW` + COM `SHGetKnownFolderItem(FOLDERID_RecycleBinFolder)` (0 PowerShell).
#[cfg(windows)]
pub fn scan_recycle_bin_win32() -> RecycleBinInfo {
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_RecycleBinFolder, IEnumShellItems, IShellItem,
        SHGetKnownFolderItem, SHQUERYRBINFO, SHQueryRecycleBinW, SIGDN_DESKTOPABSOLUTEPARSING,
        SIGDN_NORMALDISPLAY,
    };
    use windows::core::PCWSTR;

    let mut info = SHQUERYRBINFO {
        cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
        ..Default::default()
    };
    let (count, total_size_bytes) = unsafe {
        if SHQueryRecycleBinW(PCWSTR::null(), &mut info).is_ok() {
            (
                info.i64NumItems.max(0) as usize,
                info.i64Size.max(0) as u64,
            )
        } else {
            (0, 0)
        }
    };

    if count == 0 {
        return RecycleBinInfo {
            count: 0,
            total_size_bytes: 0,
            samples: Vec::new(),
        };
    }

    // Enumerate up to 50 sample names on a short STA COM call
    let samples = std::thread::spawn(move || -> Vec<RecycleBinSample> {
        let mut out = Vec::new();
        let com_ok = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };
        let result = (|| -> Option<()> {
            let bin: IShellItem =
                unsafe { SHGetKnownFolderItem(&FOLDERID_RecycleBinFolder, Default::default(), None).ok()? };
            let enum_items: IEnumShellItems =
                unsafe { bin.BindToHandler(None, &BHID_EnumItems).ok()? };

            let mut item_slot: [Option<IShellItem>; 1] = [None];
            while out.len() < 50 {
                let mut fetched = 0u32;
                let hr = unsafe { enum_items.Next(&mut item_slot, Some(&mut fetched)) };
                if hr.is_err() || fetched == 0 {
                    break;
                }
                if let Some(shell_item) = item_slot[0].take() {
                    let name = unsafe {
                        shell_item
                            .GetDisplayName(SIGDN_NORMALDISPLAY)
                            .ok()
                            .and_then(|pw| {
                                let s = pw.to_string().ok();
                                CoTaskMemFree(Some(pw.0.cast()));
                                s
                            })
                            .unwrap_or_else(|| "Item".to_string())
                    };
                    let path = unsafe {
                        shell_item
                            .GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)
                            .ok()
                            .and_then(|pw| {
                                let s = pw.to_string().ok();
                                CoTaskMemFree(Some(pw.0.cast()));
                                s
                            })
                            .unwrap_or_else(|| "Recycle Bin".to_string())
                    };
                    let (size_bytes, modified_at) = std::fs::metadata(&path)
                        .map(|m| {
                            let mod_iso = m
                                .modified()
                                .ok()
                                .map(|st| {
                                    let dt: chrono::DateTime<chrono::Utc> = st.into();
                                    dt.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
                                })
                                .unwrap_or_default();
                            (m.len(), mod_iso)
                        })
                        .unwrap_or((0, String::new()));

                    out.push(RecycleBinSample {
                        name,
                        path,
                        size_bytes,
                        modified_at,
                    });
                }
            }
            Some(())
        })();
        let _ = result;
        if com_ok {
            unsafe { CoUninitialize() };
        }
        out
    })
    .join()
    .unwrap_or_default();

    RecycleBinInfo {
        count,
        total_size_bytes,
        samples,
    }
}

#[cfg(not(windows))]
pub fn scan_recycle_bin_win32() -> RecycleBinInfo {
    RecycleBinInfo::default()
}

/// Empties the Windows Recycle Bin natively via `SHEmptyRecycleBinW` (0 PowerShell).
#[cfg(windows)]
pub fn empty_recycle_bin_win32() -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{
        SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND, SHEmptyRecycleBinW,
    };
    use windows::core::PCWSTR;

    let res = unsafe {
        SHEmptyRecycleBinW(
            HWND::default(),
            PCWSTR::null(),
            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
        )
    };
    match res {
        Ok(()) => Ok(()),
        Err(err) => {
            // E_UNEXPECTED (0x8000FFFF) is returned by SHEmptyRecycleBinW when bin is already empty
            if err.code().0 as u32 == 0x8000_FFFF {
                Ok(())
            } else {
                Err(format!("SHEmptyRecycleBinW failed: {err}"))
            }
        }
    }
}

#[cfg(not(windows))]
pub fn empty_recycle_bin_win32() -> Result<(), String> {
    Err("Windows only".into())
}

/// Native Win32 implementation of `kapsul_core::cleaner::CleanerHost`.
#[derive(Debug, Default, Clone, Copy)]
pub struct Win32CleanerHost;

impl CleanerHost for Win32CleanerHost {
    fn detect_running_processes(&self) -> HashSet<String> {
        detect_running_processes_win32()
    }

    fn scan_recycle_bin(&self) -> RecycleBinInfo {
        scan_recycle_bin_win32()
    }

    fn empty_recycle_bin(&self) -> Result<(), String> {
        empty_recycle_bin_win32()
    }

    fn trash_paths_batch(&self, paths: &[String]) -> bool {
        trash_paths_batch_win32(paths)
    }

    fn trash_single_path(&self, path: &str) -> Result<(), String> {
        trash_single_path_win32(path)
    }

    fn schedule_delete_on_reboot(&self, paths: &[String]) -> usize {
        schedule_delete_on_reboot_win32(paths)
    }

    fn inspect_winreg_key(&self, reg_path: &str, value_name: Option<&str>) -> WinregKeyInfo {
        inspect_winreg_key_win32(reg_path, value_name)
    }

    fn delete_winreg(&self, reg_path: &str, value_name: Option<&str>) -> Result<(), String> {
        delete_winreg_win32(reg_path, value_name)
    }
}
