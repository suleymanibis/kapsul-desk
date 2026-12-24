import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BellRing,
  Command,
  Compass,
  Database,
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
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  X,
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
import { formatRelativeTime, normalizeTurkishSearch } from '../utils/format';

type SettingsCategoryId = 'general' | 'automation' | 'system' | 'updates' | 'data';

interface SettingsUiCopy {
  searchPlaceholder: string;
  clearSearch: string;
  searchResultsTitle: (count: number) => string;
  noSearchResultsTitle: string;
  noSearchResultsSub: string;
  categories: Record<
    SettingsCategoryId,
    { label: string; desc: string }
  >;
  groupAppearance: string;
  groupShortcutsDefaults: string;
  groupWatchers: string;
  groupProtection: string;
  groupStartupTray: string;
  groupNotifications: string;
  groupBackup: string;
  groupStorageMaintenance: string;
  removeFolder: string;
  maxFoldersAllowed: (max: number) => string;
  addFolderCount: (cur: number, max: number) => string;
  uptimeHeading: string;
  uptimeDesc: string;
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
  startTourDesc: string;
  openDataDirDesc: string;
  resetOverridesDesc: string;
  clearHistoryDesc: string;
  minimizeToTrayTitle: string;
  launchAtStartupTitle: string;
  defaultsDesc: string;
  autoCheckUpdatesTitle: string;
  versionStatusTitle: string;
}

