use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak, mpsc};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use kapsul_core::{DesktopGroupRect, PhysicalRegionRect, scale_group_rects_to_physical};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DWMNCRP_DISABLED, DWMWA_BORDER_COLOR, DWMWA_CLOAKED, DWMWA_COLOR_NONE,
    DWMWA_EXCLUDED_FROM_PEEK, DWMWA_NCRENDERING_POLICY, DWMWA_TRANSITIONS_FORCEDISABLED,
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DwmGetWindowAttribute,
    DwmSetWindowAttribute,
};
use windows::Win32::Graphics::Gdi::{
    CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, GetMonitorInfoW,
    GetWindowRgnBox, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromPoint, RGN_OR,
    SetWindowRgn,
};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows::Win32::UI::HiDpi::{
    GetDpiForMonitor, GetDpiForSystem, GetDpiForWindow, MDT_EFFECTIVE_DPI,
};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND,
    EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_SWITCHEND, EnumChildWindows, EnumWindows,
    FindWindowExW, FindWindowW, GW_HWNDPREV, GWL_EXSTYLE, GWL_HWNDPARENT, GWL_STYLE,
    GetClassNameW, GetMessageW, GetPropW, GetSystemMetrics, GetWindow, GetWindowLongPtrW,
    GetWindowRect, GetWindowThreadProcessId, HWND_BOTTOM, HWND_TOP, IsIconic, IsWindow,
    IsWindowVisible, MSG, PostThreadMessageW, SC_KEYMENU, SC_MAXIMIZE, SC_MINIMIZE, SC_MOVE,
    SC_RESTORE, SC_SIZE, SM_CXSCREEN, SM_CYSCREEN, STYLESTRUCT, SW_SHOWNOACTIVATE,
    SWP_ASYNCWINDOWPOS, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindowAsync, TranslateMessage,
    WINEVENT_OUTOFCONTEXT, WM_NCACTIVATE, WM_NCCALCSIZE, WM_NCDESTROY, WM_NCPAINT, WM_QUIT,
    WM_STYLECHANGING, WM_SYSCOMMAND, WS_BORDER, WS_CAPTION, WS_DLGFRAME, WS_EX_APPWINDOW,
    WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_NOACTIVATE, WS_EX_STATICEDGE, WS_EX_TOOLWINDOW,
    WS_EX_TOPMOST, WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU,
    WS_THICKFRAME,
};
use windows::core::{BOOL, PCWSTR, w};

use crate::Win32Error;

/// Standard window style bits that cause Windows / DWM / `DefWindowProcW` to paint an
/// Aero Basic or Windows 11 caption bar and frame border once `SetWindowRgn` is cleared
/// during interactive capsule drag/resize. `tao` adds `WS_CAPTION | WS_SYSMENU` even on
/// `decorations(false)` windows, so the overlay bridge must strip them explicitly.
pub const OVERLAY_STRIPPED_STYLE_BITS: u32 = WS_CAPTION.0
    | WS_THICKFRAME.0
    | WS_BORDER.0
    | WS_DLGFRAME.0
    | WS_SYSMENU.0
    | WS_MINIMIZEBOX.0
    | WS_MAXIMIZEBOX.0;

/// Extended window style bits representing visible 3D/DWM frame edges.
pub const OVERLAY_STRIPPED_CHROME_EX_STYLE_BITS: u32 = WS_EX_WINDOWEDGE.0
    | WS_EX_CLIENTEDGE.0
    | WS_EX_DLGMODALFRAME.0
    | WS_EX_STATICEDGE.0;

/// All extended window style bits stripped from the fullscreen desktop overlay.
pub const OVERLAY_STRIPPED_EX_STYLE_BITS: u32 =
    WS_EX_APPWINDOW.0 | WS_EX_TOPMOST.0 | OVERLAY_STRIPPED_CHROME_EX_STYLE_BITS;

/// Computes the sanitized `GWL_STYLE` for the transparent fullscreen overlay:
/// strips every caption/border/frame/sysmenu bit and enforces `WS_POPUP`, while preserving
/// visibility and clipping flags (`WS_VISIBLE`, `WS_CLIPSIBLINGS`, `WS_CLIPCHILDREN`).
pub const fn sanitize_overlay_style(current_style: u32) -> u32 {
    (current_style & !OVERLAY_STRIPPED_STYLE_BITS) | WS_POPUP.0
}

/// Computes the sanitized `GWL_EXSTYLE` for the desktop overlay: enforces `WS_EX_TOOLWINDOW`,
/// toggles `WS_EX_NOACTIVATE` according to `no_activate`, strips taskbar/topmost/edge bits,
/// and preserves non-chrome flags such as `WS_EX_ACCEPTFILES`.
pub const fn sanitize_overlay_ex_style(current_ex_style: u32, no_activate: bool) -> u32 {
    let mut next = (current_ex_style & !OVERLAY_STRIPPED_EX_STYLE_BITS) | WS_EX_TOOLWINDOW.0;
    if no_activate {
        next |= WS_EX_NOACTIVATE.0;
    } else {
        next &= !WS_EX_NOACTIVATE.0;
    }
    next
}

