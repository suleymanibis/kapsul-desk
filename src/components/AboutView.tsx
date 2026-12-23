import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Download,
  ExternalLink,
  FileDown,
  FolderTree,
  LayoutGrid,
  MonitorCog,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AppLanguage, RuntimeAboutInfo, UpdateState } from '@shared/types';
import { useI18n } from '../i18n';

interface AboutViewUi {
  subtitle: string;
  updateInStore: string;
  openSource: string;
  systemHeading: string;
  versionLabel: string;
  runtimeLabel: string;
  privacyLabel: string;
  privacyValue: string;
  diagBtn: string;
  diagBusy: string;
  diagDesc: string;
  diagSaved: (fileName: string) => string;
  diagFailed: string;
  modDesktopTitle: string;
  modDesktopDesc: string;
  modFolderTitle: string;
  modFolderDesc: string;
  modAppsTitle: string;
  modAppsDesc: string;
  modCleanerTitle: string;
  modCleanerDesc: string;
  modHealthTitle: string;
  modHealthDesc: string;
  modPrivacyTitle: string;
  modPrivacyDesc: string;
}

const UI: Record<AppLanguage, AboutViewUi> = {
  tr: {
    subtitle: 'Windows Masaüstü Komuta Merkezi',
    updateInStore: "Store'da Güncelle",
    openSource: 'Açık Kaynak',
    systemHeading: 'Uygulama Bilgileri',
    versionLabel: 'Sürüm',
    runtimeLabel: 'Altyapı',
    privacyLabel: 'Gizlilik',
    privacyValue: 'Yerel öncelikli · Telemetri yok',
    diagBtn: 'Teşhis Bilgilerini Dışa Aktar',
    diagBusy: 'Hazırlanıyor...',
    diagDesc: 'Hata bildirimleri için kullanıcı adı/dosya yolu içermeyen JSON rapor.',
    diagSaved: (fileName) => `Kaydedildi: ${fileName}`,
    diagFailed: 'Teşhis raporu kaydedilemedi.',
    modDesktopTitle: 'Masaüstü Grupları & Bölgeler',
    modDesktopDesc: 'Cam grup pencereleri, widgetlar ve görsel ikon bölgeleri.',
    modFolderTitle: 'Klasör Düzenleyici',
    modFolderDesc: 'Akıllı kurallar, alt klasör yönetimi ve oto-gözcü.',
    modAppsTitle: 'Uygulamalar & WinGet',
    modAppsDesc: 'Tek tık güncelleme, favoriler ve kaldırma sonrası artık tarama.',
    modCleanerTitle: 'Güvenli Temizlik',
    modCleanerDesc: 'Geri Dönüşüm Kutusu güvencesiyle önbellek ve çift dosya temizliği.',
    modHealthTitle: 'Başlangıç & Sistem Sağlığı',
    modHealthDesc: 'Açılış uygulamaları, canlı kaynak ve tüm disk durum takibi.',
    modPrivacyTitle: 'Yerel & Açık Kaynak',
    modPrivacyDesc: 'Hesap, reklam veya arka plan veri toplama olmadan tamamen cihazında.',
  },
  en: {
    subtitle: 'Windows Desktop Command Center',
    updateInStore: 'Update in Store',
    openSource: 'Open Source',
    systemHeading: 'Application Info',
    versionLabel: 'Version',
    runtimeLabel: 'Runtime',
    privacyLabel: 'Privacy',
    privacyValue: 'Local-first · Zero telemetry',
    diagBtn: 'Export Diagnostics',
    diagBusy: 'Exporting...',
    diagDesc: 'Privacy-safe JSON report (no usernames or personal paths) for bug reports.',
    diagSaved: (fileName) => `Saved: ${fileName}`,
    diagFailed: 'Failed to export diagnostics.',
    modDesktopTitle: 'Desktop Groups & Zones',
    modDesktopDesc: 'Frosted group windows, widgets, and visual icon zones.',
    modFolderTitle: 'Folder Organizer',
    modFolderDesc: 'Smart rules, subfolder tools, and automatic folder watching.',
    modAppsTitle: 'Apps & WinGet',
    modAppsDesc: 'One-click updates, favorites, and post-uninstall leftover scan.',
    modCleanerTitle: 'Safe Disk Cleaner',
    modCleanerDesc: 'Recycle Bin-first cache cleanup and duplicate file analysis.',
    modHealthTitle: 'Startup & System Health',
    modHealthDesc: 'Startup control, live telemetry, and full drive status monitoring.',
    modPrivacyTitle: 'Local & Open Source',
    modPrivacyDesc: 'No accounts, ads, or analytics — everything stays on your PC.',
  },
  de: {
    subtitle: 'Windows-Desktop-Kontrollzentrum',
    updateInStore: 'Im Store aktualisieren',
    openSource: 'Open Source',
    systemHeading: 'App-Informationen',
    versionLabel: 'Version',
    runtimeLabel: 'Laufzeit',
    privacyLabel: 'Datenschutz',
    privacyValue: 'Lokal zuerst · Keine Telemetrie',
    diagBtn: 'Diagnose exportieren',
    diagBusy: 'Wird erstellt...',
    diagDesc: 'Datenschutzfreundlicher JSON-Bericht (ohne Benutzernamen/Pfade) für Fehlerberichte.',
    diagSaved: (fileName) => `Gespeichert: ${fileName}`,
    diagFailed: 'Diagnosebericht konnte nicht gespeichert werden.',
    modDesktopTitle: 'Desktop-Gruppen & Zonen',
    modDesktopDesc: 'Transparente Gruppenfenster, Widgets und visuelle Symbolzonen.',
    modFolderTitle: 'Ordner-Organizer',
    modFolderDesc: 'Regeln, Unterordner-Werkzeuge und automatische Überwachung.',
    modAppsTitle: 'Apps & WinGet',
    modAppsDesc: 'Updates mit einem Klick, Favoriten und Restdaten-Prüfung.',
    modCleanerTitle: 'Sichere Bereinigung',
    modCleanerDesc: 'Papierkorb-geschützte Cache-Bereinigung und Duplikat-Analyse.',
    modHealthTitle: 'Autostart & Systemzustand',
    modHealthDesc: 'Autostart-Steuerung, Live-Ressourcen und alle Laufwerke im Blick.',
    modPrivacyTitle: 'Lokal & Open Source',
    modPrivacyDesc: 'Kein Konto, keine Werbung, keine Telemetrie — alles bleibt lokal.',
  },
  es: {
    subtitle: 'Centro de control de escritorio para Windows',
    updateInStore: 'Actualizar en la Store',
    openSource: 'Código abierto',
    systemHeading: 'Información de la app',
    versionLabel: 'Versión',
    runtimeLabel: 'Entorno',
    privacyLabel: 'Privacidad',
    privacyValue: 'Local primero · Sin telemetría',
    diagBtn: 'Exportar diagnóstico',
    diagBusy: 'Exportando...',
    diagDesc: 'Informe JSON sin datos personales ni rutas para adjuntar en reportes de errores.',
    diagSaved: (fileName) => `Guardado: ${fileName}`,
    diagFailed: 'No se pudo exportar el diagnóstico.',
    modDesktopTitle: 'Grupos y zonas de escritorio',
    modDesktopDesc: 'Ventanas translúcidas, widgets y zonas visuales de iconos.',
    modFolderTitle: 'Organizador de carpetas',
    modFolderDesc: 'Reglas inteligentes, subcarpetas y vigilancia automática.',
    modAppsTitle: 'Apps y WinGet',
    modAppsDesc: 'Actualizaciones en un clic, favoritos y escaneo de restos.',
    modCleanerTitle: 'Limpieza segura',
    modCleanerDesc: 'Limpieza con Papelera de reciclaje y detección de duplicados.',
    modHealthTitle: 'Inicio y salud del sistema',
    modHealthDesc: 'Apps de inicio, métricas en vivo y estado de todos los discos.',
    modPrivacyTitle: 'Local y código abierto',
    modPrivacyDesc: 'Sin cuentas, anuncios ni rastreo: todo se ejecuta en tu PC.',
  },
  fr: {
    subtitle: 'Centre de commande du bureau Windows',
    updateInStore: 'Mettre à jour dans le Store',
    openSource: 'Open source',
    systemHeading: 'Informations',
    versionLabel: 'Version',
    runtimeLabel: 'Moteur',
    privacyLabel: 'Confidentialité',
    privacyValue: 'Local d’abord · Zéro télémétrie',
    diagBtn: 'Exporter le diagnostic',
    diagBusy: 'Export...',
    diagDesc: 'Rapport JSON sans nom d’utilisateur ni chemin personnel pour les rapports de bogue.',
    diagSaved: (fileName) => `Enregistré : ${fileName}`,
    diagFailed: 'Échec de l’export du diagnostic.',
    modDesktopTitle: 'Groupes et zones du bureau',
    modDesktopDesc: 'Fenêtres floutées, widgets et zones visuelles d’icônes.',
    modFolderTitle: 'Organiseur de dossiers',
    modFolderDesc: 'Règles intelligentes, sous-dossiers et surveillance automatique.',
    modAppsTitle: 'Applications et WinGet',
    modAppsDesc: 'Mises à jour en un clic, favoris et analyse des résidus.',
    modCleanerTitle: 'Nettoyage sécurisé',
    modCleanerDesc: 'Nettoyage via la Corbeille et détection de doublons.',
    modHealthTitle: 'Démarrage et santé système',
    modHealthDesc: 'Programmes au démarrage, ressources en direct et état des disques.',
    modPrivacyTitle: 'Local et open source',
    modPrivacyDesc: 'Sans compte, publicité ni suivi — tout reste sur votre PC.',
  },
  pt: {
    subtitle: 'Central de comando da Área de Trabalho do Windows',
    updateInStore: 'Atualizar na Store',
    openSource: 'Código aberto',
    systemHeading: 'Informações do app',
    versionLabel: 'Versão',
    runtimeLabel: 'Ambiente',
    privacyLabel: 'Privacidade',
    privacyValue: 'Local primeiro · Sem telemetria',
    diagBtn: 'Exportar diagnóstico',
    diagBusy: 'Exportando...',
    diagDesc: 'Relatório JSON sem nomes de usuário ou caminhos pessoais para relatos de erro.',
    diagSaved: (fileName) => `Salvo: ${fileName}`,
    diagFailed: 'Falha ao exportar diagnóstico.',
    modDesktopTitle: 'Grupos e zonas da Área de Trabalho',
    modDesktopDesc: 'Janelas translúcidas, widgets e zonas visuais de ícones.',
    modFolderTitle: 'Organizador de pastas',
    modFolderDesc: 'Regras inteligentes, subpastas e monitoramento automático.',
    modAppsTitle: 'Apps e WinGet',
    modAppsDesc: 'Atualizações em um clique, favoritos e verificação de sobras.',
    modCleanerTitle: 'Limpeza segura',
    modCleanerDesc: 'Limpeza via Lixeira e análise de arquivos duplicados.',
    modHealthTitle: 'Inicialização e saúde',
    modHealthDesc: 'Apps de inicialização, recursos ao vivo e status de todos os discos.',
    modPrivacyTitle: 'Local e código aberto',
    modPrivacyDesc: 'Sem conta, anúncios ou rastreamento — tudo fica no seu PC.',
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
  const [exportingDiag, setExportingDiag] = useState(false);
  const [diagNotice, setDiagNotice] = useState<string | null>(null);

  useEffect(() => {
    window.kapsul.about.getInfo().then(setInfo).catch(() => {});
  }, []);

  const handleExportDiagnostics = async () => {
    setExportingDiag(true);
    setDiagNotice(null);
    try {
      const res = await window.kapsul.about.exportDiagnostics();
      if (!res.canceled) {
        if (res.error) {
          setDiagNotice(ui.diagFailed);
        } else if (res.filePath) {
          const leaf = res.filePath.split(/[\\/]/).pop() || res.filePath;
          setDiagNotice(ui.diagSaved(leaf));
        }
      }
    } catch {
      setDiagNotice(ui.diagFailed);
    } finally {
      setExportingDiag(false);
    }
  };

  const openUrl = (url: string) => {
    void window.kapsul.system.openExternal(url);
  };

  const versionText = `v${info?.appVersion || __APP_VERSION__}`;

  const updateStatusText = !updateState
    ? ''
    : updateState.status === 'checking'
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
                  : '';

  const updateTone =
    updateState?.status === 'available' || updateState?.status === 'downloaded'
      ? 'info'
      : updateState?.status === 'up-to-date'
        ? 'safe'
        : updateState?.status === 'error'
          ? 'danger'
          : 'neutral';

  const capabilities = [
    { icon: MonitorCog, title: ui.modDesktopTitle, desc: ui.modDesktopDesc },
    { icon: FolderTree, title: ui.modFolderTitle, desc: ui.modFolderDesc },
    { icon: LayoutGrid, title: ui.modAppsTitle, desc: ui.modAppsDesc },
    { icon: Trash2, title: ui.modCleanerTitle, desc: ui.modCleanerDesc },
    { icon: Activity, title: ui.modHealthTitle, desc: ui.modHealthDesc },
    { icon: ShieldCheck, title: ui.modPrivacyTitle, desc: ui.modPrivacyDesc },
  ];

  const links = [
    {
      label: t('aboutAppPage'),
      host: 'suleymanibis.dev/apps/kapsul',
      url: 'https://suleymanibis.dev/apps/kapsul',
    },
    {
      label: t('aboutGithub'),
      host: 'github.com/suleymanibis/kapsul-desk',
      url: 'https://github.com/suleymanibis/kapsul-desk',
    },
    ...(updateState?.installMode === 'store'
      ? []
      : [
          {
            label: t('aboutReleases'),
            host: 'github.com/.../releases',
            url: 'https://github.com/suleymanibis/kapsul-desk/releases',
          },
        ]),
    {
      label: t('aboutPortfolio'),
      host: 'suleymanibis.dev',
      url: 'https://suleymanibis.dev',
    },
  ];

  return (
    <div className="about-v2-shell">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('aboutHeading')}</h1>
          <p>{t('aboutTagline')}</p>
        </div>
      </div>

      {/* Compact Brand & Update Hero */}
      <div className="about-v2-hero">
        <div className="about-v2-hero-id">
          <div className="brand-mark about-v2-logo">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.95" />
              <rect x="13" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="3" y="13" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="13" y="13" width="8" height="8" rx="4" fill="currentColor" />
            </svg>
          </div>
          <div className="about-v2-brand-copy">
            <div className="about-v2-brand-row">
              <h2>KAPSÜL</h2>
              <span className="pattern-tag mono">{versionText}</span>
            </div>
            <div className="about-v2-subtitle">{ui.subtitle}</div>
            {updateStatusText && (
              <div className={`about-v2-update-status ${updateTone}`}>
                <span className="about-v2-status-dot" />
                <span className="mono">{updateStatusText}</span>
              </div>
            )}
          </div>
        </div>

        <div className="about-v2-hero-actions">
          {updateState?.status === 'available' && updateState.release ? (
            <>
              {updateState.installMode === 'store' ? (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => openUrl('ms-windows-store://pdp/?productid=9NHKP673L85Z')}
                >
                  <ExternalLink size={13} />
                  <span>{ui.updateInStore}</span>
                  <span className="btn-count">v{updateState.release.version}</span>
                </button>
              ) : updateState.release.downloadUrl ? (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void onDownloadUpdate()}
                >
                  <Download size={13} />
                  <span>{t('updateNowBtn')}</span>
                  <span className="btn-count">v{updateState.release.version}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => openUrl(updateState.release!.releaseUrl)}
                >
                  <ExternalLink size={13} />
                  <span>{t('updateOpenReleaseBtn')}</span>
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={onOpenUpdateModal}>
                {t('updateDetailsBtn')}
              </button>
            </>
          ) : updateState?.status === 'downloaded' &&
            updateState.installMode !== 'store' &&
            updateState.release ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void onInstallUpdate()}
            >
              <RotateCcw size={13} />
              <span>{t('updateInstallRestartBtn')}</span>
              <span className="btn-count">v{updateState.release.version}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={
                updateState?.status === 'checking' ||
                updateState?.status === 'downloading' ||
                updateState?.status === 'installing'
              }
              onClick={() => void onCheckUpdates()}
            >
              <RefreshCw size={13} className={updateState?.status === 'checking' ? 'spin' : ''} />
              <span>
                {updateState?.status === 'checking' ? t('updateCheckingBtn') : t('updateCheckBtn')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Balanced 2-Column Content Grid */}
      <div className="about-v2-grid">
        <section className="about-v2-card">
          <div className="about-v2-card-head">
            <h3>{t('aboutCapabilities')}</h3>
          </div>
          <div className="about-v2-cap-list">
            {capabilities.map((cap) => {
              const Icon = cap.icon;
              return (
                <div key={cap.title} className="about-v2-cap-item">
                  <span className="about-v2-cap-icon">
                    <Icon size={15} />
                  </span>
                  <div className="about-v2-cap-copy">
                    <strong>{cap.title}</strong>
                    <span>{cap.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="about-v2-side-col">
          <section className="about-v2-card">
            <div className="about-v2-card-head">
              <h3>{ui.systemHeading}</h3>
            </div>
            <dl className="about-v2-spec-list">
              <div className="about-v2-spec-row">
                <dt>{t('aboutDeveloper')}</dt>
                <dd>Süleyman İbiş</dd>
              </div>
              <div className="about-v2-spec-row">
                <dt>{t('aboutLicense')}</dt>
                <dd>MIT · {ui.openSource}</dd>
              </div>
              <div className="about-v2-spec-row">
                <dt>{ui.versionLabel}</dt>
                <dd className="mono">{versionText}</dd>
              </div>
              <div className="about-v2-spec-row">
                <dt>{ui.runtimeLabel}</dt>
                <dd className="mono">
                  {info
                    ? `${info.electronVersion} · ${info.chromeVersion} · ${info.nodeVersion}`
                    : '—'}
                </dd>
              </div>
              <div className="about-v2-spec-row">
                <dt>{ui.privacyLabel}</dt>
                <dd>{ui.privacyValue}</dd>
              </div>
            </dl>
            <div
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <button
                type="button"
                className="btn btn-sm"
                disabled={exportingDiag}
                onClick={() => void handleExportDiagnostics()}
                style={{ alignSelf: 'flex-start' }}
              >
                <FileDown size={13} />
                <span>{exportingDiag ? ui.diagBusy : ui.diagBtn}</span>
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                {diagNotice ?? ui.diagDesc}
              </span>
            </div>
          </section>

          <section className="about-v2-card">
            <div className="about-v2-card-head">
              <h3>{t('aboutLinks')}</h3>
            </div>
            <div className="about-v2-link-list">
              {links.map((item) => (
                <button
                  key={item.url}
                  type="button"
                  className="about-v2-link-row"
                  onClick={() => openUrl(item.url)}
                >
                  <div className="about-v2-link-copy">
                    <strong>{item.label}</strong>
                    <span className="mono">{item.host}</span>
                  </div>
                  <ArrowUpRight size={14} className="about-v2-link-arrow" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
