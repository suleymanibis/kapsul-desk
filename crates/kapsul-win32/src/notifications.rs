//! Native Windows 10/11 desktop notifications via `Shell_NotifyIconW` (`NIF_INFO`).
//! Zero external crates, zero PowerShell, works in Portable, NSIS, MSIX Store, and tray `--autostart` modes.

#[cfg(windows)]
use std::sync::atomic::{AtomicU32, Ordering};

#[cfg(windows)]
static NEXT_NOTIFY_ID: AtomicU32 = AtomicU32::new(7100);

/// Displays a native Windows desktop notification banner (promoted by Windows 10/11 to Action Center Toast).
/// Returns once the notification is queued with the Shell; cleanup continues asynchronously on a helper thread.
pub fn show_windows_notification_win32(title: &str, body: &str) -> Result<(), String> {
    if std::env::var("KAPSUL_SMOKE_TEST").ok().as_deref() == Some("1") {
        return Ok(());
    }

    let clean_title = title.trim();
    let clean_body = body.trim();
    if clean_title.is_empty() && clean_body.is_empty() {
        return Err("Empty notification payload.".into());
    }

    #[cfg(windows)]
    {
        show_shell_balloon_toast(clean_title.to_string(), clean_body.to_string())
    }

    #[cfg(not(windows))]
    {
        let _ = (clean_title, clean_body);
        Ok(())
    }
}

#[cfg(windows)]
fn write_utf16_fixed<const N: usize>(dest: &mut [u16; N], text: &str) {
    dest.fill(0);
    if N == 0 {
        return;
    }
    let max_units = N - 1;
    let mut i = 0usize;
    for ch in text.chars() {
        let mut buf = [0u16; 2];
        let encoded = ch.encode_utf16(&mut buf);
        if i + encoded.len() > max_units {
            break;
        }
        for u in encoded.iter().copied() {
            dest[i] = u;
            i += 1;
        }
    }
    dest[i] = 0;
}

#[cfg(windows)]
fn load_app_icon_handle() -> (windows::Win32::UI::WindowsAndMessaging::HICON, bool) {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::UI::Shell::ExtractIconExW;
    use windows::Win32::UI::WindowsAndMessaging::{HICON, IDI_INFORMATION, LoadIconW};
    use windows::core::PCWSTR;

    if let Ok(exe) = std::env::current_exe() {
        let wide: Vec<u16> = exe.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut large = HICON::default();
        let count = unsafe {
            ExtractIconExW(PCWSTR(wide.as_ptr()), 0, Some(&mut large), None, 1)
        };
        if count > 0 && !large.0.is_null() {
            return (large, true);
        }
    }
    let fallback = unsafe { LoadIconW(None, IDI_INFORMATION).unwrap_or_default() };
    (fallback, false)
}

