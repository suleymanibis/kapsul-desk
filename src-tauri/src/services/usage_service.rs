use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use kapsul_core::{InstalledApp, UsageRange, UsageSamplingMode, UsageSnapshot, UsageTrackerStore};
use kapsul_win32::power_events::{PowerEventListener, PowerSessionEvent};
use kapsul_win32::usage_monitor::sample_processes_win32;
use tokio::sync::Notify;

const ACTIVE_BOOST_DURATION: Duration = Duration::from_secs(25);
const INITIAL_START_DELAY: Duration = Duration::from_secs(6);

pub struct UsageService {
    store: Arc<Mutex<UsageTrackerStore>>,
    running: Arc<AtomicBool>,
    sampling: Arc<AtomicBool>,
    wakeup: Arc<Notify>,
    power_listener: Mutex<Option<PowerEventListener>>,
}

impl UsageService {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            store: Arc::new(Mutex::new(UsageTrackerStore::new(data_dir))),
            running: Arc::new(AtomicBool::new(false)),
            sampling: Arc::new(AtomicBool::new(false)),
            wakeup: Arc::new(Notify::new()),
            power_listener: Mutex::new(None),
        }
    }

    pub fn start(self: &Arc<Self>) {
        if self
            .running
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        if let Ok(mut st) = self.store.lock() {
            st.ensure_loaded();
            st.set_running(true);
        }

        // Start native Win32 WM_POWERBROADCAST + WTSRegisterSessionNotification listener
        let svc_for_power = Arc::clone(self);
        if let Some(listener) = PowerEventListener::start(move |evt| match evt {
            PowerSessionEvent::Suspend | PowerSessionEvent::SessionLock => {
                svc_for_power.pause();
            }
            PowerSessionEvent::Resume | PowerSessionEvent::SessionUnlock => {
                svc_for_power.resume();
            }
        }) {
            if let Ok(mut guard) = self.power_listener.lock() {
                *guard = Some(listener);
            }
        }

        let svc = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            tokio::select! {
                _ = tokio::time::sleep(INITIAL_START_DELAY) => {}
                _ = svc.wakeup.notified() => {}
            }

            while svc.running.load(Ordering::SeqCst) {
                let (paused, include_gpu, interval_ms) = {
                    let guard = svc.store.lock().ok();
                    match guard {
                        Some(st) => (
                            st.is_paused(),
                            st.effective_mode() == UsageSamplingMode::Active,
                            st.current_interval_ms(),
                        ),
                        None => (true, false, 45_000),
                    }
                };

                if !paused {
                    svc.sample_once(include_gpu).await;
                }

                let sleep_ms = if paused { 30_000 } else { interval_ms };
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_millis(sleep_ms)) => {}
                    _ = svc.wakeup.notified() => {}
                }
            }
        });
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
        self.wakeup.notify_one();
        if let Ok(mut guard) = self.power_listener.lock() {
            if let Some(listener) = guard.take() {
                listener.stop();
            }
        }
        if let Ok(mut st) = self.store.lock() {
            st.set_running(false);
            st.flush_save(true);
        }
    }

    pub fn pause(&self) {
        if let Ok(mut st) = self.store.lock() {
            st.set_paused(true);
        }
        self.wakeup.notify_one();
    }

    pub fn resume(&self) {
        if let Ok(mut st) = self.store.lock() {
            st.set_paused(false);
        }
        self.wakeup.notify_one();
    }

    pub fn set_mode(&self, mode: UsageSamplingMode) {
        let should_wake = if let Ok(mut st) = self.store.lock() {
            let prev = st.current_interval_ms();
            st.set_mode(mode);
            st.current_interval_ms() < prev
        } else {
            false
        };
        if should_wake {
            self.wakeup.notify_one();
        }
    }

    pub fn boost_active_mode(&self) {
        if let Ok(mut st) = self.store.lock() {
            st.boost_active_mode(ACTIVE_BOOST_DURATION);
        }
    }

    pub fn seed_installed_apps(&self, apps: &[InstalledApp]) {
        if let Ok(mut st) = self.store.lock() {
            st.seed_installed_apps(apps);
        }
    }

    pub async fn sample_once(&self, include_gpu: bool) {
        if self
            .sampling
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let res = tokio::task::spawn_blocking(move || sample_processes_win32(include_gpu)).await;
        if let Ok(payload) = res {
            if let Ok(mut st) = self.store.lock() {
                st.ingest_sample(payload);
            }
        }
        self.sampling.store(false, Ordering::SeqCst);
    }

    pub fn get_snapshot(&self, range: UsageRange) -> UsageSnapshot {
        if let Ok(mut st) = self.store.lock() {
            st.get_snapshot(range)
        } else {
            UsageSnapshot {
                range,
                items: Vec::new(),
                timeline: None,
                total_active_seconds: 0,
                total_running_seconds: 0,
                live_total_ram_bytes: 0,
                live_total_cpu_pct: 0.0,
                live_total_gpu_pct: 0.0,
                last_sampled_at: None,
                tracking_active: false,
            }
        }
    }

    pub fn reset(&self) {
        if let Ok(mut st) = self.store.lock() {
            st.reset();
        }
    }

    pub fn earliest_tracked_ms(&self) -> Option<i64> {
        self.store
            .lock()
            .ok()
            .and_then(|mut st| st.earliest_tracked_ms())
    }
}
