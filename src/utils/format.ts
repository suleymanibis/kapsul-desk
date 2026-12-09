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

export function formatRelativeTime(iso: string, lang: 'tr' | 'en' = 'tr'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return lang === 'en' ? 'just now' : 'az önce';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `${diffMin} dk önce`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return lang === 'en' ? `${diffHour}h ago` : `${diffHour} sa önce`;
  return date.toLocaleDateString(lang === 'en' ? 'en-US' : 'tr-TR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDuration(totalSeconds: number, lang: 'tr' | 'en' = 'tr'): string {
  const secs = Math.max(0, Math.round(totalSeconds || 0));
  if (secs < 60) return lang === 'en' ? `${secs}s` : `${secs} sn`;
  const mins = Math.floor(secs / 60);
  const remSec = secs % 60;
  if (mins < 60) {
    return lang === 'en'
      ? remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`
      : remSec > 0 ? `${mins} dk ${remSec} sn` : `${mins} dk`;
  }
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  return lang === 'en'
    ? `${hours}h ${remMin}m`
    : `${hours} sa ${remMin} dk`;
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
