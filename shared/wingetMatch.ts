import type { InstalledApp, WingetUpgradeItem } from './types';

function normalizeAppIdentity(raw: string): string {
  return (raw || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/\((x64|x86|64-bit|32-bit|user|system|machine)\)/gi, ' ')
    .replace(/\b(x64|x86|64-bit|32-bit|edition|desktop|for windows|windows)\b/gi, ' ')
    .replace(/\bv?\d+(\.\d+){1,3}\b/g, ' ')
    .replace(/[^a-z0-9çğıöşü]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeIdentity(norm: string): string[] {
  return norm.split(' ').filter((w) => w.length >= 2);
}

/**
 * Matches a WinGet upgrade entry to an InstalledApp card with high precision.
 */
export function matchWingetUpgradeToApp(
  app: Pick<InstalledApp, 'name' | 'publisher'>,
  upgrades: WingetUpgradeItem[]
): WingetUpgradeItem | null {
  const appNorm = normalizeAppIdentity(app.name);
  if (!appNorm) return null;
  const appCompact = appNorm.replace(/\s+/g, '');
  const appTokens = tokenizeIdentity(appNorm);

  let best: { item: WingetUpgradeItem; score: number } | null = null;

  for (const u of upgrades) {
    const uNorm = normalizeAppIdentity(u.name);
    const uCompact = uNorm.replace(/\s+/g, '');
    const idTail = u.id.includes('.') ? u.id.split('.').slice(1).join(' ') : u.id;
    const idTailNorm = normalizeAppIdentity(idTail);
    const idFullNorm = normalizeAppIdentity(u.id.replace(/\./g, ' '));
    const idTailCompact = idTailNorm.replace(/\s+/g, '');

    let score = 0;

    if (appNorm === uNorm || appCompact === uCompact) {
      score = 100;
    } else if (idTailCompact.length >= 4 && appCompact === idTailCompact) {
      score = 94;
    } else if (idFullNorm.length >= 5 && appCompact === idFullNorm.replace(/\s+/g, '')) {
      score = 92;
    } else if (
      uNorm.length >= 5 &&
      appNorm.length >= 5 &&
      (appNorm.startsWith(uNorm + ' ') || uNorm.startsWith(appNorm + ' '))
    ) {
      score = 84;
    } else if (appTokens.length >= 2) {
      const uTokens = new Set(tokenizeIdentity(uNorm));
      const matched = appTokens.filter((t) => uTokens.has(t)).length;
      const ratio = matched / Math.max(appTokens.length, uTokens.size);
      if (matched >= 2 && ratio >= 0.72) {
        score = Math.round(70 + ratio * 15);
      }
    }

    if (score >= 75 && (!best || score > best.score)) {
      best = { item: u, score };
    }
  }

  return best?.item ?? null;
}
