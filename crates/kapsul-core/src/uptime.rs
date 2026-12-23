use crate::types::AppLanguage;

#[derive(Debug, Clone, Copy)]
pub struct UptimeEvalInput {
    pub enabled: bool,
    pub uptime_seconds: u64,
    pub threshold_hours: u32,
    pub max_notifications: u32,
    pub interval_minutes: u32,
    pub sent_count: u32,
    pub last_sent_at_ms: Option<i64>,
    pub now_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UptimeEvalResult {
    pub should_notify: bool,
    pub next_sent_count: u32,
    pub reset_session: bool,
}

pub fn evaluate_uptime_notification(input: UptimeEvalInput) -> UptimeEvalResult {
    let threshold_sec = u64::from(input.threshold_hours.clamp(1, 168)) * 3600;
    let max_notifications = input.max_notifications.clamp(1, 50);
    let interval_ms = i64::from(input.interval_minutes.clamp(1, 1440)) * 60_000;

    if !input.enabled {
        return UptimeEvalResult {
            should_notify: false,
            next_sent_count: input.sent_count,
            reset_session: false,
        };
    }

    if input.uptime_seconds < threshold_sec {
        return UptimeEvalResult {
            should_notify: false,
            next_sent_count: 0,
            reset_session: input.sent_count > 0,
        };
    }

    if input.sent_count >= max_notifications {
        return UptimeEvalResult {
            should_notify: false,
            next_sent_count: input.sent_count,
            reset_session: false,
        };
    }

    if input.sent_count == 0 {
        return UptimeEvalResult {
            should_notify: true,
            next_sent_count: 1,
            reset_session: false,
        };
    }

    let elapsed = match input.last_sent_at_ms {
        Some(prev) => input.now_ms.saturating_sub(prev),
        None => interval_ms,
    };
    if elapsed >= interval_ms {
        return UptimeEvalResult {
            should_notify: true,
            next_sent_count: input.sent_count + 1,
            reset_session: false,
        };
    }

    UptimeEvalResult {
        should_notify: false,
        next_sent_count: input.sent_count,
        reset_session: false,
    }
}

pub fn format_uptime_text(uptime_seconds: u64, lang: AppLanguage) -> String {
    let total_mins = uptime_seconds / 60;
    let hours = total_mins / 60;
    let mins = total_mins % 60;

    let (h_unit, m_unit, compact_h, compact_m) = match lang {
        AppLanguage::Tr => ("sa", "dk", false, false),
        AppLanguage::En => ("h", "m", true, true),
        AppLanguage::De => ("Std.", "Min.", false, false),
        AppLanguage::Es | AppLanguage::Fr | AppLanguage::Pt => ("h", "min", true, false),
    };

    let fmt_h = |v: u64| {
        if compact_h {
            format!("{v}{h_unit}")
        } else {
            format!("{v} {h_unit}")
        }
    };
    let fmt_m = |v: u64| {
        if compact_m {
            format!("{v}{m_unit}")
        } else {
            format!("{v} {m_unit}")
        }
    };

    if hours == 0 {
        fmt_m(mins)
    } else if mins == 0 {
        fmt_h(hours)
    } else {
        format!("{} {}", fmt_h(hours), fmt_m(mins))
    }
}

pub fn build_uptime_notification_copy(
    uptime_seconds: u64,
    index: u32,
    max: u32,
    lang: AppLanguage,
) -> (String, String) {
    let uptime_label = format_uptime_text(uptime_seconds, lang);
    match lang {
        AppLanguage::Tr => (
            format!("Kapsül — Bilgisayar Açık Kalma Hatırlatması ({index}/{max})"),
            format!(
                "Bilgisayarın {uptime_label} süredir açık. Kısa bir mola verebilir veya performansı tazelemek için yeniden başlatabilirsin."
            ),
        ),
        AppLanguage::En => (
            format!("Kapsül — PC Uptime Reminder ({index}/{max})"),
            format!(
                "Your PC has been running for {uptime_label}. Consider taking a break or restarting to keep performance smooth."
            ),
        ),
        AppLanguage::De => (
            format!("Kapsül — PC-Laufzeiterinnerung ({index}/{max})"),
            format!(
                "Dein PC läuft seit {uptime_label}. Gönne dir eine kurze Pause oder starte für optimale Leistung neu."
            ),
        ),
        AppLanguage::Es => (
            format!("Kapsül — Recordatorio de tiempo activo ({index}/{max})"),
            format!(
                "Tu PC lleva encendido {uptime_label}. Considera tomar un descanso o reiniciar para mantener el rendimiento fluido."
            ),
        ),
        AppLanguage::Fr => (
            format!("Kapsül — Rappel de durée d'activité ({index}/{max})"),
            format!(
                "Votre PC est allumé depuis {uptime_label}. Pensez à faire une pause ou à redémarrer pour préserver les performances."
            ),
        ),
        AppLanguage::Pt => (
            format!("Kapsül — Lembrete de tempo ligado ({index}/{max})"),
            format!(
                "Seu PC está ligado há {uptime_label}. Considere fazer uma pausa ou reiniciar para manter o desempenho fluido."
            ),
        ),
    }
}
