import { FolderTree, LayoutGrid, MonitorCog, Trash2 } from 'lucide-react';
import type { SystemTelemetry } from '@shared/types';
import type { ActiveTab } from './TitleBar';
import { formatBytes } from '../utils/format';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  appCount: number;
  desktopItemCount: number;
  reclaimableBytes: number | null;
  telemetry: SystemTelemetry | null;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  appCount,
  desktopItemCount,
  reclaimableBytes,
  telemetry,
}: SidebarProps) {
  const diskUsed = telemetry ? Math.max(0, telemetry.diskTotalBytes - telemetry.diskFreeBytes) : 0;
  const diskPct = telemetry && telemetry.diskTotalBytes > 0 ? Math.round((diskUsed / telemetry.diskTotalBytes) * 100) : 0;

  const ramUsed = telemetry ? Math.max(0, telemetry.totalMemBytes - telemetry.freeMemBytes) : 0;
  const ramPct = telemetry && telemetry.totalMemBytes > 0 ? Math.round((ramUsed / telemetry.totalMemBytes) * 100) : 0;

  return (
    <aside className="sidebar">
      <div>
        <div className="nav-section-label">Komuta Modülleri</div>
        <nav className="nav-list">
          <button
            className={`nav-item ${activeTab === 'apps' ? 'active' : ''}`}
            onClick={() => onSelectTab('apps')}
          >
            <LayoutGrid size={17} />
            <div className="nav-item-text">
              <span className="nav-item-title">Uygulamalar</span>
              <span className="nav-item-sub">Kategorili katalog & oyunlar</span>
            </div>
            {appCount > 0 && <span className="nav-badge">{appCount}</span>}
          </button>

          <button
            className={`nav-item ${activeTab === 'desktop' ? 'active' : ''}`}
            onClick={() => onSelectTab('desktop')}
          >
            <MonitorCog size={17} />
            <div className="nav-item-text">
              <span className="nav-item-title">Masaüstü Düzeni</span>
              <span className="nav-item-sub">Hazır pattern & önizleme</span>
            </div>
            {desktopItemCount > 0 && <span className="nav-badge">{desktopItemCount}</span>}
          </button>

          <button
            className={`nav-item ${activeTab === 'folder' ? 'active' : ''}`}
            onClick={() => onSelectTab('folder')}
          >
            <FolderTree size={17} />
            <div className="nav-item-text">
              <span className="nav-item-title">Klasör Kategorile</span>
              <span className="nav-item-sub">Herhangi bir klasörü düzenle</span>
            </div>
          </button>

          <button
            className={`nav-item ${activeTab === 'cleaner' ? 'active' : ''}`}
            onClick={() => onSelectTab('cleaner')}
          >
            <Trash2 size={17} />
            <div className="nav-item-text">
              <span className="nav-item-title">Gereksiz Temizle</span>
              <span className="nav-item-sub">Temp, önbellek & çöp tarama</span>
            </div>
            {reclaimableBytes !== null && reclaimableBytes > 0 && (
              <span className="nav-badge">{formatBytes(reclaimableBytes)}</span>
            )}
          </button>
        </nav>
      </div>

      <div className="telemetry-panel">
        <div className="telemetry-head">
          <span>{telemetry?.hostname || 'WINDOWS PC'}</span>
          <span className="telemetry-dot" title="Sistem aktif" />
        </div>

        <div className="meter-row">
          <div className="meter-label">
            <span>Sistem Diski</span>
            <strong>
              {telemetry ? `${formatBytes(telemetry.diskFreeBytes)} boş` : '—'}
            </strong>
          </div>
          <div className="meter-track">
            <div className="meter-fill" style={{ width: `${diskPct}%` }} />
          </div>
        </div>

        <div className="meter-row">
          <div className="meter-label">
            <span>Bellek (RAM)</span>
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
