use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use kapsul_core::{
    DesktopViewSnapshot, LiveDesktopIconCoord, PositionIconTarget, PositionIconsResult,
};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromWindow,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize, IServiceProvider,
};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForSystem, GetDpiForWindow,
    SetProcessDpiAwarenessContext,
};
use windows::Win32::UI::Shell::Common::{ITEMIDLIST, STRRET};
use windows::Win32::UI::Shell::{
    FWF_AUTOARRANGE, FWF_SNAPTOGRID, IFolderView2, IShellBrowser, IShellFolder, IShellView,
    IShellWindows, SHGDN_FORPARSING, SHGDN_NORMAL, SVGIO_ALLVIEW, SVSI_POSITIONITEM, SWC_DESKTOP,
    SWFO_NEEDDISPATCH, ShellWindows, StrRetToBufW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, FindWindowW, GetSystemMetrics, MSG, PM_REMOVE, PeekMessageW, SM_CXSCREEN,
    SM_CYSCREEN, SPI_GETDESKWALLPAPER, SPI_GETWORKAREA, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    SystemParametersInfoW, TranslateMessage,
};
use windows::Win32::System::Variant::VARIANT;
use windows::core::{GUID, Interface, PCWSTR};

use crate::Win32Error;

const SID_STOP_LEVEL_BROWSER: GUID = GUID::from_u128(0x4c96be40_915c_11cf_99d3_00aa004ae837);

enum IconCommand {
    ReadState {
        reply: mpsc::SyncSender<Result<DesktopViewSnapshot, Win32Error>>,
    },
    PositionIcons {
        targets: Vec<PositionIconTarget>,
        disable_auto_arrange: bool,
        restore_flags: bool,
        target_flags: u32,
        reply: mpsc::SyncSender<Result<PositionIconsResult, Win32Error>>,
    },
    Shutdown(mpsc::SyncSender<()>),
}

