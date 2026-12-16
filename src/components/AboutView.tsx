import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FolderTree,
  Globe,
  LayoutGrid,
  MonitorCog,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { AppLanguage, RuntimeAboutInfo, UpdateState } from '@shared/types';
import { useI18n } from '../i18n';

const UI: Record<
  AppLanguage,
  {
    subtitle: string;
    updateInStore: string;
    openSource: string;
  }
> = {
  tr: {
    subtitle: 'Windows Masaüstü Komuta Merkezi',
    updateInStore: "Store'da Güncelle",
    openSource: 'Açık Kaynak',
  },
  en: {
    subtitle: 'Windows Desktop Command Center',
    updateInStore: 'Update in Store',
    openSource: 'Open Source',
  },
  de: {
    subtitle: 'Windows-Desktop-Kontrollzentrum',
    updateInStore: 'Im Store aktualisieren',
    openSource: 'Open Source',
  },
  es: {
    subtitle: 'Centro de control de escritorio para Windows',
    updateInStore: 'Actualizar en la Store',
    openSource: 'Código abierto',
  },
  fr: {
    subtitle: 'Centre de commande du bureau Windows',
    updateInStore: 'Mettre à jour dans le Store',
    openSource: 'Open source',
  },
  pt: {
    subtitle: 'Central de comando da Área de Trabalho do Windows',
    updateInStore: 'Atualizar na Store',
    openSource: 'Código aberto',
  },
};

interface AboutViewProps {
  updateState: UpdateState | null;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onOpenUpdateModal: () => void;
}