#[cfg(windows)]
fn show_shell_balloon_toast(title: String, body: String) -> Result<(), String> {
    use std::sync::mpsc;
    use std::time::Duration;

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Shell::{
        NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_INFO, NIIF_LARGE_ICON, NIIF_USER, NIM_ADD,
        NIM_DELETE, NIM_MODIFY, NIM_SETVERSION, NIN_BALLOONHIDE, NIN_BALLOONTIMEOUT,
        NIN_BALLOONUSERCLICK, NOTIFYICON_VERSION_4, NOTIFYICONDATAW, NOTIFYICONDATAW_0,
        Shell_NotifyIconW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyIcon, DestroyWindow, DispatchMessageW,
        GetMessageW, KillTimer, MSG, PostQuitMessage, RegisterClassW, SetTimer, TranslateMessage,
        WM_APP, WM_DESTROY, WM_TIMER, WNDCLASSW,
    };
    use windows::core::PCWSTR;

    const WM_TRAY_NOTIFY: u32 = WM_APP + 42;
    const CLEANUP_TIMER_ID: usize = 1;

    unsafe extern "system" fn notify_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_TRAY_NOTIFY => {
                let code = (lparam.0 as u32) & 0xFFFF;
                if code == NIN_BALLOONTIMEOUT
                    || code == NIN_BALLOONHIDE
                    || code == NIN_BALLOONUSERCLICK
                {
                    // Quit message loop first so NIM_DELETE runs while hwnd is still valid
                    unsafe { PostQuitMessage(0) };
                }
                LRESULT(0)
            }
            WM_TIMER => {
                if wparam.0 == CLEANUP_TIMER_ID {
                    let _ = unsafe { KillTimer(Some(hwnd), CLEANUP_TIMER_ID) };
                    unsafe { PostQuitMessage(0) };
                }
                LRESULT(0)
            }
            WM_DESTROY => {
                unsafe { PostQuitMessage(0) };
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    let uid = NEXT_NOTIFY_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel::<Result<(), String>>();

    std::thread::Builder::new()
        .name(format!("kapsul-notify-{uid}"))
        .spawn(move || unsafe {
            let class_name: Vec<u16> = "KapsulShellNotifyWindow"
                .encode_utf16()
                .chain(Some(0))
                .collect();
            let hinstance = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
            let wc = WNDCLASSW {
                lpfnWndProc: Some(notify_wnd_proc),
                hInstance: hinstance.into(),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);

            let Ok(hwnd) = CreateWindowExW(
                Default::default(),
                PCWSTR(class_name.as_ptr()),
                PCWSTR::null(),
                Default::default(),
                0,
                0,
                0,
                0,
                None,
                None,
                Some(hinstance.into()),
                None,
            ) else {
                let _ = tx.send(Err("Failed to create notification helper window.".into()));
                return;
            };

            let (hicon, owned_icon) = load_app_icon_handle();

            let mut nid = NOTIFYICONDATAW {
                cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
                hWnd: hwnd,
                uID: uid,
                uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
                uCallbackMessage: WM_TRAY_NOTIFY,
                hIcon: hicon,
                ..Default::default()
            };
            write_utf16_fixed(&mut nid.szTip, "Kapsül");

            if !Shell_NotifyIconW(NIM_ADD, &nid).as_bool() {
                let _ = DestroyWindow(hwnd);
                if owned_icon {
                    let _ = DestroyIcon(hicon);
                }
                let _ = tx.send(Err("Shell_NotifyIconW(NIM_ADD) failed.".into()));
                return;
            }

            nid.Anonymous = NOTIFYICONDATAW_0 {
                uVersion: NOTIFYICON_VERSION_4,
            };
            let _ = Shell_NotifyIconW(NIM_SETVERSION, &nid);

            nid.uFlags = NIF_INFO | NIF_TIP;
            write_utf16_fixed(&mut nid.szInfoTitle, &title);
            write_utf16_fixed(&mut nid.szInfo, &body);
            if owned_icon {
                nid.dwInfoFlags = NIIF_USER | NIIF_LARGE_ICON;
                nid.hBalloonIcon = hicon;
            } else {
                nid.dwInfoFlags = NIIF_INFO;
            }

            let ok = Shell_NotifyIconW(NIM_MODIFY, &nid).as_bool();
            if ok {
                let _ = tx.send(Ok(()));
            } else {
                let _ = tx.send(Err("Shell_NotifyIconW(NIM_MODIFY) failed.".into()));
                let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
                let _ = DestroyWindow(hwnd);
                if owned_icon {
                    let _ = DestroyIcon(hicon);
                }
                return;
            }

            // Keep temporary notify icon alive briefly while Windows displays the toast, then clean up.
            if SetTimer(Some(hwnd), CLEANUP_TIMER_ID, 9_500, None) != 0 {
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
                let _ = KillTimer(Some(hwnd), CLEANUP_TIMER_ID);
            } else {
                std::thread::sleep(Duration::from_secs(5));
            }

            // Always remove tray icon BEFORE destroying hwnd to avoid ghost tray icons
            let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
            let _ = DestroyWindow(hwnd);
            if owned_icon {
                let _ = DestroyIcon(hicon);
            }
        })
        .map_err(|e| format!("Failed to spawn notification thread: {e}"))?;

    rx.recv_timeout(Duration::from_secs(3))
        .map_err(|_| "Timed out waiting for Windows notification dispatch.".to_string())?
}

#[cfg(test)]
mod tests {
    #[cfg(windows)]
    #[test]
    fn utf16_fixed_truncates_safely_with_turkish_and_surrogate_chars() {
        let mut buf = [0u16; 8];
        super::write_utf16_fixed(&mut buf, "Kapsül 🚀 Çok Uzun Başlık");
        assert_eq!(buf[7], 0);
        let end = buf.iter().position(|&c| c == 0).unwrap();
        assert!(end <= 7);
        let decoded = String::from_utf16(&buf[..end]).expect("must remain valid UTF-16");
        assert!(decoded.starts_with("Kapsül"));
    }
}
