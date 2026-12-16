import { useEffect, useState, type ReactNode } from 'react';
import {
  BellRing,
  Command,
  Compass,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDriveDownload,
  HardDriveUpload,
  Lock,
  Monitor,
  Moon,
  Palette,
  Power,
  Radar,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  LANGUAGE_META,
  SUPPORTED_LANGUAGES,
  type AntiScrambleStatus,
  type AppLanguage,
  type AppSettings,
  type AppTheme,
  type AutoLaunchStatus,
  type AutoWatchStatus,
  type FolderAutoWatchMode,
  type FolderAutoWatchStatus,
  type UpdateState,
  type UptimeAlertStatus,
} from '@shared/types';
import { getLocaleTag, useI18n } from '../i18n';
import { formatRelativeTime } from '../utils/format';

const UI: Record<
  AppLanguage,
  {
    removeFolder: string;
    maxFoldersAllowed: (max: number) => string;
    addFolderCount: (cur: number, max: number) => string;
    uptimeHeading: string;
    uptimeDesc: string;
    uptimeToggle: string;
    uptimeCurrent: (hours: number, minutes: number) => string;
    uptimeTest: string;
    uptimeThreshold: string;
    uptimeTotal: string;
    uptimeInterval: string;
    startupBlockedNote: string;
    openStartupSettings: string;
    startupStoreRegistered: string;
    startupRegistered: string;
    updateInStore: string;
    startTour: string;
  }
