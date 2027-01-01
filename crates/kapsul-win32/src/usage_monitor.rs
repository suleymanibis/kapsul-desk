use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use kapsul_core::{RawSamplePayload, RawSampleProcess, UsageTrackerStore};

use crate::startup::read_pe_version_string_win32;
use crate::system_info::get_cpu_count;

static DESC_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn cached_file_description(exe_path: &str) -> String {
    if exe_path.is_empty() {
        return String::new();
    }
    let cache = DESC_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let key = exe_path.to_ascii_lowercase();
    if let Ok(guard) = cache.lock() {
        if let Some(val) = guard.get(&key) {
            return val.clone();
        }
    }
    let desc = read_pe_version_string_win32(exe_path, "FileDescription");
    if let Ok(mut guard) = cache.lock() {
        if guard.len() >= 512 {
            guard.clear();
        }
        guard.insert(key, desc.clone());
    }
    desc
}

/// Collects a native Win32 process/foreground/RAM/CPU/(optional PDH GPU) sample with ZERO PowerShell
/// and ZERO runtime C# DLLs (`kapsul-fg-v1.dll` completely eliminated).
#[cfg(windows)]
pub fn sample_processes_win32(include_gpu: bool) -> RawSamplePayload {
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND, LPARAM};
    use windows::core::BOOL;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow,
        GetWindowThreadProcessId, IsWindowVisible,
    };
    use windows::core::PWSTR;

    /// For UWP windows hosted inside `ApplicationFrameHost.exe`, resolves the real child
    /// `CoreWindow` process PID so daily-used Store/UWP apps (WhatsApp, Spotify, etc.)
    /// are credited instead of the ignored `ApplicationFrameHost` wrapper.
    unsafe fn resolve_real_window_pid(hwnd: HWND) -> u32 {
        let mut host_pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut host_pid));
        if host_pid == 0 {
            return 0;
        }
        let mut cls_buf = [0u16; 64];
        let cls_len = GetClassNameW(hwnd, &mut cls_buf);
        let is_uwp_frame = cls_len > 0
            && String::from_utf16_lossy(&cls_buf[..cls_len as usize]) == "ApplicationFrameWindow";
        if !is_uwp_frame {
            return host_pid;
        }
        struct ChildSearch {
            host_pid: u32,
            found_pid: u32,
        }
        unsafe extern "system" fn enum_child(child: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut ChildSearch);
            let mut cpid = 0u32;
            GetWindowThreadProcessId(child, Some(&mut cpid));
            if cpid != 0 && cpid != ctx.host_pid {
                ctx.found_pid = cpid;
                return BOOL(0);
            }
            BOOL(1)
        }
        let mut search = ChildSearch {
            host_pid,
            found_pid: 0,
        };
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(enum_child),
            LPARAM((&mut search as *mut ChildSearch) as isize),
        );
        if search.found_pid != 0 {
            search.found_pid
        } else {
            host_pid
        }
    }

    // 1. Foreground window PID (UWP-aware)
    let fg_pid = unsafe {
        let fg = GetForegroundWindow();
        if !fg.is_invalid() && !fg.0.is_null() {
            resolve_real_window_pid(fg)
        } else {
            0
        }
    };

    // 2. Collect PIDs that own a visible top-level window (including UWP child PIDs)
    let mut window_pids: HashSet<u32> = HashSet::new();
    unsafe extern "system" fn enum_visible_pids(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if unsafe { IsWindowVisible(hwnd) }.as_bool() {
            let set = unsafe { &mut *(lparam.0 as *mut HashSet<u32>) };
            let pid = unsafe { resolve_real_window_pid(hwnd) };
            if pid != 0 {
                set.insert(pid);
            }
        }
        BOOL(1)
    }
    let _ = unsafe {
        EnumWindows(
            Some(enum_visible_pids),
            LPARAM((&mut window_pids as *mut HashSet<u32>) as isize),
        )
    };

    // 3. Optional PDH GPU Engine utilization (ONLY when Usage tab is active)
    let gpu_by_pid = if include_gpu {
        sample_gpu_utilization_pdh()
    } else {
        HashMap::new()
    };

    // 4. Process snapshot via CreateToolhelp32Snapshot
    let mut procs = Vec::new();
    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return RawSamplePayload {
            fg_pid,
            cpu_count: get_cpu_count(),
            ts_ms: UsageTrackerStore::now_unix_ms(),
            procs,
            gpu_by_pid,
        };
    };

    let mut pe = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut path_buf = vec![0u16; 1024];

    if unsafe { Process32FirstW(snap, &mut pe).is_ok() } {
        loop {
            let pid = pe.th32ProcessID;
            if pid > 4 {
                let len = pe
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(pe.szExeFile.len());
                let raw_name = String::from_utf16_lossy(&pe.szExeFile[..len]);
                let name = raw_name
                    .strip_suffix(".exe")
                    .or_else(|| raw_name.strip_suffix(".EXE"))
                    .unwrap_or(&raw_name)
                    .to_string();
                let has_window = window_pids.contains(&pid);

                if let Ok(handle) =
                    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }
                {
                    let mut pmc = PROCESS_MEMORY_COUNTERS {
                        cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                        ..Default::default()
                    };
                    let ram_bytes = if unsafe {
                        GetProcessMemoryInfo(
                            handle,
                            &mut pmc,
                            std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                        )
                        .is_ok()
                    } {
                        pmc.WorkingSetSize as u64
                    } else {
                        0
                    };

                    if has_window || ram_bytes >= 25 * 1024 * 1024 || pid == fg_pid {
                        let mut plen = path_buf.len() as u32;
                        let path_str = if unsafe {
                            QueryFullProcessImageNameW(
                                handle,
                                PROCESS_NAME_WIN32,
                                PWSTR(path_buf.as_mut_ptr()),
                                &mut plen,
                            )
                            .is_ok()
                        } && plen > 0
                        {
                            String::from_utf16_lossy(&path_buf[..plen as usize])
                        } else {
                            String::new()
                        };

                        let mut creation = FILETIME::default();
                        let mut exit = FILETIME::default();
                        let mut kernel = FILETIME::default();
                        let mut user = FILETIME::default();
                        let cpu_ms = if unsafe {
                            GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user)
                                .is_ok()
                        } {
                            let k = (u64::from(kernel.dwHighDateTime) << 32)
                                | u64::from(kernel.dwLowDateTime);
                            let u = (u64::from(user.dwHighDateTime) << 32)
                                | u64::from(user.dwLowDateTime);
                            // FILETIME is 100-nanosecond ticks -> divide by 10_000 for ms
                            ((k.saturating_add(u)) as f64) / 10_000.0
                        } else {
                            0.0
                        };

                        let desc = cached_file_description(&path_str);
                        procs.push(RawSampleProcess {
                            pid,
                            name,
                            path: path_str,
                            desc,
                            ram_bytes,
                            cpu_ms,
                            has_window,
                        });
                    }

                    let _ = unsafe { CloseHandle(handle) };
                }
            }

            if unsafe { Process32NextW(snap, &mut pe).is_err() } {
                break;
            }
        }
    }

    let _ = unsafe { CloseHandle(snap) };

    RawSamplePayload {
        fg_pid,
        cpu_count: get_cpu_count(),
        ts_ms: UsageTrackerStore::now_unix_ms(),
        procs,
        gpu_by_pid,
    }
}

