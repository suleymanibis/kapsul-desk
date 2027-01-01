use std::path::Path;

use kapsul_core::extract_process_candidates;

use crate::shell_links::resolve_shortcut_target;

#[derive(Debug, Clone, Default)]
pub struct FocusWindowResult {
    pub focused: bool,
    pub process_name: Option<String>,
    pub window_title: Option<String>,
}

/// Attempts to bring an already-running instance of an application to the foreground using
/// pure Win32 (`CreateToolhelp32Snapshot` + `EnumWindows` + `AttachThreadInput` + `SetForegroundWindow`).
/// Zero PowerShell, zero runtime C# DLL.
pub fn try_focus_running_app_window(
    launch_target: &str,
    app_name: Option<&str>,
) -> FocusWindowResult {
    let resolved = if launch_target.to_ascii_lowercase().ends_with(".lnk") {
        resolve_shortcut_target(Path::new(launch_target))
    } else {
        None
    };

    let candidates = extract_process_candidates(launch_target, app_name, resolved.as_deref());
    if candidates.is_empty() {
        return FocusWindowResult::default();
    }

    #[cfg(windows)]
    {
        focus_any_process_win32(&candidates)
    }

    #[cfg(not(windows))]
    {
        FocusWindowResult::default()
    }
}

#[cfg(windows)]
fn focus_any_process_win32(proc_names: &[String]) -> FocusWindowResult {
    use std::collections::HashSet;

    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
    use windows::core::BOOL;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, EnumWindows, GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible, SW_RESTORE, SW_SHOW,
        SetForegroundWindow, ShowWindow,
    };

    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return FocusWindowResult::default();
    };

    let mut all_procs: Vec<(u32, String)> = Vec::new();
    let mut pe = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    if unsafe { Process32FirstW(snap, &mut pe).is_ok() } {
        loop {
            let len = pe
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(pe.szExeFile.len());
            if len > 0 {
                let exe = String::from_utf16_lossy(&pe.szExeFile[..len]);
                let stem = exe
                    .strip_suffix(".exe")
                    .or_else(|| exe.strip_suffix(".EXE"))
                    .unwrap_or(&exe)
                    .to_string();
                all_procs.push((pe.th32ProcessID, stem));
            }
            if unsafe { Process32NextW(snap, &mut pe).is_err() } {
                break;
            }
        }
    }
    let _ = unsafe { CloseHandle(snap) };

    struct EnumCtx {
        pids: HashSet<u32>,
        matched_hwnd: HWND,
        matched_title: String,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = unsafe { &mut *(lparam.0 as *mut EnumCtx) };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        if !ctx.pids.contains(&pid) {
            return BOOL(1);
        }
        if !unsafe { IsWindowVisible(hwnd) }.as_bool() {
            return BOOL(1);
        }
        // Skip DWM-cloaked UWP / inactive virtual-desktop ghost windows
        let mut cloaked: u32 = 0;
        if unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast(),
                std::mem::size_of::<u32>() as u32,
            )
        }
        .is_ok()
            && cloaked != 0
        {
            return BOOL(1);
        }
        let title_len = unsafe { GetWindowTextLengthW(hwnd) };
        if title_len <= 0 {
            return BOOL(1);
        }
        let mut buf = vec![0u16; (title_len + 1) as usize];
        let copied = unsafe { GetWindowTextW(hwnd, &mut buf) };
        ctx.matched_hwnd = hwnd;
        ctx.matched_title = String::from_utf16_lossy(&buf[..copied.max(0) as usize]);
        BOOL(0)
    }

    for candidate in proc_names {
        let pids: HashSet<u32> = all_procs
            .iter()
            .filter(|(_, stem)| stem.eq_ignore_ascii_case(candidate))
            .map(|(pid, _)| *pid)
            .collect();
        if pids.is_empty() {
            continue;
        }

        let mut ctx = EnumCtx {
            pids,
            matched_hwnd: HWND::default(),
            matched_title: String::new(),
        };
        let _ = unsafe { EnumWindows(Some(enum_proc), LPARAM((&mut ctx as *mut EnumCtx) as isize)) };
        if !ctx.matched_hwnd.is_invalid() && !ctx.matched_hwnd.0.is_null() {
            let focused_ok = unsafe {
                let cmd = if IsIconic(ctx.matched_hwnd).as_bool() {
                    SW_RESTORE
                } else {
                    SW_SHOW
                };
                let _ = ShowWindow(ctx.matched_hwnd, cmd);
                let fg = GetForegroundWindow();
                let fg_thread = if !fg.is_invalid() && !fg.0.is_null() {
                    GetWindowThreadProcessId(fg, None)
                } else {
                    0
                };
                let my_thread = GetCurrentThreadId();
                let attached = fg_thread != 0
                    && fg_thread != my_thread
                    && AttachThreadInput(my_thread, fg_thread, true).as_bool();
                let _ = BringWindowToTop(ctx.matched_hwnd);
                let sf_ok = SetForegroundWindow(ctx.matched_hwnd).as_bool();
                if attached {
                    let _ = AttachThreadInput(my_thread, fg_thread, false);
                }
                sf_ok || GetForegroundWindow() == ctx.matched_hwnd
            };
            if focused_ok {
                return FocusWindowResult {
                    focused: true,
                    process_name: Some(candidate.clone()),
                    window_title: Some(ctx.matched_title),
                };
            }
        }
    }

    FocusWindowResult::default()
}