/// Returns `true` if `style` or `ex_style` still contains any non-client caption/border
/// chrome flags or lacks `WS_POPUP`.
pub const fn overlay_has_frame_chrome(style: u32, ex_style: u32) -> bool {
    (style & OVERLAY_STRIPPED_STYLE_BITS) != 0
        || (ex_style & OVERLAY_STRIPPED_CHROME_EX_STYLE_BITS) != 0
        || (style & WS_POPUP.0) == 0
}

/// Fast, zero-COM primary monitor physical work area and effective DPI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PrimaryMonitorWorkArea {
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub screen_width: i32,
    pub screen_height: i32,
    pub dpi: u32,
}

impl PrimaryMonitorWorkArea {
    pub fn scale(self) -> f64 {
        if self.dpi >= 96 {
            f64::from(self.dpi) / 96.0
        } else {
            1.0
        }
    }
}

/// Queries the primary monitor's exact physical work area and effective DPI in <0.05ms
/// without touching Explorer COM (`IFolderView2`) or blocking on cross-process RPC.
pub fn get_primary_monitor_work_area() -> PrimaryMonitorWorkArea {
    unsafe {
        let hmon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let mut dpi_x: u32 = 96;
        let mut dpi_y: u32 = 96;
        let dpi = if !hmon.is_invalid()
            && GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
            && dpi_x >= 96
        {
            dpi_x
        } else {
            let sys_dpi = GetDpiForSystem();
            if sys_dpi >= 96 { sys_dpi } else { 96 }
        };

        if !hmon.is_invalid() && GetMonitorInfoW(hmon, &mut info).as_bool() {
            let work = info.rcWork;
            let mon = info.rcMonitor;
            let work_w = (work.right - work.left).max(640);
            let work_h = (work.bottom - work.top).max(400);
            let screen_w = (mon.right - mon.left).max(work_w);
            let screen_h = (mon.bottom - mon.top).max(work_h);
            return PrimaryMonitorWorkArea {
                work_x: work.left,
                work_y: work.top,
                work_width: work_w,
                work_height: work_h,
                screen_width: screen_w,
                screen_height: screen_h,
                dpi,
            };
        }

        let sw = GetSystemMetrics(SM_CXSCREEN).max(640);
        let sh = GetSystemMetrics(SM_CYSCREEN).max(400);
        PrimaryMonitorWorkArea {
            work_x: 0,
            work_y: 0,
            work_width: sw,
            work_height: sh,
            screen_width: sw,
            screen_height: sh,
            dpi,
        }
    }
}

/// Diagnostic state snapshot of the attached overlay window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OverlayWindowDiagnostics {
    pub hwnd: isize,
    pub dpi: u32,
    pub is_valid: bool,
    pub is_tool_window: bool,
    pub is_topmost: bool,
    pub is_no_activate: bool,
    pub is_popup: bool,
    pub has_frame_chrome: bool,
    pub region_box: Option<(i32, i32, i32, i32)>,
}

struct BridgeState {
    target_hwnd: AtomicIsize,
    desktop_host_hwnd: AtomicIsize,
    repin_gen: AtomicUsize,
    is_interactive: AtomicBool,
    no_activate_desired: AtomicBool,
    repin_tx: Mutex<Option<mpsc::Sender<(usize, u64)>>>,
}

