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
            while GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            let _ = WTSUnRegisterSessionNotification(hwnd);
            if windows::Win32::UI::WindowsAndMessaging::IsWindow(hwnd).as_bool() {
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            }
            drop(Box::from_raw(boxed));
        })
        .ok()?;

    let hwnd = rx.recv().ok()?;
    if hwnd == 0 {
        return None;
    }

    Some(PowerEventListener { stopped, hwnd })
}

/// Dedicated hidden top-level Win32 message window listening for `WM_DISPLAYCHANGE`
/// broadcasts (resolution / monitor topology changes) for Anti-Scramble Guard (~0% idle CPU).
pub struct DisplayChangeListener {
    #[cfg(windows)]
    hwnd: isize,
}

impl DisplayChangeListener {
    pub fn start<F>(on_change: F) -> Option<Self>
    where
        F: Fn(i32, i32) + Send + Sync + 'static,
    {
        #[cfg(windows)]
        {
            start_display_listener_win32(Arc::new(on_change))
        }
        #[cfg(not(windows))]
        {
            let _ = on_change;
            None
        }
    }

    pub fn stop(&self) {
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

impl Drop for DisplayChangeListener {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(windows)]
fn start_display_listener_win32(
    callback: Arc<dyn Fn(i32, i32) + Send + Sync>,
) -> Option<DisplayChangeListener> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::mpsc;

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GWLP_USERDATA,
        GetMessageW, GetSystemMetrics, GetWindowLongPtrW, MSG, PostQuitMessage, RegisterClassW,
        SM_CXSCREEN, SM_CYSCREEN, SPI_SETWORKAREA, SetWindowLongPtrW, TranslateMessage, WM_CLOSE,
        WM_DESTROY, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_SETTINGCHANGE, WNDCLASSW,
        WS_EX_TOOLWINDOW, WS_POPUP,
    };
    use windows::core::PCWSTR;

    struct DisplayCbBox {
        cb: Arc<dyn Fn(i32, i32) + Send + Sync>,
    }

    unsafe extern "system" fn disp_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let user_ptr = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as *const DisplayCbBox;
        match msg {
            WM_DISPLAYCHANGE | WM_DPICHANGED => {
                if !user_ptr.is_null() {
                    let cb_box = unsafe { &*user_ptr };
                    let w = unsafe { GetSystemMetrics(SM_CXSCREEN) };
                    let h = unsafe { GetSystemMetrics(SM_CYSCREEN) };
                    (cb_box.cb)(w, h);
                }
                LRESULT(0)
            }
            WM_SETTINGCHANGE if wparam.0 == SPI_SETWORKAREA.0 as usize => {
                if !user_ptr.is_null() {
                    let cb_box = unsafe { &*user_ptr };
                    let w = unsafe { GetSystemMetrics(SM_CXSCREEN) };
                    let h = unsafe { GetSystemMetrics(SM_CYSCREEN) };
                    (cb_box.cb)(w, h);
                }
                LRESULT(0)
            }
            WM_CLOSE => {
                let _ = unsafe { DestroyWindow(hwnd) };
                LRESULT(0)
            }
            WM_DESTROY => {
                unsafe { PostQuitMessage(0) };
                LRESULT(0)
            }
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    let (tx, rx) = mpsc::channel::<isize>();
    std::thread::Builder::new()
        .name("kapsul-display-events".into())
        .spawn(move || unsafe {
            let class_name: Vec<u16> = OsStr::new("KapsulDisplayChangeMsgWindow")
                .encode_wide()
                .chain(Some(0))
                .collect();
            let hinstance = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
            let wc = WNDCLASSW {
                lpfnWndProc: Some(disp_wnd_proc),
                hInstance: hinstance.into(),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);

            let Ok(hwnd) = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                PCWSTR(class_name.as_ptr()),
                PCWSTR::null(),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                hinstance,
                None,
            ) else {
                let _ = tx.send(0);
                return;
            };

            let boxed = Box::into_raw(Box::new(DisplayCbBox { cb: callback }));
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, boxed as isize);
            let _ = tx.send(hwnd.0 as isize);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if windows::Win32::UI::WindowsAndMessaging::IsWindow(hwnd).as_bool() {
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            }
            drop(Box::from_raw(boxed));
        })
        .ok()?;

    let hwnd = rx.recv().ok()?;
    if hwnd == 0 {
        return None;
    }
    Some(DisplayChangeListener { hwnd })
}


/// Dedicated hidden message window registering a system-wide Win32 hotkey (`Alt+Space`)
/// for the Command Palette (~0% idle CPU, zero external crates).
pub struct GlobalHotkeyListener {
    #[cfg(windows)]
    hwnd: isize,
}

impl GlobalHotkeyListener {
    pub fn start_alt_space<F>(on_trigger: F) -> Option<Self>
    where
        F: Fn() + Send + Sync + 'static,
    {
        #[cfg(windows)]
        {
            start_hotkey_listener_win32(Arc::new(on_trigger))
        }
        #[cfg(not(windows))]
        {
            let _ = on_trigger;
            None
        }
    }

