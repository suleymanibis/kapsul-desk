use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use chrono::Utc;
use kapsul_core::{
    AutoWatchEvent, AutoWatchStatus, DesktopGroupManager, IconSpacing, LiveDesktopIcon,
    PositionIconTarget, StorageManager, WorkAreaRect, ZonePatternId, classify_desktop_icon,
    default_zones_for_pattern, find_free_slot_in_zone, is_ignored_desktop_entry_name,
    is_widget_group, now_iso, pick_desktop_group_for_item, pick_zone_for_icon,
};
use kapsul_win32::desktop_icons::DesktopIconService;
use kapsul_win32::paths::get_known_windows_paths;
use kapsul_win32::shell_links::{read_url_shortcut_target, resolve_shortcut_targets_batch};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};

type EventCallback = Arc<dyn Fn(AutoWatchEvent) + Send + Sync>;
type GroupsChangedCallback = Arc<dyn Fn() + Send + Sync>;

struct WatcherShared {
    running: AtomicBool,
    suspend_count: AtomicUsize,
    delay_ms: AtomicU32,
    known_paths: Mutex<HashSet<String>>,
    pending: Mutex<HashMap<String, (PathBuf, Instant)>>,
    pending_cv: Condvar,
    desktop_dir: Mutex<String>,
    on_event: Mutex<Option<EventCallback>>,
    on_groups_changed: Mutex<Option<GroupsChangedCallback>>,
}

pub struct DesktopAutoWatcher {
    shared: Arc<WatcherShared>,
    stop_flag: Arc<AtomicBool>,
    watchers: Mutex<Vec<RecommendedWatcher>>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Default for DesktopAutoWatcher {
    fn default() -> Self {
        Self::new()
    }
}

pub struct DesktopWatchSuspendGuard<'a>(&'a DesktopAutoWatcher);

impl Drop for DesktopWatchSuspendGuard<'_> {
    fn drop(&mut self) {
        self.0.resume();
    }
}

impl DesktopAutoWatcher {
    pub fn suspend_guard(&self) -> DesktopWatchSuspendGuard<'_> {
        self.suspend();
        DesktopWatchSuspendGuard(self)
    }
}

impl DesktopAutoWatcher {
    pub fn new() -> Self {
        let user_desktop = get_known_windows_paths().desktop;
        Self {
            shared: Arc::new(WatcherShared {
                running: AtomicBool::new(false),
                suspend_count: AtomicUsize::new(0),
                delay_ms: AtomicU32::new(2000),
                known_paths: Mutex::new(HashSet::new()),
                pending: Mutex::new(HashMap::new()),
                pending_cv: Condvar::new(),
                desktop_dir: Mutex::new(user_desktop),
                on_event: Mutex::new(None),
                on_groups_changed: Mutex::new(None),
            }),
            stop_flag: Arc::new(AtomicBool::new(false)),
            watchers: Mutex::new(Vec::new()),
            worker: Mutex::new(None),
        }
    }

    pub fn set_delay_ms(&self, ms: u32) {
        self.shared.delay_ms.store(ms.clamp(800, 8000), Ordering::Release);
    }

    pub fn set_callbacks(&self, on_event: EventCallback, on_groups_changed: GroupsChangedCallback) {
        if let Ok(mut cb) = self.shared.on_event.lock() {
            *cb = Some(on_event);
        }
        if let Ok(mut cb) = self.shared.on_groups_changed.lock() {
            *cb = Some(on_groups_changed);
        }
    }

    pub fn suspend(&self) {
        self.shared.suspend_count.fetch_add(1, Ordering::AcqRel);
        if let Ok(mut p) = self.shared.pending.lock() {
            p.clear();
        }
    }

    pub fn resume(&self) {
        let mut prev = self.shared.suspend_count.load(Ordering::Acquire);
        loop {
            if prev == 0 {
                return;
            }
            match self.shared.suspend_count.compare_exchange_weak(
                prev,
                prev - 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => break,
                Err(actual) => prev = actual,
            }
        }
        if prev > 1 {
            return;
        }
        if let Ok(mut p) = self.shared.pending.lock() {
            p.clear();
        }
        if !self.shared.running.load(Ordering::Acquire) {
            return;
        }
        resnapshot_known_paths(&self.shared);
    }

    pub fn mark_known_path(&self, full_path: &str) {
        if full_path.is_empty() {
            return;
        }
        let key = normalize_key(Path::new(full_path));
        if let Ok(mut known) = self.shared.known_paths.lock() {
            known.insert(key.clone());
        }
        if let Ok(mut pending) = self.shared.pending.lock() {
            pending.remove(&key);
        }
    }

