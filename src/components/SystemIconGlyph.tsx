import type { SystemDesktopIconId } from '@shared/types';

export function detectSystemIconId(
  name?: string,
  parsingPath?: string
): SystemDesktopIconId | null {
  const pathUpper = (parsingPath || '').toUpperCase();
  if (pathUpper.includes('20D04FE0-3AEA-1069-A2D8-08002B30309D')) return 'this-pc';
  if (pathUpper.includes('645FF040-5081-101B-9F08-00AA002F954E')) return 'recycle-bin';
  if (
    pathUpper.includes('5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0') ||
    pathUpper.includes('26EE0668-A00A-44D7-9371-BEB064C98683')
  ) {
    return 'control-panel';
  }
  if (pathUpper.includes('59031A47-3F72-44A7-89C5-5595FE6B30EE')) return 'user-files';
  if (pathUpper.includes('F02C1A0D-BE21-4350-88B0-7367FC96EF3C')) return 'network';

  const low = (name || '').toLocaleLowerCase('tr-TR').trim();
  if (
    low.includes('bu bilgisayar') ||
    low.includes('this pc') ||
    low.includes('bilgisayarım') ||
    low.includes('dieser pc') ||
    low.includes('este equipo') ||
    low === 'ce pc' ||
    low.includes('este computador')
  ) {
    return 'this-pc';
  }
  if (
    low.includes('geri dönüşüm') ||
    low.includes('recycle bin') ||
    low.includes('papierkorb') ||
    low.includes('papelera') ||
    low === 'corbeille' ||
    low === 'lixeira'
  ) {
    return 'recycle-bin';
  }
  if (
    low.includes('denetim masası') ||
    low.includes('control panel') ||
    low.includes('systemsteuerung') ||
    low.includes('panel de control') ||
    low.includes('panneau de configuration') ||
    low.includes('painel de controle')
  ) {
    return 'control-panel';
  }
  if (
    low === 'ağ' ||
    low === 'network' ||
    low === 'netzwerk' ||
    low === 'red' ||
    low === 'réseau' ||
    low === 'rede'
  ) {
    return 'network';
  }
  return null;
}

export function SystemIconGlyph({
  id,
  size = 20,
}: {
  id: SystemDesktopIconId;
  size?: number;
}) {
  const uid = `sys-${id}-${size}`;
  switch (id) {
    case 'this-pc':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="18" rx="3" fill={`url(#${uid})`} stroke="#7dd3fc" strokeWidth="1.2" />
          <path d="M12 23h8l1.5 3.5h-11L12 23Z" fill="#94a3b8" />
          <rect x="9" y="26.5" width="14" height="1.8" rx="0.9" fill="#cbd5e1" />
          <defs>
            <linearGradient id={uid} x1="3" y1="5" x2="29" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38bdf8" />
              <stop offset="1" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'recycle-bin':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M7 10h18l-1.8 17.5a2 2 0 0 1-2 1.8H10.8a2 2 0 0 1-2-1.8L7 10Z" fill={`url(#${uid})`} stroke="#cbd5e1" strokeWidth="1.2" />
          <rect x="5" y="7" width="22" height="3" rx="1.5" fill="#e2e8f0" />
          <rect x="12" y="4.5" width="8" height="2.5" rx="1" fill="#94a3b8" />
          <path d="M12 14v10M16 14v10M20 14v10" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" opacity="0.85" />
          <defs>
            <linearGradient id={uid} x1="7" y1="10" x2="25" y2="29" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94a3b8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'control-panel':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="22" rx="3.5" fill={`url(#${uid})`} stroke="#93c5fd" strokeWidth="1.2" />
          <rect x="6" y="9" width="20" height="3.2" rx="1" fill="#e0f2fe" opacity="0.9" />
          <circle cx="11" cy="18.5" r="3" fill="#fbbf24" />
          <rect x="16.5" y="16" width="9" height="2" rx="1" fill="#e0f2fe" />
          <rect x="16.5" y="20" width="6.5" height="2" rx="1" fill="#bae6fd" />
          <defs>
            <linearGradient id={uid} x1="3" y1="5" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0284c7" />
              <stop offset="1" stopColor="#1e3a8a" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'user-files':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M3 9a2.5 2.5 0 0 1 2.5-2.5h7l2.5 2.5h11.5A2.5 2.5 0 0 1 29 11.5v13A2.5 2.5 0 0 1 26.5 27h-21A2.5 2.5 0 0 1 3 24.5V9Z" fill={`url(#${uid})`} stroke="#fcd34d" strokeWidth="1.1" />
          <circle cx="16" cy="15.5" r="2.7" fill="#fef3c7" />
          <path d="M11.2 22.8c.7-2.4 2.6-3.6 4.8-3.6s4.1 1.2 4.8 3.6" stroke="#fef3c7" strokeWidth="1.8" strokeLinecap="round" />
          <defs>
            <linearGradient id={uid} x1="3" y1="7" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#f59e0b" />
              <stop offset="1" stopColor="#b45309" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'network':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="11" fill={`url(#${uid})`} stroke="#6ee7b7" strokeWidth="1.2" />
          <ellipse cx="16" cy="16" rx="5" ry="11" stroke="#d1fae5" strokeWidth="1.2" />
          <path d="M5.5 13h21M5.5 19h21" stroke="#d1fae5" strokeWidth="1.2" />
          <defs>
            <linearGradient id={uid} x1="5" y1="5" x2="27" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#10b981" />
              <stop offset="1" stopColor="#0f766e" />
            </linearGradient>
          </defs>
        </svg>
      );
  }
}
