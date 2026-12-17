import { useMemo, useState } from 'react';
import {
  Disc,
  FolderOpen,
  HardDrive,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Usb,
} from 'lucide-react';
import type { AppLanguage, SystemDriveInfo, SystemDriveType } from '@shared/types';
import { useI18n } from '../i18n';
import { formatBytes } from '../utils/format';

interface DiskRailProps {
  drives: SystemDriveInfo[];
  loading: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onRefresh: () => Promise<void>;
  onOpenDrive: (mount: string) => void;
}

interface DiskRailUi {
  heading: string;
  refreshTitle: string;
  collapseTitle: string;
  expandTitle: string;
  freeLabel: string;
  usedOfLabel: (used: string, total: string) => string;
  totalFreeLabel: string;
  systemBadge: string;
  openDriveTitle: (letter: string) => string;
  emptyLabel: string;
  defaultLabel: Record<SystemDriveType, string>;
}

const UI: Record<AppLanguage, DiskRailUi> = {
  tr: {
    heading: 'Diskler',
    refreshTitle: 'Disk durumunu yenile',
    collapseTitle: 'Disk panelini daralt',
    expandTitle: 'Disk panelini genişlet',
    freeLabel: 'boş',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Toplam boş',
    systemBadge: 'Sistem',
    openDriveTitle: (l) => `${l} sürücüsünü Gezginde aç`,
    emptyLabel: 'Disk okunuyor…',
    defaultLabel: {
      fixed: 'Yerel Disk',
      removable: 'Çıkarılabilir',
      network: 'Ağ Sürücüsü',
      cdrom: 'Optik Sürücü',
      other: 'Sürücü',
    },
  },
  en: {
    heading: 'Drives',
    refreshTitle: 'Refresh drive status',
    collapseTitle: 'Collapse drives panel',
    expandTitle: 'Expand drives panel',
    freeLabel: 'free',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Total free',
    systemBadge: 'System',
    openDriveTitle: (l) => `Open ${l} in Explorer`,
    emptyLabel: 'Reading drives…',
    defaultLabel: {
      fixed: 'Local Disk',
      removable: 'Removable',
      network: 'Network Drive',
      cdrom: 'Optical Drive',
      other: 'Drive',
    },
  },
  de: {
    heading: 'Laufwerke',
    refreshTitle: 'Laufwerksstatus aktualisieren',
    collapseTitle: 'Laufwerksleiste einklappen',
    expandTitle: 'Laufwerksleiste ausklappen',
    freeLabel: 'frei',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Gesamt frei',
    systemBadge: 'System',
    openDriveTitle: (l) => `${l} im Explorer öffnen`,
    emptyLabel: 'Laufwerke werden geladen…',
    defaultLabel: {
      fixed: 'Lokaler Datenträger',
      removable: 'Wechseldatenträger',
      network: 'Netzlaufwerk',
      cdrom: 'Optisches Laufwerk',
      other: 'Laufwerk',
    },
  },
  es: {
    heading: 'Discos',
    refreshTitle: 'Actualizar estado de discos',
    collapseTitle: 'Contraer panel de discos',
    expandTitle: 'Expandir panel de discos',
    freeLabel: 'libre',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Total libre',
    systemBadge: 'Sistema',
    openDriveTitle: (l) => `Abrir ${l} en el Explorador`,
    emptyLabel: 'Leyendo discos…',
    defaultLabel: {
      fixed: 'Disco local',
      removable: 'Extraíble',
      network: 'Unidad de red',
      cdrom: 'Unidad óptica',
      other: 'Unidad',
    },
  },
  fr: {
    heading: 'Disques',
    refreshTitle: 'Actualiser l’état des disques',
    collapseTitle: 'Réduire le panneau des disques',
    expandTitle: 'Agrandir le panneau des disques',
    freeLabel: 'libre',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Total libre',
    systemBadge: 'Système',
    openDriveTitle: (l) => `Ouvrir ${l} dans l’Explorateur`,
    emptyLabel: 'Lecture des disques…',
    defaultLabel: {
      fixed: 'Disque local',
      removable: 'Amovible',
      network: 'Lecteur réseau',
      cdrom: 'Lecteur optique',
      other: 'Lecteur',
    },
  },
  pt: {
    heading: 'Discos',
    refreshTitle: 'Atualizar status dos discos',
    collapseTitle: 'Recolher painel de discos',
    expandTitle: 'Expandir painel de discos',
    freeLabel: 'livre',
    usedOfLabel: (u, t) => `${u} / ${t}`,
    totalFreeLabel: 'Total livre',
    systemBadge: 'Sistema',
    openDriveTitle: (l) => `Abrir ${l} no Explorador`,
    emptyLabel: 'Lendo discos…',
    defaultLabel: {
      fixed: 'Disco local',
      removable: 'Removível',
      network: 'Unidade de rede',
      cdrom: 'Unidade óptica',
      other: 'Unidade',
    },
  },
};

