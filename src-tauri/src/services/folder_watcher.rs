use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use kapsul_core::{
    ApplyMovesParams, FolderAnalyzeOptions, FolderAutoWatchEvent, FolderAutoWatchMode,
    FolderAutoWatchStatus, FolderMode, HistoryTransactionKind, MAX_WATCHED_FOLDERS, StorageManager,
    apply_planned_moves, build_folder_plan, is_incomplete_download_file,
    normalize_watched_folder_paths, now_iso,
};
use kapsul_win32::paths::get_known_windows_paths;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::sync::Notify;

const MAX_STABILITY_RETRIES: u32 = 8;

pub type FolderEventsCallback = Arc<dyn Fn(Vec<FolderAutoWatchEvent>) + Send + Sync + 'static>;

#[derive(Debug, Clone)]
pub struct FolderWatcherConfig {
    pub enabled: bool,
    pub target_path: Option<String>,
    pub target_paths: Option<Vec<String>>,
    pub mode: FolderAutoWatchMode,
    pub prefix_numbers: bool,
    pub delay_ms: Option<u32>,
    pub stability_check_ms: Option<u32>,
}

#[derive(Clone)]
struct PendingFile {
    full_path: PathBuf,
    root_dir: PathBuf,
    retries: u32,
}

struct WatcherInner {
    watchers: HashMap<String, RecommendedWatcher>,
    watched_dirs: Vec<PathBuf>,
    mode: FolderAutoWatchMode,
    prefix_numbers: bool,
    delay_ms: u64,
    stability_check_ms: u64,
    known_paths: HashSet<String>,
    pending_files: HashMap<String, PendingFile>,
    processing: bool,
    generation: u64,
    on_events: Option<FolderEventsCallback>,
}

enum StabilityStatus {
    Ready,
    Busy,
    Gone,
}

/// Native `notify` folder auto-watcher mirroring `electron/services/folderWatcher.ts`:
/// - Enforces strict `MAX_WATCHED_FOLDERS` (2) cap
/// - Skips incomplete browser downloads (`.crdownload`, `.part`, `.tmp`, etc.)
/// - Waits for size+mtime stability across `stability_check_ms` before auto-sorting
/// - Persists `FolderAutoWatchEvent` batches and emits live events
pub struct FolderAutoWatcher {
    inner: Arc<Mutex<WatcherInner>>,
    debounce_notify: Arc<Notify>,
    worker_started: Mutex<bool>,
}

impl Default for FolderAutoWatcher {
    fn default() -> Self {
        Self::new()
    }
}