impl BridgeState {
    fn new(hwnd: isize) -> Self {
        Self {
            target_hwnd: AtomicIsize::new(hwnd),
            desktop_host_hwnd: AtomicIsize::new(0),
            repin_gen: AtomicUsize::new(0),
            is_interactive: AtomicBool::new(false),
            no_activate_desired: AtomicBool::new(true),
            repin_tx: Mutex::new(None),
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
/// `WS_EX_TOOLWINDOW`/`WS_EX_NOACTIVATE`, and WinEventHook-driven `HWND_BOTTOM` Z-order pinning
/// using strictly non-blocking cross-thread Win32 APIs (`SWP_ASYNCWINDOWPOS` / `ShowWindowAsync`).
pub struct OverlayBridge {
    state: Option<Arc<BridgeState>>,
    pump_thread_id: Arc<AtomicU32>,
    pump_handle: Option<JoinHandle<()>>,
    repin_handle: Option<JoinHandle<()>>,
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
            repin_handle: None,
        }
    }

    /// Attaches native Win32 region & Z-order management to an overlay window `HWND`.
    pub fn attach(&mut self, hwnd_raw: isize) -> Result<(), Win32Error> {
        self.detach();

        let hwnd = HWND(hwnd_raw as *mut c_void);
        if hwnd_raw == 0 || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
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

        // Start a single persistent coalescing repin worker thread (zero per-event thread spawns).
        let (repin_tx, repin_rx) = mpsc::channel::<(usize, u64)>();
        if let Ok(mut tx_slot) = state.repin_tx.lock() {
            *tx_slot = Some(repin_tx);
        }
        let state_for_repin = Arc::clone(&state);
        let repin_handle = thread::Builder::new()
            .name("kapsul-overlay-repin".into())
            .spawn(move || {
                while let Ok((mut latest_gen, mut delay_ms)) = repin_rx.recv() {
                    // Coalesce bursts cleanly before sleeping.
                    while let Ok((g, d)) = repin_rx.try_recv() {
                        latest_gen = g;
                        delay_ms = d;
                    }
                    thread::sleep(Duration::from_millis(delay_ms));
                    // Drain any newer requests that arrived while sleeping.
                    while let Ok((g, _)) = repin_rx.try_recv() {
                        latest_gen = g;
                    }
                    if state_for_repin.repin_gen.load(Ordering::Acquire) != latest_gen {
                        continue;
                    }
                    if state_for_repin.is_interactive.load(Ordering::Acquire) {
                        continue;
                    }
                    let target = state_for_repin.target();
                    if target.0.is_null() || unsafe { !IsWindow(Some(target)).as_bool() } {
                        continue;
                    }
                    pin_to_bottom(&state_for_repin);
                }
            })
            .ok();

        // Install the chromeless subclass guard if we are already on the window's owning thread,
        // strip tao's WS_CAPTION/WS_SYSMENU/WS_EX_WINDOWEDGE frame styles, suppress Windows 11
        // DWM border/corner/non-client rendering, and pin beneath normal app windows.
        let _ = install_overlay_chrome_guard(hwnd_raw);
        suppress_overlay_dwm_chrome(hwnd);
        set_no_activate_style(&state, true);

        let thread_id_ref = Arc::clone(&self.pump_thread_id);
        let state_for_thread = Arc::clone(&state);
        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), Win32Error>>(1);

        let cleanup_on_attach_err = |state: &Arc<BridgeState>,
                                     repin_handle: Option<JoinHandle<()>>,
                                     pump_tid: &Arc<AtomicU32>,
                                     pump_handle: Option<JoinHandle<()>>| {
            let tid = pump_tid.swap(0, Ordering::AcqRel);
            if tid != 0 {
                unsafe {
                    let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
                }
            }
            if let Some(h) = pump_handle {
                let _ = h.join();
            }
            state.target_hwnd.store(0, Ordering::Release);
            state.repin_gen.fetch_add(1, Ordering::AcqRel);
            if let Ok(mut tx_slot) = state.repin_tx.lock() {
                *tx_slot = None;
            }
            if let Ok(mut slot) = active_bridge_slot().lock() {
                if slot
                    .as_ref()
                    .and_then(Weak::upgrade)
                    .is_some_and(|cur| Arc::ptr_eq(&cur, state))
                {
                    *slot = None;
                }
            }
            if let Some(h) = repin_handle {
                let _ = h.join();
            }
        };

        let handle = match thread::Builder::new()
            .name("kapsul-overlay-winevent".into())
            .spawn(move || {
                let tid = unsafe { GetCurrentThreadId() };
                thread_id_ref.store(tid, Ordering::Release);

                // Deliberately omit EVENT_SYSTEM_CAPTURESTART: mouse-down/drag inside our own
                // overlay fires capture events continuously and caused Z-order thrashing / hangs.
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
                        None,
                        0,
                        0,
                        windows::Win32::UI::WindowsAndMessaging::PM_NOREMOVE,
                    );
                }

                let _ = ready_tx.send(Ok(()));

                while unsafe { GetMessageW(&mut msg, None, 0, 0).0 > 0 } {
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
            }) {
            Ok(h) => h,
            Err(e) => {
                cleanup_on_attach_err(&state, repin_handle, &self.pump_thread_id, None);
                return Err(Win32Error::Api {
                    context: "spawn_overlay_pump",
                    message: e.to_string(),
                });
            }
        };

        match ready_rx.recv_timeout(Duration::from_secs(3)) {
            Ok(Ok(())) => {}
            Ok(Err(err)) => {
                cleanup_on_attach_err(&state, repin_handle, &self.pump_thread_id, Some(handle));
                return Err(err);
            }
            Err(_) => {
                cleanup_on_attach_err(&state, repin_handle, &self.pump_thread_id, Some(handle));
                return Err(Win32Error::Api {
                    context: "overlay_pump_ready",
                    message: "timed out waiting for WinEventHook pump".into(),
                });
            }
        }

