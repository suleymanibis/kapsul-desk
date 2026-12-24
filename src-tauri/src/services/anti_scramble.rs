use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use kapsul_core::{
    AntiScrambleStatus, DisplayResolution, IconSpacing, LiveDesktopIcon, PositionIconTarget,
    StorageManager, WorkAreaRect, classify_desktop_icon, compute_zone_layout_plan, now_iso,
};
use kapsul_win32::desktop_icons::DesktopIconService;
use kapsul_win32::power_events::DisplayChangeListener;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntiScrambleRestoredPayload {
    pub restored_icons: usize,
    pub timestamp: String,
}

type RestoredCallback = Arc<dyn Fn(AntiScrambleRestoredPayload) + Send + Sync>;

struct GuardInner {
    enabled: bool,
    locked_resolution: Option<DisplayResolution>,
    last_restored_at: Option<String>,
    restore_count: usize,
    saw_deviation: bool,
    restoring: bool,
    on_restored: Option<RestoredCallback>,
}

pub struct AntiScrambleService {
    inner: Arc<Mutex<GuardInner>>,
    debounce_gen: Arc<AtomicU64>,
    listener: Mutex<Option<DisplayChangeListener>>,
}

impl Default for AntiScrambleService {
    fn default() -> Self {
        Self::new()
    }
}

impl AntiScrambleService {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(GuardInner {
                enabled: false,
                locked_resolution: None,
                last_restored_at: None,
                restore_count: 0,
                saw_deviation: false,
                restoring: false,
                on_restored: None,
            })),
            debounce_gen: Arc::new(AtomicU64::new(0)),
            listener: Mutex::new(None),
        }
    }

    pub fn set_on_restored(&self, cb: RestoredCallback) {
        if let Ok(mut g) = self.inner.lock() {
            g.on_restored = Some(cb);
        }
    }

    pub fn set_expected_resolution(&self, width: i32, height: i32) {
        if width <= 0 || height <= 0 {
            return;
        }
        if let Ok(mut g) = self.inner.lock() {
            g.locked_resolution = Some(DisplayResolution { width, height });
            g.saw_deviation = false;
        }
    }

    pub fn get_status(&self) -> AntiScrambleStatus {
        let Ok(g) = self.inner.lock() else {
            return AntiScrambleStatus {
                enabled: false,
                locked_resolution: None,
                last_restored_at: None,
                restore_count: 0,
            };
        };
        AntiScrambleStatus {
            enabled: g.enabled,
            locked_resolution: g.locked_resolution,
            last_restored_at: g.last_restored_at.clone(),
            restore_count: g.restore_count,
        }
    }

    pub fn configure(
        &self,
        enabled: bool,
        storage: Arc<StorageManager>,
        desktop_icons: Arc<DesktopIconService>,
    ) {
        if let Ok(mut g) = self.inner.lock() {
            g.enabled = enabled;
            if !enabled {
                g.saw_deviation = false;
            }
        }
        if !enabled {
            self.debounce_gen.fetch_add(1, Ordering::AcqRel);
            if let Ok(mut l) = self.listener.lock() {
                if let Some(prev) = l.take() {
                    prev.stop();
                }
            }
            return;
        }

        // Seed expected resolution from active zone profile or current primary screen
        let data = storage.load_user_data();
        let mut seeded = false;
        if let Some(ap) = &data.active_zone_profile {
            if let (Some(w), Some(h)) = (ap.screen_width, ap.screen_height) {
                self.set_expected_resolution(w as i32, h as i32);
                seeded = true;
            }
        }
        if !seeded {
            if let Ok(snap) = desktop_icons.read_state() {
                if snap.screen_width > 0 && snap.screen_height > 0 {
                    self.set_expected_resolution(snap.screen_width, snap.screen_height);
                }
            }
        }

        if let Ok(mut slot) = self.listener.lock() {
            if slot.is_some() {
                return;
            }
            let inner_ref = Arc::clone(&self.inner);
            let gen_ref = Arc::clone(&self.debounce_gen);
            let storage_ref = Arc::clone(&storage);
            let icons_ref = Arc::clone(&desktop_icons);

            *slot = DisplayChangeListener::start(move |w, h| {
                handle_display_change(w, h, &inner_ref, &gen_ref, &storage_ref, &icons_ref);
            });
        }
    }

    pub fn trigger_restore(
        &self,
        storage: &StorageManager,
        desktop_icons: &DesktopIconService,
    ) -> usize {
        run_restore_now(&self.inner, storage, desktop_icons)
    }

    pub fn stop(&self) {
        self.debounce_gen.fetch_add(1, Ordering::AcqRel);
        if let Ok(mut l) = self.listener.lock() {
            if let Some(prev) = l.take() {
                prev.stop();
            }
        }
    }
}

impl Drop for AntiScrambleService {
    fn drop(&mut self) {
        self.stop();
    }
}