> = {
  tr: {
    removeFolder: 'Klasörü kaldır',
    maxFoldersAllowed: (max) => `En fazla ${max} klasör izlenebilir.`,
    addFolderCount: (cur, max) => `Klasör Ekle (${cur}/${max})`,
    uptimeHeading: 'Bilgisayar Açık Kalma Bildirimleri',
    uptimeDesc:
      'Bilgisayar belirlediğin süreden uzun açık kaldığında ilk bildirimi gönderir, ardından seçtiğin aralıkla hatırlatır.',
    uptimeToggle: 'Bilgisayar açık kalma hatırlatmalarını aç',
    uptimeCurrent: (h, m) => `Şu an açık: ${h} sa ${m} dk`,
    uptimeTest: 'Test Et',
    uptimeThreshold: 'Eşik süresi (saat)',
    uptimeTotal: 'Toplam bildirim sayısı',
    uptimeInterval: 'Bildirim aralığı (dakika)',
    startupBlockedNote:
      'Windows Başlangıç Uygulamaları şu an Kapsül otomatik açılışını engelliyor. Etkinleştirmek için Windows Ayarları üzerinden aç.',
    openStartupSettings: 'Windows Başlangıç Ayarlarını Aç',
    startupStoreRegistered: 'Windows Başlangıç Görevi (Microsoft Store) ile kayıtlı.',
    startupRegistered: 'Windows başlangıcına onaylı olarak kayıtlı.',
    updateInStore: "Microsoft Store'da Güncelle",
    startTour: 'Rehber Turunu Başlat',
  },
  en: {
    removeFolder: 'Remove folder',
    maxFoldersAllowed: (max) => `Maximum ${max} folders allowed.`,
    addFolderCount: (cur, max) => `Add Folder (${cur}/${max})`,
    uptimeHeading: 'PC Uptime Notifications',
    uptimeDesc:
      'Send a reminder when your PC stays powered on past your threshold, then repeat at your chosen interval.',
    uptimeToggle: 'Enable PC uptime reminders',
    uptimeCurrent: (h, m) => `Current uptime: ${h}h ${m}m`,
    uptimeTest: 'Test',
    uptimeThreshold: 'Uptime threshold (hours)',
    uptimeTotal: 'Total notifications',
    uptimeInterval: 'Interval (minutes)',
    startupBlockedNote:
      'Windows Startup Apps currently blocks Kapsül from auto-starting. Enable it in Windows Settings to allow launch at login.',
    openStartupSettings: 'Open Windows Startup Settings',
    startupStoreRegistered: 'Registered via Windows Startup Task (Microsoft Store).',
    startupRegistered: 'Registered in Windows Startup (approved).',
    updateInStore: 'Update in Microsoft Store',
    startTour: 'Start Guided Tour',
  },
  de: {
    removeFolder: 'Ordner entfernen',
    maxFoldersAllowed: (max) => `Maximal ${max} Ordner zulässig.`,
    addFolderCount: (cur, max) => `Ordner hinzufügen (${cur}/${max})`,
    uptimeHeading: 'PC-Laufzeitbenachrichtigungen',
    uptimeDesc:
      'Sendet eine Erinnerung, wenn Ihr PC länger als festgelegt eingeschaltet bleibt, und wiederholt sie im gewählten Intervall.',
    uptimeToggle: 'PC-Laufzeiterinnerungen aktivieren',
    uptimeCurrent: (h, m) => `Aktuelle Laufzeit: ${h} Std. ${m} Min.`,
    uptimeTest: 'Testen',
    uptimeThreshold: 'Schwellenwert (Stunden)',
    uptimeTotal: 'Benachrichtigungen gesamt',
    uptimeInterval: 'Intervall (Minuten)',
    startupBlockedNote:
      'Windows-Autostart-Apps blockiert derzeit den automatischen Start von Kapsül. Aktivieren Sie ihn in den Windows-Einstellungen.',
    openStartupSettings: 'Windows-Autostart-Einstellungen öffnen',
    startupStoreRegistered: 'Über Windows-Autostart-Aufgabe (Microsoft Store) registriert.',
    startupRegistered: 'Im Windows-Autostart registriert (genehmigt).',
    updateInStore: 'Im Microsoft Store aktualisieren',
    startTour: 'Einführungstour starten',
  },
  es: {
    removeFolder: 'Quitar carpeta',
    maxFoldersAllowed: (max) => `Se permiten como máximo ${max} carpetas.`,
    addFolderCount: (cur, max) => `Añadir carpeta (${cur}/${max})`,
    uptimeHeading: 'Notificaciones de tiempo encendido',
    uptimeDesc:
      'Envía un recordatorio cuando el equipo supera el límite de tiempo encendido y lo repite en el intervalo elegido.',
    uptimeToggle: 'Activar recordatorios de tiempo encendido',
    uptimeCurrent: (h, m) => `Tiempo encendido: ${h} h ${m} min`,
    uptimeTest: 'Probar',
    uptimeThreshold: 'Umbral de tiempo (horas)',
    uptimeTotal: 'Notificaciones totales',
    uptimeInterval: 'Intervalo (minutos)',
    startupBlockedNote:
      'Aplicaciones de inicio de Windows bloquea actualmente el inicio automático de Kapsül. Actívalo en Configuración de Windows.',
    openStartupSettings: 'Abrir Configuración de inicio de Windows',
    startupStoreRegistered: 'Registrado mediante tarea de inicio de Windows (Microsoft Store).',
    startupRegistered: 'Registrado en el inicio de Windows (aprobado).',
    updateInStore: 'Actualizar en Microsoft Store',
    startTour: 'Iniciar recorrido guiado',
  },
  fr: {
    removeFolder: 'Retirer le dossier',
    maxFoldersAllowed: (max) => `Maximum ${max} dossiers autorisés.`,
    addFolderCount: (cur, max) => `Ajouter un dossier (${cur}/${max})`,
    uptimeHeading: 'Notifications de temps de fonctionnement',
    uptimeDesc:
      'Envoie un rappel lorsque votre PC reste allumé au-delà du seuil, puis le répète selon l’intervalle choisi.',
    uptimeToggle: 'Activer les rappels de temps de fonctionnement',
    uptimeCurrent: (h, m) => `Durée actuelle : ${h} h ${m} min`,
    uptimeTest: 'Tester',
    uptimeThreshold: 'Seuil de durée (heures)',
    uptimeTotal: 'Nombre total de notifications',
    uptimeInterval: 'Intervalle (minutes)',
    startupBlockedNote:
      'Applications au démarrage de Windows bloque actuellement le lancement automatique de Kapsül. Activez-le dans les Paramètres Windows.',
    openStartupSettings: 'Ouvrir les paramètres de démarrage Windows',
    startupStoreRegistered: 'Enregistré via la tâche de démarrage Windows (Microsoft Store).',
    startupRegistered: 'Enregistré au démarrage de Windows (approuvé).',
    updateInStore: 'Mettre à jour dans le Microsoft Store',
    startTour: 'Lancer la visite guidée',
  },
  pt: {
    removeFolder: 'Remover pasta',
    maxFoldersAllowed: (max) => `Máximo de ${max} pastas permitido.`,
    addFolderCount: (cur, max) => `Adicionar pasta (${cur}/${max})`,
    uptimeHeading: 'Notificações de tempo ligado do PC',
    uptimeDesc:
      'Envia um lembrete quando o PC permanece ligado além do limite e repete no intervalo escolhido.',
    uptimeToggle: 'Ativar lembretes de tempo ligado',
    uptimeCurrent: (h, m) => `Tempo ligado: ${h}h ${m}min`,
    uptimeTest: 'Testar',
    uptimeThreshold: 'Limite de tempo (horas)',
    uptimeTotal: 'Total de notificações',
    uptimeInterval: 'Intervalo (minutos)',
    startupBlockedNote:
      'Os Aplicativos de Inicialização do Windows bloqueiam o início automático do Kapsül. Ative-o nas Configurações do Windows.',
    openStartupSettings: 'Abrir Configurações de Inicialização do Windows',
    startupStoreRegistered: 'Registrado via Tarefa de Inicialização do Windows (Microsoft Store).',
    startupRegistered: 'Registrado na Inicialização do Windows (aprovado).',
    updateInStore: 'Atualizar na Microsoft Store',
    startTour: 'Iniciar tour guiado',
  },
};

