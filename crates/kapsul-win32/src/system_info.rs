use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use kapsul_core::{
    DiagnosticDisplayInfo, SystemDriveInfo, SystemDriveType, SystemTelemetry,
};

use crate::paths::get_known_windows_paths;

const DRIVES_CACHE_TTL: Duration = Duration::from_secs(15);

struct DrivesCache {
    items: Vec<SystemDriveInfo>,
    fetched_at: Instant,
}

static DRIVES_CACHE: OnceLock<Mutex<Option<DrivesCache>>> = OnceLock::new();

fn drives_cache() -> &'static Mutex<Option<DrivesCache>> {
    DRIVES_CACHE.get_or_init(|| Mutex::new(None))
}

fn system_drive_letter() -> String {
    if let Ok(sd) = std::env::var("SystemDrive") {
        let trimmed = sd.trim().to_ascii_uppercase();
        let bytes = trimmed.as_bytes();
        if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return trimmed;
        }
    }
    "C:".to_string()
}

fn drive_type_rank(t: SystemDriveType) -> u8 {
    match t {
        SystemDriveType::Fixed => 0,
        SystemDriveType::Removable => 1,
        SystemDriveType::Network => 2,
        SystemDriveType::Cdrom | SystemDriveType::Other => 3,
    }
}

fn sort_drives(drives: &mut [SystemDriveInfo]) {
    drives.sort_by(|a, b| {
        b.is_system
            .cmp(&a.is_system)
            .then_with(|| drive_type_rank(a.drive_type).cmp(&drive_type_rank(b.drive_type)))
            .then_with(|| a.letter.cmp(&b.letter))
    });
}

#[cfg(windows)]
fn list_drives_native_uncached() -> Vec<SystemDriveInfo> {
    use windows::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    };
    use windows::Win32::System::Diagnostics::Debug::{
        SEM_FAILCRITICALERRORS, SetThreadErrorMode, THREAD_ERROR_MODE,
    };
    use windows::core::HSTRING;

    let sys_letter = system_drive_letter();

    // Suppress Windows "Insert a disk into drive" modal dialogs for empty card readers/CD-ROMs.
    let mut prev_mode = THREAD_ERROR_MODE(0);
    let mode_changed =
        unsafe { SetThreadErrorMode(SEM_FAILCRITICALERRORS, Some(&mut prev_mode)).is_ok() };

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();

    for bit in 0u32..26 {
        if (mask & (1u32 << bit)) == 0 {
            continue;
        }
        let ch = (b'A' + bit as u8) as char;
        let letter = format!("{ch}:");
        let mount = format!("{ch}:\\");
        let wide_mount = HSTRING::from(&mount);

        let raw_type = unsafe { GetDriveTypeW(&wide_mount) };
        let drive_type = match raw_type {
            2 => SystemDriveType::Removable,
            3 => SystemDriveType::Fixed,
            4 => SystemDriveType::Network,
            5 => SystemDriveType::Cdrom,
            _ => SystemDriveType::Other,
        };

        let mut avail_bytes: u64 = 0;
        let mut total_bytes: u64 = 0;
        let mut free_bytes_raw: u64 = 0;
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                &wide_mount,
                Some(&mut avail_bytes),
                Some(&mut total_bytes),
                Some(&mut free_bytes_raw),
            )
            .is_ok()
        };
        if !ok || total_bytes == 0 {
            continue;
        }

        let free_bytes = avail_bytes.min(total_bytes);
        let used_bytes = total_bytes.saturating_sub(free_bytes);
        let used_pct = ((used_bytes as f64 / total_bytes as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8;

        let mut vol_name = [0u16; 261];
        let mut fs_name = [0u16; 64];
        let vol_ok = unsafe {
            GetVolumeInformationW(
                &wide_mount,
                Some(&mut vol_name),
                None,
                None,
                None,
                Some(&mut fs_name),
            )
            .is_ok()
        };

        let (label, file_system) = if vol_ok {
            let label = utf16_z_to_string(&vol_name).trim().to_string();
            let fs = utf16_z_to_string(&fs_name).trim().to_string();
            (label, if fs.is_empty() { None } else { Some(fs) })
        } else {
            (String::new(), None)
        };

        drives.push(SystemDriveInfo {
            is_system: letter == sys_letter,
            letter,
            mount,
            label,
            drive_type,
            file_system,
            total_bytes,
            free_bytes,
            used_bytes,
            used_pct,
        });
    }

    if mode_changed {
        let mut ignored = THREAD_ERROR_MODE(0);
        let _ = unsafe { SetThreadErrorMode(prev_mode, Some(&mut ignored)) };
    }

    sort_drives(&mut drives);
    drives
}

