import type { CSSProperties, ReactNode } from 'react';
import {
  Activity,
  Cpu,
  FolderTree,
  HardDrive,
  Info,
  LayoutGrid,
  MonitorCog,
  Pencil,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { InstalledApp, PcHealthSummary, SystemTelemetry } from '@shared/types';
import { hasHealthSuggestions } from '@shared/appHelpers';
import type { ActiveTab } from './TitleBar';
import { pickLang, useI18n } from '../i18n';
import { formatBytes, getInitials } from '../utils/format';

interface HomeHubProps {
  onSelectTab: (tab: ActiveTab) => void;
  onOpenPalette: (editFrequent?: boolean) => void;
  onLaunchApp: (app: InstalledApp) => void;
  appCount: number;
  desktopItemCount: number;
  reclaimableBytes: number | null;
  autoWatchRunning: boolean;
  telemetry: SystemTelemetry | null;
  healthSummary: PcHealthSummary | null;
  frequentApps: InstalledApp[];
  icons: Record<string, string>;
}

interface HubTileDef {
  id: Exclude<ActiveTab, 'home'>;
  title: string;
  sub: string;
  icon: ReactNode;
  badge?: string;
  accent: string;
  glow: string;
  border: string;
}

export function HomeHub({
  onSelectTab,
  onOpenPalette,
  onLaunchApp,
  appCount,
  desktopItemCount,
  reclaimableBytes,
  autoWatchRunning,
  telemetry,
  healthSummary,
  frequentApps,
  icons,
}: HomeHubProps) {
  const { lang, t } = useI18n();
  const isEn = lang !== 'tr';
  const homeCopy = pickLang(lang, {
    tr: {
      heading: 'Komuta Merkezi',
      sub: 'Bir araç seç veya Ctrl+K ile doğrudan komut paletini aç.',
      checking: 'Taranıyor...',
      suggestions: 'Alan Önerileri',
      healthy: 'Sağlıklı',
      mainMenu: 'Ana Menü',
    },
    en: {
      heading: 'Command Center',
      sub: 'Choose a workspace tile below or press Ctrl+K to jump anywhere.',
      checking: 'Checking...',
      suggestions: 'Space Suggestions',
      healthy: 'Healthy',
      mainMenu: 'Main Menu',
    },
    de: {
      heading: 'Kontrollzentrum',
      sub: 'Wähle ein Werkzeug oder drücke Strg+K für die Befehlspalette.',
      checking: 'Prüfe...',
      suggestions: 'Speicher-Tipps',
      healthy: 'Gut',
      mainMenu: 'Hauptmenü',
    },
    es: {
      heading: 'Centro de control',
      sub: 'Elige una herramienta o pulsa Ctrl+K para ir a cualquier acción.',
      checking: 'Comprobando...',
      suggestions: 'Sugerencias de espacio',
      healthy: 'Saludable',
      mainMenu: 'Menú principal',
    },
    fr: {
      heading: 'Centre de commande',
      sub: 'Choisissez un outil ci-dessous ou appuyez sur Ctrl+K.',
      checking: 'Analyse...',
      suggestions: "Suggestions d'espace",
      healthy: 'Sain',
      mainMenu: 'Menu principal',
    },
    pt: {
      heading: 'Central de comando',
      sub: 'Escolha uma ferramenta abaixo ou pressione Ctrl+K.',
      checking: 'Verificando...',
      suggestions: 'Sugestões de espaço',
      healthy: 'Saudável',
      mainMenu: 'Menu principal',
    },
  });

  const diskUsed = telemetry ? Math.max(0, telemetry.diskTotalBytes - telemetry.diskFreeBytes) : 0;
  const diskPct =
    telemetry && telemetry.diskTotalBytes > 0
      ? (diskUsed / telemetry.diskTotalBytes) * 100
      : 0;

  const ramUsed = telemetry ? Math.max(0, telemetry.totalMemBytes - telemetry.freeMemBytes) : 0;
  const ramPct =
    telemetry && telemetry.totalMemBytes > 0
      ? (ramUsed / telemetry.totalMemBytes) * 100
      : 0;

  const healthHasSuggestions = hasHealthSuggestions(healthSummary);

  const healthLabel = !healthSummary
    ? homeCopy.checking
    : healthHasSuggestions
      ? homeCopy.suggestions
      : homeCopy.healthy;

  const healthDotColor = !healthSummary
    ? 'var(--ink-muted)'
    : healthHasSuggestions
      ? 'var(--status-warn)'
      : 'var(--status-safe)';

  const tiles: HubTileDef[] = [
    {
      id: 'desktop',
      title: t('tabDesktop'),
      sub: t('tabDesktopSub'),
      icon: <MonitorCog size={30} strokeWidth={1.85} />,
      badge: desktopItemCount > 0 ? String(desktopItemCount) : undefined,
      accent: '#7aa2d4',
      glow: 'rgba(122, 162, 212, 0.1)',
      border: 'rgba(122, 162, 212, 0.22)',
    },
    {
      id: 'folder',
      title: t('tabFolder'),
      sub: t('tabFolderSub'),
      icon: <FolderTree size={30} strokeWidth={1.85} />,
      accent: '#5ea8b5',
      glow: 'rgba(94, 168, 181, 0.1)',
      border: 'rgba(94, 168, 181, 0.22)',
    },
    {
      id: 'apps',
      title: t('tabApps'),
      sub: t('tabAppsSub'),
      icon: <LayoutGrid size={30} strokeWidth={1.85} />,
      badge: appCount > 0 ? String(appCount) : undefined,
      accent: '#9b8ec9',
      glow: 'rgba(155, 142, 201, 0.1)',
      border: 'rgba(155, 142, 201, 0.22)',
    },
    {
      id: 'cleaner',
      title: t('tabCleaner'),
      sub: t('tabCleanerSub'),
      icon: <Trash2 size={30} strokeWidth={1.85} />,
      badge:
        reclaimableBytes !== null && reclaimableBytes > 0
          ? formatBytes(reclaimableBytes)
          : undefined,
      accent: '#55ad83',
      glow: 'rgba(85, 173, 131, 0.1)',
      border: 'rgba(85, 173, 131, 0.22)',
    },
    {
      id: 'startup',
      title: t('tabStartup'),
      sub: t('tabStartupSub'),
      icon: <Rocket size={30} strokeWidth={1.85} />,
      badge:
        healthSummary && healthSummary.highImpactStartupApps.length > 0
          ? String(healthSummary.highImpactStartupApps.length)
          : undefined,
      accent: '#cf9e53',
      glow: 'rgba(207, 158, 83, 0.1)',
      border: 'rgba(207, 158, 83, 0.22)',
    },
    {
      id: 'usage',
      title: t('tabUsage'),
      sub: t('tabUsageSub'),
      icon: <Activity size={30} strokeWidth={1.85} />,
      badge: healthSummary ? healthLabel : undefined,
      accent: '#6fa4c7',
      glow: 'rgba(111, 164, 199, 0.1)',
      border: 'rgba(111, 164, 199, 0.22)',
    },
    {
      id: 'settings',
      title: t('tabSettings'),
      sub: t('tabSettingsSub'),
      icon: <Settings size={30} strokeWidth={1.85} />,
      badge: autoWatchRunning ? t('onLabel') : undefined,
      accent: 'var(--ink-secondary)',
      glow: 'var(--bg-inset)',
      border: 'var(--border-hairline)',
    },
    {
      id: 'about',
      title: t('tabAbout'),
      sub: t('tabAboutSub'),
      icon: <Info size={30} strokeWidth={1.85} />,
      badge: `v${__APP_VERSION__}`,
      accent: '#63a69f',
      glow: 'rgba(99, 166, 159, 0.1)',
      border: 'rgba(99, 166, 159, 0.22)',
    },
  ];

  return (
    <div className="home-hub">
      <div className="home-deck-header">
        <div>
          <h1 className="home-deck-title">{homeCopy.heading}</h1>
          <p className="home-deck-sub">{homeCopy.sub}</p>
        </div>

        <div className="home-telemetry-strip">
          <button
            type="button"
            className="home-stat-pill"
            onClick={() => onSelectTab('usage')}
          >
            <span className="home-stat-dot" style={{ background: healthDotColor }} />
            <ShieldCheck size={14} />
            <span>{healthLabel}</span>
          </button>

          <div
            className="home-stat-pill"
            title={
              telemetry
                ? `${formatBytes(ramUsed)} / ${formatBytes(telemetry.totalMemBytes)}`
                : undefined
            }
          >
            <Cpu size={14} color="var(--accent-primary)" />
            <span>RAM</span>
            <strong className="mono">{telemetry ? `${ramPct.toFixed(1)}%` : '—'}</strong>
          </div>

          <div
            className="home-stat-pill"
            title={
              telemetry
                ? `${formatBytes(diskUsed)} / ${formatBytes(telemetry.diskTotalBytes)}`
                : undefined
            }
          >
            <HardDrive size={14} color="var(--accent-secondary)" />
            <span>Disk</span>
            <strong className="mono">{telemetry ? `${diskPct.toFixed(1)}%` : '—'}</strong>
          </div>

          <button
            type="button"
            className="home-stat-pill"
            onClick={() => onSelectTab('settings')}
          >
            <span
              className="home-stat-dot"
              style={{
                background: autoWatchRunning ? 'var(--status-safe)' : 'var(--ink-muted)',
              }}
            />
            <span>{t('telemetryWatch')}</span>
            <strong>{autoWatchRunning ? t('onLabel') : t('offLabel')}</strong>
          </button>
        </div>
      </div>

      {/* Square Symbol Launchpad Grid */}
      <div className="hub-tile-grid" data-tour="home-grid" role="navigation" aria-label={homeCopy.mainMenu}>
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            className="hub-tile"
            data-tour={`tile-${tile.id}`}
            style={
              {
                '--tile-accent': tile.accent,
                '--tile-glow': tile.glow,
                '--tile-border': tile.border,
              } as CSSProperties
            }
            onClick={() => onSelectTab(tile.id)}
          >
            {tile.badge && <span className="hub-tile-badge">{tile.badge}</span>}
            <div className="hub-tile-icon">{tile.icon}</div>
            <div className="hub-tile-text">
              <span className="hub-tile-title">{tile.title}</span>
              <span className="hub-tile-sub">{tile.sub}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Frequent Apps Quick-Launch Strip synced with Command Palette */}
      <div className="home-quick-row">
        <div className="home-quick-apps">
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--ink-secondary)',
              marginRight: 4,
            }}
          >
            <Sparkles size={14} color="var(--accent-primary)" />
            {isEn ? 'Frequent Apps' : 'Sık Kullanılanlar'}
          </span>

          {frequentApps.length === 0 ? (
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              {isEn
                ? 'Pin your go-to apps inside Command Palette.'
                : 'Komut paletinden sık kullandığın uygulamaları sabitle.'}
            </span>
          ) : (
            frequentApps.slice(0, 6).map((app) => {
              const iconSrc = icons[app.id] || app.iconDataUrl;
              return (
                <button
                  key={app.id}
                  type="button"
                  className="home-quick-chip"
                  onClick={() => onLaunchApp(app)}
                >
                  {iconSrc ? (
                    <img src={iconSrc} alt="" />
                  ) : (
                    <span
                      style={{
                        width: 17,
                        height: 17,
                        borderRadius: 4,
                        background: 'var(--accent-primary-dim)',
                        color: 'var(--accent-primary)',
                        fontSize: 9,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {getInitials(app.name)}
                    </span>
                  )}
                  <span>{app.name}</span>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          className="btn btn-sm btn-soft"
          onClick={() => onOpenPalette(true)}
        >
          <Pencil size={12} />
          {isEn ? 'Edit List' : 'Düzenle'}
        </button>
      </div>

      <button
        type="button"
        className="home-version-corner"
        onClick={() => onSelectTab('about')}
        title={isEn ? 'About Kapsül & version info' : 'Kapsül hakkında ve sürüm bilgisi'}
      >
        <span className="home-version-dot" aria-hidden="true" />
        <span>v{__APP_VERSION__}</span>
      </button>
    </div>
  );
}