        self.state = Some(state);
        self.pump_handle = Some(handle);
        self.repin_handle = repin_handle;
        Ok(())
    }

    /// Queries the window's effective DPI scale (`GetDpiForWindow(hwnd) / 96.0`).
    pub fn dpi_scale(&self) -> f64 {
        let Some(state) = &self.state else {
            return get_primary_monitor_work_area().scale();
        };
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
            return get_primary_monitor_work_area().scale();
        }
        let dpi = unsafe { GetDpiForWindow(hwnd) };
        if dpi < 96 {
            get_primary_monitor_work_area().scale()
        } else {
            f64::from(dpi) / 96.0
        }
    }

    /// Repositions and resizes the overlay HWND directly in physical screen pixels so
    /// resolution, DPI, and taskbar changes always cover the exact primary work area.
    pub fn resize_to_work_area(&self, work: PrimaryMonitorWorkArea) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
            return Err(Win32Error::InvalidWindow);
        }
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                None,
                work.work_x,
                work.work_y,
                work.work_width.max(640),
                work.work_height.max(400),
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_ASYNCWINDOWPOS,
            );
        }
        Ok(())
    }

    /// Shows the overlay without activating it or flashing it in the taskbar / Z-order.
    pub fn show_no_activate(&self) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
            return Err(Win32Error::InvalidWindow);
        }
        suppress_overlay_dwm_chrome(hwnd);
        set_no_activate_style(state, true);
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                let _ = ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE);
            }
        }
        pin_to_bottom(state);
        Ok(())
    }

    /// Applies DPI-scaled rounded-rectangle regions to the overlay window so clicks
    /// outside group bounds pass directly through to the Windows desktop.
    pub fn set_regions(
        &self,
        rects: &[DesktopGroupRect],
        scale_override: Option<f64>,
    ) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        state.is_interactive.store(false, Ordering::Release);
        let scale = scale_override
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or_else(|| self.dpi_scale());
        let physical = scale_group_rects_to_physical(rects, scale);
        apply_physical_regions(state, &physical)
    }

    /// Restores full window region during interactive drag/resize operations while
    /// keeping `WS_POPUP` + `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` and DWM chrome suppression
    /// intact so no OS titlebar or window border appears around the unclipped work area.
    pub fn set_full_interactive(&self) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        state.is_interactive.store(true, Ordering::Release);
        state.no_activate_desired.store(true, Ordering::Release);
        let hwnd = state.target();
        if hwnd.0.is_null() || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
            return Err(Win32Error::InvalidWindow);
        }
        enforce_overlay_frameless_styles(hwnd, true);
        suppress_overlay_dwm_chrome(hwnd);
        unsafe {
            let _ = SetWindowRgn(hwnd, None, true);
        }
        pin_to_bottom(state);
        Ok(())
    }

    /// Toggles `WS_EX_NOACTIVATE` for text input / password prompts inside overlay widgets.
    pub fn set_focusable(&self, focusable: bool) -> Result<(), Win32Error> {
        let state = self.state.as_ref().ok_or(Win32Error::InvalidWindow)?;
        set_no_activate_style(state, !focusable);
        if focusable {
            let hwnd = state.target();
            if !hwnd.0.is_null() && unsafe { IsWindow(Some(hwnd)).as_bool() } {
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
        state.is_interactive.store(false, Ordering::Release);
        pin_to_bottom(state);
        Ok(())
    }

    /// Reads live Win32 style, DPI, and region bounding box for verification and diagnostics.
    pub fn diagnostics(&self) -> Option<OverlayWindowDiagnostics> {
        let state = self.state.as_ref()?;
        let hwnd = state.target();
        let is_valid = !hwnd.0.is_null() && unsafe { IsWindow(Some(hwnd)).as_bool() };
        if !is_valid {
            return Some(OverlayWindowDiagnostics {
                hwnd: hwnd.0 as isize,
                dpi: 96,
                is_valid: false,
                is_tool_window: false,
                is_topmost: false,
                is_no_activate: false,
                is_popup: false,
                has_frame_chrome: false,
                region_box: None,
            });
        }

        let dpi = unsafe { GetDpiForWindow(hwnd) };
        let style = unsafe { GetWindowLongPtrW(hwnd, GWL_STYLE) } as u32;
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
            is_popup: (style & WS_POPUP.0) != 0,
            has_frame_chrome: overlay_has_frame_chrome(style, ex_style),
            region_box,
        })
    }

    /// Stops the WinEventHook pump and repin worker threads and detaches from the target window.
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
            let prev_target = state.target_hwnd.swap(0, Ordering::AcqRel);
            let prev_owner = state.desktop_host_hwnd.swap(0, Ordering::AcqRel);
            state.is_interactive.store(false, Ordering::Release);
            state.repin_gen.fetch_add(1, Ordering::AcqRel);
            if let Ok(mut tx_slot) = state.repin_tx.lock() {
                *tx_slot = None;
            }
            if let Ok(mut slot) = active_bridge_slot().lock() {
                if slot
                    .as_ref()
                    .and_then(Weak::upgrade)
                    .is_some_and(|cur| Arc::ptr_eq(&cur, &state))
                {
                    *slot = None;
                }
            }
            if let Some(handle) = self.repin_handle.take() {
                let _ = handle.join();
            }
            // Clear cross-process Progman/WorkerW owner on detach so the window never stays
            // attached to Explorer's input queue after the overlay is disabled or torn down.
            if prev_target != 0 && prev_owner != 0 {
                let target = HWND(prev_target as *mut c_void);
                if unsafe { IsWindow(Some(target)).as_bool() } {
                    unsafe {
                        let _ = SetWindowLongPtrW(target, GWL_HWNDPARENT, 0);
                    }
                }
            }
        } else if let Some(handle) = self.repin_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for OverlayBridge {
    fn drop(&mut self) {
        self.detach();
    }
}

const OVERLAY_CHROME_SUBCLASS_ID: usize = 0x4B50_4F56; // "KPOV"

