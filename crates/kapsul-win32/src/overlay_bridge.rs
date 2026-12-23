use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak, mpsc};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use kapsul_core::{DesktopGroupRect, PhysicalRegionRect, scale_group_rects_to_physical};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::{
    CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, GetWindowRgnBox, HRGN, RGN_OR,
    SetWindowRgn,
};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND,
    EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_SWITCHEND, EnumWindows, FindWindowExW, FindWindowW,
    GW_HWNDPREV, GWL_EXSTYLE, GWL_HWNDPARENT, GetClassNameW, GetMessageW, GetWindow,
    GetWindowLongPtrW, GetWindowRect, HWND_BOTTOM, HWND_TOP, IsIconic, IsWindow, IsWindowVisible,
    MSG, PostThreadMessageW, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindow, TranslateMessage,
    WINEVENT_OUTOFCONTEXT, WM_QUIT, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_EX_TOPMOST,
};
use windows::core::{PCWSTR, w};

use crate::Win32Error;

/// Diagnostic state snapshot of the attached overlay window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OverlayWindowDiagnostics {
    pub hwnd: isize,
    pub dpi: u32,
    pub is_valid: bool,
    pub is_tool_window: bool,
    pub is_topmost: bool,
    pub is_no_activate: bool,
    pub region_box: Option<(i32, i32, i32, i32)>,
}

struct BridgeState {
    target_hwnd: AtomicIsize,
    desktop_host_hwnd: AtomicIsize,
    repin_gen: AtomicUsize,
    win_lock: Mutex<()>,
}

impl BridgeState {
    fn new(hwnd: isize) -> Self {
        Self {
            target_hwnd: AtomicIsize::new(hwnd),
            desktop_host_hwnd: AtomicIsize::new(0),
            repin_gen: AtomicUsize::new(0),
            win_lock: Mutex::new(()),
        }
    }

    fn target(&self) -> HWND {
        HWND(self.target_hwnd.load(Ordering::Acquire) as *mut c_void)
    }

    fn desktop_host(&self) -> HWND {
        HWND(self.desktop_host_hwnd.load(Ordering::Acquire) as *mut c_void)
    }
}

static ACTIVE_BRIDGE: OnceLock<Mutex<Option<Weak<BridgeState>>>> = OnceLock::new();

fn active_bridge_slot() -> &'static Mutex<Option<Weak<BridgeState>>> {
    ACTIVE_BRIDGE.get_or_init(|| Mutex::new(None))
}

fn current_active_bridge() -> Option<Arc<BridgeState>> {
    let guard = active_bridge_slot().lock().ok()?;
    guard.as_ref().and_then(Weak::upgrade)
}

/// Native Win32 replacement for the legacy PowerShell + runtime C# `DesktopWindowBridge`.
/// Manages `SetWindowRgn` (DPI-aware rounded rectangles), desktop shell ownership (`Progman`/`WorkerW`),
/// `WS_EX_TOOLWINDOW`/`WS_EX_NOACTIVATE`, and WinEventHook-driven `HWND_BOTTOM` Z-order pinning.
pub struct OverlayBridge {
    state: Option<Arc<BridgeState>>,
    pump_thread_id: Arc<AtomicU32>,
    pump_handle: Option<JoinHandle<()>>,
}

impl Default for OverlayBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl OverlayBridge {
    pub fn new() -> Self {
        Self {
            state: None,
            pump_thread_id: Arc::new(AtomicU32::new(0)),
            pump_handle: None,
        }
    }