#[cfg(windows)]
fn sample_gpu_utilization_pdh() -> HashMap<u32, f64> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::time::Duration;

    use windows::Win32::System::Performance::{
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW,
    };
    use windows::core::PCWSTR;

    let mut gpu_map: HashMap<u32, f64> = HashMap::new();
    let mut query = PDH_HQUERY::default();
    if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
        return gpu_map;
    }

    let counter_path: Vec<u16> = OsStr::new("\\GPU Engine(*)\\Utilization Percentage")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut counter = PDH_HCOUNTER::default();
    if unsafe { PdhAddEnglishCounterW(query, PCWSTR(counter_path.as_ptr()), 0, &mut counter) } != 0
    {
        let _ = unsafe { PdhCloseQuery(query) };
        return gpu_map;
    }

    // PDH rate counters require two samples separated by a brief delta
    if unsafe { PdhCollectQueryData(query) } == 0 {
        std::thread::sleep(Duration::from_millis(120));
        if unsafe { PdhCollectQueryData(query) } == 0 {
            let mut buf_size = 0u32;
            let mut item_count = 0u32;
            let rc = unsafe {
                PdhGetFormattedCounterArrayW(
                    counter,
                    PDH_FMT_DOUBLE,
                    &mut buf_size,
                    &mut item_count,
                    None,
                )
            };
            if rc == PDH_MORE_DATA && buf_size > 0 && item_count > 0 {
                // Retry up to 3 times if new GPU engine instances appear between size probe and read.
                const PDH_CSTATUS_VALID_DATA: u32 = 0x0000_0000;
                const PDH_CSTATUS_NEW_DATA: u32 = 0x0000_0001;
                let mut cur_buf_size = buf_size;
                let mut cur_item_count = item_count;
                for _ in 0..3 {
                    // Allocate 8-byte aligned buffer to satisfy PDH_FMT_COUNTERVALUE_ITEM_W alignment.
                    let word_count = (cur_buf_size as usize).div_ceil(std::mem::size_of::<u64>());
                    let mut raw = vec![0u64; word_count];
                    let mut alloc_bytes = (raw.len() * std::mem::size_of::<u64>()) as u32;
                    let rc2 = unsafe {
                        PdhGetFormattedCounterArrayW(
                            counter,
                            PDH_FMT_DOUBLE,
                            &mut alloc_bytes,
                            &mut cur_item_count,
                            Some(raw.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>()),
                        )
                    };
                    if rc2 == PDH_MORE_DATA && alloc_bytes > cur_buf_size {
                        cur_buf_size = alloc_bytes;
                        continue;
                    }
                    let needed_bytes = (cur_item_count as usize)
                        .checked_mul(std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>());
                    if rc2 == 0
                        && needed_bytes.is_some_and(|n| n <= raw.len() * std::mem::size_of::<u64>())
                    {
                        let items = unsafe {
                            std::slice::from_raw_parts(
                                raw.as_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
                                cur_item_count as usize,
                            )
                        };
                        for item in items {
                            let cstatus = item.FmtValue.CStatus;
                            if cstatus != PDH_CSTATUS_VALID_DATA && cstatus != PDH_CSTATUS_NEW_DATA
                            {
                                continue;
                            }
                            let val = unsafe { item.FmtValue.Anonymous.doubleValue };
                            if val.is_finite() && val > 0.01 && !item.szName.is_null() {
                                if let Ok(inst_name) = unsafe { item.szName.to_string() } {
                                    if let Some(rest) = inst_name.strip_prefix("pid_") {
                                        if let Some(pid_str) = rest.split('_').next() {
                                            if let Ok(pid) = pid_str.parse::<u32>() {
                                                let entry = gpu_map.entry(pid).or_insert(0.0);
                                                *entry = (*entry + val).min(100.0);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    break;
                }
            }
        }
    }

    let _ = unsafe { PdhCloseQuery(query) };
    gpu_map
}

#[cfg(not(windows))]
pub fn sample_processes_win32(_include_gpu: bool) -> RawSamplePayload {
    RawSamplePayload {
        fg_pid: 0,
        cpu_count: 1,
        ts_ms: UsageTrackerStore::now_unix_ms(),
        procs: Vec::new(),
        gpu_by_pid: HashMap::new(),
    }
}

fn rot13_ascii(input: &str) -> String {
    input
        .chars()
        .map(|c| match c {
            'a'..='m' | 'A'..='M' => ((c as u8) + 13) as char,
            'n'..='z' | 'N'..='Z' => ((c as u8) - 13) as char,
            _ => c,
        })
        .collect()
}

/// Converts a Windows `FILETIME` (100-ns ticks since 1601-01-01 UTC) to Unix epoch milliseconds.
fn filetime_to_unix_ms(ft: u64) -> Option<i64> {
    const EPOCH_DIFF_100NS: u64 = 116_444_736_000_000_000;
    if ft <= EPOCH_DIFF_100NS {
        return None;
    }
    let unix_ms = (ft - EPOCH_DIFF_100NS) / 10_000;
    // Sanity bounds: year 2000..2100
    const MIN_MS: u64 = 946_684_800_000;
    const MAX_MS: u64 = 4_102_444_800_000;
    if !(MIN_MS..=MAX_MS).contains(&unix_ms) {
        return None;
    }
    Some(unix_ms as i64)
}

/// Reads Windows Explorer's read-only `HKCU\...\Explorer\UserAssist\*\Count` launch history
/// (zero admin privileges, zero subprocesses) and returns a map of lowercase decoded path/AUMID
/// to most-recent launch timestamp in Unix milliseconds.
#[cfg(windows)]
pub fn read_windows_user_assist_last_used() -> HashMap<String, i64> {
    use windows::Win32::Foundation::ERROR_NO_MORE_ITEMS;
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, REG_BINARY, RegCloseKey, RegEnumKeyExW, RegEnumValueW,
        RegOpenKeyExW,
    };
    use windows::core::{PCWSTR, PWSTR};

    let mut out: HashMap<String, i64> = HashMap::new();
    let root_wide: Vec<u16> =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\UserAssist"
            .encode_utf16()
            .chain(Some(0))
            .collect();
    let mut root_key = HKEY::default();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(root_wide.as_ptr()), Some(0), KEY_READ, &mut root_key) }
        .is_err()
    {
        return out;
    }

    let mut sub_idx = 0u32;
    let mut sub_buf = [0u16; 256];
    loop {
        let mut sub_len = sub_buf.len() as u32;
        let rc = unsafe {
            RegEnumKeyExW(
                root_key,
                sub_idx,
                Some(PWSTR(sub_buf.as_mut_ptr())),
                &mut sub_len,
                None,
                None,
                None,
                None,
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        sub_idx += 1;
        if rc.is_err() || sub_len == 0 {
            continue;
        }

        let guid_name = String::from_utf16_lossy(&sub_buf[..sub_len as usize]);
        let count_path: Vec<u16> = format!("{guid_name}\\Count")
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let mut count_key = HKEY::default();
        if unsafe { RegOpenKeyExW(root_key, PCWSTR(count_path.as_ptr()), Some(0), KEY_READ, &mut count_key) }
            .is_err()
        {
            continue;
        }

        let mut val_idx = 0u32;
        let mut name_buf = [0u16; 1024];
        let mut data_buf = [0u8; 128];
        loop {
            let mut name_len = name_buf.len() as u32;
            let mut data_len = data_buf.len() as u32;
            let mut val_type = 0u32;
            let vrc = unsafe {
                RegEnumValueW(
                    count_key,
                    val_idx,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    Some(&mut val_type),
                    Some(data_buf.as_mut_ptr()),
                    Some(&mut data_len),
                )
            };
            if vrc == ERROR_NO_MORE_ITEMS {
                break;
            }
            val_idx += 1;
            if vrc.is_err() || val_type != REG_BINARY.0 || data_len < 68 || name_len == 0 {
                continue;
            }
            // Windows 7/10/11 UserAssist V5 struct: bytes 60..68 store the 64-bit FILETIME last-run timestamp.
            let ft = u64::from_le_bytes([
                data_buf[60],
                data_buf[61],
                data_buf[62],
                data_buf[63],
                data_buf[64],
                data_buf[65],
                data_buf[66],
                data_buf[67],
            ]);
            let Some(ts_ms) = filetime_to_unix_ms(ft) else {
                continue;
            };
            let encoded = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            let decoded = rot13_ascii(&encoded).trim().to_lowercase();
            if decoded.is_empty() || decoded.starts_with("ueme_") {
                continue;
            }
            let entry = out.entry(decoded).or_insert(ts_ms);
            if ts_ms > *entry {
                *entry = ts_ms;
            }
        }
        let _ = unsafe { RegCloseKey(count_key) };
    }

    let _ = unsafe { RegCloseKey(root_key) };
    out
}

#[cfg(not(windows))]
pub fn read_windows_user_assist_last_used() -> HashMap<String, i64> {
    HashMap::new()
}

/// Lists all currently running processes as `(exe_stem_lower, full_image_path_lower)`
/// so active apps (even tray/background helpers) are never falsely flagged as unused.
#[cfg(windows)]
pub fn list_running_process_images() -> Vec<(String, String)> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };
    use windows::core::PWSTR;

    let mut out = Vec::new();
    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return out;
    };
    let mut pe = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut path_buf = vec![0u16; 1024];

    if unsafe { Process32FirstW(snap, &mut pe).is_ok() } {
        loop {
            let pid = pe.th32ProcessID;
            if pid > 4 {
                let len = pe
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(pe.szExeFile.len());
                let raw = String::from_utf16_lossy(&pe.szExeFile[..len]).to_ascii_lowercase();
                let stem = raw.strip_suffix(".exe").unwrap_or(&raw).to_string();
                let mut img = String::new();
                if let Ok(handle) =
                    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }
                {
                    let mut plen = path_buf.len() as u32;
                    if unsafe {
                        QueryFullProcessImageNameW(
                            handle,
                            PROCESS_NAME_WIN32,
                            PWSTR(path_buf.as_mut_ptr()),
                            &mut plen,
                        )
                        .is_ok()
                    } && plen > 0
                    {
                        img = String::from_utf16_lossy(&path_buf[..plen as usize])
                            .to_ascii_lowercase();
                    }
                    let _ = unsafe { CloseHandle(handle) };
                }
                if !stem.is_empty() {
                    out.push((stem, img));
                }
            }
            if unsafe { Process32NextW(snap, &mut pe).is_err() } {
                break;
            }
        }
    }
    let _ = unsafe { CloseHandle(snap) };
    out
}

#[cfg(not(windows))]
pub fn list_running_process_images() -> Vec<(String, String)> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_windows_processes_natively_without_gpu_overhead() {
        let sample = sample_processes_win32(false);
        assert!(sample.cpu_count >= 1);
        assert!(sample.ts_ms > 0);
        assert!(sample.gpu_by_pid.is_empty());
    }
}