/// Returns `(class_name, hwnd, has_ole_drop_target)` for `hwnd_raw` and all descendant child windows.
pub fn inspect_overlay_drop_targets(hwnd_raw: isize) -> Vec<(String, isize, bool)> {
    let mut out = Vec::new();
    if hwnd_raw == 0 {
        return out;
    }
    let root = HWND(hwnd_raw as *mut c_void);
    if unsafe { !IsWindow(Some(root)).as_bool() } {
        return out;
    }
    let has_dt = unsafe { !GetPropW(root, w!("OleDropTargetInterface")).is_invalid() };
    out.push((get_window_class(root), hwnd_raw, has_dt));

    unsafe extern "system" fn enum_children(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let vec = &mut *(lparam.0 as *mut Vec<(String, isize, bool)>);
        let cls = get_window_class(hwnd);
        let has_dt = !GetPropW(hwnd, w!("OleDropTargetInterface")).is_invalid();
        vec.push((cls, hwnd.0 as isize, has_dt));
        BOOL(1)
    }

    unsafe {
        let _ = EnumChildWindows(Some(root), Some(enum_children), LPARAM(&mut out as *mut _ as isize));
    }
    out
}

/// Installs a Win32 window subclass on the `#overlay` HWND (must be called on the window's
/// owning UI thread) that permanently prevents `tao` or Windows from re-adding non-client
/// frame styles (`WS_CAPTION`, `WS_SYSMENU`, `WS_EX_WINDOWEDGE`, etc.) or painting any
/// non-client border/caption when `SetWindowRgn` is cleared during drag/resize.
///
/// Returns `true` if installed (or already active on the owning thread), `false` if `hwnd_raw`
/// is invalid or called from a thread that does not own the HWND.
pub fn install_overlay_chrome_guard(hwnd_raw: isize) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    let hwnd = HWND(hwnd_raw as *mut c_void);
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() {
            return false;
        }
        let owner_tid = GetWindowThreadProcessId(hwnd, None);
        if owner_tid == 0 || owner_tid != GetCurrentThreadId() {
            return false;
        }

        unsafe extern "system" fn overlay_chrome_guard_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
            uid_subclass: usize,
            _dw_ref_data: usize,
        ) -> LRESULT {
            match msg {
                WM_STYLECHANGING => {
                    let style_struct = lparam.0 as *mut STYLESTRUCT;
                    if !style_struct.is_null() {
                        let which = wparam.0 as i32;
                        if which == GWL_STYLE.0 {
                            (*style_struct).styleNew =
                                sanitize_overlay_style((*style_struct).styleNew);
                        } else if which == GWL_EXSTYLE.0 {
                            let no_activate = current_active_bridge()
                                .filter(|b| b.target() == hwnd)
                                .is_none_or(|b| b.no_activate_desired.load(Ordering::Acquire));
                            (*style_struct).styleNew =
                                sanitize_overlay_ex_style((*style_struct).styleNew, no_activate);
                        }
                    }
                    LRESULT(0)
                }
                WM_NCCALCSIZE => LRESULT(0),
                WM_NCPAINT => LRESULT(0),
                WM_NCACTIVATE => {
                    // Forward to tao's WndProc with lParam = -1 so tao updates its internal
                    // active flag while DefWindowProcW is instructed not to repaint NC chrome.
                    DefSubclassProc(hwnd, msg, wparam, LPARAM(-1))
                }
                WM_SYSCOMMAND => {
                    let cmd = (wparam.0 & 0xFFF0) as u32;
                    if matches!(
                        cmd,
                        SC_KEYMENU | SC_SIZE | SC_MOVE | SC_MINIMIZE | SC_MAXIMIZE | SC_RESTORE
                    ) {
                        return LRESULT(0);
                    }
                    DefSubclassProc(hwnd, msg, wparam, lparam)
                }
                WM_NCDESTROY => {
                    let _ = RemoveWindowSubclass(hwnd, Some(overlay_chrome_guard_proc), uid_subclass);
                    DefSubclassProc(hwnd, msg, wparam, lparam)
                }
                _ => DefSubclassProc(hwnd, msg, wparam, lparam),
            }
        }

        let installed = SetWindowSubclass(
            hwnd,
            Some(overlay_chrome_guard_proc),
            OVERLAY_CHROME_SUBCLASS_ID,
            0,
        )
        .as_bool();
        if installed {
            let no_activate = current_active_bridge()
                .filter(|b| b.target() == hwnd)
                .is_none_or(|b| b.no_activate_desired.load(Ordering::Acquire));
            enforce_overlay_frameless_styles(hwnd, no_activate);
            suppress_overlay_dwm_chrome(hwnd);
        }
        installed
    }
}

/// Disables Windows 10/11 DWM non-client frame rendering, rounded corners, window border
/// color, Aero Peek glass wireframe, and show/hide transitions on the overlay HWND.
/// Does not affect client-area `DwmEnableBlurBehindWindow` / WebView2 alpha composition.
fn suppress_overlay_dwm_chrome(target: HWND) {
    unsafe {
        let nc_policy = DWMNCRP_DISABLED.0;
        let _ = DwmSetWindowAttribute(
            target,
            DWMWA_NCRENDERING_POLICY,
            &nc_policy as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );

        let force_disabled = BOOL(1);
        let _ = DwmSetWindowAttribute(
            target,
            DWMWA_TRANSITIONS_FORCEDISABLED,
            &force_disabled as *const BOOL as *const c_void,
            std::mem::size_of::<BOOL>() as u32,
        );

        let exclude_peek = BOOL(1);
        let _ = DwmSetWindowAttribute(
            target,
            DWMWA_EXCLUDED_FROM_PEEK,
            &exclude_peek as *const BOOL as *const c_void,
            std::mem::size_of::<BOOL>() as u32,
        );

        // Windows 11+ attributes (safely ignored on Windows 10).
        let corner_pref = DWMWCP_DONOTROUND.0;
        let _ = DwmSetWindowAttribute(
            target,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_pref as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );

        let border_none = DWMWA_COLOR_NONE;
        let _ = DwmSetWindowAttribute(
            target,
            DWMWA_BORDER_COLOR,
            &border_none as *const u32 as *const c_void,
            std::mem::size_of::<u32>() as u32,
        );
    }
}

