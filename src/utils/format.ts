import { LANGUAGE_META, type AppLanguage } from '@shared/types';

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const decimals = idx === 0 ? 0 : idx === 1 ? 0 : val >= 100 ? 0 : 1;
  return `${val.toFixed(decimals)} ${units[idx]}`;
}

export function formatRelativeTime(iso: string, lang: AppLanguage = 'tr'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  const justNow: Record<AppLanguage, string> = {
    tr: 'az önce',
    en: 'just now',
    de: 'gerade eben',
    es: 'justo ahora',
    fr: "à l'instant",
    pt: 'agora mesmo',
  };
  if (diffSec < 60) return justNow[lang] ?? justNow.en;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    switch (lang) {
      case 'tr':
        return `${diffMin} dk önce`;
      case 'de':
        return `vor ${diffMin} Min.`;
      case 'es':
        return `hace ${diffMin} min`;
      case 'fr':
        return `il y a ${diffMin} min`;
      case 'pt':
        return `há ${diffMin} min`;
      default:
        return `${diffMin}m ago`;
    }
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    switch (lang) {
      case 'tr':
        return `${diffHour} sa önce`;
      case 'de':
        return `vor ${diffHour} Std.`;
      case 'es':
        return `hace ${diffHour} h`;
      case 'fr':
        return `il y a ${diffHour} h`;
      case 'pt':
        return `há ${diffHour} h`;
      default:
        return `${diffHour}h ago`;
    }
  }
  return date.toLocaleDateString(LANGUAGE_META[lang]?.locale ?? 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDuration(totalSeconds: number, lang: AppLanguage = 'tr'): string {
  const secs = Math.max(0, Math.round(totalSeconds || 0));
  const units: Record<AppLanguage, { s: string; m: string; h: string; spaced: boolean }> = {
    tr: { s: 'sn', m: 'dk', h: 'sa', spaced: true },
    en: { s: 's', m: 'm', h: 'h', spaced: false },
    de: { s: 's', m: 'Min.', h: 'Std.', spaced: true },
    es: { s: 's', m: 'min', h: 'h', spaced: false },
    fr: { s: 's', m: 'min', h: 'h', spaced: false },
    pt: { s: 's', m: 'min', h: 'h', spaced: false },
  };
  const u = units[lang] ?? units.en;
  const join = (n: number, unit: string) => (u.spaced ? `${n} ${unit}` : `${n}${unit}`);
  if (secs < 60) return join(secs, u.s);
  const mins = Math.floor(secs / 60);
  const remSec = secs % 60;
  if (mins < 60) {
    return remSec > 0 ? `${join(mins, u.m)} ${join(remSec, u.s)}` : join(mins, u.m);
  }
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${join(hours, u.h)} ${join(remMin, u.m)}`;
}

export function getInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function normalizeTurkishSearch(input: string): string {
  return (input || '').toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
}