fn handle_display_change(
    width: i32,
    height: i32,
    inner: &Arc<Mutex<GuardInner>>,
    debounce_gen: &Arc<AtomicU64>,
    storage: &Arc<StorageManager>,
    desktop_icons: &Arc<DesktopIconService>,
) {
    if width <= 0 || height <= 0 {
        return;
    }
    let should_schedule = {
        let Ok(mut g) = inner.lock() else { return };
        if !g.enabled {
            return;
        }
        let Some(locked) = g.locked_resolution else {
            g.locked_resolution = Some(DisplayResolution { width, height });
            return;
        };
        if locked.width != width || locked.height != height {
            g.saw_deviation = true;
            debounce_gen.fetch_add(1, Ordering::AcqRel);
            return;
        }
        if g.saw_deviation {
            g.saw_deviation = false;
            true
        } else {
            false
        }
    };

    if should_schedule {
        let my_gen = debounce_gen.fetch_add(1, Ordering::AcqRel) + 1;
        let gen_clone = Arc::clone(debounce_gen);
        let inner_clone = Arc::clone(inner);
        let storage_clone = Arc::clone(storage);
        let icons_clone = Arc::clone(desktop_icons);

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(1500));
            if gen_clone.load(Ordering::Acquire) != my_gen {
                return;
            }
            let _ = run_restore_now(&inner_clone, &storage_clone, &icons_clone);
        });
    }
}

fn run_restore_now(
    inner: &Arc<Mutex<GuardInner>>,
    storage: &StorageManager,
    desktop_icons: &DesktopIconService,
) -> usize {
    {
        let Ok(mut g) = inner.lock() else { return 0 };
        if g.restoring {
            return 0;
        }
        g.restoring = true;
    }

    let restored = reapply_active_zone_or_snapshot(storage, desktop_icons);

    let callback_payload = {
        let Ok(mut g) = inner.lock() else {
            return restored;
        };
        g.restoring = false;
        if restored > 0 {
            let ts = now_iso();
            g.last_restored_at = Some(ts.clone());
            g.restore_count += 1;
            g.on_restored.clone().map(|cb| {
                (
                    cb,
                    AntiScrambleRestoredPayload {
                        restored_icons: restored,
                        timestamp: ts,
                    },
                )
            })
        } else {
            None
        }
    };

    if let Some((cb, payload)) = callback_payload {
        cb(payload);
    }
    restored
}

pub fn reapply_active_zone_or_snapshot(
    storage: &StorageManager,
    desktop_icons: &DesktopIconService,
) -> usize {
    let data = storage.load_user_data();
    if let Some(ap) = &data.active_zone_profile {
        if !ap.zones.is_empty() {
            if let Ok(snap) = desktop_icons.read_state() {
                let icons: Vec<LiveDesktopIcon> = snap
                    .icons
                    .iter()
                    .map(|ic| {
                        let p = Path::new(&ic.parsing_path);
                        let is_sys = ic.parsing_path.starts_with("::");
                        let is_dir = !is_sys && p.is_dir();
                        let ext = p
                            .extension()
                            .and_then(|e| e.to_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        let is_shortcut = !is_dir && matches!(ext.as_str(), "lnk" | "url" | "appref-ms");
                        let sem = classify_desktop_icon(
                            &ic.name,
                            &ic.parsing_path,
                            is_dir,
                            None,
                            Some(&data.category_overrides),
                        );
                        LiveDesktopIcon {
                            index: ic.index,
                            name: ic.name.clone(),
                            parsing_path: ic.parsing_path.clone(),
                            x: ic.x,
                            y: ic.y,
                            is_system_icon: is_sys,
                            is_directory: is_dir,
                            is_shortcut,
                            semantic_group: sem,
                        }
                    })
                    .collect();

                let plan = compute_zone_layout_plan(
                    WorkAreaRect {
                        x: snap.work_x,
                        y: snap.work_y,
                        width: snap.work_width,
                        height: snap.work_height,
                    },
                    snap.dpi,
                    IconSpacing {
                        x: snap.spacing_x,
                        y: snap.spacing_y,
                    },
                    &icons,
                    &ap.zones,
                    &ap.manual_overrides,
                );
                let targets: Vec<PositionIconTarget> = plan
                    .placements
                    .into_iter()
                    .map(|p| PositionIconTarget {
                        parsing_path: p.parsing_path,
                        name: p.name,
                        x: p.x,
                        y: p.y,
                    })
                    .collect();
                return desktop_icons
                    .position_icons(targets, true, false, 0)
                    .map(|r| r.positioned)
                    .unwrap_or(0);
            }
        }
    }

    let latest = data
        .zone_snapshots
        .iter()
        .find(|s| !s.restored)
        .or_else(|| data.zone_snapshots.first());
    if let Some(snap) = latest {
        if !snap.icons.is_empty() {
            let targets: Vec<PositionIconTarget> = snap
                .icons
                .iter()
                .map(|ic| PositionIconTarget {
                    parsing_path: ic.parsing_path.clone(),
                    name: ic.name.clone(),
                    x: ic.x,
                    y: ic.y,
                })
                .collect();
            return desktop_icons
                .position_icons(targets, true, false, 0)
                .map(|r| r.positioned)
                .unwrap_or(0);
        }
    }

    0
}