const UI: Record<AppLanguage, SettingsUiCopy> = {
  tr: {
    searchPlaceholder: 'Ayarlarda ara...',
    clearSearch: 'Aramayı temizle',
    searchResultsTitle: (n) => `${n} sonuç bulundu`,
    noSearchResultsTitle: 'Eşleşen ayar bulunamadı',
    noSearchResultsSub: 'Farklı bir anahtar kelime dene veya aramayı temizle.',
    categories: {
      general: { label: 'Genel', desc: 'Görünüm, dil, kısayollar ve varsayılan davranışlar.' },
      automation: { label: 'Otomasyon', desc: 'Masaüstü ve klasör izleyicileri, ikon konum koruması.' },
      system: { label: 'Sistem', desc: 'Sistem tepsisi, Windows başlangıcı ve çalışma süresi uyarıları.' },
      updates: { label: 'Güncellemeler', desc: 'Sürüm durumu ve isteğe bağlı güncelleme denetimi.' },
      data: { label: 'Veri & Yedek', desc: 'JSON yedekleme, veri klasörü, rehber turu ve sıfırlama.' },
    },
    groupAppearance: 'Görünüm ve Dil',
    groupShortcutsDefaults: 'Kısayol ve Varsayılanlar',
    groupWatchers: 'Otomatik İzleyiciler',
    groupProtection: 'Masaüstü Koruması',
    groupStartupTray: 'Başlangıç ve Sistem Tepsisi',
    groupNotifications: 'Bildirimler',
    groupBackup: 'Yedekleme ve Geri Yükleme',
    groupStorageMaintenance: 'Klasör, Rehber ve Sıfırlama',
    removeFolder: 'Klasörü kaldır',
    maxFoldersAllowed: (max) => `En fazla ${max} klasör izlenebilir.`,
    addFolderCount: (cur, max) => `Klasör Ekle (${cur}/${max})`,
    uptimeHeading: 'PC Açık Kalma Bildirimleri',
    uptimeDesc: 'Bilgisayar belirlediğin süreden uzun açık kaldığında hatırlatma gönderir.',
    uptimeCurrent: (h, m) => `Açık kalma: ${h} sa ${m} dk`,
    uptimeTest: 'Test Et',
    uptimeThreshold: 'Eşik süresi (saat)',
    uptimeTotal: 'Toplam bildirim',
    uptimeInterval: 'Aralık (dakika)',
    startupBlockedNote:
      'Windows Başlangıç Uygulamaları şu an Kapsül otomatik açılışını engelliyor. Etkinleştirmek için Windows Ayarları üzerinden aç.',
    openStartupSettings: 'Windows Başlangıç Ayarları',
    startupStoreRegistered: 'Windows Başlangıç Görevi (Microsoft Store) ile kayıtlı.',
    startupRegistered: 'Windows başlangıcına onaylı olarak kayıtlı.',
    updateInStore: "Microsoft Store'da Güncelle",
    startTour: 'Rehber Turunu Başlat',
    startTourDesc: 'Uygulamanın temel özelliklerini adım adım tekrar gör.',
    openDataDirDesc: 'Yerel yapılandırma ve yedek dosyalarının bulunduğu klasörü aç.',
    resetOverridesDesc: 'Uygulama kategorilerindeki manuel değişiklikleri sıfırla.',
    clearHistoryDesc: 'Klasör ve masaüstü düzenleme geçmişini kalıcı olarak temizle.',
    minimizeToTrayTitle: 'Kapatınca sistem tepsisine küçült',
    launchAtStartupTitle: 'Windows ile otomatik başlat',
    defaultsDesc: 'Disk temizleyici açıldığında seçili gelecek varsayılan silme yöntemi.',
    autoCheckUpdatesTitle: 'Başlangıçta güncelleme kontrolü',
    versionStatusTitle: 'Sürüm ve güncelleme durumu',
  },
  en: {
    searchPlaceholder: 'Search settings...',
    clearSearch: 'Clear search',
    searchResultsTitle: (n) => `${n} matching setting${n === 1 ? '' : 's'}`,
    noSearchResultsTitle: 'No matching settings',
    noSearchResultsSub: 'Try another keyword or clear the search filter.',
    categories: {
      general: { label: 'General', desc: 'Appearance, language, shortcuts, and defaults.' },
      automation: { label: 'Automation', desc: 'Desktop & folder watchers and icon layout lock.' },
      system: { label: 'System', desc: 'System tray, Windows startup, and uptime reminders.' },
      updates: { label: 'Updates', desc: 'Version status and optional release checks.' },
      data: { label: 'Data & Backup', desc: 'Portable JSON backup, data folder, tour, and reset.' },
    },
    groupAppearance: 'Appearance & Language',
    groupShortcutsDefaults: 'Shortcuts & Defaults',
    groupWatchers: 'Automatic Watchers',
    groupProtection: 'Desktop Protection',
    groupStartupTray: 'Startup & System Tray',
    groupNotifications: 'Notifications',
    groupBackup: 'Backup & Restore',
    groupStorageMaintenance: 'Storage, Tour & Reset',
    removeFolder: 'Remove folder',
    maxFoldersAllowed: (max) => `Maximum ${max} folders allowed.`,
    addFolderCount: (cur, max) => `Add Folder (${cur}/${max})`,
    uptimeHeading: 'PC Uptime Notifications',
    uptimeDesc: 'Send a reminder when your PC stays powered on past your threshold.',
    uptimeCurrent: (h, m) => `Uptime: ${h}h ${m}m`,
    uptimeTest: 'Test',
    uptimeThreshold: 'Threshold (hours)',
    uptimeTotal: 'Max notifications',
    uptimeInterval: 'Interval (minutes)',
    startupBlockedNote:
      'Windows Startup Apps currently blocks Kapsül from auto-starting. Enable it in Windows Settings to allow launch at login.',
    openStartupSettings: 'Windows Startup Settings',
    startupStoreRegistered: 'Registered via Windows Startup Task (Microsoft Store).',
    startupRegistered: 'Registered in Windows Startup (approved).',
    updateInStore: 'Update in Microsoft Store',
    startTour: 'Start Guided Tour',
    startTourDesc: 'Walk through the core features step by step again.',
    openDataDirDesc: 'Open the local folder storing settings and backups.',
    resetOverridesDesc: 'Restore manual app category edits back to defaults.',
    clearHistoryDesc: 'Permanently remove recorded folder and desktop history.',
    minimizeToTrayTitle: 'Minimize to system tray on close',
    launchAtStartupTitle: 'Launch automatically with Windows',
    defaultsDesc: 'Default deletion mode selected when opening the cleaner.',
    autoCheckUpdatesTitle: 'Check for updates on startup',
    versionStatusTitle: 'Version and update status',
  },
  de: {
    searchPlaceholder: 'Einstellungen durchsuchen...',
    clearSearch: 'Suche leeren',
    searchResultsTitle: (n) => `${n} Treffer gefunden`,
    noSearchResultsTitle: 'Keine passenden Einstellungen',
    noSearchResultsSub: 'Versuche ein anderes Stichwort oder leere die Suche.',
    categories: {
      general: { label: 'Allgemein', desc: 'Darstellung, Sprache, Kurzbefehle und Standards.' },
      automation: { label: 'Automatisierung', desc: 'Desktop- & Ordnerüberwachung und Symbolschutz.' },
      system: { label: 'System', desc: 'Infobereich, Windows-Autostart und Laufzeithinweise.' },
      updates: { label: 'Updates', desc: 'Versionsstatus und optionale Update-Prüfung.' },
      data: { label: 'Daten & Backup', desc: 'JSON-Sicherung, Datenordner, Tour und Zurücksetzen.' },
    },
    groupAppearance: 'Darstellung & Sprache',
    groupShortcutsDefaults: 'Kurzbefehle & Standards',
    groupWatchers: 'Automatische Überwachung',
    groupProtection: 'Desktop-Schutz',
    groupStartupTray: 'Autostart & Infobereich',
    groupNotifications: 'Benachrichtigungen',
    groupBackup: 'Sicherung & Wiederherstellung',
    groupStorageMaintenance: 'Speicher, Tour & Zurücksetzen',
    removeFolder: 'Ordner entfernen',
    maxFoldersAllowed: (max) => `Maximal ${max} Ordner zulässig.`,
    addFolderCount: (cur, max) => `Ordner hinzufügen (${cur}/${max})`,
    uptimeHeading: 'PC-Laufzeitbenachrichtigungen',
    uptimeDesc: 'Sendet eine Erinnerung, wenn dein PC länger als festgelegt läuft.',
    uptimeCurrent: (h, m) => `Laufzeit: ${h} Std. ${m} Min.`,
    uptimeTest: 'Testen',
    uptimeThreshold: 'Schwellenwert (Std.)',
    uptimeTotal: 'Max. Hinweise',
    uptimeInterval: 'Intervall (Min.)',
    startupBlockedNote:
      'Windows-Autostart-Apps blockiert derzeit den automatischen Start von Kapsül. Aktiviere ihn in den Windows-Einstellungen.',
    openStartupSettings: 'Windows-Autostart-Einstellungen',
    startupStoreRegistered: 'Über Windows-Autostart-Aufgabe (Microsoft Store) registriert.',
    startupRegistered: 'Im Windows-Autostart registriert (genehmigt).',
    updateInStore: 'Im Microsoft Store aktualisieren',
    startTour: 'Einführungstour starten',
    startTourDesc: 'Die wichtigsten Funktionen Schritt für Schritt erneut ansehen.',
    openDataDirDesc: 'Lokalen Ordner für Einstellungen und Sicherungen öffnen.',
    resetOverridesDesc: 'Manuelle App-Kategorien auf Standardwerte zurücksetzen.',
    clearHistoryDesc: 'Gespeicherten Ordner- und Desktop-Verlauf dauerhaft löschen.',
    minimizeToTrayTitle: 'Beim Schließen in den Infobereich minimieren',
    launchAtStartupTitle: 'Mit Windows automatisch starten',
    defaultsDesc: 'Standard-Löschmodus beim Öffnen des Reinigers.',
    autoCheckUpdatesTitle: 'Beim Start nach Updates suchen',
    versionStatusTitle: 'Version und Update-Status',
  },
  es: {
    searchPlaceholder: 'Buscar ajustes...',
    clearSearch: 'Limpiar búsqueda',
    searchResultsTitle: (n) => `${n} resultado${n === 1 ? '' : 's'}`,
    noSearchResultsTitle: 'No se encontraron ajustes',
    noSearchResultsSub: 'Prueba con otra palabra clave o limpia el filtro.',
    categories: {
      general: { label: 'General', desc: 'Apariencia, idioma, atajos y valores predeterminados.' },
      automation: { label: 'Automatización', desc: 'Supervisión de escritorio, carpetas y bloqueo de iconos.' },
      system: { label: 'Sistema', desc: 'Bandeja del sistema, inicio con Windows y avisos de tiempo.' },
      updates: { label: 'Actualizaciones', desc: 'Estado de la versión y búsqueda opcional de mejoras.' },
      data: { label: 'Datos y respaldo', desc: 'Copia JSON, carpeta de datos, recorrido y reinicio.' },
    },
    groupAppearance: 'Apariencia e idioma',
    groupShortcutsDefaults: 'Atajos y predeterminados',
    groupWatchers: 'Supervisión automática',
    groupProtection: 'Protección del escritorio',
    groupStartupTray: 'Inicio y bandeja',
    groupNotifications: 'Notificaciones',
    groupBackup: 'Copia de seguridad y restauración',
    groupStorageMaintenance: 'Datos, recorrido y reinicio',
    removeFolder: 'Quitar carpeta',
    maxFoldersAllowed: (max) => `Se permiten como máximo ${max} carpetas.`,
    addFolderCount: (cur, max) => `Añadir carpeta (${cur}/${max})`,
    uptimeHeading: 'Notificaciones de tiempo encendido',
    uptimeDesc: 'Envía un recordatorio cuando el equipo supera el límite de tiempo encendido.',
    uptimeCurrent: (h, m) => `Encendido: ${h} h ${m} min`,
    uptimeTest: 'Probar',
    uptimeThreshold: 'Umbral (horas)',
    uptimeTotal: 'Máx. avisos',
    uptimeInterval: 'Intervalo (min)',
    startupBlockedNote:
      'Aplicaciones de inicio de Windows bloquea actualmente el inicio automático de Kapsül. Actívalo en Configuración de Windows.',
    openStartupSettings: 'Configuración de inicio de Windows',
    startupStoreRegistered: 'Registrado mediante tarea de inicio de Windows (Microsoft Store).',
    startupRegistered: 'Registrado en el inicio de Windows (aprobado).',
    updateInStore: 'Actualizar en Microsoft Store',
    startTour: 'Iniciar recorrido guiado',
    startTourDesc: 'Vuelve a ver las funciones principales paso a paso.',
    openDataDirDesc: 'Abre la carpeta local donde se guardan ajustes y copias.',
    resetOverridesDesc: 'Restaura las categorías manuales de aplicaciones.',
    clearHistoryDesc: 'Elimina permanentemente el historial de organización.',
    minimizeToTrayTitle: 'Minimizar a la bandeja al cerrar',
    launchAtStartupTitle: 'Iniciar automáticamente con Windows',
    defaultsDesc: 'Método de eliminación predeterminado en el limpiador.',
    autoCheckUpdatesTitle: 'Buscar actualizaciones al iniciar',
    versionStatusTitle: 'Versión y estado de actualización',
  },
  fr: {
    searchPlaceholder: 'Rechercher un paramètre...',
    clearSearch: 'Effacer la recherche',
    searchResultsTitle: (n) => `${n} résultat${n > 1 ? 's' : ''}`,
    noSearchResultsTitle: 'Aucun paramètre correspondant',
    noSearchResultsSub: 'Essayez un autre mot-clé ou effacez le filtre.',
    categories: {
      general: { label: 'Général', desc: 'Apparence, langue, raccourcis et réglages par défaut.' },
      automation: { label: 'Automatisation', desc: 'Surveillance du bureau, des dossiers et verrou d’icônes.' },
      system: { label: 'Système', desc: 'Zone de notification, démarrage Windows et rappels d’activité.' },
      updates: { label: 'Mises à jour', desc: 'État de la version et vérification facultative.' },
      data: { label: 'Données & Sauvegarde', desc: 'Sauvegarde JSON, dossier de données, visite et réinitialisation.' },
    },
    groupAppearance: 'Apparence et langue',
    groupShortcutsDefaults: 'Raccourcis et valeurs par défaut',
    groupWatchers: 'Surveillance automatique',
    groupProtection: 'Protection du bureau',
    groupStartupTray: 'Démarrage et zone de notification',
    groupNotifications: 'Notifications',
    groupBackup: 'Sauvegarde et restauration',
    groupStorageMaintenance: 'Dossier, visite et réinitialisation',
    removeFolder: 'Retirer le dossier',
    maxFoldersAllowed: (max) => `Maximum ${max} dossiers autorisés.`,
    addFolderCount: (cur, max) => `Ajouter un dossier (${cur}/${max})`,
    uptimeHeading: 'Notifications de temps de fonctionnement',
    uptimeDesc: 'Envoie un rappel lorsque votre PC reste allumé au-delà du seuil.',
    uptimeCurrent: (h, m) => `Actif : ${h} h ${m} min`,
    uptimeTest: 'Tester',
    uptimeThreshold: 'Seuil (heures)',
    uptimeTotal: 'Notifications max',
    uptimeInterval: 'Intervalle (min)',
    startupBlockedNote:
      'Applications au démarrage de Windows bloque actuellement le lancement automatique de Kapsül. Activez-le dans les Paramètres Windows.',
    openStartupSettings: 'Paramètres de démarrage Windows',
    startupStoreRegistered: 'Enregistré via la tâche de démarrage Windows (Microsoft Store).',
    startupRegistered: 'Enregistré au démarrage de Windows (approuvé).',
    updateInStore: 'Mettre à jour dans le Microsoft Store',
    startTour: 'Lancer la visite guidée',
    startTourDesc: 'Revoir étape par étape les fonctions principales.',
    openDataDirDesc: 'Ouvrir le dossier local des réglages et sauvegardes.',
    resetOverridesDesc: 'Réinitialiser les catégories d’applications modifiées.',
    clearHistoryDesc: 'Supprimer définitivement l’historique de rangement.',
    minimizeToTrayTitle: 'Réduire dans la zone de notification à la fermeture',
    launchAtStartupTitle: 'Lancer automatiquement avec Windows',
    defaultsDesc: 'Mode de suppression par défaut dans le nettoyeur.',
    autoCheckUpdatesTitle: 'Vérifier les mises à jour au démarrage',
    versionStatusTitle: 'Version et état des mises à jour',
  },
  pt: {
    searchPlaceholder: 'Pesquisar configurações...',
    clearSearch: 'Limpar pesquisa',
    searchResultsTitle: (n) => `${n} resultado${n === 1 ? '' : 's'}`,
    noSearchResultsTitle: 'Nenhuma configuração encontrada',
    noSearchResultsSub: 'Tente outra palavra-chave ou limpe o filtro.',
    categories: {
      general: { label: 'Geral', desc: 'Aparência, idioma, atalhos e padrões do app.' },
      automation: { label: 'Automação', desc: 'Monitoramento de área de trabalho, pastas e ícones.' },
      system: { label: 'Sistema', desc: 'Bandeja do sistema, início com Windows e alertas de tempo.' },
      updates: { label: 'Atualizações', desc: 'Status da versão e verificação opcional.' },
      data: { label: 'Dados e Backup', desc: 'Backup JSON, pasta de dados, tour e redefinição.' },
    },
    groupAppearance: 'Aparência e idioma',
    groupShortcutsDefaults: 'Atalhos e padrões',
    groupWatchers: 'Monitoramento automático',
    groupProtection: 'Proteção da área de trabalho',
    groupStartupTray: 'Inicialização e bandeja',
    groupNotifications: 'Notificações',
    groupBackup: 'Backup e restauração',
    groupStorageMaintenance: 'Pasta, tour e redefinição',
    removeFolder: 'Remover pasta',
    maxFoldersAllowed: (max) => `Máximo de ${max} pastas permitido.`,
    addFolderCount: (cur, max) => `Adicionar pasta (${cur}/${max})`,
    uptimeHeading: 'Notificações de tempo ligado',
    uptimeDesc: 'Envia um lembrete quando o PC permanece ligado além do limite.',
    uptimeCurrent: (h, m) => `Ligado: ${h}h ${m}min`,
    uptimeTest: 'Testar',
    uptimeThreshold: 'Limite (horas)',
    uptimeTotal: 'Máx. alertas',
    uptimeInterval: 'Intervalo (min)',
    startupBlockedNote:
      'Os Aplicativos de Inicialização do Windows bloqueiam o início automático do Kapsül. Ative-o nas Configurações do Windows.',
    openStartupSettings: 'Configurações de Inicialização',
    startupStoreRegistered: 'Registrado via Tarefa de Inicialização do Windows (Microsoft Store).',
    startupRegistered: 'Registrado na Inicialização do Windows (aprovado).',
    updateInStore: 'Atualizar na Microsoft Store',
    startTour: 'Iniciar tour guiado',
    startTourDesc: 'Reveja os principais recursos passo a passo.',
    openDataDirDesc: 'Abrir a pasta local de configurações e backups.',
    resetOverridesDesc: 'Restaurar categorias manuais de aplicativos.',
    clearHistoryDesc: 'Limpar permanentemente o histórico de organização.',
    minimizeToTrayTitle: 'Minimizar para a bandeja ao fechar',
    launchAtStartupTitle: 'Iniciar automaticamente com o Windows',
    defaultsDesc: 'Modo de exclusão padrão selecionado no limpador.',
    autoCheckUpdatesTitle: 'Verificar atualizações ao iniciar',
    versionStatusTitle: 'Versão e status de atualização',
  },
};

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle-switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-switch-thumb" />
    </button>
  );
}