fn enforce_overlay_frameless_styles(target: HWND, no_activate: bool) {
    unsafe {
        let cur_style = GetWindowLongPtrW(target, GWL_STYLE) as u32;
        let next_style = sanitize_overlay_style(cur_style);
        let mut changed = false;
        if next_style != cur_style {
            let _ = SetWindowLongPtrW(target, GWL_STYLE, next_style as isize);
            changed = true;
        }

        let cur_ex = GetWindowLongPtrW(target, GWL_EXSTYLE) as u32;
        let next_ex = sanitize_overlay_ex_style(cur_ex, no_activate);
        if next_ex != cur_ex {
            let _ = SetWindowLongPtrW(target, GWL_EXSTYLE, next_ex as isize);
            changed = true;
        }

        if changed {
            let _ = SetWindowPos(
                target,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER
                    | SWP_NOACTIVATE
                    | SWP_FRAMECHANGED
                    | SWP_ASYNCWINDOWPOS,
            );
        }
    }
}

fn apply_physical_regions(
    state: &BridgeState,
    rects: &[PhysicalRegionRect],
) -> Result<(), Win32Error> {
    let hwnd = state.target();
    if hwnd.0.is_null() || unsafe { !IsWindow(Some(hwnd)).as_bool() } {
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
        let applied = unsafe { SetWindowRgn(hwnd, Some(empty), true) };
        if applied == 0 {
            unsafe {
                let _ = DeleteObject(empty.into());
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
                let _ = CombineRgn(Some(combined), Some(combined), Some(region), RGN_OR);
                let _ = DeleteObject(region.into());
            }
        }
    }

    // OS takes ownership of `combined` only when `SetWindowRgn` returns non-zero.
    let applied = unsafe { SetWindowRgn(hwnd, Some(combined), true) };
    if applied == 0 {
        unsafe {
            let _ = DeleteObject(combined.into());
        }
    }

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
            unsafe { FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), PCWSTR::null()) }
                .unwrap_or_default();
        if !def_view.0.is_null() {
            return progman;
        }
    }

    let mut found = HWND::default();
    unsafe extern "system" fn enum_find_defview(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let def_view = FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), PCWSTR::null())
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
    if target.0.is_null() || unsafe { !IsWindow(Some(target)).as_bool() } {
        return;
    }
    let host = find_desktop_shell_host();
    if !host.0.is_null() && unsafe { IsWindow(Some(host)).as_bool() } {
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
    state
        .no_activate_desired
        .store(no_activate, Ordering::Release);
    let target = state.target();
    if target.0.is_null() || unsafe { !IsWindow(Some(target)).as_bool() } {
        return;
    }
    ensure_desktop_owner(state);
    enforce_overlay_frameless_styles(target, no_activate);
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
    let target = state.target();
    if target.0.is_null() || unsafe { !IsWindow(Some(target)).as_bool() } {
        return;
    }

    ensure_desktop_owner(state);
    let desktop_host = state.desktop_host();

    unsafe {
        if IsIconic(target).as_bool() || !IsWindowVisible(target).as_bool() {
            let _ = ShowWindowAsync(target, SW_SHOWNOACTIVATE);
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

        // SWP_ASYNCWINDOWPOS prevents cross-thread SendMessage deadlocks (AppHangB1)
        // when called from the WinEventHook or coalescing repin worker thread.
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;

        // Case 1: Normal state — insert strictly beneath the lowest visible normal app window.
        if !scan.bottom_normal_app.0.is_null() && !desktop_raised_above_apps {
            if scan.target_order >= 0
                && scan.last_app_order >= 0
                && scan.target_order > scan.last_app_order
                && (scan.desktop_order < 0 || scan.target_order < scan.desktop_order)
            {
                return;
            }
            let _ = SetWindowPos(target, Some(scan.bottom_normal_app), 0, 0, 0, 0, flags);
            return;
        }

        // Case 2: Genuine Show Desktop / Win+D — keep overlay directly above desktop shell host.
        if !desktop_host.0.is_null() && IsWindow(Some(desktop_host)).as_bool() {
            let above_host = GetWindow(desktop_host, GW_HWNDPREV).unwrap_or_default();
            if above_host == target {
                return;
            }
            if !above_host.0.is_null() {
                let above_ex = GetWindowLongPtrW(above_host, GWL_EXSTYLE) as u32;
                if (above_ex & WS_EX_TOPMOST.0) == 0 {
                    let _ = SetWindowPos(target, Some(above_host), 0, 0, 0, 0, flags);
                    return;
                }
            }
            if desktop_raised_above_apps {
                let _ = SetWindowPos(target, Some(HWND_TOP), 0, 0, 0, 0, flags);
                return;
            }
        }

        let _ = SetWindowPos(target, Some(HWND_BOTTOM), 0, 0, 0, 0, flags);
    }
}

fn schedule_delayed_repin(state: &BridgeState, delay_ms: u64) {
    let gen = state.repin_gen.fetch_add(1, Ordering::AcqRel) + 1;
    if let Ok(guard) = state.repin_tx.lock() {
        if let Some(ref tx) = *guard {
            let _ = tx.send((gen, delay_ms));
        }
    }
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
    if state.is_interactive.load(Ordering::Acquire) {
        return;
    }
    let target = state.target();
    if target.0.is_null() || hwnd == target || !IsWindow(Some(target)).as_bool() {
        return;
    }

    if event == EVENT_SYSTEM_FOREGROUND {
        let cls = get_window_class(hwnd);
        if matches!(cls.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd") {
            let _ = ShowWindowAsync(target, SW_SHOWNOACTIVATE);
            schedule_delayed_repin(&state, 45);
        } else {
            schedule_delayed_repin(&state, 55);
        }
    } else if matches!(
        event,
        EVENT_SYSTEM_SWITCHEND | EVENT_SYSTEM_MINIMIZESTART | EVENT_SYSTEM_MINIMIZEEND
    ) {
        if IsIconic(target).as_bool() || !IsWindowVisible(target).as_bool() {
            let _ = ShowWindowAsync(target, SW_SHOWNOACTIVATE);
        }
        schedule_delayed_repin(&state, 60);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect, RegisterClassW,
        WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
        WS_EX_ACCEPTFILES, WS_VISIBLE,
    };

    #[test]
    fn sanitize_overlay_style_strips_all_frame_chrome_and_enforces_popup() {
        let tao_default = WS_CAPTION.0
            | WS_CLIPSIBLINGS.0
            | WS_CLIPCHILDREN.0
            | WS_SYSMENU.0
            | WS_MINIMIZEBOX.0
            | WS_MAXIMIZEBOX.0
            | WS_THICKFRAME.0
            | WS_VISIBLE.0;

        let sanitized = sanitize_overlay_style(tao_default);
        assert_ne!(sanitized & WS_POPUP.0, 0);
        assert_ne!(sanitized & WS_CLIPSIBLINGS.0, 0);
        assert_ne!(sanitized & WS_CLIPCHILDREN.0, 0);
        assert_ne!(sanitized & WS_VISIBLE.0, 0);
        assert_eq!(sanitized & OVERLAY_STRIPPED_STYLE_BITS, 0);
        assert!(!overlay_has_frame_chrome(sanitized, WS_EX_TOOLWINDOW.0));
    }

    #[test]
    fn sanitize_overlay_ex_style_strips_edges_and_preserves_acceptfiles() {
        let tao_ex = WS_EX_WINDOWEDGE.0
            | WS_EX_CLIENTEDGE.0
            | WS_EX_DLGMODALFRAME.0
            | WS_EX_STATICEDGE.0
            | WS_EX_APPWINDOW.0
            | WS_EX_TOPMOST.0
            | WS_EX_ACCEPTFILES.0;

        let no_act = sanitize_overlay_ex_style(tao_ex, true);
        assert_ne!(no_act & WS_EX_TOOLWINDOW.0, 0);
        assert_ne!(no_act & WS_EX_NOACTIVATE.0, 0);
        assert_ne!(no_act & WS_EX_ACCEPTFILES.0, 0);
        assert_eq!(no_act & OVERLAY_STRIPPED_EX_STYLE_BITS, 0);

        let focusable = sanitize_overlay_ex_style(no_act, false);
        assert_ne!(focusable & WS_EX_TOOLWINDOW.0, 0);
        assert_eq!(focusable & WS_EX_NOACTIVATE.0, 0);
        assert_ne!(focusable & WS_EX_ACCEPTFILES.0, 0);
        assert_eq!(focusable & OVERLAY_STRIPPED_EX_STYLE_BITS, 0);
    }

    #[test]
    fn overlay_has_frame_chrome_detects_missing_popup_or_stray_chrome() {
        let clean_style = sanitize_overlay_style(WS_CLIPSIBLINGS.0);
        let clean_ex = sanitize_overlay_ex_style(WS_EX_ACCEPTFILES.0, true);
        assert!(!overlay_has_frame_chrome(clean_style, clean_ex));

        assert!(overlay_has_frame_chrome(clean_style & !WS_POPUP.0, clean_ex));
        assert!(overlay_has_frame_chrome(clean_style | WS_CAPTION.0, clean_ex));
        assert!(overlay_has_frame_chrome(clean_style | WS_BORDER.0, clean_ex));
        assert!(overlay_has_frame_chrome(clean_style | WS_SYSMENU.0, clean_ex));
        assert!(overlay_has_frame_chrome(clean_style, clean_ex | WS_EX_WINDOWEDGE.0));
        assert!(overlay_has_frame_chrome(clean_style, clean_ex | WS_EX_CLIENTEDGE.0));
    }

    #[test]
    fn overlay_bridge_strips_tao_chrome_and_stays_frameless_in_interactive_mode() {
        unsafe extern "system" fn test_wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        let class_name: Vec<u16> = "KapsulOverlayChromeTestWnd"
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let hinstance = unsafe { GetModuleHandleW(PCWSTR::null()) }.unwrap_or_default();
        let wc = WNDCLASSW {
            lpfnWndProc: Some(test_wnd_proc),
            hInstance: hinstance.into(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..Default::default()
        };
        unsafe {
            let _ = RegisterClassW(&wc);
        }

        // Reproduce tao-0.38's default undecorated window styles verbatim.
        let tao_style = WINDOW_STYLE(
            WS_CAPTION.0 | WS_CLIPSIBLINGS.0 | WS_SYSMENU.0 | WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0,
        );
        let tao_ex = WINDOW_EX_STYLE(WS_EX_WINDOWEDGE.0 | WS_EX_ACCEPTFILES.0 | WS_EX_APPWINDOW.0);

        let hwnd = unsafe {
            CreateWindowExW(
                tao_ex,
                PCWSTR(class_name.as_ptr()),
                PCWSTR::null(),
                tao_style,
                0,
                0,
                800,
                600,
                None,
                None,
                Some(hinstance.into()),
                None,
            )
        }
        .expect("create test window");

        let mut bridge = OverlayBridge::new();
        bridge.attach(hwnd.0 as isize).expect("attach bridge");

        let diag = bridge.diagnostics().expect("diagnostics");
        assert!(diag.is_valid);
        assert!(diag.is_popup);
        assert!(!diag.has_frame_chrome);
        assert!(diag.is_tool_window);
        assert!(!diag.is_topmost);
        assert!(diag.is_no_activate);

        let ex_after_attach = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) } as u32;
        assert_ne!(ex_after_attach & WS_EX_ACCEPTFILES.0, 0);

        // Client area must match full window dimensions (0px non-client frame).
        let mut win_rect = RECT::default();
        let mut client_rect = RECT::default();
        unsafe {
            GetWindowRect(hwnd, &mut win_rect).expect("GetWindowRect");
            GetClientRect(hwnd, &mut client_rect).expect("GetClientRect");
        }
        assert_eq!(client_rect.right - client_rect.left, win_rect.right - win_rect.left);
        assert_eq!(client_rect.bottom - client_rect.top, win_rect.bottom - win_rect.top);

        // Simulate tao's deferred WindowState::apply_diff attempting to re-add WS_CAPTION /
        // WS_EX_WINDOWEDGE / WS_EX_APPWINDOW and drop WS_EX_NOACTIVATE.
        unsafe {
            let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, tao_style.0 as isize);
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, tao_ex.0 as isize);
        }
        let diag_after_tao = bridge.diagnostics().expect("diagnostics after style tamper");
        assert!(diag_after_tao.is_popup);
        assert!(!diag_after_tao.has_frame_chrome);
        assert!(diag_after_tao.is_tool_window);
        assert!(diag_after_tao.is_no_activate);

        // Apply capsule clipping region, then enter full interactive mode (clears SetWindowRgn
        // to NULL during drag/resize) and verify zero frame chrome returns.
        bridge
            .set_regions(
                &[DesktopGroupRect {
                    id: Some("g1".into()),
                    x: 40.0,
                    y: 40.0,
                    width: 240.0,
                    height: 180.0,
                    radius: Some(14.0),
                }],
                Some(1.0),
            )
            .expect("set_regions");
        assert!(bridge.diagnostics().unwrap().region_box.is_some());

        bridge.set_full_interactive().expect("set_full_interactive");
        let diag_interactive = bridge.diagnostics().expect("diagnostics interactive");
        assert_eq!(diag_interactive.region_box, None);
        assert!(diag_interactive.is_popup);
        assert!(!diag_interactive.has_frame_chrome);
        assert!(diag_interactive.is_tool_window);
        assert!(diag_interactive.is_no_activate);

        unsafe {
            GetWindowRect(hwnd, &mut win_rect).expect("GetWindowRect interactive");
            GetClientRect(hwnd, &mut client_rect).expect("GetClientRect interactive");
        }
        assert_eq!(client_rect.right - client_rect.left, win_rect.right - win_rect.left);
        assert_eq!(client_rect.bottom - client_rect.top, win_rect.bottom - win_rect.top);

        // Toggle focusable (e.g. inline rename / password input) without losing chromeless popup.
        bridge.set_focusable(true).expect("set_focusable(true)");
        let diag_focusable = bridge.diagnostics().expect("diagnostics focusable");
        assert!(!diag_focusable.is_no_activate);
        assert!(diag_focusable.is_popup);
        assert!(!diag_focusable.has_frame_chrome);
        assert!(diag_focusable.is_tool_window);

        bridge.set_focusable(false).expect("set_focusable(false)");
        let diag_restored = bridge.diagnostics().expect("diagnostics restored");
        assert!(diag_restored.is_no_activate);
        assert!(diag_restored.is_popup);
        assert!(!diag_restored.has_frame_chrome);

        bridge.detach();
        unsafe {
            let _ = DestroyWindow(hwnd);
        }
    }
}