    pub fn get_status(&self, storage: &StorageManager) -> AutoWatchStatus {
        let data = storage.load_user_data();
        let has_groups_mode = data.settings.desktop_groups_enabled
            && data
                .desktop_groups
                .iter()
                .any(|g| !g.password_protected.unwrap_or(false) && !is_widget_group(g));
        let watched_dir = self
            .shared
            .desktop_dir
            .lock()
            .map(|d| d.clone())
            .unwrap_or_default();
        AutoWatchStatus {
            running: self.shared.running.load(Ordering::Acquire),
            has_active_profile: data.active_zone_profile.is_some() || has_groups_mode,
            watched_dir,
            recent_events: data.auto_watch_events,
        }
    }

    pub fn start(
        &self,
        storage: Arc<StorageManager>,
        groups_mgr: Arc<DesktopGroupManager>,
        desktop_icons: Arc<DesktopIconService>,
    ) {
        if self.shared.running.load(Ordering::Acquire) {
            return;
        }
        let dirs = watched_desktop_dirs();
        if dirs.is_empty() {
            return;
        }
        if let Ok(mut dd) = self.shared.desktop_dir.lock() {
            *dd = dirs[0].to_string_lossy().into_owned();
        }
        resnapshot_known_paths(&self.shared);

        let mut active_watchers = Vec::new();
        for dir in &dirs {
            let shared_cb = Arc::clone(&self.shared);
            let watched_dir = dir.clone();
            let watcher_res = notify::recommended_watcher(move |res: notify::Result<Event>| {
                let Ok(ev) = res else { return };
                if shared_cb.suspend_count.load(Ordering::Acquire) > 0 {
                    return;
                }
                for path in ev.paths {
                    if path.parent() != Some(watched_dir.as_path()) {
                        continue;
                    }
                    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                        continue;
                    };
                    if is_ignored_desktop_entry_name(name) {
                        continue;
                    }
                    let key = normalize_key(&path);
                    let is_known = shared_cb
                        .known_paths
                        .lock()
                        .map(|k| k.contains(&key))
                        .unwrap_or(false);
                    if is_known {
                        if !path.exists() {
                            if let Ok(mut k) = shared_cb.known_paths.lock() {
                                k.remove(&key);
                            }
                        }
                        continue;
                    }
                    if path.exists() {
                        if let Ok(mut p) = shared_cb.pending.lock() {
                            p.entry(key).or_insert((path, Instant::now()));
                            shared_cb.pending_cv.notify_one();
                        }
                    }
                }
            });

            if let Ok(mut w) = watcher_res {
                if w.watch(dir, RecursiveMode::NonRecursive).is_ok() {
                    active_watchers.push(w);
                }
            }
        }

        if active_watchers.is_empty() {
            return;
        }

        if let Ok(mut ws) = self.watchers.lock() {
            *ws = active_watchers;
        }
        self.stop_flag.store(false, Ordering::Release);
        self.shared.running.store(true, Ordering::Release);

        let shared_loop = Arc::clone(&self.shared);
        let stop_loop = Arc::clone(&self.stop_flag);
        let handle = thread::Builder::new()
            .name("kapsul-desktop-watcher".into())
            .spawn(move || {
                while !stop_loop.load(Ordering::Acquire) {
                    let delay = Duration::from_millis(u64::from(
                        shared_loop.delay_ms.load(Ordering::Acquire),
                    ));
                    let ready: Vec<(String, PathBuf)> = {
                        let Ok(mut pending) = shared_loop.pending.lock() else {
                            break;
                        };
                        while pending.is_empty() && !stop_loop.load(Ordering::Acquire) {
                            pending = match shared_loop.pending_cv.wait(pending) {
                                Ok(g) => g,
                                Err(e) => e.into_inner(),
                            };
                        }
                        if stop_loop.load(Ordering::Acquire) {
                            break;
                        }
                        let now = Instant::now();
                        let earliest_wait = pending
                            .values()
                            .map(|(_, seen)| delay.saturating_sub(now.duration_since(*seen)))
                            .min()
                            .unwrap_or(Duration::ZERO);
                        if !earliest_wait.is_zero() {
                            let (g, _) = match shared_loop
                                .pending_cv
                                .wait_timeout(pending, earliest_wait.min(Duration::from_millis(500)))
                            {
                                Ok(res) => res,
                                Err(e) => e.into_inner(),
                            };
                            pending = g;
                        }
                        if stop_loop.load(Ordering::Acquire)
                            || shared_loop.suspend_count.load(Ordering::Acquire) > 0
                        {
                            continue;
                        }
                        let now2 = Instant::now();
                        let keys: Vec<String> = pending
                            .iter()
                            .filter(|(_, (_, seen))| now2.duration_since(*seen) >= delay)
                            .map(|(k, _)| k.clone())
                            .collect();
                        keys.into_iter()
                            .filter_map(|k| pending.remove(&k).map(|(p, _)| (k, p)))
                            .collect()
                    };
                    if ready.is_empty() {
                        continue;
                    }
                    process_ready_items(
                        &ready,
                        &shared_loop,
                        &storage,
                        &groups_mgr,
                        &desktop_icons,
                    );
                }
            })
            .ok();