function DriveGlyph({ type, size = 13 }: { type: SystemDriveType; size?: number }) {
  if (type === 'removable') return <Usb size={size} />;
  if (type === 'network') return <Network size={size} />;
  if (type === 'cdrom') return <Disc size={size} />;
  return <HardDrive size={size} />;
}

function getToneClass(usedPct: number): 'ok' | 'warn' | 'danger' {
  if (usedPct >= 90) return 'danger';
  if (usedPct >= 75) return 'warn';
  return 'ok';
}

export function DiskRail({
  drives,
  loading,
  collapsed,
  onToggleCollapse,
  onRefresh,
  onOpenDrive,
}: DiskRailProps) {
  const { lang } = useI18n();
  const ui = UI[lang];
  const [refreshing, setRefreshing] = useState(false);

  const totals = useMemo(() => {
    let total = 0;
    let free = 0;
    for (const d of drives) {
      total += d.totalBytes;
      free += d.freeBytes;
    }
    return { total, free };
  }, [drives]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const isSpinning = loading || refreshing;

  return (
    <aside
      className={`disk-rail ${collapsed ? 'collapsed' : ''}`}
      data-tour="disk-rail"
      aria-label={ui.heading}
    >
      <div className="disk-rail-head">
        {!collapsed && (
          <div className="disk-rail-title">
            <HardDrive size={13} />
            <span>{ui.heading}</span>
            {drives.length > 0 && <span className="disk-rail-count mono">{drives.length}</span>}
          </div>
        )}
        <div className="disk-rail-head-actions">
          {!collapsed && (
            <button
              type="button"
              className="disk-rail-icon-btn"
              onClick={() => void handleRefresh()}
              disabled={isSpinning}
              title={ui.refreshTitle}
              aria-label={ui.refreshTitle}
            >
              <RefreshCw size={12} className={isSpinning ? 'spin' : ''} />
            </button>
          )}
          <button
            type="button"
            className="disk-rail-icon-btn"
            onClick={onToggleCollapse}
            title={collapsed ? ui.expandTitle : ui.collapseTitle}
            aria-label={collapsed ? ui.expandTitle : ui.collapseTitle}
          >
            {collapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
          </button>
        </div>
      </div>

      <div className="disk-rail-list">
        {drives.length === 0 ? (
          !collapsed && <div className="disk-rail-empty">{ui.emptyLabel}</div>
        ) : collapsed ? (
          drives.map((d) => {
            const tone = getToneClass(d.usedPct);
            const displayLabel = d.label || ui.defaultLabel[d.driveType];
            return (
              <button
                key={d.letter}
                type="button"
                className="disk-rail-mini"
                onClick={() => onOpenDrive(d.mount)}
                title={`${d.letter} ${displayLabel} · ${formatBytes(d.freeBytes)} ${ui.freeLabel} (${d.usedPct}%)`}
              >
                <span className="disk-rail-mini-letter mono">{d.letter.replace(':', '')}</span>
                <span className="disk-rail-mini-bar">
                  <span className={`disk-rail-bar-fill ${tone}`} style={{ width: `${d.usedPct}%` }} />
                </span>
              </button>
            );
          })
        ) : (
          drives.map((d) => {
            const tone = getToneClass(d.usedPct);
            const displayLabel = d.label || (d.isSystem ? ui.systemBadge : ui.defaultLabel[d.driveType]);
            return (
              <button
                key={d.letter}
                type="button"
                className="disk-rail-card"
                onClick={() => onOpenDrive(d.mount)}
                title={ui.openDriveTitle(d.letter)}
              >
                <div className="disk-rail-card-top">
                  <div className="disk-rail-card-id">
                    <span className="disk-rail-glyph">
                      <DriveGlyph type={d.driveType} size={13} />
                    </span>
                    <span className="disk-rail-letter mono">{d.letter}</span>
                    <span className="disk-rail-label">{displayLabel}</span>
                  </div>
                  <FolderOpen size={11} className="disk-rail-open-ic" />
                </div>

                <div className="disk-rail-bar-track">
                  <div
                    className={`disk-rail-bar-fill ${tone}`}
                    style={{ width: `${Math.min(100, Math.max(2, d.usedPct))}%` }}
                  />
                </div>

                <div className="disk-rail-card-meta">
                  <span className="disk-rail-free">
                    <strong className="mono">{formatBytes(d.freeBytes)}</strong> {ui.freeLabel}
                  </span>
                  <span className={`disk-rail-pct mono ${tone}`}>{d.usedPct}%</span>
                </div>

                <div className="disk-rail-card-sub mono">
                  {ui.usedOfLabel(formatBytes(d.usedBytes), formatBytes(d.totalBytes))}
                </div>
              </button>
            );
          })
        )}
      </div>

      {!collapsed && drives.length > 0 && totals.total > 0 && (
        <div className="disk-rail-foot">
          <span>{ui.totalFreeLabel}</span>
          <strong className="mono">
            {formatBytes(totals.free)} / {formatBytes(totals.total)}
          </strong>
        </div>
      )}
    </aside>
  );
}
