use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{DateTime, SecondsFormat, Utc};
use kapsul_core::{
    AppLanguage, UptimeAlertStatus, UptimeEvalInput, UptimeNotificationPayload,
    build_uptime_notification_copy, evaluate_uptime_notification, now_iso,
};
use kapsul_win32::system_info::get_uptime_seconds;
use tauri::{AppHandle, Emitter};

struct UptimeInner {
    enabled: bool,
    threshold_hours: u32,
    max_notifications: u32,
    interval_minutes: u32,
    lang: AppLanguage,
    sent_count: u32,
    last_sent_at_ms: Option<i64>,
}

pub struct UptimeConfig {
    pub enabled: bool,
    pub threshold_hours: u32,
    pub max_notifications: u32,
    pub interval_minutes: u32,
    pub lang: AppLanguage,
}

pub struct UptimeService {
    inner: Mutex<UptimeInner>,
    loop_started: AtomicBool,
    stopped: AtomicBool,
    app_handle: Mutex<Option<AppHandle>>,
}

impl Default for UptimeService {
    fn default() -> Self {
        Self::new()
    }
}

impl UptimeService {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(UptimeInner {
                enabled: false,
                threshold_hours: 4,
                max_notifications: 3,
                interval_minutes: 30,
                lang: AppLanguage::En,
                sent_count: 0,
                last_sent_at_ms: None,
            }),
            loop_started: AtomicBool::new(false),
            stopped: AtomicBool::new(false),
            app_handle: Mutex::new(None),
        }
    }

    pub fn attach_app(&self, app: AppHandle) {
        if let Ok(mut guard) = self.app_handle.lock() {
            *guard = Some(app);
        }
    }

    pub fn configure(self: &Arc<Self>, cfg: UptimeConfig) {
        let next_threshold = cfg.threshold_hours.clamp(1, 48);
        let next_max = cfg.max_notifications.clamp(1, 20);
        let next_interval = cfg.interval_minutes.clamp(5, 240);

        if let Ok(mut inner) = self.inner.lock() {
            let changed = cfg.enabled != inner.enabled
                || next_threshold != inner.threshold_hours
                || next_max != inner.max_notifications
                || next_interval != inner.interval_minutes;

            inner.enabled = cfg.enabled;
            inner.threshold_hours = next_threshold;
            inner.max_notifications = next_max;
            inner.interval_minutes = next_interval;
            inner.lang = cfg.lang;

            if changed {
                inner.sent_count = 0;
                inner.last_sent_at_ms = None;
            }
        }

        if cfg.enabled {
            self.ensure_loop_started();
            self.check_now();
        }
    }

    fn ensure_loop_started(self: &Arc<Self>) {
        if self
            .loop_started
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        let svc = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(60));
            ticker.tick().await;
            while !svc.stopped.load(Ordering::SeqCst) {
                ticker.tick().await;
                if svc.stopped.load(Ordering::SeqCst) {
                    break;
                }
                svc.check_now();
            }
        });
    }

    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
    }

    pub fn get_status(&self) -> UptimeAlertStatus {
        let uptime_seconds = get_uptime_seconds();
        if let Ok(inner) = self.inner.lock() {
            let last_sent_at = inner.last_sent_at_ms.and_then(|ms| {
                DateTime::<Utc>::from_timestamp_millis(ms)
                    .map(|dt| dt.to_rfc3339_opts(SecondsFormat::Millis, true))
            });
            UptimeAlertStatus {
                enabled: inner.enabled,
                threshold_hours: inner.threshold_hours,
                max_notifications: inner.max_notifications,
                interval_minutes: inner.interval_minutes,
                uptime_seconds,
                sent_count: inner.sent_count,
                last_sent_at,
            }
        } else {
            UptimeAlertStatus {
                enabled: false,
                threshold_hours: 4,
                max_notifications: 3,
                interval_minutes: 30,
                uptime_seconds,
                sent_count: 0,
                last_sent_at: None,
            }
        }
    }

    pub fn check_now(&self) -> bool {
        let uptime_seconds = get_uptime_seconds();
        let now_ms = Utc::now().timestamp_millis();

        let dispatch = {
            let Ok(mut inner) = self.inner.lock() else {
                return false;
            };
            let eval = evaluate_uptime_notification(UptimeEvalInput {
                enabled: inner.enabled,
                uptime_seconds,
                threshold_hours: inner.threshold_hours,
                max_notifications: inner.max_notifications,
                interval_minutes: inner.interval_minutes,
                sent_count: inner.sent_count,
                last_sent_at_ms: inner.last_sent_at_ms,
                now_ms,
            });
            if eval.reset_session {
                inner.sent_count = 0;
                inner.last_sent_at_ms = None;
            }
            if !eval.should_notify {
                return false;
            }
            inner.sent_count = eval.next_sent_count;
            inner.last_sent_at_ms = Some(now_ms);
            (inner.sent_count, inner.max_notifications, inner.lang)
        };

        self.dispatch_notification(uptime_seconds, dispatch.0, dispatch.1, dispatch.2);
        true
    }

    pub fn trigger_test_notification(&self) -> UptimeNotificationPayload {
        let uptime_seconds = get_uptime_seconds();
        let (index, max, lang) = self
            .inner
            .lock()
            .map(|i| (i.sent_count.max(1), i.max_notifications, i.lang))
            .unwrap_or((1, 3, AppLanguage::En));
        self.dispatch_notification(uptime_seconds, index, max, lang)
    }

    fn dispatch_notification(
        &self,
        uptime_seconds: u64,
        index: u32,
        max: u32,
        lang: AppLanguage,
    ) -> UptimeNotificationPayload {
        let (title, body) = build_uptime_notification_copy(uptime_seconds, index, max, lang);
        let payload = UptimeNotificationPayload {
            title,
            body,
            uptime_seconds,
            notification_index: index,
            max_notifications: max,
            timestamp: now_iso(),
        };

        // Send a native Windows 10/11 desktop notification (works even in background tray mode).
        let _ = kapsul_win32::notifications::show_windows_notification_win32(
            &payload.title,
            &payload.body,
        );

        if let Ok(guard) = self.app_handle.lock() {
            if let Some(ref app) = *guard {
                let _ = app.emit("uptime:notify", &payload);
            }
        }
        payload
    }
}