#[cfg(not(windows))]
fn list_drives_native_uncached() -> Vec<SystemDriveInfo> {
    Vec::new()
}

/// Lists all ready Windows drives via native `GetLogicalDrives` + `GetDiskFreeSpaceExW` + `GetVolumeInformationW`
/// with a 15-second cache (zero PowerShell / subprocess overhead).
pub fn list_system_drives(force_refresh: bool) -> Vec<SystemDriveInfo> {
    if !force_refresh {
        if let Ok(guard) = drives_cache().lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.fetched_at.elapsed() < DRIVES_CACHE_TTL {
                    return cached.items.clone();
                }
            }
        }
    }

    let fresh = list_drives_native_uncached();
    if let Ok(mut guard) = drives_cache().lock() {
        *guard = Some(DrivesCache {
            items: fresh.clone(),
            fetched_at: Instant::now(),
        });
    }
    fresh
}

pub fn invalidate_drives_cache() {
    if let Ok(mut guard) = drives_cache().lock() {
        *guard = None;
    }
}

#[cfg(windows)]
fn utf16_z_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

#[cfg(windows)]
fn read_hostname() -> String {
    use windows::Win32::System::SystemInformation::{
        ComputerNameDnsHostname, GetComputerNameExW,
    };
    use windows::core::PWSTR;

    let mut len: u32 = 256;
    let mut buf = vec![0u16; len as usize];
    let ok = unsafe {
        GetComputerNameExW(
            ComputerNameDnsHostname,
            Some(PWSTR(buf.as_mut_ptr())),
            &mut len,
        )
        .is_ok()
    };
    if ok {
        let s = String::from_utf16_lossy(&buf[..len as usize]);
        if !s.is_empty() {
            return s;
        }
    }
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "WINDOWS".into())
}

#[cfg(windows)]
fn read_username() -> String {
    use windows::Win32::System::WindowsProgramming::GetUserNameW;
    use windows::core::PWSTR;

    let mut len: u32 = 256;
    let mut buf = vec![0u16; len as usize];
    let ok = unsafe { GetUserNameW(Some(PWSTR(buf.as_mut_ptr())), &mut len).is_ok() };
    if ok && len > 0 {
        let s = utf16_z_to_string(&buf);
        if !s.is_empty() {
            return s;
        }
    }
    std::env::var("USERNAME").unwrap_or_else(|_| "user".into())
}

#[cfg(windows)]
fn read_memory_stats() -> (u64, u64) {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    if unsafe { GlobalMemoryStatusEx(&mut status).is_ok() } {
        (status.ullTotalPhys, status.ullAvailPhys)
    } else {
        (0, 0)
    }
}

#[cfg(windows)]
pub fn get_uptime_seconds() -> u64 {
    use windows::Win32::System::SystemInformation::GetTickCount64;
    unsafe { GetTickCount64() / 1000 }
}

#[cfg(not(windows))]
pub fn get_uptime_seconds() -> u64 {
    0
}

#[cfg(windows)]
pub fn get_os_release_string() -> String {
    use windows::Win32::System::Registry::{
        HKEY_LOCAL_MACHINE, KEY_READ, REG_VALUE_TYPE, RegCloseKey, RegOpenKeyExW, RegQueryValueExW,
    };
    use windows::core::w;

    fn read_reg_string(subkey: windows::core::PCWSTR, value: windows::core::PCWSTR) -> Option<String> {
        let mut hkey = windows::Win32::System::Registry::HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, subkey, Some(0), KEY_READ, &mut hkey).is_err() } {
            return None;
        }
        let mut reg_type = REG_VALUE_TYPE(0);
        let mut byte_len: u32 = 512;
        let mut buf = vec![0u8; byte_len as usize];
        let res = unsafe {
            RegQueryValueExW(
                hkey,
                value,
                None,
                Some(&mut reg_type),
                Some(buf.as_mut_ptr()),
                Some(&mut byte_len),
            )
        };
        let _ = unsafe { RegCloseKey(hkey) };
        if res.is_err() || byte_len < 2 {
            return None;
        }
        let u16_slice: Vec<u16> = buf[..byte_len as usize]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&c| u16::from_le_bytes(c))
            .collect();
        let s = utf16_z_to_string(&u16_slice).trim().to_string();
        if s.is_empty() { None } else { Some(s) }
    }

    let key = w!("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion");
    let build = read_reg_string(key, w!("CurrentBuildNumber"))
        .or_else(|| read_reg_string(key, w!("CurrentBuild")))
        .unwrap_or_else(|| "0".into());
    format!("10.0.{build}")
}