export function AboutView({
  updateState,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onOpenUpdateModal,
}: AboutViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [info, setInfo] = useState<RuntimeAboutInfo | null>(null);

  useEffect(() => {
    window.kapsul.about.getInfo().then(setInfo).catch(() => {});
  }, []);

  const openUrl = (url: string) => {
    void window.kapsul.system.openExternal(url);
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('aboutHeading')}</h1>
          <p>{t('aboutTagline')}</p>
        </div>
      </div>

      {/* Brand Hero */}
      <div className="panel about-hero">
        <div className="about-hero-left">
          <div className="brand-mark" style={{ width: 52, height: 52, borderRadius: 14 }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.95" />
              <rect x="13" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="3" y="13" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="13" y="13" width="8" height="8" rx="4" fill="currentColor" />
            </svg>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 24 }}>
                KAPSÜL
              </h2>
              <span className="pattern-tag">v{info?.appVersion || __APP_VERSION__}</span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 4 }}>
              {ui.subtitle}
            </div>
            {updateState && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 4 }}>
                {updateState.status === 'checking'
                  ? t('updateCheckingBtn')
                  : updateState.status === 'available' && updateState.release
                    ? `${t('updateStatusAvailable')} · v${updateState.release.version}`
                    : updateState.status === 'downloading'
                      ? `${t('updateStatusDownloading')} ${updateState.percent}%`
                      : updateState.status === 'downloaded' && updateState.release
                        ? `${t('updateStatusDownloaded')} · v${updateState.release.version}`
                        : updateState.status === 'up-to-date' && updateState.pendingStoreVersion
                          ? `v${updateState.pendingStoreVersion} · ${t('updateStorePendingPill')}`
                          : updateState.status === 'up-to-date'
                            ? t('updateStatusUpToDate')
                            : updateState.status === 'error'
                              ? `${t('updateStatusError')}${updateState.errorMessage ? `: ${updateState.errorMessage}` : ''}`
                              : ''}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {updateState?.status === 'available' && updateState.release ? (
            <>
              {updateState.installMode === 'store' ? (
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => openUrl('ms-windows-store://pdp/?productid=9NHKP673L85Z')}
                >
                  <ExternalLink size={13} />
                  {ui.updateInStore}
                  <span className="btn-count">v{updateState.release.version}</span>
                </button>
              ) : updateState.release.downloadUrl ? (
                <button className="btn btn-sm btn-primary" onClick={() => void onDownloadUpdate()}>
                  <Download size={13} />
                  {t('updateNowBtn')}
                  <span className="btn-count">v{updateState.release.version}</span>
                </button>
              ) : (
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => openUrl(updateState.release!.releaseUrl)}
                >
                  <ExternalLink size={13} />
                  {t('updateOpenReleaseBtn')}
                </button>
              )}
              <button className="btn btn-sm" onClick={onOpenUpdateModal}>
                {t('updateDetailsBtn')}
              </button>
            </>
          ) : updateState?.status === 'downloaded' && updateState.release ? (
            <button className="btn btn-sm btn-primary" onClick={() => void onInstallUpdate()}>
              <RotateCcw size={13} />
              {t('updateInstallRestartBtn')}
              <span className="btn-count">v{updateState.release.version}</span>
            </button>
          ) : (
            <button
              className="btn btn-sm"
              disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
              onClick={() => void onCheckUpdates()}
            >
              <RefreshCw size={13} className={updateState?.status === 'checking' ? 'spin' : ''} />
              {updateState?.status === 'checking' ? t('updateCheckingBtn') : t('updateCheckBtn')}
            </button>
          )}
          <button
            className="btn btn-sm btn-primary"
            onClick={() => openUrl('https://suleymanibis.dev/apps/kapsul')}
          >
            <Globe size={13} />
            suleymanibis.dev
          </button>
          <button
            className="btn btn-sm"
            onClick={() => openUrl('https://github.com/suleymanibis/kapsul-desk')}
          >
            <ExternalLink size={13} />
            GitHub
          </button>
        </div>
      </div>

      {/* Metadata Strip */}
      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">{t('aboutDeveloper')}</span>
          <span className="kpi-value" style={{ fontSize: 18 }}>
            Süleyman İbiş
          </span>
          <span className="kpi-sub">suleymanibis.dev</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('aboutLicense')}</span>
          <span className="kpi-value" style={{ fontSize: 18 }}>
            MIT
          </span>
          <span className="kpi-sub">{ui.openSource}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Electron / Chrome</span>
          <span className="kpi-value mono" style={{ fontSize: 16 }}>
            {info ? `v${info.electronVersion}` : '—'}
          </span>
          <span className="kpi-sub mono">
            {info ? `Chromium ${info.chromeVersion.split('.')[0]}` : '—'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Node.js</span>
          <span className="kpi-value mono" style={{ fontSize: 16 }}>
            {info ? `v${info.nodeVersion}` : '—'}
          </span>
          <span className="kpi-sub">Win32 IFolderView2 COM</span>
        </div>
      </div>

      {/* Core Modules */}
      <div className="panel">
        <div className="panel-head">
          <h3>{t('aboutCapabilities')}</h3>
        </div>
        <div className="about-modules-grid">
          <div className="about-mod-card">
            <LayoutGrid size={18} color="#38bdf8" />
            <strong>{t('titleApps')}</strong>
            <span>{t('appsDesc')}</span>
          </div>
          <div className="about-mod-card">
            <MonitorCog size={18} color="#f59e0b" />
            <strong>{t('titleDesktop')}</strong>
            <span>{t('desktopDescZones')}</span>
          </div>
          <div className="about-mod-card">
            <FolderTree size={18} color="#34d399" />
            <strong>{t('titleFolder')}</strong>
            <span>{t('folderDesc')}</span>
          </div>
          <div className="about-mod-card">
            <Trash2 size={18} color="#f43f5e" />
            <strong>{t('titleCleaner')}</strong>
            <span>{t('cleanerDesc')}</span>
          </div>
        </div>
      </div>

      {/* Links */}
      <div className="panel">
        <div className="panel-head">
          <h3>{t('aboutLinks')}</h3>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={() => openUrl('https://suleymanibis.dev')}>
            <ExternalLink size={13} />
            {t('aboutPortfolio')}
          </button>
          <button className="btn btn-sm" onClick={() => openUrl('https://suleymanibis.dev/apps/kapsul')}>
            <ExternalLink size={13} />
            {t('aboutAppPage')}
          </button>
          <button className="btn btn-sm" onClick={() => openUrl('https://github.com/suleymanibis/kapsul-desk')}>
            <ExternalLink size={13} />
            {t('aboutGithub')}
          </button>
          <button
            className="btn btn-sm"
            onClick={() => openUrl('https://github.com/suleymanibis/kapsul-desk/releases')}
          >
            <ExternalLink size={13} />
            {t('aboutReleases')}
          </button>
        </div>
      </div>
    </div>
  );
}
