use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerSessionEvent {
    Suspend,
    Resume,
    SessionLock,
    SessionUnlock,
}

/// Handle for the dedicated Win32 message-only power/session event listener thread.
pub struct PowerEventListener {
    stopped: Arc<AtomicBool>,
    #[cfg(windows)]
    hwnd: isize,
}

impl PowerEventListener {
    /// Starts a lightweight `HWND_MESSAGE` Win32 window thread listening for `WM_POWERBROADCAST`
    /// and `WTSRegisterSessionNotification` (`WM_WTSSESSION_CHANGE`) with ~0% idle CPU.
    pub fn start<F>(on_event: F) -> Option<Self>
    where
        F: Fn(PowerSessionEvent) + Send + Sync + 'static,
    {
        #[cfg(windows)]
        {
            start_win32(Arc::new(on_event))
        }
        #[cfg(not(windows))]
        {
            let _ = on_event;
            None
        }
    }

    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        #[cfg(windows)]
        if self.hwnd != 0 {
            use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
            use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
            let _ = unsafe {
                PostMessageW(
                    HWND(self.hwnd as *mut std::ffi::c_void),
                    WM_CLOSE,
                    WPARAM(0),
                    LPARAM(0),
                )
            };
        }
    }
}

impl Drop for PowerEventListener {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(windows)]
fn start_win32(callback: Arc<dyn Fn(PowerSessionEvent) + Send + Sync>) -> Option<PowerEventListener> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::mpsc;

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::RemoteDesktop::{
        NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GWLP_USERDATA,
        GetMessageW, GetWindowLongPtrW, HWND_MESSAGE, MSG, PBT_APMRESUMEAUTOMATIC,
        PBT_APMRESUMESUSPEND, PBT_APMSUSPEND, PostQuitMessage, RegisterClassW, SetWindowLongPtrW,
        TranslateMessage, WM_CLOSE, WM_DESTROY, WM_POWERBROADCAST, WM_WTSSESSION_CHANGE,
        WNDCLASSW, WTS_SESSION_LOCK, WTS_SESSION_UNLOCK,
    };
    use windows::core::PCWSTR;

    struct CallbackBox {
        cb: Arc<dyn Fn(PowerSessionEvent) + Send + Sync>,
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let user_ptr = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as *const CallbackBox;
        match msg {
            WM_POWERBROADCAST => {
                if !user_ptr.is_null() {
                    let cb_box = unsafe { &*user_ptr };
                    let evt = wparam.0 as u32;
                    if evt == PBT_APMSUSPEND {
                        (cb_box.cb)(PowerSessionEvent::Suspend);
                    } else if evt == PBT_APMRESUMEAUTOMATIC || evt == PBT_APMRESUMESUSPEND {
                        (cb_box.cb)(PowerSessionEvent::Resume);
                    }
                }
                LRESULT(1)
            }
            WM_WTSSESSION_CHANGE => {
                if !user_ptr.is_null() {
                    let cb_box = unsafe { &*user_ptr };
                    let evt = wparam.0 as u32;
                    if evt == WTS_SESSION_LOCK {
                        (cb_box.cb)(PowerSessionEvent::SessionLock);
                    } else if evt == WTS_SESSION_UNLOCK {
                        (cb_box.cb)(PowerSessionEvent::SessionUnlock);
                    }
                }
                LRESULT(0)
            }
            WM_CLOSE => {
                let _ = unsafe { DestroyWindow(hwnd) };
                LRESULT(0)
            }
            WM_DESTROY => {
                let _ = unsafe { WTSUnRegisterSessionNotification(hwnd) };
                unsafe { PostQuitMessage(0) };
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    let stopped = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel::<isize>();

    std::thread::Builder::new()
        .name("kapsul-power-events".into())
        .spawn(move || unsafe {
            let class_name: Vec<u16> = OsStr::new("KapsulPowerEventMsgWindow")
                .encode_wide()
                .chain(Some(0))
                .collect();
            let hinstance = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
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
                HWND_MESSAGE,
                None,
                hinstance,
                None,
            ) else {
                let _ = tx.send(0);
                return;
            };

            let boxed = Box::into_raw(Box::new(CallbackBox { cb: callback }));
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, boxed as isize);
            let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);

            let _ = tx.send(hwnd.0 as isize);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(Box::from_raw(boxed));
        })
        .ok()?;

    let hwnd = rx.recv().ok()?;
    if hwnd == 0 {
        return None;
    }

    Some(PowerEventListener { stopped, hwnd })
}
