use std::time::Duration;

use kapsul_core::UsageSamplingMode;
use kapsul_win32::icon_extractor::clear_icon_cache;
use kapsul_win32::overlay_bridge::get_primary_monitor_work_area;
use kapsul_win32::wallpaper::invalidate_wallpaper_cache;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::state::AppState;
use crate::tray::ensure_tray;

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const OVERLAY_WINDOW_LABEL: &str = "overlay";
pub const HIDDEN_WINDOW_RECLAIM_DELAY_SECS: u64 = 30;

pub fn cancel_idle_reclaim(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut rt) = state.runtime.lock() {
            rt.reclaim_generation = rt.reclaim_generation.wrapping_add(1);
        }
    }
}

/// Schedules destruction of the hidden main WebView2 after 30 seconds of idle time
/// when tray mode is active and no background jobs (cleaner / WinGet) are running.
/// Drops idle memory down to ~5–10 MB while Rust core + Tray stay alive.
pub fn schedule_idle_reclaim(app: AppHandle) {
    let gen = {
        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        let Ok(mut rt) = state.runtime.lock() else {
            return;
        };
        if rt.is_quitting || !rt.should_keep_tray {
            return;
        }
        rt.reclaim_generation = rt.reclaim_generation.wrapping_add(1);
        rt.reclaim_generation
    };

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(HIDDEN_WINDOW_RECLAIM_DELAY_SECS)).await;

        let should_reclaim = {
            let Some(state) = app.try_state::<AppState>() else {
                return;
            };
            let Ok(rt) = state.runtime.lock() else {
                return;
            };
            if rt.reclaim_generation != gen || rt.is_quitting || !rt.should_keep_tray {
                return;
            }
            if rt.active_jobs > 0 {
                // Re-arm timer while background job is still active.
                drop(rt);
                schedule_idle_reclaim(app);
                return;
            }
            true
        };

        if should_reclaim {
            if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let visible = win.is_visible().unwrap_or(false);
                if !visible {
                    let _ = win.destroy();
                    clear_icon_cache();
                    invalidate_wallpaper_cache();
                    if let Some(state) = app.try_state::<AppState>() {
                        state.weather.clear_caches();
                    }
                }
            }
        }
    });
}

/// Shows and focuses the existing main window, or lazily recreates it if it was
/// never created (`--autostart`) or reclaimed after 30s in tray.
pub fn create_or_show_main_window(app: &AppHandle, open_palette: bool) -> Result<(), String> {
    cancel_idle_reclaim(app);
    if let Some(state) = app.try_state::<AppState>() {
        state.usage.set_mode(UsageSamplingMode::Window);
    }

    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        if open_palette {
            let _ = win.emit("palette:open", ());
        }
        return Ok(());
    }

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut rt) = state.runtime.lock() {
            rt.open_palette_on_load = open_palette;
        }
    }

    let win = WebviewWindowBuilder::new(app, MAIN_WINDOW_LABEL, WebviewUrl::App("index.html".into()))
        .title("Kapsul")
        .inner_size(1200.0, 780.0)
        .min_inner_size(960.0, 640.0)
        .decorations(false)
        .transparent(false)
        .center()
        .visible(true)
        .build()
        .map_err(|e| format!("failed to build main window: {e}"))?;

    attach_main_window_handlers(&win);
    let _ = win.set_focus();

    if open_palette {
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(350)).await;
            if let Some(w) = app_clone.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = w.emit("palette:open", ());
            }
        });
    }

    Ok(())
}

fn attach_main_window_handlers(win: &WebviewWindow) {
    if let Ok(raw_hwnd) = win.hwnd() {
        let _ = kapsul_win32::power_events::install_frameless_sysmenu_guard(raw_hwnd.0 as isize);
    }
    let app_handle = win.app_handle().clone();
    let last_max = std::sync::Mutex::new(win.is_maximized().unwrap_or(false));

    win.on_window_event(move |event| match event {
        WindowEvent::Resized(_) => {
            if let Some(w) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                let now_max = w.is_maximized().unwrap_or(false);
                if let Ok(mut prev) = last_max.lock() {
                    if *prev != now_max {
                        *prev = now_max;
                        let _ = w.emit("window:maximized-changed", now_max);
                    }
                }
            }
        }
        WindowEvent::CloseRequested { api, .. } => {
            let is_smoke = std::env::var("KAPSUL_SMOKE_TEST").ok().as_deref() == Some("1");
            if is_smoke {
                return;
            }
            if let Some(state) = app_handle.try_state::<AppState>() {
                if !state.is_quitting() && state.should_keep_tray() {
                    api.prevent_close();
                    ensure_tray(&app_handle);
                    state.usage.set_mode(UsageSamplingMode::Background);
                    if let Some(w) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                        let _ = w.hide();
                    }
                    schedule_idle_reclaim(app_handle.clone());
                }
            }
        }
        _ => {}
    });
}

