import os from 'node:os';
import { Notification } from 'electron';
import type { AppLanguage, UptimeAlertStatus } from '../../shared/types';

export interface UptimeEvalInput {
  enabled: boolean;
  uptimeSeconds: number;
  thresholdHours: number;
  maxNotifications: number;
  intervalMinutes: number;
  sentCount: number;
  lastSentAtMs: number | null;
  nowMs: number;
}

export interface UptimeEvalResult {
  shouldNotify: boolean;
  nextSentCount: number;
  resetSession: boolean;
}

export function evaluateUptimeNotification(input: UptimeEvalInput): UptimeEvalResult {
  const thresholdSec = Math.max(1, Math.min(168, Number(input.thresholdHours) || 4)) * 3600;
  const maxNotifications = Math.max(1, Math.min(50, Math.round(Number(input.maxNotifications) || 3)));
  const intervalMs = Math.max(1, Math.min(1440, Number(input.intervalMinutes) || 30)) * 60_000;

  if (!input.enabled) {
    return { shouldNotify: false, nextSentCount: input.sentCount, resetSession: false };
  }

  if (input.uptimeSeconds < thresholdSec) {
    return {
      shouldNotify: false,
      nextSentCount: 0,
      resetSession: input.sentCount > 0,
    };
  }

  if (input.sentCount >= maxNotifications) {
    return { shouldNotify: false, nextSentCount: input.sentCount, resetSession: false };
  }

  if (input.sentCount === 0) {
    return { shouldNotify: true, nextSentCount: 1, resetSession: false };
  }

  const elapsed = input.lastSentAtMs !== null ? input.nowMs - input.lastSentAtMs : intervalMs;
  if (elapsed >= intervalMs) {
    return { shouldNotify: true, nextSentCount: input.sentCount + 1, resetSession: false };
  }

  return { shouldNotify: false, nextSentCount: input.sentCount, resetSession: false };
}

