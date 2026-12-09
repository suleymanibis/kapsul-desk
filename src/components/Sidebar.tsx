import {
  Activity,
  FolderTree,
  Info,
  LayoutGrid,
  MonitorCog,
  Rocket,
  Settings,
  Trash2,
} from 'lucide-react';
import type { SystemTelemetry } from '@shared/types';
import type { ActiveTab } from './TitleBar';
import { formatBytes } from '../utils/format';
import { useI18n } from '../i18n';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  appCount: number;
  desktopItemCount: number;
  reclaimableBytes: number | null;
  autoWatchRunning: boolean;
  telemetry: SystemTelemetry | null;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  appCount,
  desktopItemCount,
  reclaimableBytes,
  autoWatchRunning,
  telemetry,
}: SidebarProps) {
  const { t } = useI18n();
  const diskUsed = telemetry ? Math.max(0, telemetry.diskTotalBytes - telemetry.diskFreeBytes) : 0;
  const diskPct = telemetry && telemetry.diskTotalBytes > 0 ? Math.round((diskUsed / telemetry.diskTotalBytes) * 100) : 0;

  const ramUsed = telemetry ? Math.max(0, telemetry.totalMemBytes - telemetry.freeMemBytes) : 0;
  const ramPct = telemetry && telemetry.totalMemBytes > 0 ? Math.round((ramUsed / telemetry.totalMemBytes) * 100) : 0;

  return (
    <aside className="sidebar">
      <div>
        <div className="nav-section-label">{t('navModules')}</div>
        <nav className="nav-list">
          <button
            className={`nav-item ${activeTab === 'desktop' ? 'active' : ''}`}
            onClick={() => onSelectTab('desktop')}
          >
            <span className="nav-icon-wrap"><MonitorCog size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabDesktop')}</span>
              <span className="nav-item-sub">{t('tabDesktopSub')}</span>
            </div>
            {desktopItemCount > 0 && <span className="nav-badge">{desktopItemCount}</span>}
          </button>

          <button
            className={`nav-item ${activeTab === 'folder' ? 'active' : ''}`}
            onClick={() => onSelectTab('folder')}
          >
            <span className="nav-icon-wrap"><FolderTree size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabFolder')}</span>
              <span className="nav-item-sub">{t('tabFolderSub')}</span>
            </div>
          </button>

          <button
            className={`nav-item ${activeTab === 'apps' ? 'active' : ''}`}
            onClick={() => onSelectTab('apps')}
          >
            <span className="nav-icon-wrap"><LayoutGrid size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabApps')}</span>
              <span className="nav-item-sub">{t('tabAppsSub')}</span>
            </div>
            {appCount > 0 && <span className="nav-badge">{appCount}</span>}
          </button>

          <button
            className={`nav-item ${activeTab === 'cleaner' ? 'active' : ''}`}
            onClick={() => onSelectTab('cleaner')}
          >
            <span className="nav-icon-wrap"><Trash2 size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabCleaner')}</span>
              <span className="nav-item-sub">{t('tabCleanerSub')}</span>
            </div>
            {reclaimableBytes !== null && reclaimableBytes > 0 && (
              <span className="nav-badge">{formatBytes(reclaimableBytes)}</span>
            )}
          </button>

          <button
            className={`nav-item ${activeTab === 'startup' ? 'active' : ''}`}
            onClick={() => onSelectTab('startup')}
          >
            <span className="nav-icon-wrap"><Rocket size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabStartup')}</span>
              <span className="nav-item-sub">{t('tabStartupSub')}</span>
            </div>
          </button>

          <button
            className={`nav-item ${activeTab === 'usage' ? 'active' : ''}`}
            onClick={() => onSelectTab('usage')}
          >
            <span className="nav-icon-wrap"><Activity size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabUsage')}</span>
              <span className="nav-item-sub">{t('tabUsageSub')}</span>
            </div>
          </button>
        </nav>

        <div className="nav-section-label" style={{ marginTop: 16 }}>
          {t('navSystem')}
        </div>
        <nav className="nav-list">
          <button
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => onSelectTab('settings')}
          >
            <span className="nav-icon-wrap"><Settings size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabSettings')}</span>
              <span className="nav-item-sub">{t('tabSettingsSub')}</span>
            </div>
          </button>

          <button
            className={`nav-item ${activeTab === 'about' ? 'active' : ''}`}
            onClick={() => onSelectTab('about')}
          >
            <span className="nav-icon-wrap"><Info size={15} /></span>
            <div className="nav-item-text">
              <span className="nav-item-title">{t('tabAbout')}</span>
              <span className="nav-item-sub">{t('tabAboutSub')}</span>
            </div>
          </button>
        </nav>
      </div>

      <div className="telemetry-panel">
        <div className="telemetry-head">
          <span>{telemetry?.hostname || 'WINDOWS PC'}</span>
          <span className="telemetry-dot" />
        </div>

        <div className="meter-label" style={{ fontSize: 11 }}>
          <span>{t('telemetryWatch')}</span>
          <strong style={{ color: autoWatchRunning ? 'var(--status-safe)' : 'var(--ink-muted)' }}>
            {autoWatchRunning ? t('onLabel') : t('offLabel')}
          </strong>
        </div>

        <div className="meter-row">
          <div className="meter-label">
            <span>{t('telemetryDisk')}</span>
            <strong>
              {telemetry ? `${formatBytes(telemetry.diskFreeBytes)} ${t('telemetryFree')}` : '—'}
            </strong>
          </div>
          <div className="meter-track">
            <div className="meter-fill" style={{ width: `${diskPct}%` }} />
          </div>
        </div>

        <div className="meter-row">
          <div className="meter-label">
            <span>{t('telemetryRam')}</span>
            <strong>{telemetry ? `${ramPct}%` : '—'}</strong>
          </div>
          <div className="meter-track">
            <div className="meter-fill ram" style={{ width: `${ramPct}%` }} />
          </div>
        </div>
      </div>
    </aside>
  );
}
