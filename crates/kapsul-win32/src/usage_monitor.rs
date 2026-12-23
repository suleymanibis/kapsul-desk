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
    use windows::Win32::Foundation::{BOOL, CloseHandle, FILETIME, HWND, LPARAM};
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
        EnumWindows, GetForegroundWindow, GetWindowThreadProcessId, IsWindowVisible,
    };
    use windows::core::PWSTR;

    // 1. Foreground window PID
    let fg_pid = unsafe {
        let fg = GetForegroundWindow();
        if !fg.is_invalid() && !fg.0.is_null() {
            let mut pid = 0u32;
            GetWindowThreadProcessId(fg, Some(&mut pid));
            pid
        } else {
            0
        }
    };

    // 2. Collect PIDs that own a visible top-level window
    let mut window_pids: HashSet<u32> = HashSet::new();
    unsafe extern "system" fn enum_visible_pids(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if unsafe { IsWindowVisible(hwnd) }.as_bool() {
            let set = unsafe { &mut *(lparam.0 as *mut HashSet<u32>) };
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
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
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_MORE_DATA, PdhAddEnglishCounterW,
        PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
    };
    use windows::core::PCWSTR;

    let mut gpu_map: HashMap<u32, f64> = HashMap::new();
    let mut query = 0isize;
    if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
        return gpu_map;
    }

    let counter_path: Vec<u16> = OsStr::new("\\GPU Engine(*)\\Utilization Percentage")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut counter = 0isize;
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
                // Allocate 8-byte aligned buffer to satisfy PDH_FMT_COUNTERVALUE_ITEM_W alignment.
                let word_count = (buf_size as usize).div_ceil(std::mem::size_of::<u64>());
                let mut raw = vec![0u64; word_count];
                let mut alloc_bytes = (raw.len() * std::mem::size_of::<u64>()) as u32;
                let rc2 = unsafe {
                    PdhGetFormattedCounterArrayW(
                        counter,
                        PDH_FMT_DOUBLE,
                        &mut alloc_bytes,
                        &mut item_count,
                        Some(raw.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>()),
                    )
                };
                let needed_bytes = (item_count as usize)
                    .checked_mul(std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>());
                if rc2 == 0
                    && needed_bytes.is_some_and(|n| n <= raw.len() * std::mem::size_of::<u64>())
                {
                    let items = unsafe {
                        std::slice::from_raw_parts(
                            raw.as_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
                            item_count as usize,
                        )
                    };
                    for item in items {
                        let val = unsafe { item.FmtValue.Anonymous.doubleValue };
                        if val > 0.01 && !item.szName.is_null() {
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