export function formatUptimeText(uptimeSeconds: number, lang: AppLanguage): string {
  const totalMins = Math.max(0, Math.floor(uptimeSeconds / 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const units: Record<AppLanguage, { h: string; m: string }> = {
    tr: { h: 'sa', m: 'dk' },
    en: { h: 'h', m: 'm' },
    de: { h: 'Std.', m: 'Min.' },
    es: { h: 'h', m: 'min' },
    fr: { h: 'h', m: 'min' },
    pt: { h: 'h', m: 'min' },
  };
  const u = units[lang] ?? units.en;
  if (hours === 0) return `${mins} ${u.m}`.replace(/(\d) ([hm])$/, '$1$2');
  if (mins === 0) return `${hours} ${u.h}`.replace(/(\d) ([hm])$/, '$1$2');
  return `${hours} ${u.h} ${mins} ${u.m}`.replace(/(\d) ([hm])(?=\s|$)/g, '$1$2');
}

export interface UptimeNotificationPayload {
  title: string;
  body: string;
  uptimeSeconds: number;
  notificationIndex: number;
  maxNotifications: number;
  timestamp: string;
}

type NotifyListener = (payload: UptimeNotificationPayload) => void;

class UptimeNotifierService {
  private timer: NodeJS.Timeout | null = null;
  private enabled = false;
  private thresholdHours = 4;
  private maxNotifications = 3;
  private intervalMinutes = 30;
  private lang: AppLanguage = 'tr';
  private sentCount = 0;
  private lastSentAtMs: number | null = null;
  private listeners = new Set<NotifyListener>();
  private iconPath: string | undefined;

  public setIconPath(p: string): void {
    this.iconPath = p;
  }

  public onNotify(listener: NotifyListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public configure(opts: {
    enabled: boolean;
    thresholdHours: number;
    maxNotifications: number;
    intervalMinutes: number;
    lang: AppLanguage;
  }): void {
    const nextThreshold = Math.max(1, Math.min(48, Math.round(Number(opts.thresholdHours) || 4)));
    const nextMax = Math.max(1, Math.min(20, Math.round(Number(opts.maxNotifications) || 3)));
    const nextInterval = Math.max(5, Math.min(240, Math.round(Number(opts.intervalMinutes) || 30)));

    const configChanged =
      opts.enabled !== this.enabled ||
      nextThreshold !== this.thresholdHours ||
      nextMax !== this.maxNotifications ||
      nextInterval !== this.intervalMinutes;

    this.enabled = Boolean(opts.enabled);
    this.thresholdHours = nextThreshold;
    this.maxNotifications = nextMax;
    this.intervalMinutes = nextInterval;
    this.lang = opts.lang;

    if (configChanged) {
      this.sentCount = 0;
      this.lastSentAtMs = null;
    }

    if (this.enabled) {
      this.start();
      this.checkNow();
    } else {
      this.stop();
    }
  }

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.checkNow();
    }, 60_000);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getStatus(): UptimeAlertStatus {
    return {
      enabled: this.enabled,
      thresholdHours: this.thresholdHours,
      maxNotifications: this.maxNotifications,
      intervalMinutes: this.intervalMinutes,
      uptimeSeconds: Math.floor(os.uptime()),
      sentCount: this.sentCount,
      lastSentAt: this.lastSentAtMs ? new Date(this.lastSentAtMs).toISOString() : null,
    };
  }

  public checkNow(): boolean {
    const uptimeSeconds = Math.floor(os.uptime());
    const nowMs = Date.now();
    const evalRes = evaluateUptimeNotification({
      enabled: this.enabled,
      uptimeSeconds,
      thresholdHours: this.thresholdHours,
      maxNotifications: this.maxNotifications,
      intervalMinutes: this.intervalMinutes,
      sentCount: this.sentCount,
      lastSentAtMs: this.lastSentAtMs,
      nowMs,
    });

    if (evalRes.resetSession) {
      this.sentCount = 0;
      this.lastSentAtMs = null;
    }

    if (!evalRes.shouldNotify) return false;

    this.sentCount = evalRes.nextSentCount;
    this.lastSentAtMs = nowMs;
    this.dispatchNotification(uptimeSeconds, this.sentCount, this.maxNotifications);
    return true;
  }

  public triggerTestNotification(): UptimeNotificationPayload {
    const uptimeSeconds = Math.floor(os.uptime());
    return this.dispatchNotification(uptimeSeconds, Math.max(1, this.sentCount), this.maxNotifications);
  }

  private dispatchNotification(
    uptimeSeconds: number,
    index: number,
    max: number
  ): UptimeNotificationPayload {
    const uptimeLabel = formatUptimeText(uptimeSeconds, this.lang);
    const copyByLang: Record<AppLanguage, { title: string; body: string }> = {
      tr: {
        title: `Kapsül — Bilgisayar Açık Kalma Hatırlatması (${index}/${max})`,
        body: `Bilgisayarın ${uptimeLabel} süredir açık. Kısa bir mola verebilir veya performansı tazelemek için yeniden başlatabilirsin.`,
      },
      en: {
        title: `Kapsül — PC Uptime Reminder (${index}/${max})`,
        body: `Your PC has been running for ${uptimeLabel}. Consider taking a break or restarting to keep performance smooth.`,
      },
      de: {
        title: `Kapsül — PC-Laufzeiterinnerung (${index}/${max})`,
        body: `Dein PC läuft seit ${uptimeLabel}. Gönne dir eine kurze Pause oder starte für optimale Leistung neu.`,
      },
      es: {
        title: `Kapsül — Recordatorio de tiempo activo (${index}/${max})`,
        body: `Tu PC lleva encendido ${uptimeLabel}. Considera tomar un descanso o reiniciar para mantener el rendimiento fluido.`,
      },
      fr: {
        title: `Kapsül — Rappel de durée d'activité (${index}/${max})`,
        body: `Votre PC est allumé depuis ${uptimeLabel}. Pensez à faire une pause ou à redémarrer pour préserver les performances.`,
      },
      pt: {
        title: `Kapsül — Lembrete de tempo ligado (${index}/${max})`,
        body: `Seu PC está ligado há ${uptimeLabel}. Considere fazer uma pausa ou reiniciar para manter o desempenho fluido.`,
      },
    };
    const { title, body } = copyByLang[this.lang] ?? copyByLang.en;

    try {
      if (Notification.isSupported()) {
        const n = new Notification({
          title,
          body,
          icon: this.iconPath,
          silent: false,
        });
        n.show();
      }
    } catch {
      // OS notification unavailable in headless/sandbox environments
    }

    const payload: UptimeNotificationPayload = {
      title,
      body,
      uptimeSeconds,
      notificationIndex: index,
      maxNotifications: max,
      timestamp: new Date().toISOString(),
    };
    for (const listener of this.listeners) {
      listener(payload);
    }
    return payload;
  }
}

export const uptimeNotifier = new UptimeNotifierService();