    /// Attaches native Win32 region & Z-order management to an overlay window `HWND`.
    pub fn attach(&mut self, hwnd_raw: isize) -> Result<(), Win32Error> {
        self.detach();

        let hwnd = HWND(hwnd_raw as *mut c_void);
        if hwnd_raw == 0 || unsafe { !IsWindow(hwnd).as_bool() } {
            return Err(Win32Error::InvalidWindow);
        }

        let state = Arc::new(BridgeState::new(hwnd_raw));
        {
            let mut slot = active_bridge_slot()
                .lock()
                .map_err(|_| Win32Error::Api {
                    context: "active_bridge_slot",
                    message: "mutex poisoned".into(),
                })?;
            *slot = Some(Arc::downgrade(&state));
        }

        // Apply initial desktop owner, tool-window + no-activate style, and bottom Z-order.
        set_no_activate_style(&state, true);

        let thread_id_ref = Arc::clone(&self.pump_thread_id);
        let state_for_thread = Arc::clone(&state);
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), Win32Error>>(1);

        let handle = thread::Builder::new()
            .name("kapsul-overlay-winevent".into())
            .spawn(move || {
                let tid = unsafe { GetCurrentThreadId() };
                thread_id_ref.store(tid, Ordering::Release);

                let hooks = unsafe {
                    [
                        SetWinEventHook(
                            EVENT_SYSTEM_FOREGROUND,
                            EVENT_SYSTEM_FOREGROUND,
                            None,
                            Some(win_event_proc),
                            0,
                            0,
                            WINEVENT_OUTOFCONTEXT,
                        ),
                        SetWinEventHook(
                            EVENT_SYSTEM_CAPTURESTART,
                            EVENT_SYSTEM_CAPTURESTART,
                            None,
                            Some(win_event_proc),
                            0,
                            0,
                            WINEVENT_OUTOFCONTEXT,
                        ),
                        SetWinEventHook(
                            EVENT_SYSTEM_SWITCHEND,
                            EVENT_SYSTEM_SWITCHEND,
                            None,
                            Some(win_event_proc),
                            0,
                            0,
                            WINEVENT_OUTOFCONTEXT,
                        ),
                        SetWinEventHook(
                            EVENT_SYSTEM_MINIMIZESTART,
                            EVENT_SYSTEM_MINIMIZESTART,
                            None,
                            Some(win_event_proc),
                            0,
                            0,
                            WINEVENT_OUTOFCONTEXT,
                        ),
                        SetWinEventHook(
                            EVENT_SYSTEM_MINIMIZEEND,
                            EVENT_SYSTEM_MINIMIZEEND,
                            None,
                            Some(win_event_proc),
                            0,
                            0,
                            WINEVENT_OUTOFCONTEXT,
                        ),
                    ]
                };

                // Force Win32 message queue creation BEFORE signaling ready so immediate detach()
                // cannot race PostThreadMessageW(WM_QUIT).
                let mut msg = MSG::default();
                unsafe {
                    let _ = windows::Win32::UI::WindowsAndMessaging::PeekMessageW(
                        &mut msg,
                        HWND::default(),
                        0,
                        0,
                        windows::Win32::UI::WindowsAndMessaging::PM_NOREMOVE,
                    );
                }

                let _ = ready_tx.send(Ok(()));

                while unsafe { GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 } {
                    unsafe {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }

                for hook in hooks {
                    if !hook.is_invalid() {
                        unsafe {
                            let _ = UnhookWinEvent(hook);
                        }
                    }
                }
                drop(state_for_thread);
                thread_id_ref.store(0, Ordering::Release);
            })
            .map_err(|e| Win32Error::Api {
                context: "spawn_overlay_pump",
                message: e.to_string(),
            })?;

        ready_rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| Win32Error::Api {
                context: "overlay_pump_ready",
                message: "timed out waiting for WinEventHook pump".into(),
            })??;