fn pump_sta_messages() {
    unsafe {
        let mut msg = MSG::default();
        while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

/// Dedicated Single-Threaded Apartment (STA) COM worker for Windows Explorer `IFolderView2`.
/// Safe to invoke from any Tokio multi-threaded worker without triggering `RPC_E_CHANGED_MODE`.
pub struct DesktopIconService {
    tx: Option<Sender<IconCommand>>,
    handle: Option<JoinHandle<()>>,
}

impl DesktopIconService {
    pub fn start() -> Result<Self, Win32Error> {
        let (tx, rx) = mpsc::channel::<IconCommand>();
        let (init_tx, init_rx) = mpsc::sync_channel::<Result<(), Win32Error>>(1);

        let handle = thread::Builder::new()
            .name("kapsul-desktop-com-sta".into())
            .spawn(move || {
                // STA initialization is mandatory for Explorer shell COM interfaces.
                let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
                if hr.is_err() {
                    let _ = init_tx.send(Err(Win32Error::Api {
                        context: "CoInitializeEx(COINIT_APARTMENTTHREADED)",
                        message: hr.message(),
                    }));
                    return;
                }
                let _ = init_tx.send(Ok(()));

                loop {
                    pump_sta_messages();
                    match rx.recv_timeout(Duration::from_millis(50)) {
                        Ok(IconCommand::ReadState { reply }) => {
                            let _ = reply.send(read_desktop_state_sta());
                        }
                        Ok(IconCommand::PositionIcons {
                            targets,
                            disable_auto_arrange,
                            restore_flags,
                            target_flags,
                            reply,
                        }) => {
                            let _ = reply.send(position_icons_sta(
                                &targets,
                                disable_auto_arrange,
                                restore_flags,
                                target_flags,
                            ));
                        }
                        Ok(IconCommand::Shutdown(ack)) => {
                            let _ = ack.send(());
                            break;
                        }
                        Err(RecvTimeoutError::Timeout) => continue,
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }

                unsafe {
                    CoUninitialize();
                }
            })
            .map_err(|e| Win32Error::Api {
                context: "spawn_com_sta_thread",
                message: e.to_string(),
            })?;

        init_rx.recv().map_err(|_| Win32Error::WorkerUnavailable)??;

        Ok(Self {
            tx: Some(tx),
            handle: Some(handle),
        })
    }

    pub fn read_state(&self) -> Result<DesktopViewSnapshot, Win32Error> {
        let tx = self.tx.as_ref().ok_or(Win32Error::WorkerUnavailable)?;
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(IconCommand::ReadState { reply: reply_tx })
            .map_err(|_| Win32Error::WorkerUnavailable)?;
        reply_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .map_err(|_| Win32Error::WorkerUnavailable)?
    }

    pub fn position_icons(
        &self,
        targets: Vec<PositionIconTarget>,
        disable_auto_arrange: bool,
        restore_flags: bool,
        target_flags: u32,
    ) -> Result<PositionIconsResult, Win32Error> {
        let tx = self.tx.as_ref().ok_or(Win32Error::WorkerUnavailable)?;
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(IconCommand::PositionIcons {
            targets,
            disable_auto_arrange,
            restore_flags,
            target_flags,
            reply: reply_tx,
        })
        .map_err(|_| Win32Error::WorkerUnavailable)?;
        reply_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .map_err(|_| Win32Error::WorkerUnavailable)?
    }
}

impl Drop for DesktopIconService {
    fn drop(&mut self) {
        let mut ack_rx = None;
        if let Some(tx) = self.tx.take() {
            let (ack_tx, rx) = mpsc::sync_channel(1);
            if tx.send(IconCommand::Shutdown(ack_tx)).is_ok() {
                ack_rx = Some(rx);
            }
        }
        // Wait bounded time so a hung Explorer COM call cannot block app exit indefinitely
        let exited = ack_rx
            .map(|rx| rx.recv_timeout(Duration::from_secs(2)).is_ok())
            .unwrap_or(false);
        if exited {
            if let Some(handle) = self.handle.take() {
                let _ = handle.join();
            }
        }
    }
}

fn enable_per_monitor_dpi() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

fn get_desktop_view_sta() -> Result<(IFolderView2, IShellFolder), Win32Error> {
    unsafe {
        let sw: IShellWindows =
            CoCreateInstance(&ShellWindows, None, CLSCTX_ALL).map_err(|e| Win32Error::Api {
                context: "CoCreateInstance(ShellWindows)",
                message: e.to_string(),
            })?;

        let loc = VARIANT::from(0i32);
        let root = VARIANT::from(0i32);
        let mut hwnd = 0i32;

        let disp = sw
            .FindWindowSW(
                &loc,
                &root,
                SWC_DESKTOP,
                &mut hwnd,
                SWFO_NEEDDISPATCH,
            )
            .map_err(|e| Win32Error::Api {
                context: "IShellWindows::FindWindowSW(SWC_DESKTOP)",
                message: e.to_string(),
            })?;

        let sp: IServiceProvider = disp.cast().map_err(|e| Win32Error::Api {
            context: "cast(IServiceProvider)",
            message: e.to_string(),
        })?;

        let sb: IShellBrowser = sp
            .QueryService(&SID_STOP_LEVEL_BROWSER)
            .map_err(|e| Win32Error::Api {
                context: "IServiceProvider::QueryService(IShellBrowser)",
                message: e.to_string(),
            })?;

        let sv: IShellView = sb.QueryActiveShellView().map_err(|e| Win32Error::Api {
            context: "IShellBrowser::QueryActiveShellView",
            message: e.to_string(),
        })?;

        let fv2: IFolderView2 = sv.cast().map_err(|e| Win32Error::Api {
            context: "cast(IFolderView2)",
            message: e.to_string(),
        })?;

        let sf: IShellFolder = fv2.GetFolder().map_err(|e| Win32Error::Api {
            context: "IFolderView2::GetFolder(IShellFolder)",
            message: e.to_string(),
        })?;

        Ok((fv2, sf))
    }
}

fn get_pidl_display_name(
    sf: &IShellFolder,
    pidl: *const ITEMIDLIST,
    flags: windows::Win32::UI::Shell::SHGDNF,
) -> String {
    unsafe {
        let mut strret = STRRET::default();
        if sf.GetDisplayNameOf(pidl, flags, &mut strret).is_err() {
            return String::new();
        }
        let mut buf = [0u16; 1024];
        if StrRetToBufW(&mut strret, Some(pidl), &mut buf).is_err() {
            return String::new();
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len])
    }
}

fn read_desktop_state_sta() -> Result<DesktopViewSnapshot, Win32Error> {
    enable_per_monitor_dpi();

    let (screen_width, screen_height, dpi, work_area, wallpaper_path) = unsafe {
        let progman_w: Vec<u16> = "Progman\0".encode_utf16().collect();
        let desktop_hwnd = FindWindowW(PCWSTR(progman_w.as_ptr()), PCWSTR::null())
            .unwrap_or_default();

        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let mon = MonitorFromWindow(desktop_hwnd, MONITOR_DEFAULTTOPRIMARY);
        let (sw, sh, work) = if !mon.is_invalid() && GetMonitorInfoW(mon, &mut mi).as_bool() {
            (
                mi.rcMonitor.right - mi.rcMonitor.left,
                mi.rcMonitor.bottom - mi.rcMonitor.top,
                (
                    mi.rcWork.left,
                    mi.rcWork.top,
                    mi.rcWork.right - mi.rcWork.left,
                    mi.rcWork.bottom - mi.rcWork.top,
                ),
            )
        } else {
            let sw = GetSystemMetrics(SM_CXSCREEN);
            let sh = GetSystemMetrics(SM_CYSCREEN);
            let mut wa = RECT::default();
            let wa_ok = SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                Some(&mut wa as *mut RECT as *mut c_void),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_ok();
            let work = if wa_ok {
                (wa.left, wa.top, wa.right - wa.left, wa.bottom - wa.top)
            } else {
                (0, 0, sw, (sh - 48).max(0))
            };
            (sw, sh, work)
        };

        let win_dpi = if !desktop_hwnd.is_invalid() && !desktop_hwnd.0.is_null() {
            GetDpiForWindow(desktop_hwnd)
        } else {
            0
        };
        let dpi = if win_dpi >= 96 {
            win_dpi
        } else {
            GetDpiForSystem()
        };

        let mut wp_buf = [0u16; 1024];
        let _ = SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            wp_buf.len() as u32,
            Some(wp_buf.as_mut_ptr() as *mut c_void),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        );
        let wp_len = wp_buf.iter().position(|&c| c == 0).unwrap_or(wp_buf.len());
        let wp = String::from_utf16_lossy(&wp_buf[..wp_len]);

        (sw, sh, dpi, work, wp)
    };

    let (fv2, sf) = get_desktop_view_sta()?;

    let folder_flags = unsafe { fv2.GetCurrentFolderFlags() }.unwrap_or(0);
    let mut spacing = POINT::default();
    let (spacing_x, spacing_y) = if unsafe { fv2.GetSpacing(&mut spacing) }.is_ok()
        && spacing.x > 0
        && spacing.y > 0
    {
        (spacing.x, spacing.y)
    } else {
        (76, 100)
    };

    let count = unsafe { fv2.ItemCount(SVGIO_ALLVIEW) }.unwrap_or(0);
    let mut icons = Vec::with_capacity(count.max(0) as usize);

    for i in 0..count {
        if let Ok(pidl) = unsafe { fv2.Item(i) } {
            if !pidl.is_null() {
                let pt = unsafe { fv2.GetItemPosition(pidl) }.unwrap_or_default();
                let name = get_pidl_display_name(&sf, pidl, SHGDN_NORMAL);
                let parsing_path = get_pidl_display_name(&sf, pidl, SHGDN_FORPARSING);
                icons.push(LiveDesktopIconCoord {
                    index: i,
                    name,
                    parsing_path,
                    x: pt.x,
                    y: pt.y,
                });
                unsafe {
                    CoTaskMemFree(Some(pidl as *const c_void));
                }
            }
        }
    }

    Ok(DesktopViewSnapshot {
        screen_width,
        screen_height,
        work_x: work_area.0,
        work_y: work_area.1,
        work_width: work_area.2,
        work_height: work_area.3,
        dpi,
        spacing_x,
        spacing_y,
        folder_flags,
        wallpaper_path,
        icons,
    })
}

fn position_icons_sta(
    targets: &[PositionIconTarget],
    disable_auto_arrange: bool,
    restore_flags: bool,
    target_flags: u32,
) -> Result<PositionIconsResult, Win32Error> {
    enable_per_monitor_dpi();
    let (fv2, sf) = get_desktop_view_sta()?;

    let arrange_mask = (FWF_AUTOARRANGE.0 | FWF_SNAPTOGRID.0) as u32;
    if disable_auto_arrange {
        let _ = unsafe { fv2.SetCurrentFolderFlags(arrange_mask, 0) };
    }

    let mut by_path: HashMap<String, POINT> = HashMap::new();
    let mut by_name_fallback: HashMap<String, POINT> = HashMap::new();
    let mut name_counts: HashMap<String, usize> = HashMap::new();
    for t in targets {
        if !t.name.is_empty() {
            *name_counts.entry(t.name.to_lowercase()).or_insert(0) += 1;
        }
    }
    for t in targets {
        let pt = POINT { x: t.x, y: t.y };
        if !t.parsing_path.is_empty() {
            by_path.entry(t.parsing_path.to_lowercase()).or_insert(pt);
        } else if !t.name.is_empty() {
            // Only allow display-name fallback for targets without an explicit parsing_path and with a unique name
            let nkey = t.name.to_lowercase();
            if name_counts.get(&nkey).copied().unwrap_or(0) == 1 {
                by_name_fallback.entry(nkey).or_insert(pt);
            }
        }
    }

    let count = unsafe { fv2.ItemCount(SVGIO_ALLVIEW) }.unwrap_or(0);
    let mut pidls: Vec<*const ITEMIDLIST> = Vec::new();
    let mut pts: Vec<POINT> = Vec::new();
    let mut labels: Vec<String> = Vec::new();

    for i in 0..count {
        if let Ok(pidl) = unsafe { fv2.Item(i) } {
            if !pidl.is_null() {
                let p_path = get_pidl_display_name(&sf, pidl, SHGDN_FORPARSING);
                let d_name = get_pidl_display_name(&sf, pidl, SHGDN_NORMAL);
                let p_key = p_path.to_lowercase();
                let n_key = d_name.to_lowercase();
                let matched = by_path
                    .remove(&p_key)
                    .or_else(|| by_name_fallback.remove(&n_key));
                if let Some(pt) = matched {
                    by_name_fallback.remove(&n_key);
                    pidls.push(pidl as *const ITEMIDLIST);
                    pts.push(pt);
                    labels.push(if !d_name.is_empty() { d_name } else { p_path });
                } else {
                    unsafe {
                        CoTaskMemFree(Some(pidl as *const c_void));
                    }
                }
            }
        }
    }

    let mut positioned = 0usize;
    let mut unplaced = Vec::new();

    if !pidls.is_empty() {
        let batch_res = unsafe {
            fv2.SelectAndPositionItems(
                pidls.len() as u32,
                pidls.as_ptr(),
                Some(pts.as_ptr()),
                SVSI_POSITIONITEM.0 as u32,
            )
        };
        if batch_res.is_ok() {
            positioned = pidls.len();
        } else {
            for (idx, (&pidl, &pt)) in pidls.iter().zip(pts.iter()).enumerate() {
                let single_pidl = [pidl];
                let single_pt = [pt];
                let res = unsafe {
                    fv2.SelectAndPositionItems(
                        1,
                        single_pidl.as_ptr(),
                        Some(single_pt.as_ptr()),
                        SVSI_POSITIONITEM.0 as u32,
                    )
                };
                if res.is_ok() {
                    positioned += 1;
                } else {
                    unplaced.push(labels[idx].clone());
                }
            }
        }

        for pidl in pidls {
            unsafe {
                CoTaskMemFree(Some(pidl as *const c_void));
            }
        }
    }

    if restore_flags {
        let _ = unsafe { fv2.SetCurrentFolderFlags(arrange_mask, target_flags & arrange_mask) };
    }

    Ok(PositionIconsResult {
        positioned,
        unplaced,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sta_worker_reads_live_desktop_and_roundtrips_single_icon_without_moving() {
        let service = DesktopIconService::start().expect("STA worker should start");
        let snapshot = service.read_state().expect("IFolderView2 read_state should succeed");

        assert!(snapshot.screen_width > 0);
        assert!(snapshot.screen_height > 0);
        assert!(snapshot.work_width > 0);
        assert!(snapshot.work_height > 0);
        assert!(snapshot.dpi >= 96);

        // Non-destructive round-trip: if at least one desktop icon exists, reposition it to its
        // exact current coordinates and verify coordinates remain unchanged.
        if let Some(first) = snapshot.icons.first() {
            let target = PositionIconTarget {
                parsing_path: first.parsing_path.clone(),
                name: first.name.clone(),
                x: first.x,
                y: first.y,
            };
            let res = service
                .position_icons(vec![target], false, false, snapshot.folder_flags)
                .expect("position_icons round-trip should succeed");
            assert_eq!(res.positioned, 1);
            assert!(res.unplaced.is_empty());

            let after = service.read_state().expect("second read_state should succeed");
            let after_item = after
                .icons
                .iter()
                .find(|ic| {
                    (!first.parsing_path.is_empty()
                        && ic.parsing_path.eq_ignore_ascii_case(&first.parsing_path))
                        || ic.name.eq_ignore_ascii_case(&first.name)
                })
                .expect("icon should still exist on desktop");
            assert_eq!(after_item.x, first.x);
            assert_eq!(after_item.y, first.y);
        }
    }
}