    pub fn stop(&self) {
        #[cfg(windows)]
        {
            use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
            use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
            if self.hwnd != 0 {
                unsafe {
                    let _ = PostMessageW(
                        HWND(self.hwnd as *mut std::ffi::c_void),
                        WM_CLOSE,
                        WPARAM(0),
                        LPARAM(0),
                    );
                }
            }
        }
    }
}

impl Drop for GlobalHotkeyListener {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(windows)]
fn start_hotkey_listener_win32(callback: Arc<dyn Fn() + Send + Sync>) -> Option<GlobalHotkeyListener> {
    use std::sync::mpsc;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        MOD_ALT, MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey, VK_SPACE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GWLP_USERDATA,
        GetMessageW, GetWindowLongPtrW, HWND_MESSAGE, IsWindow, MSG, PostQuitMessage,
        RegisterClassW, SetWindowLongPtrW, TranslateMessage, WM_CLOSE, WM_DESTROY, WM_HOTKEY,
        WNDCLASSW,
    };
    use windows::core::PCWSTR;

    const HOTKEY_ID: i32 = 1;

    struct HotkeyCbBox {
        cb: Arc<dyn Fn() + Send + Sync>,
    }

    unsafe extern "system" fn hotkey_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const HotkeyCbBox;
        match msg {
            WM_HOTKEY => {
                if !ptr.is_null() && wparam.0 == HOTKEY_ID as usize {
                    ((*ptr).cb)();
                }
                LRESULT(0)
            }
            WM_CLOSE => {
                let _ = UnregisterHotKey(hwnd, HOTKEY_ID);
                let _ = DestroyWindow(hwnd);
                LRESULT(0)
            }
            WM_DESTROY => {
                PostQuitMessage(0);
                LRESULT(0)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    let (tx, rx) = mpsc::channel::<isize>();
    std::thread::Builder::new()
        .name("kapsul-hotkey-listener".into())
        .spawn(move || unsafe {
            let class_name: Vec<u16> = "KapsulHotkeyMsgWindow"
                .encode_utf16()
                .chain(Some(0))
                .collect();
            let hinstance = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
            let wc = WNDCLASSW {
                lpfnWndProc: Some(hotkey_wnd_proc),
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

            if RegisterHotKey(hwnd, HOTKEY_ID, MOD_ALT | MOD_NOREPEAT, u32::from(VK_SPACE.0)).is_err()
            {
                let _ = DestroyWindow(hwnd);
                let _ = tx.send(0);
                return;
            }

            let boxed = Box::into_raw(Box::new(HotkeyCbBox { cb: callback }));
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, boxed as isize);
            let _ = tx.send(hwnd.0 as isize);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            let _ = UnregisterHotKey(hwnd, HOTKEY_ID);
            if IsWindow(hwnd).as_bool() {
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            }
            drop(Box::from_raw(boxed));
        })
        .ok()?;

    let hwnd = rx.recv().ok()?;
    if hwnd == 0 {
        return None;
    }
    Some(GlobalHotkeyListener { hwnd })
}

/// Subclasses a frameless top-level window HWND so pressing `Alt+Space` when the global
/// palette shortcut is disabled does NOT pop up Windows' legacy top-left system menu
/// (`Önceki Boyut / Simge Durumuna Küçült / Kapat`), while preserving `Alt+F4` and taskbar menus.
pub fn install_frameless_sysmenu_guard(hwnd: isize) -> bool {
    if hwnd == 0 {
        return false;
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::UI::Shell::{
            DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass,
        };
        use windows::Win32::UI::WindowsAndMessaging::{SC_KEYMENU, WM_NCDESTROY, WM_SYSCOMMAND};

        const SUBCLASS_ID: usize = 0x4B50_534D; // "KPSM"
        const VK_SPACE_LPARAM: isize = 0x20;

        unsafe extern "system" fn sysmenu_guard_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
            uid_subclass: usize,
            _dw_ref_data: usize,
        ) -> LRESULT {
            if msg == WM_SYSCOMMAND
                && (wparam.0 & 0xFFF0) == (SC_KEYMENU as usize)
                && lparam.0 == VK_SPACE_LPARAM
            {
                return LRESULT(0);
            }
            if msg == WM_NCDESTROY {
                let _ = unsafe { RemoveWindowSubclass(hwnd, Some(sysmenu_guard_proc), uid_subclass) };
            }
            unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
        }

        unsafe {
            SetWindowSubclass(
                HWND(hwnd as *mut std::ffi::c_void),
                Some(sysmenu_guard_proc),
                SUBCLASS_ID,
                0,
            )
            .as_bool()
        }
    }
    #[cfg(not(windows))]
    {
        false
    }
}
