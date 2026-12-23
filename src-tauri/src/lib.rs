use std::sync::Mutex;

use kapsul_core::{
    DesktopGroupRect, DesktopViewSnapshot, PositionIconTarget, PositionIconsResult,
};
use kapsul_win32::desktop_icons::DesktopIconService;
use kapsul_win32::overlay_bridge::OverlayBridge;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

struct SpikeState {
    overlay: Mutex<OverlayBridge>,
    desktop_icons: DesktopIconService,
}

fn ensure_overlay_window(app: &AppHandle, state: &SpikeState) -> Result<isize, String> {
    if let Some(existing) = app.get_webview_window("overlay") {
        let hwnd = existing.hwnd().map_err(|e| e.to_string())?.0 as isize;
        return Ok(hwnd);
    }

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

    let win = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html#overlay".into()))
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
    let mut bridge = state.overlay.lock().map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.attach(hwnd).map_err(|e| e.to_string())?;
    // Start fully click-through until renderer pushes group rectangles.
    bridge.set_regions(&[], None).map_err(|e| e.to_string())?;

    Ok(hwnd)
}

#[tauri::command]
fn spike_overlay_sync_regions(
    app: AppHandle,
    state: State<'_, SpikeState>,
    rects: Vec<DesktopGroupRect>,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state.overlay.lock().map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_regions(&rects, None).map_err(|e| e.to_string())
}