impl FolderAutoWatcher {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(WatcherInner {
                watchers: HashMap::new(),
                watched_dirs: Vec::new(),
                mode: FolderAutoWatchMode::SmartCategory,
                prefix_numbers: false,
                delay_ms: 2000,
                stability_check_ms: 1200,
                known_paths: HashSet::new(),
                pending_files: HashMap::new(),
                processing: false,
                generation: 0,
                on_events: None,
            })),
            debounce_notify: Arc::new(Notify::new()),
            worker_started: Mutex::new(false),
        }
    }

    pub fn set_on_events(&self, cb: FolderEventsCallback) {
        if let Ok(mut g) = self.inner.lock() {
            g.on_events = Some(cb);
        }
    }

    pub fn get_status(&self, storage: &StorageManager) -> FolderAutoWatchStatus {
        let data = storage.load_user_data();
        let default_dl = get_known_windows_paths().downloads;
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());

        let resolved_dirs: Vec<String> = if !g.watched_dirs.is_empty() {
            g.watched_dirs
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect()
        } else {
            normalize_watched_folder_paths(
                data.settings.auto_watch_folder_paths.as_deref(),
                Some(data.settings.auto_watch_folder_path.as_str()),
                &default_dl,
            )
        };

        let watched_dir = resolved_dirs.first().cloned().unwrap_or(default_dl);
        FolderAutoWatchStatus {
            running: !g.watchers.is_empty(),
            watched_dir,
            watched_dirs: resolved_dirs,
            max_folders: MAX_WATCHED_FOLDERS,
            mode: g.mode,
            prefix_numbers: g.prefix_numbers,
            recent_events: data.folder_watch_events,
        }
    }

    fn ensure_worker_started(&self, storage: Arc<StorageManager>) {
        let mut started = self.worker_started.lock().unwrap_or_else(|e| e.into_inner());
        if *started {
            return;
        }
        *started = true;
        drop(started);

        let inner = Arc::clone(&self.inner);
        let notify = Arc::clone(&self.debounce_notify);
        tauri::async_runtime::spawn(async move {
            loop {
                notify.notified().await;
                loop {
                    let delay = {
                        let g = inner.lock().unwrap_or_else(|e| e.into_inner());
                        if g.watchers.is_empty() || g.pending_files.is_empty() {
                            break;
                        }
                        Duration::from_millis(g.delay_ms)
                    };

                    tokio::select! {
                        _ = tokio::time::sleep(delay) => {
                            let needs_retry = flush_pending_once(&inner, &storage).await;
                            if !needs_retry {
                                break;
                            }
                            let retry_delay = inner
                                .lock()
                                .map(|g| g.delay_ms.max(1500))
                                .unwrap_or(1500);
                            tokio::time::sleep(Duration::from_millis(retry_delay)).await;
                        }
                        _ = notify.notified() => {
                            // Debounce reset: wait again after newest event burst.
                            continue;
                        }
                    }
                }
            }
        });
    }

    pub fn configure(&self, storage: Arc<StorageManager>, config: FolderWatcherConfig) {
        let default_dl = get_known_windows_paths().downloads;
        let next_dirs = normalize_watched_folder_paths(
            config.target_paths.as_deref(),
            config.target_path.as_deref(),
            &default_dl,
        );

        let should_restart = {
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.mode = config.mode;
            g.prefix_numbers = config.prefix_numbers;
            if let Some(d) = config.delay_ms {
                g.delay_ms = d.clamp(100, 10_000) as u64;
            }
            if let Some(sc) = config.stability_check_ms {
                g.stability_check_ms = sc.clamp(50, 5_000) as u64;
            }

            if !config.enabled {
                g.generation = g.generation.wrapping_add(1);
                g.watchers.clear();
                g.pending_files.clear();
                g.watched_dirs = next_dirs.iter().map(PathBuf::from).collect();
                false
            } else {
                let current_sig = g
                    .watched_dirs
                    .iter()
                    .map(|p| dir_key(p))
                    .collect::<Vec<_>>()
                    .join("|");
                let next_sig = next_dirs
                    .iter()
                    .map(|d| dir_key(Path::new(d)))
                    .collect::<Vec<_>>()
                    .join("|");
                !( !g.watchers.is_empty() && current_sig == next_sig )
            }
        };

        if !config.enabled || !should_restart {
            return;
        }

        self.ensure_worker_started(storage);
        self.start_many(&next_dirs);
    }

    fn start_many(&self, target_dirs: &[String]) {
        self.stop();

        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let generation = g.generation;
        g.watched_dirs.clear();
        g.known_paths.clear();

        for raw_dir in target_dirs.iter().take(MAX_WATCHED_FOLDERS) {
            let dir = PathBuf::from(raw_dir);
            if !dir.is_dir() {
                continue;
            }

            if let Ok(entries) = fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    g.known_paths.insert(path_key(&entry.path()));
                }
            }

            let inner_cb = Arc::clone(&self.inner);
            let notify_cb = Arc::clone(&self.debounce_notify);
            let root_for_cb = dir.clone();

            let watcher_res = notify::recommended_watcher(move |res: notify::Result<Event>| {
                let Ok(event) = res else {
                    return;
                };
                if event.paths.is_empty() {
                    return;
                }
                let mut should_notify = false;
                if let Ok(mut st) = inner_cb.lock() {
                    if st.generation != generation || st.watchers.is_empty() {
                        return;
                    }
                    for path in event.paths {
                        // Only watch direct children inside the configured folder.
                        if path.parent() != Some(root_for_cb.as_path()) {
                            continue;
                        }
                        let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned())
                        else {
                            continue;
                        };
                        if is_incomplete_download_file(&name) {
                            continue;
                        }
                        let key = path_key(&path);
                        if st.known_paths.contains(&key) {
                            if !path.exists() {
                                st.known_paths.remove(&key);
                            }
                            continue;
                        }
                        if let std::collections::hash_map::Entry::Vacant(e) =
                            st.pending_files.entry(key)
                        {
                            e.insert(PendingFile {
                                full_path: path,
                                root_dir: root_for_cb.clone(),
                                retries: 0,
                            });
                            should_notify = true;
                        }
                    }
                }
                if should_notify {
                    notify_cb.notify_one();
                }
            });

            if let Ok(mut watcher) = watcher_res {
                if watcher.watch(&dir, RecursiveMode::NonRecursive).is_ok() {
                    let key = dir_key(&dir);
                    g.watchers.insert(key, watcher);
                    g.watched_dirs.push(dir);
                }
            }
        }
    }

    pub fn stop(&self) {
        if let Ok(mut g) = self.inner.lock() {
            g.generation = g.generation.wrapping_add(1);
            g.pending_files.clear();
            g.watchers.clear();
        }
    }
}