        if let Ok(mut wh) = self.worker.lock() {
            *wh = handle;
        }
    }

    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::Release);
        self.shared.running.store(false, Ordering::Release);
        if let Ok(mut ws) = self.watchers.lock() {
            ws.clear();
        }
        if let Ok(mut p) = self.shared.pending.lock() {
            p.clear();
            self.shared.pending_cv.notify_all();
        }
        if let Ok(mut wh) = self.worker.lock() {
            if let Some(h) = wh.take() {
                let _ = h.join();
            }
        }
    }
}

impl Drop for DesktopAutoWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

fn watched_desktop_dirs() -> Vec<PathBuf> {
    let user_desktop = PathBuf::from(get_known_windows_paths().desktop);
    let pub_root = std::env::var("PUBLIC").unwrap_or_else(|_| r"C:\Users\Public".into());
    let pub_desktop = PathBuf::from(pub_root).join("Desktop");
    let mut dirs = Vec::new();
    if user_desktop.exists() {
        dirs.push(user_desktop.clone());
    }
    if pub_desktop.exists() && normalize_key(&pub_desktop) != normalize_key(&user_desktop) {
        dirs.push(pub_desktop);
    }
    dirs
}

fn normalize_key(p: &Path) -> String {
    p.to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase()
}

fn resnapshot_known_paths(shared: &WatcherShared) {
    let mut next = HashSet::new();
    for dir in watched_desktop_dirs() {
        if let Ok(entries) = fs::read_dir(&dir) {
            for ent in entries.flatten() {
                next.insert(normalize_key(&ent.path()));
            }
        }
    }
    if let Ok(mut k) = shared.known_paths.lock() {
        *k = next;
    }
}