interface SettingItemDef {
  id: string;
  category: SettingsCategoryId;
  group: string;
  searchText: string;
  render: () => ReactNode;
}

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
  onToast?: (message: string, isError?: boolean) => void;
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
  onToast,
}: SettingsViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoLaunchStatus, setAutoLaunchStatus] = useState<AutoLaunchStatus | null>(null);
  const [uptimeStatus, setUptimeStatus] = useState<UptimeAlertStatus | null>(null);
  const [testingUptime, setTestingUptime] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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
    const refreshStatus = () => {
      window.kapsul.settings
        .getAutoLaunchStatus?.()
        .then((res) => {
          if (active) setAutoLaunchStatus(res);
        })
        .catch(() => {});
    };
    refreshStatus();
    window.addEventListener('focus', refreshStatus);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshStatus);
    };
  }, [settings.launchAtStartup]);

  const categoriesMeta: Array<{
    id: SettingsCategoryId;
    icon: ReactNode;
    dot?: 'safe' | 'warn';
  }> = [
    { id: 'general', icon: <SlidersHorizontal size={15} /> },
    {
      id: 'automation',
      icon: <Radar size={15} />,
      dot:
        watchStatus?.running || folderWatchStatus?.running || settings.antiScrambleDesktop
          ? 'safe'
          : undefined,
    },
    {
      id: 'system',
      icon: <Power size={15} />,
      dot:
        autoLaunchStatus?.state === 'disabled-by-user' ||
        autoLaunchStatus?.state === 'disabled-by-policy'
          ? 'warn'
          : undefined,
    },
    {
      id: 'updates',
      icon: <Sparkles size={15} />,
      dot:
        updateState?.status === 'available' || updateState?.status === 'downloaded'
          ? 'safe'
          : undefined,
    },
    { id: 'data', icon: <Database size={15} /> },
  ];

  const maxFolders = folderWatchStatus?.maxFolders ?? 2;
  const realWatchedDirs =
    folderWatchStatus?.watchedDirs && folderWatchStatus.watchedDirs.length > 0
      ? folderWatchStatus.watchedDirs
      : settings.autoWatchFolderPaths && settings.autoWatchFolderPaths.length > 0
        ? settings.autoWatchFolderPaths
        : folderWatchStatus?.watchedDir
          ? [folderWatchStatus.watchedDir]
          : [];
  const watchedDirs =
    realWatchedDirs.length > 0 ? realWatchedDirs : [t('quickDownloads')];
  const isAtMaxFolders = realWatchedDirs.length >= maxFolders;

  const items: SettingItemDef[] = useMemo(() => {
    const list: SettingItemDef[] = [
      // GENERAL
      {
        id: 'theme',
        category: 'general',
        group: ui.groupAppearance,
        searchText: `${t('secTheme')} ${t('secThemeDesc')} ${t('themeDark')} ${t('themeLight')} ${t('themeSystem')} theme dark light appearance tema koyu açık görünüm`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <Palette size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('secTheme')}</div>
                <div className="settings-row-desc">{t('secThemeDesc')}</div>
              </div>
            </div>
            <div className="settings-row-control">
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
          </div>
        ),
      },
      {
        id: 'language',
        category: 'general',
        group: ui.groupAppearance,
        searchText: `${t('secLanguage')} ${t('secLanguageDesc')} ${SUPPORTED_LANGUAGES.map((c) => LANGUAGE_META[c].nativeName).join(' ')} language locale dil türkçe english deutsch español français português`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <Globe size={15} />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">{t('secLanguage')}</div>
                  <div className="settings-row-desc">{t('secLanguageDesc')}</div>
                </div>
              </div>
              <span className="nav-badge mono">{LANGUAGE_META[settings.language].nativeName}</span>
            </div>
            <div className="settings-lang-pills">
              {SUPPORTED_LANGUAGES.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`settings-lang-pill ${settings.language === code ? 'active' : ''}`}
                  onClick={() => void onUpdateSettings({ language: code })}
                >
                  <span className="mono settings-lang-code">{code.toUpperCase()}</span>
                  <span>{LANGUAGE_META[code].nativeName}</span>
                </button>
              ))}
            </div>
          </div>
        ),
      },
      {
        id: 'palette-shortcut',
        category: 'general',
        group: ui.groupShortcutsDefaults,
        searchText: `${t('secPaletteShortcut')} ${t('secPaletteShortcutDesc')} ${t('toggleAltSpaceShortcut')} alt space ctrl k command palette shortcut kısayol komut paleti`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <Command size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">
                  {t('secPaletteShortcut')}
                  <span className="settings-inline-pill mono">
                    {settings.globalPaletteShortcut ? 'Alt + Space' : 'Ctrl + K'}
                  </span>
                </div>
                <div className="settings-row-desc">{t('secPaletteShortcutDesc')}</div>
              </div>
            </div>
            <div className="settings-row-control">
              <ToggleSwitch
                checked={Boolean(settings.globalPaletteShortcut)}
                onChange={(next) => void onUpdateSettings({ globalPaletteShortcut: next })}
                label={t('toggleAltSpaceShortcut')}
              />
            </div>
          </div>
        ),
      },
      {
        id: 'cleaner-defaults',
        category: 'general',
        group: ui.groupShortcutsDefaults,
        searchText: `${t('secDefaults')} ${ui.defaultsDesc} ${t('modeTrashShort')} ${t('modePermShort')} cleaner trash permanent geri dönüşüm temizlik silme`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <Shield size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('secDefaults')}</div>
                <div className="settings-row-desc">{ui.defaultsDesc}</div>
              </div>
            </div>
            <div className="settings-row-control">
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
        ),
      },

      // AUTOMATION
      {
        id: 'desktop-autowatch',
        category: 'automation',
        group: ui.groupWatchers,
        searchText: `${t('secAutoWatch')} ${t('secAutoWatchDesc')} ${t('toggleAutoWatch')} ${t('watchDelayLabel')} desktop watcher auto masaüstü izleyici gecikme`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <Radar
                    size={15}
                    color={watchStatus?.running ? 'var(--status-safe)' : undefined}
                  />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">
                    {t('secAutoWatch')}
                    <span className={`risk-pill ${watchStatus?.running ? 'safe' : 'neutral'}`}>
                      {watchStatus?.running ? t('onLabel') : t('offLabel')}
                    </span>
                  </div>
                  <div className="settings-row-desc">{t('secAutoWatchDesc')}</div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.autoWatchDesktop}
                onChange={(next) => void onUpdateSettings({ autoWatchDesktop: next })}
                label={t('toggleAutoWatch')}
              />
            </div>

            {settings.autoWatchDesktop && (
              <div className="settings-subpanel">
                <div className="settings-sub-row">
                  <span className="settings-sub-label">{t('watchDelayLabel')}</span>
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
                <div className="mono settings-sub-meta">
                  {watchStatus?.running
                    ? `${t('watchStatusActive')} ${watchStatus.watchedDir}`
                    : t('watchStatusIdle')}
                </div>
                {watchStatus && watchStatus.recentEvents.length > 0 && (
                  <div className="settings-events-box">
                    <div className="mono settings-events-head">
                      {t('recentAutoWatchTitle').toLocaleUpperCase(getLocaleTag(lang))}
                    </div>
                    <div className="history-list">
                      {watchStatus.recentEvents.slice(0, 4).map((ev) => (
                        <div className="history-row" key={ev.id} style={{ padding: '6px 9px' }}>
                          <span style={{ fontSize: 12, color: 'var(--ink-primary)', fontWeight: 500 }}>
                            {ev.iconName}
                          </span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                            {ev.zoneTitle} · {formatRelativeTime(ev.timestamp, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'folder-autowatch',
        category: 'automation',
        group: ui.groupWatchers,
        searchText: `${t('secFolderAutoWatch')} ${t('secFolderAutoWatchDesc')} ${t('toggleFolderAutoWatch')} downloads folder watcher klasör gözcü indirilenler`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <FolderOpen
                    size={15}
                    color={folderWatchStatus?.running ? 'var(--status-safe)' : undefined}
                  />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">
                    {t('secFolderAutoWatch')}
                    <span className={`risk-pill ${folderWatchStatus?.running ? 'safe' : 'neutral'}`}>
                      {folderWatchStatus?.running ? t('onLabel') : t('offLabel')}
                    </span>
                  </div>
                  <div className="settings-row-desc">{t('secFolderAutoWatchDesc')}</div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.autoWatchFolder}
                onChange={(next) => void onUpdateSettings({ autoWatchFolder: next })}
                label={t('toggleFolderAutoWatch')}
              />
            </div>

            <div className="settings-subpanel">
              <div className="settings-sub-row">
                <div className="settings-chip-list">
                  <span className="nav-badge mono">
                    {realWatchedDirs.length}/{maxFolders}
                  </span>
                  {watchedDirs.map((dir) => (
                    <span key={dir} className="settings-path-chip mono" title={dir}>
                      <span className="settings-path-chip-text">{dir}</span>
                      {realWatchedDirs.length > 1 && (
                        <button
                          type="button"
                          className="settings-path-chip-remove"
                          title={ui.removeFolder}
                          onClick={() => {
                            const next = realWatchedDirs.filter(
                              (d) => d.toLowerCase() !== dir.toLowerCase()
                            );
                            void onUpdateSettings({ autoWatchFolderPaths: next });
                          }}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={isAtMaxFolders}
                  title={isAtMaxFolders ? ui.maxFoldersAllowed(maxFolders) : undefined}
                  onClick={async () => {
                    try {
                      const picked = await window.kapsul.folder.pick();
                      if (!picked) return;
                      if (realWatchedDirs.some((d) => d.toLowerCase() === picked.toLowerCase())) return;
                      await onUpdateSettings({
                        autoWatchFolderPaths: [...realWatchedDirs, picked].slice(0, maxFolders),
                      });
                    } catch (err) {
                      onToast?.(err instanceof Error ? err.message : String(err), true);
                    }
                  }}
                >
                  <FolderOpen size={13} />
                  {ui.addFolderCount(realWatchedDirs.length, maxFolders)}
                </button>
              </div>
              <div className="settings-sub-row">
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
          </div>
        ),
      },
      {
        id: 'anti-scramble',
        category: 'automation',
        group: ui.groupProtection,
        searchText: `${t('secAntiScramble')} ${t('secAntiScrambleDesc')} ${t('toggleAntiScramble')} anti scramble icon lock resolution ikon konum kilidi çözünürlük`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <Lock
                    size={15}
                    color={settings.antiScrambleDesktop ? 'var(--status-info)' : undefined}
                  />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">
                    {t('secAntiScramble')}
                    <span className={`risk-pill ${settings.antiScrambleDesktop ? 'safe' : 'neutral'}`}>
                      {settings.antiScrambleDesktop ? t('onLabel') : t('offLabel')}
                    </span>
                  </div>
                  <div className="settings-row-desc">{t('secAntiScrambleDesc')}</div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.antiScrambleDesktop}
                onChange={(next) => void onUpdateSettings({ antiScrambleDesktop: next })}
                label={t('toggleAntiScramble')}
              />
            </div>

            <div className="settings-sub-inline">
              <span className="mono settings-sub-meta">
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
        ),
      },

      // SYSTEM
      {
        id: 'minimize-tray',
        category: 'system',
        group: ui.groupStartupTray,
        searchText: `${t('secTrayStartup')} ${t('toggleTray')} ${ui.minimizeToTrayTitle} tray minimize close tepsi küçült`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <Power size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{ui.minimizeToTrayTitle}</div>
                <div className="settings-row-desc">{t('toggleTray')}</div>
              </div>
            </div>
            <div className="settings-row-control">
              <ToggleSwitch
                checked={settings.minimizeToTray}
                onChange={(next) => void onUpdateSettings({ minimizeToTray: next })}
                label={t('toggleTray')}
              />
            </div>
          </div>
        ),
      },
      {
        id: 'launch-startup',
        category: 'system',
        group: ui.groupStartupTray,
        searchText: `${t('secTrayStartup')} ${t('toggleStartup')} ${ui.launchAtStartupTitle} startup autostart windows boot başlangıç açılış`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <Power
                    size={15}
                    color={settings.launchAtStartup ? 'var(--status-safe)' : undefined}
                  />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">{ui.launchAtStartupTitle}</div>
                  <div className="settings-row-desc">
                    {autoLaunchStatus?.supported && autoLaunchStatus.enabled
                      ? autoLaunchStatus.mode === 'store'
                        ? ui.startupStoreRegistered
                        : ui.startupRegistered
                      : t('toggleStartup')}
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.launchAtStartup}
                onChange={(next) => {
                  void onUpdateSettings({ launchAtStartup: next }).then(() => {
                    window.kapsul.settings
                      .getAutoLaunchStatus?.()
                      .then(setAutoLaunchStatus)
                      .catch(() => {});
                  });
                }}
                label={t('toggleStartup')}
              />
            </div>
            {(autoLaunchStatus?.state === 'disabled-by-user' ||
              autoLaunchStatus?.state === 'disabled-by-policy' ||
              (settings.launchAtStartup &&
                autoLaunchStatus !== null &&
                !autoLaunchStatus.enabled &&
                autoLaunchStatus.mode !== 'dev')) && (
              <div className="settings-warn-banner">
                <span>{autoLaunchStatus?.error || ui.startupBlockedNote}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    void window.kapsul.system
                      .openExternal('ms-settings:startupapps')
                      .catch((err) => onToast?.(err instanceof Error ? err.message : String(err), true))
                  }
                >
                  <ExternalLink size={13} />
                  {ui.openStartupSettings}
                </button>
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'uptime-alerts',
        category: 'system',
        group: ui.groupNotifications,
        searchText: `${ui.uptimeHeading} ${ui.uptimeDesc} ${ui.uptimeThreshold} ${ui.uptimeInterval} uptime notification reminder bildirim açık kalma çalışma süresi`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <BellRing
                    size={15}
                    color={settings.uptimeAlertsEnabled ? 'var(--status-safe)' : undefined}
                  />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">
                    {ui.uptimeHeading}
                    {uptimeStatus && (
                      <span className="settings-inline-pill mono">
                        {ui.uptimeCurrent(
                          Math.floor(uptimeStatus.uptimeSeconds / 3600),
                          Math.floor((uptimeStatus.uptimeSeconds % 3600) / 60)
                        )}
                      </span>
                    )}
                  </div>
                  <div className="settings-row-desc">{ui.uptimeDesc}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={testingUptime}
                  onClick={async () => {
                    if (testingUptime) return;
                    setTestingUptime(true);
                    try {
                      const payload = await window.kapsul.uptime?.test();
                      if (payload?.title) {
                        onToast?.(`${payload.title} — ${payload.body}`);
                      }
                      window.kapsul.uptime
                        ?.status()
                        .then(setUptimeStatus)
                        .catch(() => {});
                    } catch (err) {
                      onToast?.(err instanceof Error ? err.message : String(err), true);
                    } finally {
                      setTestingUptime(false);
                    }
                  }}
                >
                  <BellRing size={12} />
                  {ui.uptimeTest}
                </button>
                <ToggleSwitch
                  checked={Boolean(settings.uptimeAlertsEnabled)}
                  onChange={(next) => void onUpdateSettings({ uptimeAlertsEnabled: next })}
                  label={ui.uptimeHeading}
                />
              </div>
            </div>

            {settings.uptimeAlertsEnabled && (
              <div className="settings-subpanel">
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
            )}
          </div>
        ),
      },

      // UPDATES
      {
        id: 'auto-check-updates',
        category: 'updates',
        group: t('secUpdates'),
        searchText: `${t('secUpdates')} ${t('toggleAutoCheckUpdates')} ${ui.autoCheckUpdatesTitle} update version check güncelleme sürüm kontrol`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <Sparkles size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{ui.autoCheckUpdatesTitle}</div>
                <div className="settings-row-desc">
                  {updateState?.installMode === 'store'
                    ? t('secUpdatesDescStore')
                    : t('secUpdatesDesc')}
                </div>
              </div>
            </div>
            <div className="settings-row-control">
              <ToggleSwitch
                checked={settings.autoCheckUpdates}
                onChange={(next) =>
                  void onUpdateSettings({ autoCheckUpdates: next, updateCheckPrompted: true })
                }
                label={t('toggleAutoCheckUpdates')}
              />
            </div>
          </div>
        ),
      },
      {
        id: 'update-actions',
        category: 'updates',
        group: t('secUpdates'),
        searchText: `${t('secUpdates')} ${t('updateCheckBtn')} ${ui.versionStatusTitle} ${ui.updateInStore} download install store github güncelleme indir yükle`,
        render: () => (
          <div className="settings-row settings-row-stack">
            <div className="settings-row-top">
              <div className="settings-row-info">
                <div className="settings-row-icon">
                  <RefreshCw size={15} />
                </div>
                <div className="settings-row-text">
                  <div className="settings-row-title">
                    {ui.versionStatusTitle}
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
                              : updateState?.status === 'up-to-date' &&
                                  updateState.pendingStoreVersion
                                ? `${t('updateStorePendingPill')} · v${updateState.pendingStoreVersion}`
                                : updateState?.status === 'up-to-date'
                                  ? `v${updateState.currentVersion}`
                                  : updateState?.status === 'error'
                                    ? t('updateStatusError')
                                    : `v${updateState?.currentVersion || __APP_VERSION__}`}
                    </span>
                  </div>
                  <div className="settings-row-desc mono">
                    {updateState?.lastCheckedAt
                      ? `${t('updateLastChecked')}: ${formatRelativeTime(updateState.lastCheckedAt, lang)}${
                          updateState.status === 'up-to-date' && updateState.pendingStoreVersion
                            ? ` · v${updateState.pendingStoreVersion} — ${t('updateStorePendingNote')}`
                            : updateState.status === 'up-to-date'
                              ? ` · ${t('updateStatusUpToDate')}`
                              : ''
                        }${
                          updateState.status === 'error' && updateState.errorMessage
                            ? ` · ${updateState.errorMessage}`
                            : ''
                        }`
                      : `v${updateState?.currentVersion || __APP_VERSION__}`}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-sm"
                  disabled={
                    updateState?.status === 'checking' ||
                    updateState?.status === 'downloading' ||
                    updateState?.status === 'installing'
                  }
                  onClick={() => void onCheckUpdates()}
                >
                  <RefreshCw
                    size={13}
                    className={updateState?.status === 'checking' ? 'spin' : ''}
                  />
                  {updateState?.status === 'checking'
                    ? t('updateCheckingBtn')
                    : t('updateCheckBtn')}
                </button>

                {updateState?.status === 'available' && updateState.release && (
                  <>
                    {updateState.installMode === 'store' ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void window.kapsul.system
                            .openExternal('ms-windows-store://pdp/?productid=9NHKP673L85Z')
                            .catch((err) => onToast?.(err instanceof Error ? err.message : String(err), true))
                        }
                      >
                        <ExternalLink size={13} />
                        {ui.updateInStore}
                        <span className="btn-count">v{updateState.release.version}</span>
                      </button>
                    ) : updateState.release.downloadUrl ? (
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => void onDownloadUpdate()}
                      >
                        <Download size={13} />
                        {t('updateNowBtn')}
                        <span className="btn-count">v{updateState.release.version}</span>
                      </button>
                    ) : (
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void window.kapsul.system.openExternal(updateState.release!.releaseUrl)
                        }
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

                {updateState?.status === 'downloaded' &&
                  updateState.release &&
                  updateState.installMode !== 'store' && (
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => void onInstallUpdate()}
                  >
                    <RotateCcw size={13} />
                    {t('updateInstallRestartBtn')}
                    <span className="btn-count">v{updateState.release.version}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ),
      },

      // DATA & BACKUP
      {
        id: 'backup-restore',
        category: 'data',
        group: ui.groupBackup,
        searchText: `${t('secBackupRestore')} ${t('secBackupRestoreDesc')} ${t('exportBackupBtn')} ${t('importBackupBtn')} json export import backup restore yedek dışa aktar içe aktar`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <HardDriveDownload size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('secBackupRestore')}</div>
                <div className="settings-row-desc">{t('secBackupRestoreDesc')}</div>
              </div>
            </div>
            <div className="settings-row-control">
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
        ),
      },
      ...(onStartTour
        ? [
            {
              id: 'guided-tour',
              category: 'data' as const,
              group: ui.groupStorageMaintenance,
              searchText: `${ui.startTour} ${ui.startTourDesc} tour onboarding guide rehber tur başlangıç`,
              render: () => (
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-icon">
                      <Compass size={15} />
                    </div>
                    <div className="settings-row-text">
                      <div className="settings-row-title">{ui.startTour}</div>
                      <div className="settings-row-desc">{ui.startTourDesc}</div>
                    </div>
                  </div>
                  <div className="settings-row-control">
                    <button className="btn btn-sm" onClick={onStartTour}>
                      <Compass size={13} />
                      {ui.startTour}
                    </button>
                  </div>
                </div>
              ),
            },
          ]
        : []),
      {
        id: 'open-data-dir',
        category: 'data',
        group: ui.groupStorageMaintenance,
        searchText: `${t('openDataDirBtn')} ${ui.openDataDirDesc} appdata state json folder directory veri klasörü`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <FolderOpen size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('openDataDirBtn')}</div>
                <div className="settings-row-desc">{ui.openDataDirDesc}</div>
              </div>
            </div>
            <div className="settings-row-control">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  void window.kapsul.settings
                    .openDataDir()
                    .catch((err) => onToast?.(err instanceof Error ? err.message : String(err), true))
                }
              >
                <FolderOpen size={13} />
                {t('openDataDirBtn')}
              </button>
            </div>
          </div>
        ),
      },
      {
        id: 'reset-overrides',
        category: 'data',
        group: ui.groupStorageMaintenance,
        searchText: `${t('resetOverridesBtn')} ${ui.resetOverridesDesc} reset categories override sıfırla kategori`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon">
                <RotateCcw size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('resetOverridesBtn')}</div>
                <div className="settings-row-desc">{ui.resetOverridesDesc}</div>
              </div>
            </div>
            <div className="settings-row-control">
              <button className="btn btn-sm" onClick={() => void onResetOverrides()}>
                <RotateCcw size={13} />
                {t('resetOverridesBtn')}
              </button>
            </div>
          </div>
        ),
      },
      {
        id: 'clear-history',
        category: 'data',
        group: ui.groupStorageMaintenance,
        searchText: `${t('clearHistoryBtn')} ${ui.clearHistoryDesc} history clear delete geçmiş temizle sil`,
        render: () => (
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-icon danger">
                <Trash2 size={15} />
              </div>
              <div className="settings-row-text">
                <div className="settings-row-title">{t('clearHistoryBtn')}</div>
                <div className="settings-row-desc">{ui.clearHistoryDesc}</div>
              </div>
            </div>
            <div className="settings-row-control">
              <button className="btn btn-sm btn-danger" onClick={() => void onClearHistory()}>
                <Trash2 size={13} />
                {t('clearHistoryBtn')}
              </button>
            </div>
          </div>
        ),
      },
    ];
    return list;
  }, [
    lang,
    t,
    ui,
    settings,
    watchStatus,
    folderWatchStatus,
    antiScrambleStatus,
    updateState,
    autoLaunchStatus,
    uptimeStatus,
    testingUptime,
    watchedDirs,
    realWatchedDirs,
    maxFolders,
    isAtMaxFolders,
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
    onToast,
  ]);

  const normalizedQuery = normalizeTurkishSearch(searchQuery.trim());
  const isSearching = normalizedQuery.length > 0;

  const matchingItems = useMemo(() => {
    if (!isSearching) {
      return items.filter((item) => item.category === activeCategory);
    }
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const catLabel = ui.categories[item.category].label;
      const haystack = normalizeTurkishSearch(`${catLabel} ${item.group} ${item.searchText}`);
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [items, isSearching, normalizedQuery, activeCategory, ui.categories]);

  const categoryMatchCounts = useMemo(() => {
    if (!isSearching) return null;
    const counts: Record<SettingsCategoryId, number> = {
      general: 0,
      automation: 0,
      system: 0,
      updates: 0,
      data: 0,
    };
    for (const item of matchingItems) {
      counts[item.category] += 1;
    }
    return counts;
  }, [isSearching, matchingItems]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ key: string; title: string; items: SettingItemDef[] }> = [];
    const map = new Map<string, { key: string; title: string; items: SettingItemDef[] }>();
    for (const item of matchingItems) {
      const key = isSearching ? `${item.category}::${item.group}` : item.group;
      const title = isSearching
        ? `${ui.categories[item.category].label} · ${item.group}`
        : item.group;
      let grp = map.get(key);
      if (!grp) {
        grp = { key, title, items: [] };
        map.set(key, grp);
        groups.push(grp);
      }
      grp.items.push(item);
    }
    return groups;
  }, [matchingItems, isSearching, ui.categories]);

  return (
    <div className="settings-shell">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('settingsHeading')}</h1>
          <p>{t('settingsDesc')}</p>
        </div>
        <div className="page-actions">
          <div className="settings-search-box">
            <Search size={14} className="settings-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="settings-search-input"
              placeholder={ui.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  setSearchQuery('');
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="settings-search-clear"
                title={ui.clearSearch}
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settingsHeading')}>
          {categoriesMeta.map((cat) => {
            const meta = ui.categories[cat.id];
            const isActive = !isSearching && activeCategory === cat.id;
            const matchCount = categoryMatchCounts ? categoryMatchCounts[cat.id] : null;
            return (
              <button
                key={cat.id}
                type="button"
                className={`settings-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setActiveCategory(cat.id);
                  if (isSearching) setSearchQuery('');
                }}
              >
                <span className="settings-nav-icon">{cat.icon}</span>
                <span className="settings-nav-label">{meta.label}</span>
                {matchCount !== null ? (
                  <span className={`nav-badge mono ${matchCount > 0 ? 'settings-nav-hit' : ''}`}>
                    {matchCount}
                  </span>
                ) : (
                  cat.dot && <span className={`settings-nav-dot ${cat.dot}`} />
                )}
              </button>
            );
          })}
        </nav>

        <div className="settings-content">
          {isSearching ? (
            <div className="settings-section-banner">
              <div>
                <h2 className="settings-section-title">
                  {ui.searchResultsTitle(matchingItems.length)}
                </h2>
                <p className="settings-section-desc">“{searchQuery.trim()}”</p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                <X size={13} />
                {ui.clearSearch}
              </button>
            </div>
          ) : (
            <div className="settings-section-banner">
              <div>
                <h2 className="settings-section-title">
                  {ui.categories[activeCategory].label}
                </h2>
                <p className="settings-section-desc">
                  {ui.categories[activeCategory].desc}
                </p>
              </div>
            </div>
          )}

          {groupedSections.length === 0 ? (
            <div className="empty-state settings-empty">
              <Search size={24} color="var(--ink-muted)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                {ui.noSearchResultsTitle}
              </div>
              <div style={{ fontSize: 12.5 }}>{ui.noSearchResultsSub}</div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginTop: 6 }}
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                {ui.clearSearch}
              </button>
            </div>
          ) : (
            groupedSections.map((group) => (
              <section key={group.key} className="settings-group">
                <div className="settings-group-label">{group.title}</div>
                <div className="settings-card">
                  {group.items.map((item) => (
                    <div key={item.id} className="settings-card-entry">
                      {item.render()}
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