        self.state = Some(state);
        self.pump_handle = Some(handle);
        Ok(())
    }

    /// Queries the window's effective DPI scale (`GetDpiForWindow(hwnd) / 96.0`).
    pub fn dpi_scale(&self) -> f64 {
        let Some(state) = &self.state else {
            return 1.0;
        };
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(hwnd).as_bool() } {
            return 1.0;
        }
        let dpi = unsafe { GetDpiForWindow(hwnd) };
        if dpi == 0 {
            1.0
        } else {
            f64::from(dpi) / 96.0
        }
    }

    /// Applies DPI-scaled rounded-rectangle regions to the overlay window so clicks
    /// outside group bounds pass directly through to the Windows desktop.
    pub fn set_regions(
        &self,
        rects: &[DesktopGroupRect],
        scale_override: Option<f64>,
    ) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        let scale = scale_override
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or_else(|| self.dpi_scale());
        let physical = scale_group_rects_to_physical(rects, scale);
        apply_physical_regions(state, &physical)
    }

    /// Restores full window region during interactive drag/resize operations.
    pub fn set_full_interactive(&self) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        let _guard = state.win_lock.lock().map_err(|_| Win32Error::Api {
            context: "set_full_interactive",
            message: "mutex poisoned".into(),
        })?;
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(hwnd).as_bool() } {
            return Err(Win32Error::InvalidWindow);
        }
        unsafe {
            let _ = SetWindowRgn(hwnd, HRGN::default(), true);
        }
        drop(_guard);
        pin_to_bottom(state);
        Ok(())
    }

    /// Toggles `WS_EX_NOACTIVATE` for text input / password prompts inside overlay widgets.
    pub fn set_focusable(&self, focusable: bool) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        set_no_activate_style(state, !focusable);
        if focusable {
            let hwnd = state.target();
            if !hwnd.0.is_null() && unsafe { IsWindow(hwnd).as_bool() } {
                unsafe {
                    let _ = SetForegroundWindow(hwnd);
                }
            }
            pin_to_bottom(state);
        }
        Ok(())
    }

    /// Explicitly re-pins the overlay strictly beneath all normal application windows.
    pub fn send_to_bottom(&self) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        pin_to_bottom(state);
        Ok(())
    }

    /// Reads live Win32 style, DPI, and region bounding box for verification and diagnostics.
    pub fn diagnostics(&self) -> Option<OverlayWindowDiagnostics> {
        let state = self.state.as_ref()?;
        let hwnd = state.target();
        let is_valid = !hwnd.0.is_null() && unsafe { IsWindow(hwnd).as_bool() };
        if !is_valid {
            return Some(OverlayWindowDiagnostics {
                hwnd: hwnd.0 as isize,
                dpi: 96,
                is_valid: false,
                is_tool_window: false,
                is_topmost: false,
                is_no_activate: false,
                region_box: None,
            });
        }

        let dpi = unsafe { GetDpiForWindow(hwnd) };
        let ex_style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) } as u32;
        let mut rect = RECT::default();
        let rgn_kind = unsafe { GetWindowRgnBox(hwnd, &mut rect) };
        let region_box = if rgn_kind.0 == 0 {
            None
        } else {
            Some((rect.left, rect.top, rect.right, rect.bottom))
        };

        Some(OverlayWindowDiagnostics {
            hwnd: hwnd.0 as isize,
            dpi,
            is_valid,
            is_tool_window: (ex_style & WS_EX_TOOLWINDOW.0) != 0,
            is_topmost: (ex_style & WS_EX_TOPMOST.0) != 0,
            is_no_activate: (ex_style & WS_EX_NOACTIVATE.0) != 0,
            region_box,
        })
    }

    /// Stops the WinEventHook pump thread and detaches from the target window.
    pub fn detach(&mut self) {
        let tid = self.pump_thread_id.swap(0, Ordering::AcqRel);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
        if let Some(handle) = self.pump_handle.take() {
            let _ = handle.join();
        }
        if let Some(state) = self.state.take() {
            state.target_hwnd.store(0, Ordering::Release);
            state.repin_gen.fetch_add(1, Ordering::AcqRel);
            if let Ok(mut slot) = active_bridge_slot().lock() {
                if slot
                    .as_ref()
                    .and_then(Weak::upgrade)
                    .is_some_and(|cur| Arc::ptr_eq(&cur, &state))
                {
                    *slot = None;
                }
            }
        }
    }
}

impl Drop for OverlayBridge {
    fn drop(&mut self) {
        self.detach();
    }
}