interface SettingsViewProps {
  settings: AppSettings;
  watchStatus: AutoWatchStatus | null;
  folderWatchStatus: FolderAutoWatchStatus | null;
  antiScrambleStatus: AntiScrambleStatus | null;
  updateState: UpdateState | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRestoreIconsNow: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: () => Promise<void>;
  onResetOverrides: () => Promise<void>;
  onClearHistory: () => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onOpenUpdateModal: () => void;
  onStartTour?: () => void;
}

export function SettingsView({
  settings,
  watchStatus,
  folderWatchStatus,
  antiScrambleStatus,
  updateState,
  onUpdateSettings,
  onRestoreIconsNow,
  onExportBackup,
  onImportBackup,
  onResetOverrides,
  onClearHistory,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onOpenUpdateModal,
  onStartTour,
}: SettingsViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [autoLaunchStatus, setAutoLaunchStatus] = useState<AutoLaunchStatus | null>(null);
  const [uptimeStatus, setUptimeStatus] = useState<UptimeAlertStatus | null>(null);

  useEffect(() => {
    let active = true;
    window.kapsul.uptime
      ?.status()
      .then((res) => {
        if (active) setUptimeStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    settings.uptimeAlertsEnabled,
    settings.uptimeThresholdHours,
    settings.uptimeMaxNotifications,
    settings.uptimeIntervalMinutes,
  ]);

  useEffect(() => {
    let active = true;
    window.kapsul.settings
      .getAutoLaunchStatus?.()
      .then((res) => {
        if (active) setAutoLaunchStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [settings.launchAtStartup]);

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('settingsHeading')}</h1>
          <p>{t('settingsDesc')}</p>
        </div>
      </div>

      {/* Appearance & Theme */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Palette size={16} color="var(--accent-primary)" />
            <h3>{t('secTheme')}</h3>
          </div>
          <div className="segmented">
            {(
              [
                { id: 'dark', label: t('themeDark'), icon: <Moon size={13} /> },
                { id: 'light', label: t('themeLight'), icon: <Sun size={13} /> },
                { id: 'system', label: t('themeSystem'), icon: <Monitor size={13} /> },
              ] as Array<{ id: AppTheme; label: string; icon: ReactNode }>
            ).map((opt) => (
              <button
                key={opt.id}
                className={(settings.theme || 'dark') === opt.id ? 'active' : ''}
                onClick={() => void onUpdateSettings({ theme: opt.id })}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secThemeDesc')}
        </p>
      </div>

      {/* Language */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={16} color="var(--accent-amber)" />
            <h3>{t('secLanguage')}</h3>
          </div>
          <div className="segmented" style={{ flexWrap: 'wrap' }}>
            {SUPPORTED_LANGUAGES.map((code) => (
              <button
                key={code}
                className={settings.language === code ? 'active' : ''}
                onClick={() => void onUpdateSettings({ language: code })}
              >
                {LANGUAGE_META[code].nativeName}
              </button>
            ))}
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secLanguageDesc')}
        </p>
      </div>

      {/* Global Command Palette Shortcut */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Command size={16} color="var(--accent-primary)" />
            <h3>{t('secPaletteShortcut')}</h3>
          </div>
          <span className={`risk-pill ${settings.globalPaletteShortcut ? 'safe' : 'review'}`}>
            {settings.globalPaletteShortcut ? 'Alt + Space' : 'Ctrl + K'}
          </span>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secPaletteShortcutDesc')}
        </p>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={Boolean(settings.globalPaletteShortcut)}
            onChange={(e) => void onUpdateSettings({ globalPaletteShortcut: e.target.checked })}
          />
          {t('toggleAltSpaceShortcut')}
        </label>
      </div>

      {/* Live Desktop Auto-Watch */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radar size={16} color={watchStatus?.running ? 'var(--status-safe)' : 'var(--accent-amber)'} />
            <h3>{t('secAutoWatch')}</h3>
          </div>
          <span className={`risk-pill ${watchStatus?.running ? 'safe' : 'review'}`}>
            {watchStatus?.running ? t('onLabel') : t('offLabel')}
          </span>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secAutoWatchDesc')}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.autoWatchDesktop}
              onChange={(e) => void onUpdateSettings({ autoWatchDesktop: e.target.checked })}
            />
            {t('toggleAutoWatch')}
          </label>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('watchDelayLabel')}</span>
            <div className="segmented">
              {[1000, 2000, 4000].map((ms) => (
                <button
                  key={ms}
                  className={settings.autoWatchDelayMs === ms ? 'active' : ''}
                  onClick={() => void onUpdateSettings({ autoWatchDelayMs: ms })}
                >
                  {ms / 1000}s
                </button>
              ))}
            </div>
          </div>

          <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {watchStatus?.running
              ? `${t('watchStatusActive')} ${watchStatus.watchedDir}`
              : t('watchStatusIdle')}
          </div>

          {watchStatus && watchStatus.recentEvents.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 6 }}>
                {t('recentAutoWatchTitle').toLocaleUpperCase(getLocaleTag(lang))}
              </div>
              <div className="history-list">
                {watchStatus.recentEvents.slice(0, 6).map((ev) => (
                  <div className="history-row" key={ev.id} style={{ padding: '7px 10px' }}>
                    <span style={{ fontSize: 12.5, color: 'var(--ink-primary)', fontWeight: 500 }}>
                      {ev.iconName}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--accent-amber-bright)' }}>
                      {ev.zoneTitle} · {ev.x},{ev.y} · {formatRelativeTime(ev.timestamp, lang)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Downloads / Folder Auto-Watch */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radar size={16} color={folderWatchStatus?.running ? 'var(--status-safe)' : 'var(--accent-amber)'} />
            <h3>{t('secFolderAutoWatch')}</h3>
          </div>
          <span className={`risk-pill ${folderWatchStatus?.running ? 'safe' : 'review'}`}>
            {folderWatchStatus?.running ? t('onLabel') : t('offLabel')}
          </span>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secFolderAutoWatchDesc')}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.autoWatchFolder}
              onChange={(e) => void onUpdateSettings({ autoWatchFolder: e.target.checked })}
            />
            {t('toggleFolderAutoWatch')}
          </label>

          {(() => {
            const maxFolders = folderWatchStatus?.maxFolders ?? 2;
            const watchedDirs =
              folderWatchStatus?.watchedDirs && folderWatchStatus.watchedDirs.length > 0
                ? folderWatchStatus.watchedDirs
                : settings.autoWatchFolderPaths && settings.autoWatchFolderPaths.length > 0
                  ? settings.autoWatchFolderPaths
                  : [folderWatchStatus?.watchedDir || t('quickDownloads')].filter(Boolean);
            const isAtMax = watchedDirs.length >= maxFolders;

            return (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="nav-badge mono">
                    {watchedDirs.length}/{maxFolders}
                  </span>
                  {watchedDirs.map((dir) => (
                    <span
                      key={dir}
                      className="nav-badge mono"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}
                    >
                      <span>{dir}</span>
                      {watchedDirs.length > 1 && (
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--ink-muted)',
                            cursor: 'pointer',
                            padding: 0,
                            fontSize: 12,
                            lineHeight: 1,
                          }}
                          title={ui.removeFolder}
                          onClick={() => {
                            const next = watchedDirs.filter((d) => d.toLowerCase() !== dir.toLowerCase());
                            void onUpdateSettings({ autoWatchFolderPaths: next });
                          }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    className="btn btn-sm"
                    disabled={isAtMax}
                    title={isAtMax ? ui.maxFoldersAllowed(maxFolders) : undefined}
                    onClick={async () => {
                      const picked = await window.kapsul.folder.pick();
                      if (!picked) return;
                      if (watchedDirs.some((d) => d.toLowerCase() === picked.toLowerCase())) return;
                      await onUpdateSettings({
                        autoWatchFolderPaths: [...watchedDirs, picked].slice(0, maxFolders),
                      });
                    }}
                  >
                    <FolderOpen size={13} />
                    {ui.addFolderCount(watchedDirs.length, maxFolders)}
                  </button>
                  <div className="segmented">
                    {(
                      [
                        { id: 'smart-category', label: t('modeSmartCat') },
                        { id: 'custom-rules', label: t('modeCustomRules') },
                        { id: 'by-extension', label: t('modeByExt') },
                      ] as Array<{ id: FolderAutoWatchMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        className={settings.autoWatchFolderMode === m.id ? 'active' : ''}
                        onClick={() => void onUpdateSettings({ autoWatchFolderMode: m.id })}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Icon Anti-Scramble Lock */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={16} color={settings.antiScrambleDesktop ? 'var(--status-info)' : 'var(--ink-muted)'} />
            <h3>{t('secAntiScramble')}</h3>
          </div>
          <span className={`risk-pill ${settings.antiScrambleDesktop ? 'safe' : 'review'}`}>
            {settings.antiScrambleDesktop ? t('onLabel') : t('offLabel')}
          </span>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secAntiScrambleDesc')}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.antiScrambleDesktop}
              onChange={(e) => void onUpdateSettings({ antiScrambleDesktop: e.target.checked })}
            />
            {t('toggleAntiScramble')}
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {antiScrambleStatus?.lockedResolution
                ? `${antiScrambleStatus.lockedResolution.width}x${antiScrambleStatus.lockedResolution.height}`
                : '—'}
              {antiScrambleStatus && antiScrambleStatus.restoreCount > 0
                ? ` · ${antiScrambleStatus.restoreCount}x`
                : ''}
            </span>
            <button className="btn btn-sm" onClick={() => void onRestoreIconsNow()}>
              <RotateCcw size={13} />
              {t('antiScrambleSnapNowBtn')}
            </button>
          </div>
        </div>
      </div>

      {/* PC Uptime Notifications */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BellRing
              size={16}
              color={settings.uptimeAlertsEnabled ? 'var(--status-safe)' : 'var(--ink-muted)'}
            />
            <h3>{ui.uptimeHeading}</h3>
          </div>
          <span className={`risk-pill ${settings.uptimeAlertsEnabled ? 'safe' : 'review'}`}>
            {settings.uptimeAlertsEnabled ? t('onLabel') : t('offLabel')}
          </span>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {ui.uptimeDesc}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={Boolean(settings.uptimeAlertsEnabled)}
                onChange={(e) => void onUpdateSettings({ uptimeAlertsEnabled: e.target.checked })}
              />
              {ui.uptimeToggle}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {uptimeStatus && (
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  {ui.uptimeCurrent(
                    Math.floor(uptimeStatus.uptimeSeconds / 3600),
                    Math.floor((uptimeStatus.uptimeSeconds % 3600) / 60)
                  )}
                </span>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void window.kapsul.uptime?.test()}
              >
                <BellRing size={12} />
                {ui.uptimeTest}
              </button>
            </div>
          </div>

          <div className="uptime-grid">
            <label className="field-label">
              <span>{ui.uptimeThreshold}</span>
              <input
                type="number"
                className="text-input mono"
                min={1}
                max={48}
                value={settings.uptimeThresholdHours ?? 4}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(48, Math.round(Number(e.target.value) || 1)));
                  void onUpdateSettings({ uptimeThresholdHours: v });
                }}
              />
            </label>

            <label className="field-label">
              <span>{ui.uptimeTotal}</span>
              <input
                type="number"
                className="text-input mono"
                min={1}
                max={20}
                value={settings.uptimeMaxNotifications ?? 3}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1)));
                  void onUpdateSettings({ uptimeMaxNotifications: v });
                }}
              />
            </label>

            <label className="field-label">
              <span>{ui.uptimeInterval}</span>
              <input
                type="number"
                className="text-input mono"
                min={5}
                max={240}
                value={settings.uptimeIntervalMinutes ?? 30}
                onChange={(e) => {
                  const v = Math.max(5, Math.min(240, Math.round(Number(e.target.value) || 5)));
                  void onUpdateSettings({ uptimeIntervalMinutes: v });
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Tray & Startup */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Power size={16} color="var(--status-info)" />
            <h3>{t('secTrayStartup')}</h3>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.minimizeToTray}
              onChange={(e) => void onUpdateSettings({ minimizeToTray: e.target.checked })}
            />
            {t('toggleTray')}
          </label>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.launchAtStartup}
              onChange={(e) => void onUpdateSettings({ launchAtStartup: e.target.checked })}
            />
            {t('toggleStartup')}
          </label>
          {(autoLaunchStatus?.state === 'disabled-by-user' ||
            autoLaunchStatus?.state === 'disabled-by-policy') && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--status-warn-border)',
                background: 'var(--status-warn-dim)',
                fontSize: 12,
                color: 'var(--ink-primary)',
              }}
            >
              <span>{ui.startupBlockedNote}</span>
              <button
                className="btn btn-sm"
                onClick={() => void window.kapsul.system.openExternal('ms-settings:startupapps')}
              >
                <ExternalLink size={13} />
                {ui.openStartupSettings}
              </button>
            </div>
          )}
          {autoLaunchStatus?.supported && autoLaunchStatus.enabled && (
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {autoLaunchStatus.mode === 'store'
                ? ui.startupStoreRegistered
                : ui.startupRegistered}
            </div>
          )}
        </div>
      </div>

      {/* Optional App Updates */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} color="var(--accent-amber)" />
            <h3>{t('secUpdates')}</h3>
          </div>
          <span
            className={`risk-pill ${
              updateState?.status === 'downloaded' ||
              (updateState?.status === 'up-to-date' && !updateState.pendingStoreVersion)
                ? 'safe'
                : updateState?.status === 'error'
                  ? 'danger'
                  : 'review'
            }`}
          >
            {updateState?.status === 'checking'
              ? t('updateCheckingBtn')
              : updateState?.status === 'available' && updateState.release
                ? `v${updateState.release.version}`
                : updateState?.status === 'downloading'
                  ? `${updateState.percent}%`
                  : updateState?.status === 'downloaded'
                    ? t('updateReadyPill')
                    : updateState?.status === 'up-to-date' && updateState.pendingStoreVersion
                      ? `${t('updateStorePendingPill')} · v${updateState.pendingStoreVersion}`
                      : updateState?.status === 'up-to-date'
                        ? `v${updateState.currentVersion}`
                        : updateState?.status === 'error'
                          ? t('updateStatusError')
                          : `v${updateState?.currentVersion || __APP_VERSION__}`}
          </span>
        </div>

        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {updateState?.installMode === 'store' ? t('secUpdatesDescStore') : t('secUpdatesDesc')}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates}
              onChange={(e) => void onUpdateSettings({ autoCheckUpdates: e.target.checked })}
            />
            {t('toggleAutoCheckUpdates')}
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-sm"
              disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
              onClick={() => void onCheckUpdates()}
            >
              <RefreshCw size={13} className={updateState?.status === 'checking' ? 'spin' : ''} />
              {updateState?.status === 'checking' ? t('updateCheckingBtn') : t('updateCheckBtn')}
            </button>

            {updateState?.status === 'available' && updateState.release && (
              <>
                {updateState.installMode === 'store' ? (
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() =>
                      void window.kapsul.system.openExternal(
                        'ms-windows-store://pdp/?productid=9NHKP673L85Z'
                      )
                    }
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
                    onClick={() => void window.kapsul.system.openExternal(updateState.release!.releaseUrl)}
                  >
                    <ExternalLink size={13} />
                    {t('updateOpenReleaseBtn')}
                  </button>
                )}
                <button className="btn btn-sm" onClick={onOpenUpdateModal}>
                  {t('updateDetailsBtn')}
                </button>
              </>
            )}

            {updateState?.status === 'downloaded' && updateState.release && (
              <button className="btn btn-sm btn-primary" onClick={() => void onInstallUpdate()}>
                <RotateCcw size={13} />
                {t('updateInstallRestartBtn')}
                <span className="btn-count">v{updateState.release.version}</span>
              </button>
            )}
          </div>

          {updateState?.lastCheckedAt && (
            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              {t('updateLastChecked')}: {formatRelativeTime(updateState.lastCheckedAt, lang)}
              {updateState.status === 'up-to-date' && updateState.pendingStoreVersion
                ? ` · v${updateState.pendingStoreVersion} — ${t('updateStorePendingNote')}`
                : updateState.status === 'up-to-date'
                  ? ` · ${t('updateStatusUpToDate')}`
                  : ''}
              {updateState.status === 'error' && updateState.errorMessage ? ` · ${updateState.errorMessage}` : ''}
            </div>
          )}
        </div>
      </div>

      {/* Default Cleaner Mode */}
      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={16} color="var(--status-safe)" />
            <h3>{t('secDefaults')}</h3>
          </div>
          <div className="segmented">
            <button
              className={settings.defaultCleanMode === 'trash' ? 'active' : ''}
              onClick={() => void onUpdateSettings({ defaultCleanMode: 'trash' })}
            >
              {t('modeTrashShort')}
            </button>
            <button
              className={settings.defaultCleanMode === 'permanent' ? 'active' : ''}
              onClick={() => void onUpdateSettings({ defaultCleanMode: 'permanent' })}
            >
              {t('modePermShort')}
            </button>
          </div>
        </div>
      </div>

      {/* Portable JSON Backup (Export / Import) */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HardDriveDownload size={16} color="var(--accent-amber)" />
            <h3>{t('secBackupRestore')}</h3>
          </div>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('secBackupRestoreDesc')}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={() => void onExportBackup()}>
            <HardDriveUpload size={13} />
            {t('exportBackupBtn')}
          </button>
          <button className="btn btn-sm" onClick={() => void onImportBackup()}>
            <HardDriveDownload size={13} />
            {t('importBackupBtn')}
          </button>
        </div>
      </div>

      {/* Data & Reset */}
      <div className="panel">
        <div className="panel-head">
          <h3>{t('secDataReset')}</h3>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onStartTour && (
            <button className="btn btn-sm" onClick={onStartTour}>
              <Compass size={13} />
              {ui.startTour}
            </button>
          )}
          <button className="btn btn-sm" onClick={() => void window.kapsul.settings.openDataDir()}>
            <FolderOpen size={13} />
            {t('openDataDirBtn')}
          </button>
          <button className="btn btn-sm" onClick={() => void onResetOverrides()}>
            <RotateCcw size={13} />
            {t('resetOverridesBtn')}
          </button>
          <button className="btn btn-sm btn-danger" onClick={() => void onClearHistory()}>
            <Trash2 size={13} />
            {t('clearHistoryBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