fn process_ready_items(
    ready: &[(String, PathBuf)],
    shared: &WatcherShared,
    storage: &StorageManager,
    groups_mgr: &DesktopGroupManager,
    desktop_icons: &DesktopIconService,
) {
    let existing: Vec<(String, PathBuf)> = ready
        .iter()
        .filter(|(_, p)| p.exists())
        .cloned()
        .collect();
    if existing.is_empty() {
        return;
    }

    let data = storage.load_user_data();
    if !data.settings.auto_watch_desktop {
        return;
    }

    let use_groups = data.settings.desktop_groups_enabled
        && data
            .desktop_groups
            .iter()
            .any(|g| !g.password_protected.unwrap_or(false) && !is_widget_group(g));

    if use_groups {
        let lnk_paths: Vec<String> = existing
            .iter()
            .filter(|(_, p)| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
            })
            .map(|(_, p)| p.to_string_lossy().into_owned())
            .collect();
        let lnk_targets = resolve_shortcut_targets_batch(&lnk_paths);

        let user_desktop = PathBuf::from(get_known_windows_paths().desktop);
        let pub_root = std::env::var("PUBLIC").unwrap_or_else(|_| r"C:\Users\Public".into());
        let pub_desktop = PathBuf::from(pub_root).join("Desktop");

        let mut events = Vec::new();
        let mut mutated = false;

        for (key, path) in existing {
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let full_str = path.to_string_lossy().into_owned();
            let name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            let target = lnk_targets.get(&full_str).cloned().or_else(|| {
                path.extension()
                    .and_then(|e| e.to_str())
                    .filter(|e| e.eq_ignore_ascii_case("url"))
                    .map(|_| read_url_shortcut_target(&path))
                    .filter(|s| !s.is_empty())
            });

            let Some(target_group) = pick_desktop_group_for_item(
                &name,
                &full_str,
                meta.is_dir(),
                target.as_deref(),
                &data.desktop_groups,
                Some(&data.category_overrides),
            ) else {
                continue;
            };

            if let Ok(mut known) = shared.known_paths.lock() {
                known.insert(key);
            }
            if let Ok(res) = groups_mgr.add_items(
                &target_group.id,
                std::slice::from_ref(&full_str),
                &user_desktop,
                Some(&pub_desktop),
                true,
                true,
            ) {
                if res.added_count > 0 {
                    mutated = true;
                    events.push(AutoWatchEvent {
                        id: format!(
                            "aw-{}-{}",
                            Utc::now().timestamp_millis(),
                            events.len()
                        ),
                        timestamp: now_iso(),
                        icon_name: name,
                        zone_title: target_group.title.clone(),
                        x: target_group.x.round() as i32,
                        y: target_group.y.round() as i32,
                    });
                }
            }
        }

        if mutated {
            if let Ok(cb) = shared.on_groups_changed.lock() {
                if let Some(f) = cb.as_ref() {
                    f();
                }
            }
        }
        if !events.is_empty() {
            let _ = storage.append_auto_watch_events_batch(events.clone());
            if let Ok(cb) = shared.on_event.lock() {
                if let Some(f) = cb.as_ref() {
                    for ev in events {
                        f(ev);
                    }
                }
            }
        }
        return;
    }

    // Mode 2: Classic Zones icon positioning
    let zones = data
        .active_zone_profile
        .as_ref()
        .map(|p| p.zones.clone())
        .filter(|z| !z.is_empty())
        .unwrap_or_else(|| default_zones_for_pattern(ZonePatternId::CommandQuad));
    let overrides = data
        .active_zone_profile
        .as_ref()
        .map(|p| p.manual_overrides.clone())
        .unwrap_or_default();

    let Ok(snap) = desktop_icons.read_state() else {
        return;
    };
    let work_area = WorkAreaRect {
        x: snap.work_x,
        y: snap.work_y,
        width: snap.work_width,
        height: snap.work_height,
    };
    let spacing = IconSpacing {
        x: snap.spacing_x,
        y: snap.spacing_y,
    };

    let mut occupied: Vec<(i32, i32, String)> = snap
        .icons
        .iter()
        .map(|ic| (ic.x, ic.y, ic.parsing_path.clone()))
        .collect();

    let mut targets = Vec::new();
    let mut events = Vec::new();

    for (key, path) in existing {
        let Some(live_coord) = snap
            .icons
            .iter()
            .find(|ic| normalize_key(Path::new(&ic.parsing_path)) == key)
        else {
            continue;
        };
        if let Ok(mut known) = shared.known_paths.lock() {
            known.insert(key);
        }
        let is_dir = path.is_dir();
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_shortcut = matches!(ext.as_str(), "lnk" | "url" | "appref-ms");
        let sem = classify_desktop_icon(
            &live_coord.name,
            &live_coord.parsing_path,
            is_dir,
            None,
            Some(&data.category_overrides),
        );
        let live_icon = LiveDesktopIcon {
            index: live_coord.index,
            name: live_coord.name.clone(),
            parsing_path: live_coord.parsing_path.clone(),
            x: live_coord.x,
            y: live_coord.y,
            is_system_icon: live_coord.parsing_path.starts_with("::"),
            is_directory: is_dir,
            is_shortcut,
            semantic_group: sem,
        };
        let Some(target_zone) = pick_zone_for_icon(&live_icon, &zones, &overrides) else {
            continue;
        };
        let (sx, sy) = find_free_slot_in_zone(
            work_area,
            snap.dpi,
            spacing,
            target_zone,
            &occupied,
            Some(&live_coord.parsing_path),
        );
        if let Some(entry) = occupied
            .iter_mut()
            .find(|(_, _, p)| p.eq_ignore_ascii_case(&live_coord.parsing_path))
        {
            entry.0 = sx;
            entry.1 = sy;
        } else {
            occupied.push((sx, sy, live_coord.parsing_path.clone()));
        }
        targets.push(PositionIconTarget {
            parsing_path: live_coord.parsing_path.clone(),
            name: live_coord.name.clone(),
            x: sx,
            y: sy,
        });
        events.push(AutoWatchEvent {
            id: format!(
                "aw-{}-{}",
                Utc::now().timestamp_millis(),
                events.len()
            ),
            timestamp: now_iso(),
            icon_name: live_coord.name.clone(),
            zone_title: target_zone.title.clone(),
            x: sx,
            y: sy,
        });
    }

    if !targets.is_empty()
        && desktop_icons
            .position_icons(targets, true, false, 0)
            .is_ok_and(|r| r.positioned > 0)
    {
        let _ = storage.append_auto_watch_events_batch(events.clone());
        if let Ok(cb) = shared.on_event.lock() {
            if let Some(f) = cb.as_ref() {
                for ev in events {
                    f(ev);
                }
            }
        }
    }
}