fn apply_physical_regions(
    state: &BridgeState,
    rects: &[PhysicalRegionRect],
) -> Result<(), Win32Error> {
    let _guard = state.win_lock.lock().map_err(|_| Win32Error::Api {
        context: "apply_physical_regions",
        message: "mutex poisoned".into(),
    })?;

    let hwnd = state.target();
    if hwnd.0.is_null() || unsafe { !IsWindow(hwnd).as_bool() } {
        return Err(Win32Error::InvalidWindow);
    }

    if rects.is_empty() {
        let empty = unsafe { CreateRectRgn(0, 0, 0, 0) };
        if empty.is_invalid() {
            return Err(Win32Error::Api {
                context: "CreateRectRgn(empty)",
                message: "returned null HRGN".into(),
            });
        }
        let applied = unsafe { SetWindowRgn(hwnd, empty, true) };
        if applied == 0 {
            unsafe {
                let _ = DeleteObject(empty);
            }
        }
        return Ok(());
    }

    let combined = unsafe { CreateRectRgn(0, 0, 0, 0) };
    if combined.is_invalid() {
        return Err(Win32Error::Api {
            context: "CreateRectRgn(combined)",
            message: "returned null HRGN".into(),
        });
    }

    for r in rects {
        if r.width <= 0 || r.height <= 0 {
            continue;
        }
        let region = if r.radius > 0 {
            unsafe {
                CreateRoundRectRgn(
                    r.x,
                    r.y,
                    r.x.saturating_add(r.width).saturating_add(1),
                    r.y.saturating_add(r.height).saturating_add(1),
                    r.radius.saturating_mul(2),
                    r.radius.saturating_mul(2),
                )
            }
        } else {
            unsafe {
                CreateRectRgn(
                    r.x,
                    r.y,
                    r.x.saturating_add(r.width),
                    r.y.saturating_add(r.height),
                )
            }
        };
        if !region.is_invalid() {
            unsafe {
                let _ = CombineRgn(combined, combined, region, RGN_OR);
                let _ = DeleteObject(region);
            }
        }
    }

    // OS takes ownership of `combined` only when `SetWindowRgn` returns non-zero.
    let applied = unsafe { SetWindowRgn(hwnd, combined, true) };
    if applied == 0 {
        unsafe {
            let _ = DeleteObject(combined);
        }
    }

    drop(_guard);
    pin_to_bottom(state);
    Ok(())
}

fn get_window_class(hwnd: HWND) -> String {
    if hwnd.0.is_null() {
        return String::new();
    }
    let mut buf = [0u16; 96];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn find_desktop_shell_host() -> HWND {
    let progman = unsafe { FindWindowW(w!("Progman"), PCWSTR::null()) }.unwrap_or_default();
    if !progman.0.is_null() {
        let def_view =
            unsafe { FindWindowExW(progman, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null()) }
                .unwrap_or_default();
        if !def_view.0.is_null() {
            return progman;
        }
    }

    let mut found = HWND::default();
    unsafe extern "system" fn enum_find_defview(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let def_view = FindWindowExW(hwnd, HWND::default(), w!("SHELLDLL_DefView"), PCWSTR::null())
            .unwrap_or_default();
        if !def_view.0.is_null() {
            let out = lparam.0 as *mut HWND;
            if !out.is_null() {
                *out = hwnd;
            }
            return BOOL(0);
        }
        BOOL(1)
    }

    unsafe {
        let _ = EnumWindows(Some(enum_find_defview), LPARAM(&mut found as *mut HWND as isize));
    }

    if !found.0.is_null() {
        found
    } else {
        progman
    }
}

fn ensure_desktop_owner(state: &BridgeState) {
    let target = state.target();
    if target.0.is_null() || unsafe { !IsWindow(target).as_bool() } {
        return;
    }
    let host = find_desktop_shell_host();
    if !host.0.is_null() && unsafe { IsWindow(host).as_bool() } {
        let host_raw = host.0 as isize;
        let prev = state.desktop_host_hwnd.load(Ordering::Acquire);
        if prev != host_raw {
            state.desktop_host_hwnd.store(host_raw, Ordering::Release);
            unsafe {
                let _ = SetWindowLongPtrW(target, GWL_HWNDPARENT, host_raw);
            }
        }
    }
}

fn is_window_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: i32 = 0;
    let hr = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut i32 as *mut c_void,
            std::mem::size_of::<i32>() as u32,
        )
    };
    hr.is_ok() && cloaked != 0
}

