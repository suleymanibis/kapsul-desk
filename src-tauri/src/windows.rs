use std::time::Duration;

use kapsul_core::UsageSamplingMode;
use kapsul_win32::icon_extractor::clear_icon_cache;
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

/// Ensures the transparent `#overlay` window exists, matches current work area/DPI,
/// and is attached to the native Win32 bridge.
pub fn ensure_overlay_window(app: &AppHandle, state: &AppState) -> Result<isize, String> {
    let snapshot = state
        .desktop_icons
        .read_state()
        .map_err(|e| format!("read desktop metrics failed: {e}"))?;
    let scale = if snapshot.dpi >= 96 {
        f64::from(snapshot.dpi) / 96.0
    } else {
        1.0
    };
    let work_x = f64::from(snapshot.work_x) / scale;
    let work_y = f64::from(snapshot.work_y) / scale;
    let work_w = (f64::from(snapshot.work_width) / scale).max(640.0);
    let work_h = (f64::from(snapshot.work_height) / scale).max(400.0);

    if let Some(existing) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
        let _ = existing.set_position(tauri::LogicalPosition::new(work_x, work_y));
        let _ = existing.set_size(tauri::LogicalSize::new(work_w, work_h));
        let hwnd = existing.hwnd().map_err(|e| e.to_string())?.0 as isize;
        return Ok(hwnd);
    }

    let win = WebviewWindowBuilder::new(
        app,
        OVERLAY_WINDOW_LABEL,
        WebviewUrl::App("index.html#overlay".into()),
    )
    .title("Kapsul Desktop Overlay")
    .position(work_x, work_y)
    .inner_size(work_w, work_h)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .skip_taskbar(true)
    .resizable(false)
    .visible(false)
    .build()
    .map_err(|e| format!("failed to build overlay window: {e}"))?;

    let hwnd = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let mut bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.attach(hwnd).map_err(|e| e.to_string())?;
    bridge.set_regions(&[], None).map_err(|e| e.to_string())?;

    Ok(hwnd)
}

/// Shows or destroys the `#overlay` window based on `settings.desktop_groups_enabled` and group count.
pub fn sync_overlay_visibility(app: &AppHandle, state: &AppState) {
    let data = state.storage.load_user_data();
    let should_show = data.settings.desktop_groups_enabled && !data.desktop_groups.is_empty();
    if should_show {
        if ensure_overlay_window(app, state).is_ok() {
            if let Some(win) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
                let _ = win.show();
            }
            if let Ok(bridge) = state.overlay.lock() {
                let _ = bridge.send_to_bottom();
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