#[cfg(not(windows))]
pub fn get_os_release_string() -> String {
    "unknown".into()
}

#[cfg(windows)]
pub fn get_process_rss_bytes() -> u64 {
    use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::Threading::GetCurrentProcess;

    let mut counters = PROCESS_MEMORY_COUNTERS::default();
    let ok = unsafe {
        GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut counters,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        )
        .is_ok()
    };
    if ok {
        counters.WorkingSetSize as u64
    } else {
        0
    }
}

#[cfg(not(windows))]
pub fn get_process_rss_bytes() -> u64 {
    0
}

#[cfg(windows)]
pub fn list_diagnostic_displays() -> Vec<DiagnosticDisplayInfo> {
    use windows::Win32::Foundation::{LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::MONITORINFOF_PRIMARY;
    use windows::core::BOOL;

    unsafe extern "system" fn enum_proc(
        monitor: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = unsafe { &mut *(data.0 as *mut Vec<DiagnosticDisplayInfo>) };
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if unsafe { GetMonitorInfoW(monitor, &mut info).as_bool() } {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let scale_factor = if unsafe {
                GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
            } && dpi_x >= 96
            {
                f64::from(dpi_x) / 96.0
            } else {
                1.0
            };

            let width = info.rcMonitor.right - info.rcMonitor.left;
            let height = info.rcMonitor.bottom - info.rcMonitor.top;
            let work_w = info.rcWork.right - info.rcWork.left;
            let work_h = info.rcWork.bottom - info.rcWork.top;

            list.push(DiagnosticDisplayInfo {
                primary: (info.dwFlags & MONITORINFOF_PRIMARY) != 0,
                width: (f64::from(width) / scale_factor).round() as i32,
                height: (f64::from(height) / scale_factor).round() as i32,
                work_area_width: (f64::from(work_w) / scale_factor).round() as i32,
                work_area_height: (f64::from(work_h) / scale_factor).round() as i32,
                scale_factor,
                rotation: 0,
            });
        }
        BOOL(1)
    }

    let mut displays = Vec::new();
    let ptr = (&mut displays as *mut Vec<DiagnosticDisplayInfo>) as isize;
    let _ = unsafe { EnumDisplayMonitors(None, None, Some(enum_proc), LPARAM(ptr)) };
    displays
}

#[cfg(not(windows))]
pub fn list_diagnostic_displays() -> Vec<DiagnosticDisplayInfo> {
    Vec::new()
}

pub fn get_cpu_count() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
}

/// Native zero-subprocess implementation of `system:getTelemetry`.
pub fn get_system_telemetry(force_refresh: bool) -> SystemTelemetry {
    let quick_paths = get_known_windows_paths();
    let drives = list_system_drives(force_refresh);
    let (disk_free_bytes, disk_total_bytes) = drives
        .iter()
        .find(|d| d.is_system)
        .or_else(|| drives.first())
        .map(|d| (d.free_bytes, d.total_bytes))
        .unwrap_or((0, 0));

    #[cfg(windows)]
    let (hostname, username, total_mem_bytes, free_mem_bytes, os_version) = {
        let (total, free) = read_memory_stats();
        (
            read_hostname(),
            read_username(),
            total,
            free,
            format!("Windows_NT {}", get_os_release_string()),
        )
    };

    #[cfg(not(windows))]
    let (hostname, username, total_mem_bytes, free_mem_bytes, os_version) = (
        "unknown".into(),
        "user".into(),
        0,
        0,
        std::env::consts::OS.to_string(),
    );

    SystemTelemetry {
        hostname,
        username,
        os_version,
        uptime_seconds: get_uptime_seconds(),
        total_mem_bytes,
        free_mem_bytes,
        disk_free_bytes,
        disk_total_bytes,
        drives,
        quick_paths,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_native_windows_telemetry_and_drives() {
        let telemetry = get_system_telemetry(true);
        assert!(!telemetry.hostname.is_empty());
        assert!(!telemetry.username.is_empty());
        assert!(telemetry.total_mem_bytes > 0);
        assert!(!telemetry.drives.is_empty());
        assert!(telemetry.drives[0].is_system);
        assert!(telemetry.disk_total_bytes > 0);

        let displays = list_diagnostic_displays();
        assert!(!displays.is_empty());
        assert!(displays.iter().any(|d| d.primary));
    }
}