fn is_shell_or_system_helper_class(cls: &str) -> bool {
    cls.is_empty()
        || matches!(
            cls,
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "NotifyIconOverflowWindow"
                | "EdgeUiInputTopWndClass"
                | "ForegroundStaging"
                | "ApplicationManager_DesktopShellWindow"
                | "Windows.UI.Core.CoreWindow"
                | "DV2ControlHost"
                | "MsgrIMEWindowClass"
                | "SysShadow"
        )
}

fn is_normal_visible_app_window(hwnd: HWND, target: HWND, desktop_host: HWND) -> bool {
    if hwnd.0.is_null() || hwnd == target || hwnd == desktop_host {
        return false;
    }
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return false;
        }
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TOPMOST.0) != 0 || (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
            return false;
        }
        if is_window_cloaked(hwnd) {
            return false;
        }
        let cls = get_window_class(hwnd);
        if is_shell_or_system_helper_class(&cls) {
            return false;
        }
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return false;
        }
        (rect.right - rect.left) >= 20 && (rect.bottom - rect.top) >= 20
    }
}

fn set_no_activate_style(state: &BridgeState, no_activate: bool) {
    let Ok(_guard) = state.win_lock.lock() else {
        return;
    };
    let target = state.target();
    if target.0.is_null() || unsafe { !IsWindow(target).as_bool() } {
        return;
    }
    ensure_desktop_owner(state);

    unsafe {
        let mut ex_style = GetWindowLongPtrW(target, GWL_EXSTYLE) as u32;
        ex_style = (ex_style | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0 & !WS_EX_TOPMOST.0;
        if no_activate {
            ex_style |= WS_EX_NOACTIVATE.0;
        } else {
            ex_style &= !WS_EX_NOACTIVATE.0;
        }
        let _ = SetWindowLongPtrW(target, GWL_EXSTYLE, ex_style as isize);
    }

    drop(_guard);
    pin_to_bottom(state);
}

struct ZOrderScan {
    target: HWND,
    desktop_host: HWND,
    bottom_normal_app: HWND,
    target_order: i32,
    desktop_order: i32,
    first_app_order: i32,
    last_app_order: i32,
    idx: i32,
}

unsafe extern "system" fn enum_z_order_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let scan = &mut *(lparam.0 as *mut ZOrderScan);
    if hwnd == scan.target {
        scan.target_order = scan.idx;
    } else if hwnd == scan.desktop_host {
        scan.desktop_order = scan.idx;
    } else if is_normal_visible_app_window(hwnd, scan.target, scan.desktop_host) {
        if scan.first_app_order < 0 {
            scan.first_app_order = scan.idx;
        }
        scan.last_app_order = scan.idx;
        scan.bottom_normal_app = hwnd;
    }
    scan.idx += 1;
    BOOL(1)
}

