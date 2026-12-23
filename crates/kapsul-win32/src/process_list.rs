use std::collections::HashSet;

/// Native Win32 running process enumeration via `CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS)`.
/// Returns lowercase executable names (e.g. `"chrome.exe"`). Zero `tasklist.exe` subprocesses.
#[cfg(windows)]
pub fn detect_running_processes_win32() -> HashSet<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };

    let mut running = HashSet::new();
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return running;
    };

    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };

    if unsafe { Process32FirstW(snapshot, &mut entry).is_ok() } {
        loop {
            let len = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            if len > 0 {
                let exe = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                if !exe.is_empty() {
                    running.insert(exe);
                }
            }
            if unsafe { Process32NextW(snapshot, &mut entry).is_err() } {
                break;
            }
        }
    }

    let _ = unsafe { CloseHandle(snapshot) };
    running
}

#[cfg(not(windows))]
pub fn detect_running_processes_win32() -> HashSet<String> {
    HashSet::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_running_processes_natively() {
        let procs = detect_running_processes_win32();
        #[cfg(windows)]
        assert!(
            !procs.is_empty(),
            "Toolhelp32 snapshot should list active Windows processes"
        );
    }
}