#[tauri::command]
fn spike_overlay_set_interactive(
    app: AppHandle,
    state: State<'_, SpikeState>,
    interactive: bool,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state.overlay.lock().map_err(|_| "overlay lock poisoned".to_string())?;
    if interactive {
        bridge.set_full_interactive().map_err(|e| e.to_string())
    } else {
        bridge.set_regions(&[], None).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn spike_overlay_set_focusable(
    app: AppHandle,
    state: State<'_, SpikeState>,
    focusable: bool,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state.overlay.lock().map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.set_focusable(focusable).map_err(|e| e.to_string())
}

#[tauri::command]
fn spike_overlay_send_to_bottom(
    app: AppHandle,
    state: State<'_, SpikeState>,
) -> Result<(), String> {
    let _ = ensure_overlay_window(&app, &state)?;
    let bridge = state.overlay.lock().map_err(|_| "overlay lock poisoned".to_string())?;
    bridge.send_to_bottom().map_err(|e| e.to_string())
}

#[tauri::command]
fn spike_desktop_read_icons(state: State<'_, SpikeState>) -> Result<DesktopViewSnapshot, String> {
    state.desktop_icons.read_state().map_err(|e| e.to_string())
}

#[tauri::command]
fn spike_desktop_position_icons(
    state: State<'_, SpikeState>,
    targets: Vec<PositionIconTarget>,
    disable_auto_arrange: bool,
    restore_flags: bool,
    target_flags: u32,
) -> Result<PositionIconsResult, String> {
    state
        .desktop_icons
        .position_icons(targets, disable_auto_arrange, restore_flags, target_flags)
        .map_err(|e| e.to_string())
}

fn run_automated_spike_verification(app: &AppHandle, state: &SpikeState) -> Result<(), String> {
    // 1. Verify STA COM IFolderView2 read + safe no-op round-trip reposition.
    let snapshot = state
        .desktop_icons
        .read_state()
        .map_err(|e| format!("IFolderView2 read failed: {e}"))?;

    if snapshot.screen_width <= 0 || snapshot.screen_height <= 0 || snapshot.dpi < 96 {
        return Err(format!(
            "invalid desktop metrics: {}x{} dpi={}",
            snapshot.screen_width, snapshot.screen_height, snapshot.dpi
        ));
    }

    let mut reposition_verified = "no-icons-on-desktop";
    if let Some(first) = snapshot.icons.first() {
        let res = state
            .desktop_icons
            .position_icons(
                vec![PositionIconTarget {
                    parsing_path: first.parsing_path.clone(),
                    name: first.name.clone(),
                    x: first.x,
                    y: first.y,
                }],
                false,
                false,
                snapshot.folder_flags,
            )
            .map_err(|e| format!("IFolderView2 position_icons failed: {e}"))?;
        if res.positioned != 1 || !res.unplaced.is_empty() {
            return Err(format!(
                "IFolderView2 round-trip mismatch: positioned={} unplaced={:?}",
                res.positioned, res.unplaced
            ));
        }
        reposition_verified = "1-icon-roundtrip-ok";
    }

    // 2. Verify transparent #overlay WebView2 + Win32 SetWindowRgn + HWND_BOTTOM + DPI scaling.
    let hwnd = ensure_overlay_window(app, state)?;
    let bridge = state
        .overlay
        .lock()
        .map_err(|_| "overlay lock poisoned".to_string())?;

    let sample_rects = vec![
        DesktopGroupRect {
            x: 48.0,
            y: 48.0,
            width: 320.0,
            height: 220.0,
            radius: Some(16.0),
        },
        DesktopGroupRect {
            x: 400.0,
            y: 48.0,
            width: 280.0,
            height: 200.0,
            radius: Some(12.0),
        },
    ];
    bridge
        .set_regions(&sample_rects, None)
        .map_err(|e| format!("set_regions failed: {e}"))?;

    let diag = bridge
        .diagnostics()
        .ok_or_else(|| "overlay diagnostics unavailable".to_string())?;
    if !diag.is_valid || !diag.is_tool_window || diag.is_topmost || !diag.is_no_activate {
        return Err(format!("unexpected overlay Win32 styles: {diag:?}"));
    }
    let Some((left, top, right, bottom)) = diag.region_box else {
        return Err("SetWindowRgn did not produce an active region box".into());
    };
    if right <= left || bottom <= top {
        return Err(format!("degenerate overlay region box: ({left},{top})-({right},{bottom})"));
    }

    // Test interactive full region, focusable toggle, and empty click-through region.
    bridge
        .set_full_interactive()
        .map_err(|e| format!("set_full_interactive failed: {e}"))?;
    bridge
        .set_focusable(true)
        .map_err(|e| format!("set_focusable(true) failed: {e}"))?;
    bridge
        .set_focusable(false)
        .map_err(|e| format!("set_focusable(false) failed: {e}"))?;
    bridge
        .set_regions(&[], None)
        .map_err(|e| format!("empty click-through region failed: {e}"))?;
    bridge
        .send_to_bottom()
        .map_err(|e| format!("send_to_bottom failed: {e}"))?;

    println!(
        "KAPSUL_SPIKE_OK hwnd={} dpi={} screen={}x{} work={}x{} icons={} reposition={} rgn=({},{},{},{})",
        hwnd,
        diag.dpi,
        snapshot.screen_width,
        snapshot.screen_height,
        snapshot.work_width,
        snapshot.work_height,
        snapshot.icons.len(),
        reposition_verified,
        left,
        top,
        right,
        bottom
    );
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let spike_mode = std::env::args().any(|a| a == "--spike")
        || std::env::var("KAPSUL_SPIKE_TEST").ok().as_deref() == Some("1");

    let desktop_icons = DesktopIconService::start().expect("failed to start COM STA desktop service");

    let app = tauri::Builder::default()
        .manage(SpikeState {
            overlay: Mutex::new(OverlayBridge::new()),
            desktop_icons,
        })
        .invoke_handler(tauri::generate_handler![
            spike_overlay_sync_regions,
            spike_overlay_set_interactive,
            spike_overlay_set_focusable,
            spike_overlay_send_to_bottom,
            spike_desktop_read_icons,
            spike_desktop_position_icons,
        ])
        .setup(move |app| {
            if spike_mode {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
                let handle = app.handle().clone();
                let state = handle.state::<SpikeState>();
                match run_automated_spike_verification(&handle, &state) {
                    Ok(()) => {
                        if let Ok(mut bridge) = state.overlay.lock() {
                            bridge.detach();
                        }
                        handle.exit(0);
                    }
                    Err(err) => {
                        eprintln!("KAPSUL_SPIKE_FAIL: {err}");
                        if let Ok(mut bridge) = state.overlay.lock() {
                            bridge.detach();
                        }
                        handle.exit(1);
                    }
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Kapsul Tauri host");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<SpikeState>() {
                if let Ok(mut bridge) = state.overlay.lock() {
                    bridge.detach();
                }
            }
        }
    });
}