fn pin_to_bottom(state: &BridgeState) {
    let Ok(_guard) = state.win_lock.lock() else {
        return;
    };
    let target = state.target();
    if target.0.is_null() || unsafe { !IsWindow(target).as_bool() } {
        return;
    }

    ensure_desktop_owner(state);
    let desktop_host = state.desktop_host();

    unsafe {
        if IsIconic(target).as_bool() || !IsWindowVisible(target).as_bool() {
            let _ = ShowWindow(target, SW_SHOWNOACTIVATE);
        }

        let mut scan = ZOrderScan {
            target,
            desktop_host,
            bottom_normal_app: HWND::default(),
            target_order: -1,
            desktop_order: -1,
            first_app_order: -1,
            last_app_order: -1,
            idx: 0,
        };

        let _ = EnumWindows(
            Some(enum_z_order_proc),
            LPARAM(&mut scan as *mut ZOrderScan as isize),
        );

        let desktop_raised_above_apps = scan.desktop_order >= 0
            && (scan.first_app_order < 0 || scan.desktop_order < scan.first_app_order);

        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;

        // Case 1: Normal state — insert strictly beneath the lowest visible normal app window.
        if !scan.bottom_normal_app.0.is_null() && !desktop_raised_above_apps {
            if scan.target_order >= 0
                && scan.last_app_order >= 0
                && scan.target_order > scan.last_app_order
                && (scan.desktop_order < 0 || scan.target_order < scan.desktop_order)
            {
                return;
            }
            let _ = SetWindowPos(target, scan.bottom_normal_app, 0, 0, 0, 0, flags);
            return;
        }

        // Case 2: Genuine Show Desktop / Win+D — keep overlay directly above desktop shell host.
        if !desktop_host.0.is_null() && IsWindow(desktop_host).as_bool() {
            let above_host = GetWindow(desktop_host, GW_HWNDPREV).unwrap_or_default();
            if above_host == target {
                return;
            }
            if !above_host.0.is_null() {
                let above_ex = GetWindowLongPtrW(above_host, GWL_EXSTYLE) as u32;
                if (above_ex & WS_EX_TOPMOST.0) == 0 {
                    let _ = SetWindowPos(target, above_host, 0, 0, 0, 0, flags);
                    return;
                }
            }
            if desktop_raised_above_apps {
                let _ = SetWindowPos(target, HWND_TOP, 0, 0, 0, 0, flags);
                return;
            }
        }

        let _ = SetWindowPos(target, HWND_BOTTOM, 0, 0, 0, 0, flags);
    }
}

fn schedule_delayed_repin(state: Arc<BridgeState>, delay_ms: u64) {
    let gen = state.repin_gen.fetch_add(1, Ordering::AcqRel) + 1;
    let _ = thread::Builder::new()
        .name("kapsul-overlay-repin".into())
        .spawn(move || {
            thread::sleep(Duration::from_millis(delay_ms));
            if state.repin_gen.load(Ordering::Acquire) != gen {
                return;
            }
            let target = state.target();
            if target.0.is_null() || unsafe { !IsWindow(target).as_bool() } {
                return;
            }
            ensure_desktop_owner(&state);
            unsafe {
                if IsIconic(target).as_bool() || !IsWindowVisible(target).as_bool() {
                    let _ = ShowWindow(target, SW_SHOWNOACTIVATE);
                }
            }
            pin_to_bottom(&state);
        });
}

unsafe extern "system" fn win_event_proc(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _event_thread: u32,
    _event_time: u32,
) {
    let Some(state) = current_active_bridge() else {
        return;
    };
    let target = state.target();
    if target.0.is_null() || !IsWindow(target).as_bool() {
        return;
    }

    if event == EVENT_SYSTEM_FOREGROUND {
        let cls = get_window_class(hwnd);
        if matches!(cls.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd") {
            ensure_desktop_owner(&state);
            let _ = ShowWindow(target, SW_SHOWNOACTIVATE);
            pin_to_bottom(&state);
            schedule_delayed_repin(state, 65);
        } else {
            pin_to_bottom(&state);
            schedule_delayed_repin(state, 55);
        }
    } else if matches!(
        event,
        EVENT_SYSTEM_SWITCHEND
            | EVENT_SYSTEM_MINIMIZESTART
            | EVENT_SYSTEM_MINIMIZEEND
            | EVENT_SYSTEM_CAPTURESTART
    ) {
        if IsIconic(target).as_bool() || !IsWindowVisible(target).as_bool() {
            let _ = ShowWindow(target, SW_SHOWNOACTIVATE);
        }
        pin_to_bottom(&state);
        if event == EVENT_SYSTEM_MINIMIZESTART || event == EVENT_SYSTEM_MINIMIZEEND {
            schedule_delayed_repin(state, 65);
        }
    }
}