/// Ensures the transparent `#overlay` window exists, matches current physical work area/DPI,
/// and is attached to the native Win32 bridge without ever activating or flashing window chrome.
pub fn ensure_overlay_window(app: &AppHandle, state: &AppState) -> Result<isize, String> {
    if let Some(existing) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
        let hwnd = existing.hwnd().map_err(|e| e.to_string())?.0 as isize;
        return Ok(hwnd);
    }

    let work = get_primary_monitor_work_area();
    let scale = work.scale();
    let init_w = (f64::from(work.work_width) / scale).max(640.0);
    let init_h = (f64::from(work.work_height) / scale).max(400.0);

    // Empty title prevents Windows DWM / Snap Assist / Alt-Tab helpers from ever surfacing a
    // "Kapsul Desktop Overlay" label during drag or focus transitions.
    // Disable minimizable/maximizable/focused up front so tao creates fewer chrome bits;
    // keep `closable` at its default (true) to avoid tao's deferred `set_closable` apply_diff
    // calling `ShowWindow(SW_HIDE)` asynchronously.
    // MUST build with `.visible(true)` (alongside `.focused(false)` + `.transparent(true)` +
    // immediate `set_regions(&[], None)`): with `.visible(false)` on Windows WebView2 (Tauri
    // #14643 / wry < PR #1638), `Chrome_RenderWidgetHostHWND` is not created yet when wry's
    // `DragDropController` runs `EnumChildWindows`, leaving `OleDropTargetInterface` unregistered
    // on `Chrome_RenderWidgetHostHWND` and causing Windows OLE to show a forbidden cursor on all
    // Desktop / File Explorer drops.
    let win = WebviewWindowBuilder::new(
        app,
        OVERLAY_WINDOW_LABEL,
        WebviewUrl::App("index.html#overlay".into()),
    )
    .title("")
    .position(0.0, 0.0)
    .inner_size(init_w, init_h)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .skip_taskbar(true)
    .resizable(false)
    .minimizable(false)
    .maximizable(false)
    .focused(false)
    .visible(true)
    .build()
    .map_err(|e| format!("failed to build overlay window: {e}"))?;

    let hwnd = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
    // Install the chromeless Win32 subclass guard on the window's owning UI thread so tao
    // or Windows can never re-apply WS_CAPTION / WS_EX_WINDOWEDGE or paint NC borders when
    // SetWindowRgn is cleared during interactive drag/resize.
    if !kapsul_win32::overlay_bridge::install_overlay_chrome_guard(hwnd) {
        let _ = app.run_on_main_thread(move || {
            let _ = kapsul_win32::overlay_bridge::install_overlay_chrome_guard(hwnd);
        });
    }
    let mut bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.attach(hwnd).map_err(|e| e.to_string())?;
    bridge
        .resize_to_work_area(work)
        .map_err(|e| e.to_string())?;
    bridge.set_regions(&[], None).map_err(|e| e.to_string())?;

    Ok(hwnd)
}

/// Resizes and repositions the live `#overlay` HWND in exact physical pixels after a
/// display resolution, DPI scale, or taskbar work-area change.
pub fn sync_overlay_bounds(app: &AppHandle, state: &AppState) {
    if app.get_webview_window(OVERLAY_WINDOW_LABEL).is_none() {
        return;
    }
    let work = get_primary_monitor_work_area();
    if let Ok(bridge) = state.overlay.lock() {
        let _ = bridge.resize_to_work_area(work);
        let _ = bridge.send_to_bottom();
    }
}

/// Shows or destroys the `#overlay` window based on `settings.desktop_groups_enabled` and group count.
/// Never calls Tauri's activating `win.show()` on an existing overlay; uses Win32 `SW_SHOWNOACTIVATE`.
pub fn sync_overlay_visibility(app: &AppHandle, state: &AppState) {
    let data = state.storage.load_user_data();
    let should_show = data.settings.desktop_groups_enabled && !data.desktop_groups.is_empty();
    if should_show {
        let existed = app.get_webview_window(OVERLAY_WINDOW_LABEL).is_some();
        if ensure_overlay_window(app, state).is_ok() {
            if !existed {
                if let Ok(bridge) = state.overlay.lock() {
                    let _ = bridge.show_no_activate();
                }
            } else if let Some(win) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
                if !win.is_visible().unwrap_or(true) {
                    if let Ok(bridge) = state.overlay.lock() {
                        let _ = bridge.show_no_activate();
                    }
                }
            }
        }
    } else {
        if let Ok(mut bridge) = state.overlay.lock() {
            bridge.detach();
        }
        if let Some(win) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
            let _ = win.destroy();
        }
    }
}

/// Opens (or focuses) the main window and directs it to the Desktop Groups customizer
/// for `group_id` (persisted in `RuntimeFlags` so cold-start from tray also receives it).
pub fn open_main_window_for_group_customize(app: &AppHandle, group_id: String) -> Result<(), String> {
    let already_open = app.get_webview_window(MAIN_WINDOW_LABEL).is_some();
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut rt) = state.runtime.lock() {
            rt.pending_customize_group_id = Some(group_id.clone());
        }
    }
    create_or_show_main_window(app, false)?;
    if already_open {
        if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            let _ = win.emit("groups:open-customize", &group_id);
        }
    } else {
        let app_clone = app.clone();
        let gid = group_id;
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(450)).await;
            if let Some(w) = app_clone.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = w.emit("groups:open-customize", &gid);
            }
        });
    }
    Ok(())
}