fn dir_key(dir: &Path) -> String {
    dir.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy().replace('/', "\\").to_lowercase()
}

fn file_signature(path: &Path) -> Option<(u64, Option<SystemTime>)> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some((meta.len(), meta.modified().ok()))
}

async fn check_file_stable_and_ready(path: &Path, stability_check_ms: u64) -> StabilityStatus {
    let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else {
        return StabilityStatus::Gone;
    };
    if is_incomplete_download_file(&name) {
        return StabilityStatus::Gone;
    }

    let Some(sig1) = file_signature(path) else {
        return StabilityStatus::Gone;
    };
    tokio::time::sleep(Duration::from_millis(stability_check_ms)).await;
    let Some(sig2) = file_signature(path) else {
        return StabilityStatus::Gone;
    };

    if sig1 == sig2 {
        StabilityStatus::Ready
    } else {
        StabilityStatus::Busy
    }
}

fn folder_mode_from_watch_mode(mode: FolderAutoWatchMode) -> FolderMode {
    match mode {
        FolderAutoWatchMode::SmartCategory => FolderMode::SmartCategory,
        FolderAutoWatchMode::CustomRules => FolderMode::CustomRules,
        FolderAutoWatchMode::ByExtension => FolderMode::ByExtension,
    }
}

async fn flush_pending_once(inner: &Arc<Mutex<WatcherInner>>, storage: &Arc<StorageManager>) -> bool {
    let (batch, mode, prefix_numbers, stability_ms, generation) = {
        let mut g = inner.lock().unwrap_or_else(|e| e.into_inner());
        if g.processing || g.pending_files.is_empty() || g.watchers.is_empty() {
            return false;
        }
        g.processing = true;
        let drained: Vec<(String, PendingFile)> = g.pending_files.drain().collect();
        (
            drained,
            g.mode,
            g.prefix_numbers,
            g.stability_check_ms,
            g.generation,
        )
    };

    let mut ready_by_root: HashMap<PathBuf, HashSet<String>> = HashMap::new();
    let mut retries_to_requeue: Vec<(String, PendingFile)> = Vec::new();
    let mut retry_lookup: HashMap<String, u32> = HashMap::new();

    for (key, item) in &batch {
        retry_lookup.insert(key.clone(), item.retries);
        match check_file_stable_and_ready(&item.full_path, stability_ms).await {
            StabilityStatus::Ready => {
                ready_by_root
                    .entry(item.root_dir.clone())
                    .or_default()
                    .insert(key.clone());
            }
            StabilityStatus::Busy if item.retries < MAX_STABILITY_RETRIES => {
                let mut next = item.clone();
                next.retries += 1;
                retries_to_requeue.push((key.clone(), next));
            }
            StabilityStatus::Busy | StabilityStatus::Gone => {}
        }
    }

    let aborted = inner
        .lock()
        .map(|g| g.generation != generation || g.watchers.is_empty())
        .unwrap_or(true);
    if aborted {
        if let Ok(mut g) = inner.lock() {
            g.processing = false;
        }
        return false;
    }

    let mut emitted: Vec<FolderAutoWatchEvent> = Vec::new();
    let mut new_known_keys: Vec<String> = Vec::new();

    if !ready_by_root.is_empty() {
        let storage_clone = Arc::clone(storage);
        let worker_out = tokio::task::spawn_blocking(move || {
            let data = storage_clone.load_user_data();
            let mut events = Vec::new();
            let mut known = Vec::new();
            let mut failed_requeue = Vec::new();

            for (root_dir, ready_keys) in ready_by_root {
                let plan = build_folder_plan(
                    &root_dir,
                    &FolderAnalyzeOptions {
                        mode: folder_mode_from_watch_mode(mode),
                        include_subfolders: false,
                        group_rare_extensions: true,
                        prefix_numbers,
                        custom_rules: Some(data.custom_folder_rules.clone()),
                    },
                );

                let target_moves: Vec<_> = plan
                    .moves
                    .into_iter()
                    .filter(|m| m.enabled && ready_keys.contains(&path_key(Path::new(&m.source_path))))
                    .collect();

                if target_moves.is_empty() {
                    known.extend(ready_keys);
                    continue;
                }

                let folder_label = root_dir
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| root_dir.to_string_lossy().into_owned());
                let res = apply_planned_moves(
                    &storage_clone,
                    ApplyMovesParams {
                        kind: HistoryTransactionKind::Folder,
                        label: format!("Auto-Watch ({folder_label})"),
                        root_path: root_dir.clone(),
                        moves: target_moves.clone(),
                    },
                );

                let Ok(res) = res else {
                    continue;
                };

                let failed_sources: HashSet<String> = res
                    .errors
                    .iter()
                    .map(|e| path_key(Path::new(&e.path)))
                    .collect();
                let ts = now_iso();

                for (idx, mv) in target_moves.into_iter().enumerate() {
                    let key = path_key(Path::new(&mv.source_path));
                    if failed_sources.contains(&key) {
                        let prev = retry_lookup.get(&key).copied().unwrap_or(0);
                        if prev + 1 < MAX_STABILITY_RETRIES {
                            failed_requeue.push((
                                key,
                                PendingFile {
                                    full_path: PathBuf::from(mv.source_path),
                                    root_dir: root_dir.clone(),
                                    retries: prev + 1,
                                },
                            ));
                        }
                        continue;
                    }
                    known.push(path_key(Path::new(&mv.target_dir)));
                    events.push(FolderAutoWatchEvent {
                        id: format!(
                            "faw-{}-{}",
                            SystemTime::now()
                                .duration_since(SystemTime::UNIX_EPOCH)
                                .map(|d| d.as_millis())
                                .unwrap_or(0),
                            idx
                        ),
                        timestamp: ts.clone(),
                        file_name: mv.file_name,
                        target_bucket: mv.bucket,
                        folder_path: root_dir.to_string_lossy().into_owned(),
                        transaction_id: res.transaction_id.clone(),
                    });
                }
            }

            if !events.is_empty() {
                let _ = storage_clone.append_folder_watch_events_batch(events.clone());
            }

            (events, known, failed_requeue)
        })
        .await;

        if let Ok((ev, known, failed_req)) = worker_out {
            emitted = ev;
            new_known_keys = known;
            retries_to_requeue.extend(failed_req);
        }
    }

    let (callback, has_more) = {
        let mut g = inner.lock().unwrap_or_else(|e| e.into_inner());
        g.processing = false;
        // Re-check generation after blocking work so a stop()/reconfigure() isn't polluted by stale retries
        if g.generation != generation || g.watchers.is_empty() {
            return false;
        }
        for k in new_known_keys {
            g.known_paths.insert(k);
        }
        for (k, v) in retries_to_requeue {
            g.pending_files.entry(k).or_insert(v);
        }
        (g.on_events.clone(), !g.pending_files.is_empty() && !g.watchers.is_empty())
    };

    if !emitted.is_empty() {
        if let Some(cb) = callback {
            cb(emitted);
        }
    }

    has_more
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use kapsul_core::undo_history_transaction;

    #[tokio::test]
    async fn notify_watcher_skips_partial_downloads_and_auto_sorts_finished_files() {
        let root = tempdir().unwrap();
        let watch_dir = root.path().join("Downloads");
        let watch_dir_2 = root.path().join("Extra");
        let watch_dir_3 = root.path().join("IgnoredThird");
        let state_dir = root.path().join("_state");
        fs::create_dir_all(&watch_dir).unwrap();
        fs::create_dir_all(&watch_dir_2).unwrap();
        fs::create_dir_all(&watch_dir_3).unwrap();

        let storage = Arc::new(StorageManager::new(state_dir));
        let watcher = FolderAutoWatcher::new();
        let captured = Arc::new(Mutex::new(Vec::<FolderAutoWatchEvent>::new()));
        let captured_cb = Arc::clone(&captured);
        watcher.set_on_events(Arc::new(move |events| {
            captured_cb.lock().unwrap().extend(events);
        }));

        // Passing 3 folders must enforce MAX_WATCHED_FOLDERS == 2.
        watcher.configure(
            Arc::clone(&storage),
            FolderWatcherConfig {
                enabled: true,
                target_path: None,
                target_paths: Some(vec![
                    watch_dir.to_string_lossy().into_owned(),
                    watch_dir_2.to_string_lossy().into_owned(),
                    watch_dir_3.to_string_lossy().into_owned(),
                ]),
                mode: FolderAutoWatchMode::SmartCategory,
                prefix_numbers: false,
                delay_ms: Some(120),
                stability_check_ms: Some(60),
            },
        );

        let status = watcher.get_status(&storage);
        assert!(status.running);
        assert_eq!(status.max_folders, MAX_WATCHED_FOLDERS);
        assert_eq!(status.watched_dirs.len(), MAX_WATCHED_FOLDERS);

        // Incomplete browser download must stay untouched.
        let partial = watch_dir.join("setup.exe.crdownload");
        fs::write(&partial, "PARTIAL").unwrap();

        // Finished PDF must be picked up by `notify`, sorted into `Belgeler`, and be undoable.
        let finished = watch_dir.join("invoice.pdf");
        fs::write(&finished, "PDFDATA").unwrap();

        let deadline = tokio::time::Instant::now() + Duration::from_secs(4);
        while tokio::time::Instant::now() < deadline {
            if !captured.lock().unwrap().is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(80)).await;
        }

        watcher.stop();

        let events = captured.lock().unwrap().clone();
        assert_eq!(events.len(), 1, "expected exactly 1 auto-sorted event");
        assert_eq!(events[0].file_name, "invoice.pdf");
        assert_eq!(events[0].target_bucket, "Belgeler");
        assert!(partial.exists(), "partial download must not be moved");
        assert!(watch_dir.join("Belgeler").join("invoice.pdf").exists());

        let undo = undo_history_transaction(&storage, &events[0].transaction_id).unwrap();
        assert_eq!(undo.failed_count, 0);
        assert!(finished.exists());
    }
}
