import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpCircle,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FolderOpen,
  Gamepad2,
  Grid2x2,
  HardDrive,
  Info,
  List,
  MoreHorizontal,
  Package,
  Pin,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Star,
  Tag,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppCategoryId,
  AppLanguage,
  AppScanResult,
  AppUsageSummary,
  InstalledApp,
  LeftoverScanResult,
  SystemCriticalReasonKey,
  WingetUpgradeItem,
  WingetUpgradeProgress,
} from '@shared/types';
import { APP_CATEGORIES, CATEGORY_MAP } from '@shared/categories';
import { isSystemComponentApp, matchAppToUsage } from '@shared/appHelpers';
import { matchWingetUpgradeToApp } from '@shared/wingetMatch';
import { CATEGORY_I18N, getLocaleTag, useI18n } from '../i18n';
import {
  formatBytes,
  formatDuration,
  formatRelativeTime,
  getInitials,
  normalizeTurkishSearch,
} from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface AppsViewProps {
  scanResult: AppScanResult | null;
  icons: Record<string, string>;
  loading: boolean;
  unusedHeavyIds?: string[];
  initialFilter?: 'all' | 'unused-heavy' | null;
  onClearInitialFilter?: () => void;
  wingetCheckNonce?: number;
  onConsumeWingetCheck?: () => void;
  onRescan: () => void;
  onLaunch: (app: InstalledApp) => void;
  onUninstall: (
    app: InstalledApp
  ) => Promise<{ ok: boolean; method: 'registry' | 'steam' | 'uwp' | 'settings'; waited?: boolean }>;
  onOpenFolder: (targetPath: string) => void;
  onChangeCategory: (appId: string, category: AppCategoryId | null) => void;
  onToggleFavorite: (appId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type ViewMode = 'list' | 'grid';
type FilterMode = 'all' | 'games' | 'favorites' | 'updates' | 'unused-heavy';
type SortMode =
  | 'most-used'
  | 'recently-opened'
  | 'recently-installed'
  | 'size-desc'
  | 'size-asc'
  | 'name-asc'
  | 'name-desc';

interface RowMenuState {
  appId: string;
  top: number;
  right: number;
  placeAbove: boolean;
}

interface AppsViewUi {
  wingetFoundUpdates: (count: number) => string;
  wingetErrorFallback: string;
  wingetUpdatedSingle: (name: string, version: string) => string;
  wingetUpdateFailedSingle: (name: string) => string;
  wingetBatchFinished: (succeeded: number, failed: number, cancelled: boolean) => string;
  leftoverScanFailed: string;
  leftoverMovedToast: (count: number, size: string) => string;
  leftoverCleanFailed: string;
  pathCopied: string;
  pathCopyFailed: string;
  launchTypeExe: string;
  launchTypeLnk: string;
  launchTypeUri: string;
  sourceStartMenu: string;
  sourceRegistry: string;
  sourceDesktop: string;
  unknownPublisher: string;
  colApplication: string;
  colCategory: string;
  colSize: string;
  colLastUsed: string;
  colActions: string;
  trackedUsage: (duration: string) => string;
  rowHint: string;
  activeNow: string;
  unpin: string;
  pinToTop: string;
  moreActions: string;
  statApps: string;
  statGames: string;
  statPinned: string;
  hiddenSysNote: (count: number) => string;
  statUpdatesReady: string;
  wingetCheckingMsg: string;
  retry: string;
  dismiss: string;
  wingetUpdatesAvailable: (count: number) => string;
  filterBtn: string;
  allUpToDate: string;
  unusedHeavyTitle: string;
  unusedHeavyLabel: string;
  pinnedLabel: string;
  searchPlaceholder: string;
  clearSearch: string;
  filterByCategory: string;
  sortAppsAria: string;
  sortMostUsed: string;
  sortRecentlyOpened: string;
  sortRecentlyInstalled: string;
  sortSizeDesc: string;
  sortSizeAsc: string;
  sortNameAsc: string;
  sortNameDesc: string;
  sysCompTooltip: string;
  sysCompLabel: string;
  listView: string;
  gridView: string;
  unusedCriteriaNote: string;
  resetFilters: string;
  showSysComp: string;
  pinnedAppsAria: string;
  appsAria: string;
  allGames: string;
  allApps: string;
  details: string;
  fileLocation: string;
  uninstall: string;
  close: string;
  scanLeftovers: string;
  version: string;
  diskSize: string;
  installed: string;
  launchType: string;
  source: string;
  installLocation: string;
  copyPath: string;
  launchTarget: string;
  protectedSysComp: string;
}

const UI: Record<AppLanguage, AppsViewUi> = {
  tr: {
    wingetFoundUpdates: (count) => `${count} uygulama güncellemesi bulundu.`,
    wingetErrorFallback: 'WinGet hatası',
    wingetUpdatedSingle: (name, version) => `${name} ${version} sürümüne güncellendi.`,
    wingetUpdateFailedSingle: (name) => `${name} güncellenemedi.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet tamamlandı: ${succeeded} güncellendi${failed > 0 ? `, ${failed} başarısız` : ''}${cancelled ? ' (durduruldu)' : ''}.`,
    leftoverScanFailed: 'Artık dosya taraması başarısız oldu.',
    leftoverMovedToast: (count, size) =>
      `${count} artık klasör (${size}) Geri Dönüşüm Kutusuna taşındı.`,
    leftoverCleanFailed: 'Artık öğeler temizlenemedi.',
    pathCopied: 'Yol panoya kopyalandı.',
    pathCopyFailed: 'Yol kopyalanamadı.',
    launchTypeExe: 'Uygulama (.exe)',
    launchTypeLnk: 'Kısayol (.lnk)',
    launchTypeUri: 'Protokol (URI)',
    sourceStartMenu: 'Başlat Menüsü',
    sourceRegistry: 'Kayıt Defteri',
    sourceDesktop: 'Masaüstü',
    unknownPublisher: 'Bilinmeyen Yayıncı',
    colApplication: 'Uygulama',
    colCategory: 'Kategori',
    colSize: 'Boyut',
    colLastUsed: 'Son Kullanım',
    colActions: 'İşlemler',
    trackedUsage: (duration) => `Takip edilen ön plan kullanımı: ${duration}`,
    rowHint: 'Detaylar için tıkla · Açmak için çift tıkla',
    activeNow: 'Şu an açık',
    unpin: 'Sabitlemeyi kaldır',
    pinToTop: 'Üste sabitle',
    moreActions: 'Diğer işlemler',
    statApps: 'uygulama',
    statGames: 'oyun',
    statPinned: 'sabitlenen',
    hiddenSysNote: (count) => `${count} sistem bileşeni gizli`,
    statUpdatesReady: 'güncelleme hazır',
    wingetCheckingMsg: 'Kurulu paketler Microsoft WinGet ile kontrol ediliyor...',
    retry: 'Tekrar Dene',
    dismiss: 'Kapat',
    wingetUpdatesAvailable: (count) => `WinGet ile ${count} uygulama güncellenebilir`,
    filterBtn: 'Göster',
    allUpToDate: 'Tüm uygulamalar güncel.',
    unusedHeavyTitle: 'Son 60 gündür açılmamış ve 500 MB üstü uygulamalar',
    unusedHeavyLabel: '60+ gündür açılmayan',
    pinnedLabel: 'Sabitlenenler',
    searchPlaceholder: 'Uygulama ara...',
    clearSearch: 'Temizle',
    filterByCategory: 'Kategoriye göre filtrele',
    sortAppsAria: 'Uygulamaları sırala',
    sortMostUsed: 'En Sık Kullanılan',
    sortRecentlyOpened: 'Son Açılan',
    sortRecentlyInstalled: 'Son Kurulan',
    sortSizeDesc: 'Boyut: En Büyük',
    sortSizeAsc: 'Boyut: En Küçük',
    sortNameAsc: 'Ad: A–Z',
    sortNameDesc: 'Ad: Z–A',
    sysCompTooltip:
      'Yönetimsel Araçlar, Karakter Eşlem ve Ayarlar gibi yerleşik Windows bileşenlerini göster veya gizle',
    sysCompLabel: 'Sistem bileşenleri',
    listView: 'Liste görünümü',
    gridView: 'Izgara görünümü',
    unusedCriteriaNote:
      'Son 60 gündür açıldığı kaydedilmeyen ve 500 MB üstündeki uygulamalar listeleniyor. Seyrek kullanılan her uygulama gereksiz değildir; kaldırmadan önce kontrol et.',
    resetFilters: 'Filtreleri Sıfırla',
    showSysComp: 'Sistem bileşenlerini göster',
    pinnedAppsAria: 'Sabitlenen uygulamalar',
    appsAria: 'Uygulamalar',
    allGames: 'Tüm Oyunlar',
    allApps: 'Tüm Uygulamalar',
    details: 'Detaylar',
    fileLocation: 'Dosya Konumu',
    uninstall: 'Kaldır',
    close: 'Kapat',
    scanLeftovers: 'Artıkları Tara',
    version: 'Sürüm',
    diskSize: 'Disk Boyutu',
    installed: 'Kurulum Tarihi',
    launchType: 'Başlatma Türü',
    source: 'Kaynak',
    installLocation: 'Kurulum Konumu',
    copyPath: 'Yolu kopyala',
    launchTarget: 'Başlatma Hedefi',
    protectedSysComp: 'Korumalı sistem bileşeni',
  },
  en: {
    wingetFoundUpdates: (count) => `Found ${count} WinGet app updates.`,
    wingetErrorFallback: 'WinGet error',
    wingetUpdatedSingle: (name, version) => `Updated ${name} to ${version}.`,
    wingetUpdateFailedSingle: (name) => `Could not update ${name}.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet finished: ${succeeded} updated${failed > 0 ? `, ${failed} failed` : ''}${cancelled ? ' (stopped)' : ''}.`,
    leftoverScanFailed: 'Leftover scan failed.',
    leftoverMovedToast: (count, size) =>
      `Moved ${count} leftover folder(s) (${size}) to Recycle Bin.`,
    leftoverCleanFailed: 'Could not clean leftover items.',
    pathCopied: 'Path copied to clipboard.',
    pathCopyFailed: 'Could not copy path.',
    launchTypeExe: 'Executable (.exe)',
    launchTypeLnk: 'Shortcut (.lnk)',
    launchTypeUri: 'Protocol (URI)',
    sourceStartMenu: 'Start Menu',
    sourceRegistry: 'Windows Registry',
    sourceDesktop: 'Desktop',
    unknownPublisher: 'Unknown Publisher',
    colApplication: 'Application',
    colCategory: 'Category',
    colSize: 'Size',
    colLastUsed: 'Last Used',
    colActions: 'Actions',
    trackedUsage: (duration) => `Tracked foreground usage: ${duration}`,
    rowHint: 'Click for details · Double-click to open',
    activeNow: 'Active now',
    unpin: 'Unpin',
    pinToTop: 'Pin to top',
    moreActions: 'More actions',
    statApps: 'apps',
    statGames: 'games',
    statPinned: 'pinned',
    hiddenSysNote: (count) => `${count} system components hidden`,
    statUpdatesReady: 'updates ready',
    wingetCheckingMsg: 'Checking installed packages with Microsoft WinGet...',
    retry: 'Retry',
    dismiss: 'Dismiss',
    wingetUpdatesAvailable: (count) => `${count} app updates available via WinGet`,
    filterBtn: 'Filter',
    allUpToDate: 'All installed packages are up to date.',
    unusedHeavyTitle: 'Not opened in the last 60 days and larger than 500 MB',
    unusedHeavyLabel: 'Not opened in 60+ days',
    pinnedLabel: 'Pinned',
    searchPlaceholder: 'Search apps...',
    clearSearch: 'Clear search',
    filterByCategory: 'Filter by category',
    sortAppsAria: 'Sort applications',
    sortMostUsed: 'Most Frequently Used',
    sortRecentlyOpened: 'Recently Opened',
    sortRecentlyInstalled: 'Recently Installed',
    sortSizeDesc: 'Size: Largest',
    sortSizeAsc: 'Size: Smallest',
    sortNameAsc: 'Name: A–Z',
    sortNameDesc: 'Name: Z–A',
    sysCompTooltip:
      'Show or hide built-in Windows tools such as Administrative Tools, Character Map, and Settings',
    sysCompLabel: 'System components',
    listView: 'List view',
    gridView: 'Grid view',
    unusedCriteriaNote:
      'Showing apps over 500 MB with no recorded launch in the last 60 days. Not all infrequent apps are unnecessary—review before uninstalling.',
    resetFilters: 'Reset Filters',
    showSysComp: 'Show system components',
    pinnedAppsAria: 'Pinned applications',
    appsAria: 'Applications',
    allGames: 'All Games',
    allApps: 'All Applications',
    details: 'Details',
    fileLocation: 'File Location',
    uninstall: 'Uninstall',
    close: 'Close',
    scanLeftovers: 'Scan Leftovers',
    version: 'Version',
    diskSize: 'Disk Size',
    installed: 'Installed',
    launchType: 'Launch Type',
    source: 'Source',
    installLocation: 'Install Location',
    copyPath: 'Copy path',
    launchTarget: 'Launch Target',
    protectedSysComp: 'Protected system component',
  },
  de: {
    wingetFoundUpdates: (count) => `${count} WinGet-App-Updates gefunden.`,
    wingetErrorFallback: 'WinGet-Fehler',
    wingetUpdatedSingle: (name, version) => `${name} auf ${version} aktualisiert.`,
    wingetUpdateFailedSingle: (name) => `${name} konnte nicht aktualisiert werden.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet abgeschlossen: ${succeeded} aktualisiert${failed > 0 ? `, ${failed} fehlgeschlagen` : ''}${cancelled ? ' (gestoppt)' : ''}.`,
    leftoverScanFailed: 'Suche nach Restdateien fehlgeschlagen.',
    leftoverMovedToast: (count, size) =>
      `${count} Restordner (${size}) in den Papierkorb verschoben.`,
    leftoverCleanFailed: 'Restdateien konnten nicht bereinigt werden.',
    pathCopied: 'Pfad in die Zwischenablage kopiert.',
    pathCopyFailed: 'Pfad konnte nicht kopiert werden.',
    launchTypeExe: 'Ausführbare Datei (.exe)',
    launchTypeLnk: 'Verknüpfung (.lnk)',
    launchTypeUri: 'Protokoll (URI)',
    sourceStartMenu: 'Startmenü',
    sourceRegistry: 'Windows-Registrierung',
    sourceDesktop: 'Desktop',
    unknownPublisher: 'Unbekannter Herausgeber',
    colApplication: 'Anwendung',
    colCategory: 'Kategorie',
    colSize: 'Größe',
    colLastUsed: 'Zuletzt genutzt',
    colActions: 'Aktionen',
    trackedUsage: (duration) => `Erfasste Vordergrundnutzung: ${duration}`,
    rowHint: 'Klicken für Details · Doppelklick zum Öffnen',
    activeNow: 'Gerade aktiv',
    unpin: 'Lösen',
    pinToTop: 'Oben anheften',
    moreActions: 'Weitere Aktionen',
    statApps: 'Apps',
    statGames: 'Spiele',
    statPinned: 'angeheftet',
    hiddenSysNote: (count) => `${count} Systemkomponenten ausgeblendet`,
    statUpdatesReady: 'Updates verfügbar',
    wingetCheckingMsg: 'Installierte Pakete werden mit Microsoft WinGet geprüft...',
    retry: 'Erneut versuchen',
    dismiss: 'Schließen',
    wingetUpdatesAvailable: (count) => `${count} App-Updates über WinGet verfügbar`,
    filterBtn: 'Filtern',
    allUpToDate: 'Alle installierten Pakete sind auf dem neuesten Stand.',
    unusedHeavyTitle: 'Seit 60 Tagen nicht geöffnet und größer als 500 MB',
    unusedHeavyLabel: '60+ Tage nicht geöffnet',
    pinnedLabel: 'Angeheftet',
    searchPlaceholder: 'Apps suchen...',
    clearSearch: 'Suche löschen',
    filterByCategory: 'Nach Kategorie filtern',
    sortAppsAria: 'Anwendungen sortieren',
    sortMostUsed: 'Am häufigsten genutzt',
    sortRecentlyOpened: 'Zuletzt geöffnet',
    sortRecentlyInstalled: 'Zuletzt installiert',
    sortSizeDesc: 'Größe: Größte zuerst',
    sortSizeAsc: 'Größe: Kleinste zuerst',
    sortNameAsc: 'Name: A–Z',
    sortNameDesc: 'Name: Z–A',
    sysCompTooltip:
      'Integrierte Windows-Tools wie Verwaltung, Zeichentabelle und Einstellungen ein- oder ausblenden',
    sysCompLabel: 'Systemkomponenten',
    listView: 'Listenansicht',
    gridView: 'Rasteransicht',
    unusedCriteriaNote:
      'Es werden Apps über 500 MB ohne erfassten Start in den letzten 60 Tagen angezeigt. Nicht jede selten genutzte App ist überflüssig – vor der Deinstallation prüfen.',
    resetFilters: 'Filter zurücksetzen',
    showSysComp: 'Systemkomponenten anzeigen',
    pinnedAppsAria: 'Angeheftete Anwendungen',
    appsAria: 'Anwendungen',
    allGames: 'Alle Spiele',
    allApps: 'Alle Anwendungen',
    details: 'Details',
    fileLocation: 'Dateipfad öffnen',
    uninstall: 'Deinstallieren',
    close: 'Schließen',
    scanLeftovers: 'Reste suchen',
    version: 'Version',
    diskSize: 'Speichergröße',
    installed: 'Installiert am',
    launchType: 'Starttyp',
    source: 'Quelle',
    installLocation: 'Installationspfad',
    copyPath: 'Pfad kopieren',
    launchTarget: 'Startziel',
    protectedSysComp: 'Geschützte Systemkomponente',
  },
  es: {
    wingetFoundUpdates: (count) => `Se encontraron ${count} actualizaciones en WinGet.`,
    wingetErrorFallback: 'Error de WinGet',
    wingetUpdatedSingle: (name, version) => `${name} actualizado a ${version}.`,
    wingetUpdateFailedSingle: (name) => `No se pudo actualizar ${name}.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet finalizado: ${succeeded} actualizadas${failed > 0 ? `, ${failed} con error` : ''}${cancelled ? ' (detenido)' : ''}.`,
    leftoverScanFailed: 'Error al buscar archivos residuales.',
    leftoverMovedToast: (count, size) =>
      `${count} carpeta(s) residual(es) (${size}) movida(s) a la Papelera de reciclaje.`,
    leftoverCleanFailed: 'No se pudieron limpiar los elementos residuales.',
    pathCopied: 'Ruta copiada al portapapeles.',
    pathCopyFailed: 'No se pudo copiar la ruta.',
    launchTypeExe: 'Ejecutable (.exe)',
    launchTypeLnk: 'Acceso directo (.lnk)',
    launchTypeUri: 'Protocolo (URI)',
    sourceStartMenu: 'Menú Inicio',
    sourceRegistry: 'Registro de Windows',
    sourceDesktop: 'Escritorio',
    unknownPublisher: 'Editor desconocido',
    colApplication: 'Aplicación',
    colCategory: 'Categoría',
    colSize: 'Tamaño',
    colLastUsed: 'Último uso',
    colActions: 'Acciones',
    trackedUsage: (duration) => `Uso en primer plano registrado: ${duration}`,
    rowHint: 'Clic para detalles · Doble clic para abrir',
    activeNow: 'Activa ahora',
    unpin: 'Desfijar',
    pinToTop: 'Fijar arriba',
    moreActions: 'Más acciones',
    statApps: 'aplicaciones',
    statGames: 'juegos',
    statPinned: 'fijadas',
    hiddenSysNote: (count) => `${count} componentes del sistema ocultos`,
    statUpdatesReady: 'actualizaciones listas',
    wingetCheckingMsg: 'Comprobando paquetes instalados con Microsoft WinGet...',
    retry: 'Reintentar',
    dismiss: 'Descartar',
    wingetUpdatesAvailable: (count) => `${count} actualizaciones disponibles mediante WinGet`,
    filterBtn: 'Filtrar',
    allUpToDate: 'Todos los paquetes instalados están actualizados.',
    unusedHeavyTitle: 'Sin abrir en los últimos 60 días y mayores de 500 MB',
    unusedHeavyLabel: 'Sin abrir en 60+ días',
    pinnedLabel: 'Fijadas',
    searchPlaceholder: 'Buscar aplicaciones...',
    clearSearch: 'Limpiar búsqueda',
    filterByCategory: 'Filtrar por categoría',
    sortAppsAria: 'Ordenar aplicaciones',
    sortMostUsed: 'Más usadas',
    sortRecentlyOpened: 'Abiertas recientemente',
    sortRecentlyInstalled: 'Instaladas recientemente',
    sortSizeDesc: 'Tamaño: Mayor',
    sortSizeAsc: 'Tamaño: Menor',
    sortNameAsc: 'Nombre: A–Z',
    sortNameDesc: 'Nombre: Z–A',
    sysCompTooltip:
      'Mostrar u ocultar herramientas integradas de Windows como Herramientas administrativas, Mapa de caracteres y Configuración',
    sysCompLabel: 'Componentes del sistema',
    listView: 'Vista de lista',
    gridView: 'Vista de cuadrícula',
    unusedCriteriaNote:
      'Se muestran aplicaciones de más de 500 MB sin inicios registrados en los últimos 60 días. No todas las apps poco usadas son innecesarias; revísalas antes de desinstalar.',
    resetFilters: 'Restablecer filtros',
    showSysComp: 'Mostrar componentes del sistema',
    pinnedAppsAria: 'Aplicaciones fijadas',
    appsAria: 'Aplicaciones',
    allGames: 'Todos los juegos',
    allApps: 'Todas las aplicaciones',
    details: 'Detalles',
    fileLocation: 'Ubicación del archivo',
    uninstall: 'Desinstalar',
    close: 'Cerrar',
    scanLeftovers: 'Buscar residuos',
    version: 'Versión',
    diskSize: 'Tamaño en disco',
    installed: 'Instalado',
    launchType: 'Tipo de inicio',
    source: 'Origen',
    installLocation: 'Ubicación de instalación',
    copyPath: 'Copiar ruta',
    launchTarget: 'Destino de inicio',
    protectedSysComp: 'Componente del sistema protegido',
  },
  fr: {
    wingetFoundUpdates: (count) => `${count} mises à jour WinGet trouvées.`,
    wingetErrorFallback: 'Erreur WinGet',
    wingetUpdatedSingle: (name, version) => `${name} mis à jour vers ${version}.`,
    wingetUpdateFailedSingle: (name) => `Impossible de mettre à jour ${name}.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet terminé : ${succeeded} mises à jour${failed > 0 ? `, ${failed} échecs` : ''}${cancelled ? ' (arrêté)' : ''}.`,
    leftoverScanFailed: 'Échec de l’analyse des fichiers résiduels.',
    leftoverMovedToast: (count, size) =>
      `${count} dossier(s) résiduel(s) (${size}) déplacé(s) dans la Corbeille.`,
    leftoverCleanFailed: 'Impossible de nettoyer les éléments résiduels.',
    pathCopied: 'Chemin copié dans le presse-papiers.',
    pathCopyFailed: 'Impossible de copier le chemin.',
    launchTypeExe: 'Exécutable (.exe)',
    launchTypeLnk: 'Raccourci (.lnk)',
    launchTypeUri: 'Protocole (URI)',
    sourceStartMenu: 'Menu Démarrer',
    sourceRegistry: 'Registre Windows',
    sourceDesktop: 'Bureau',
    unknownPublisher: 'Éditeur inconnu',
    colApplication: 'Application',
    colCategory: 'Catégorie',
    colSize: 'Taille',
    colLastUsed: 'Dernière utilisation',
    colActions: 'Actions',
    trackedUsage: (duration) => `Temps actif au premier plan : ${duration}`,
    rowHint: 'Cliquer pour les détails · Double-cliquer pour ouvrir',
    activeNow: 'Actif',
    unpin: 'Détacher',
    pinToTop: 'Épingler en haut',
    moreActions: 'Plus d’actions',
    statApps: 'applications',
    statGames: 'jeux',
    statPinned: 'épinglées',
    hiddenSysNote: (count) => `${count} composants système masqués`,
    statUpdatesReady: 'mises à jour prêtes',
    wingetCheckingMsg: 'Vérification des paquets installés via Microsoft WinGet...',
    retry: 'Réessayer',
    dismiss: 'Fermer',
    wingetUpdatesAvailable: (count) => `${count} mises à jour disponibles via WinGet`,
    filterBtn: 'Filtrer',
    allUpToDate: 'Tous les paquets installés sont à jour.',
    unusedHeavyTitle: 'Non ouvertes depuis 60 jours et supérieures à 500 Mo',
    unusedHeavyLabel: 'Non ouvertes (60+ j)',
    pinnedLabel: 'Épinglées',
    searchPlaceholder: 'Rechercher des applications...',
    clearSearch: 'Effacer la recherche',
    filterByCategory: 'Filtrer par catégorie',
    sortAppsAria: 'Trier les applications',
    sortMostUsed: 'Les plus utilisées',
    sortRecentlyOpened: 'Ouvertes récemment',
    sortRecentlyInstalled: 'Installées récemment',
    sortSizeDesc: 'Taille : Plus grande',
    sortSizeAsc: 'Taille : Plus petite',
    sortNameAsc: 'Nom : A–Z',
    sortNameDesc: 'Nom : Z–A',
    sysCompTooltip:
      'Afficher ou masquer les outils intégrés de Windows comme Outils d’administration, Table des caractères et Paramètres',
    sysCompLabel: 'Composants système',
    listView: 'Vue liste',
    gridView: 'Vue grille',
    unusedCriteriaNote:
      'Affiche les applications de plus de 500 Mo sans lancement enregistré ces 60 derniers jours. Toutes les apps peu utilisées ne sont pas inutiles ; vérifiez avant de désinstaller.',
    resetFilters: 'Réinitialiser les filtres',
    showSysComp: 'Afficher les composants système',
    pinnedAppsAria: 'Applications épinglées',
    appsAria: 'Applications',
    allGames: 'Tous les jeux',
    allApps: 'Toutes les applications',
    details: 'Détails',
    fileLocation: 'Emplacement du fichier',
    uninstall: 'Désinstaller',
    close: 'Fermer',
    scanLeftovers: 'Analyser les résidus',
    version: 'Version',
    diskSize: 'Taille disque',
    installed: 'Installée le',
    launchType: 'Type de lancement',
    source: 'Source',
    installLocation: 'Dossier d’installation',
    copyPath: 'Copier le chemin',
    launchTarget: 'Cible de lancement',
    protectedSysComp: 'Composant système protégé',
  },
  pt: {
    wingetFoundUpdates: (count) => `${count} atualizações do WinGet encontradas.`,
    wingetErrorFallback: 'Erro do WinGet',
    wingetUpdatedSingle: (name, version) => `${name} atualizado para ${version}.`,
    wingetUpdateFailedSingle: (name) => `Não foi possível atualizar ${name}.`,
    wingetBatchFinished: (succeeded, failed, cancelled) =>
      `WinGet concluído: ${succeeded} atualizados${failed > 0 ? `, ${failed} com falha` : ''}${cancelled ? ' (interrompido)' : ''}.`,
    leftoverScanFailed: 'Falha ao buscar arquivos residuais.',
    leftoverMovedToast: (count, size) =>
      `${count} pasta(s) residual(is) (${size}) movida(s) para a Lixeira.`,
    leftoverCleanFailed: 'Não foi possível limpar os itens residuais.',
    pathCopied: 'Caminho copiado para a área de transferência.',
    pathCopyFailed: 'Não foi possível copiar o caminho.',
    launchTypeExe: 'Executável (.exe)',
    launchTypeLnk: 'Atalho (.lnk)',
    launchTypeUri: 'Protocolo (URI)',
    sourceStartMenu: 'Menu Iniciar',
    sourceRegistry: 'Registro do Windows',
    sourceDesktop: 'Área de Trabalho',
    unknownPublisher: 'Editor desconhecido',
    colApplication: 'Aplicativo',
    colCategory: 'Categoria',
    colSize: 'Tamanho',
    colLastUsed: 'Último uso',
    colActions: 'Ações',
    trackedUsage: (duration) => `Uso em primeiro plano registrado: ${duration}`,
    rowHint: 'Clique para detalhes · Clique duplo para abrir',
    activeNow: 'Ativo agora',
    unpin: 'Desafixar',
    pinToTop: 'Fixar no topo',
    moreActions: 'Mais ações',
    statApps: 'aplicativos',
    statGames: 'jogos',
    statPinned: 'fixados',
    hiddenSysNote: (count) => `${count} componentes do sistema ocultos`,
    statUpdatesReady: 'atualizações prontas',
    wingetCheckingMsg: 'Verificando pacotes instalados com o Microsoft WinGet...',
    retry: 'Tentar novamente',
    dismiss: 'Dispensar',
    wingetUpdatesAvailable: (count) => `${count} atualizações disponíveis via WinGet`,
    filterBtn: 'Filtrar',
    allUpToDate: 'Todos os pacotes instalados estão atualizados.',
    unusedHeavyTitle: 'Sem abrir nos últimos 60 dias e maiores que 500 MB',
    unusedHeavyLabel: 'Sem abrir há 60+ dias',
    pinnedLabel: 'Fixados',
    searchPlaceholder: 'Buscar aplicativos...',
    clearSearch: 'Limpar busca',
    filterByCategory: 'Filtrar por categoria',
    sortAppsAria: 'Ordenar aplicativos',
    sortMostUsed: 'Mais usados',
    sortRecentlyOpened: 'Abertos recentemente',
    sortRecentlyInstalled: 'Instalados recentemente',
    sortSizeDesc: 'Tamanho: Maior',
    sortSizeAsc: 'Tamanho: Menor',
    sortNameAsc: 'Nome: A–Z',
    sortNameDesc: 'Nome: Z–A',
    sysCompTooltip:
      'Mostrar ou ocultar ferramentas nativas do Windows como Ferramentas Administrativas, Mapa de Caracteres e Configurações',
    sysCompLabel: 'Componentes do sistema',
    listView: 'Visualização em lista',
    gridView: 'Visualização em grade',
    unusedCriteriaNote:
      'Exibindo aplicativos acima de 500 MB sem abertura registrada nos últimos 60 dias. Nem todo aplicativo pouco usado é desnecessário — revise antes de desinstalar.',
    resetFilters: 'Redefinir filtros',
    showSysComp: 'Mostrar componentes do sistema',
    pinnedAppsAria: 'Aplicativos fixados',
    appsAria: 'Aplicativos',
    allGames: 'Todos os jogos',
    allApps: 'Todos os aplicativos',
    details: 'Detalhes',
    fileLocation: 'Local do arquivo',
    uninstall: 'Desinstalar',
    close: 'Fechar',
    scanLeftovers: 'Buscar resíduos',
    version: 'Versão',
    diskSize: 'Tamanho em disco',
    installed: 'Instalado em',
    launchType: 'Tipo de inicialização',
    source: 'Origem',
    installLocation: 'Local de instalação',
    copyPath: 'Copiar caminho',
    launchTarget: 'Destino de execução',
    protectedSysComp: 'Componente protegido do sistema',
  },
};

export function AppsView({
  scanResult,
  icons,
  loading,
  unusedHeavyIds = [],
  initialFilter,
  onClearInitialFilter,
  wingetCheckNonce = 0,
  onConsumeWingetCheck,
  onRescan,
  onLaunch,
  onUninstall,
  onOpenFolder,
  onChangeCategory,
  onToggleFavorite,
  onToast,
}: AppsViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const catText = CATEGORY_I18N[lang];
  const formatPublisher = (publisher: string) =>
    publisher === 'Bilinmeyen Yayıncı' ? ui.unknownPublisher : publisher;
  const [selectedCategory, setSelectedCategory] = useState<AppCategoryId | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('most-used');
  const [showSystemComponents, setShowSystemComponents] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCatAppId, setEditingCatAppId] = useState<string | null>(null);
  const [detailAppId, setDetailAppId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<RowMenuState | null>(null);
  const [usageItems, setUsageItems] = useState<AppUsageSummary[]>([]);

  const rowClickTimerRef = useRef<number | null>(null);

  // Uninstall & Post-Uninstall Safe Leftover Scanner State
  const [uninstallTarget, setUninstallTarget] = useState<InstalledApp | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);

  const [leftoverTarget, setLeftoverTarget] = useState<InstalledApp | null>(null);
  const [leftoverScanning, setLeftoverScanning] = useState(false);
  const [leftoverResult, setLeftoverResult] = useState<LeftoverScanResult | null>(null);
  const [selectedLeftovers, setSelectedLeftovers] = useState<Set<string>>(new Set());
  const [cleaningLeftovers, setCleaningLeftovers] = useState(false);

  // WinGet App Updater State (silently hidden if winget is not installed)
  const [wingetAvailable, setWingetAvailable] = useState<boolean>(false);
  const [wingetChecking, setWingetChecking] = useState<boolean>(false);
  const [wingetUpgrades, setWingetUpgrades] = useState<WingetUpgradeItem[]>([]);
  const [wingetCheckedOnce, setWingetCheckedOnce] = useState<boolean>(false);
  const [wingetError, setWingetError] = useState<string | null>(null);
  const [wingetBannerDismissed, setWingetBannerDismissed] = useState<boolean>(false);
  const [upgradingIds, setUpgradingIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<WingetUpgradeProgress | null>(null);
  const [batchUpdating, setBatchUpdating] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    window.kapsul.winget
      .availability()
      .then((res) => {
        if (!cancelled) setWingetAvailable(Boolean(res?.available));
      })
      .catch(() => {
        if (!cancelled) setWingetAvailable(false);
      });

    window.kapsul.usage
      .snapshot('all')
      .then((snap) => {
        if (!cancelled) setUsageItems(Array.isArray(snap?.items) ? snap.items : []);
      })
      .catch(() => {
        if (!cancelled) setUsageItems([]);
      });

    const unsub = window.kapsul.winget.onProgress((p) => {
      setBatchProgress(p);
    });
    return () => {
      cancelled = true;
      unsub();
      if (rowClickTimerRef.current !== null) {
        window.clearTimeout(rowClickTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  useEffect(() => {
    if (initialFilter) {
      setFilterMode(initialFilter);
      setSelectedCategory('all');
      onClearInitialFilter?.();
    }
  }, [initialFilter, onClearInitialFilter]);

  useEffect(() => {
    if (wingetCheckNonce > 0) {
      onConsumeWingetCheck?.();
      void handleCheckWinget();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wingetCheckNonce]);

  useEffect(() => {
    if (!leftoverTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !leftoverScanning && !cleaningLeftovers) {
        setLeftoverTarget(null);
        setLeftoverResult(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leftoverTarget, leftoverScanning, cleaningLeftovers]);

  const reasonText = (key?: SystemCriticalReasonKey): string => {
    switch (key) {
      case 'driver-hardware':
        return t('critReasonDriver');
      case 'windows-core':
        return t('critReasonWindows');
      case 'security-av':
        return t('critReasonSecurity');
      case 'runtime-dev':
        return t('critReasonRuntime');
      case 'oem-vendor':
        return t('critReasonOem');
      default:
        return '';
    }
  };

  const handleCheckWinget = async () => {
    setWingetChecking(true);
    setWingetError(null);
    setWingetBannerDismissed(false);
    try {
      const res = await window.kapsul.winget.check();
      setWingetAvailable(res.available);
      setWingetCheckedOnce(true);
      if (!res.available) return;
      if (res.error) {
        setWingetError(res.error);
        onToast(res.error, true);
        return;
      }
      setWingetUpgrades(res.upgrades);
      if (res.upgrades.length === 0) {
        onToast(t('wingetUpToDateToast'));
      } else {
        onToast(ui.wingetFoundUpdates(res.upgrades.length));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : ui.wingetErrorFallback;
      setWingetError(msg);
      onToast(msg, true);
    } finally {
      setWingetChecking(false);
    }
  };

  const handleUpgradeSingle = async (item: WingetUpgradeItem) => {
    setUpgradingIds((prev) => new Set(prev).add(item.id));
    try {
      const res = await window.kapsul.winget.upgrade(item.id, item.name);
      if (res.ok) {
        setWingetUpgrades((prev) => prev.filter((u) => u.id !== item.id));
        onToast(ui.wingetUpdatedSingle(item.name, item.availableVersion));
        onRescan();
      } else {
        onToast(res.message || ui.wingetUpdateFailedSingle(item.name), true);
      }
    } finally {
      setUpgradingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleUpgradeAll = async () => {
    if (wingetUpgrades.length === 0 || batchUpdating) return;
    setBatchUpdating(true);
    setBatchProgress({
      activeId: wingetUpgrades[0].id,
      activeName: wingetUpgrades[0].name,
      completed: 0,
      total: wingetUpgrades.length,
      status: 'running',
    });
    try {
      const res = await window.kapsul.winget.upgradeAll(
        wingetUpgrades.map((u) => ({ id: u.id, name: u.name }))
      );
      const succeededIds = new Set(res.results.filter((r) => r.ok).map((r) => r.id));
      if (succeededIds.size > 0) {
        setWingetUpgrades((prev) => prev.filter((u) => !succeededIds.has(u.id)));
        onRescan();
      }
      onToast(
        ui.wingetBatchFinished(res.succeeded, res.failed, Boolean(res.cancelled)),
        res.failed > 0 && res.succeeded === 0
      );
    } finally {
      setBatchUpdating(false);
      setBatchProgress(null);
    }
  };

  const confirmUninstall = async () => {
    if (!uninstallTarget) return;
    const target = uninstallTarget;
    setUninstalling(true);
    try {
      const res = await onUninstall(target);
      setUninstallTarget(null);
      setRiskAck(false);
      if (res.ok) {
        setLeftoverTarget(target);
        setLeftoverResult(null);
        setSelectedLeftovers(new Set());
      }
    } finally {
      setUninstalling(false);
    }
  };

  const handleScanLeftovers = async () => {
    if (!leftoverTarget) return;
    setLeftoverScanning(true);
    try {
      const res = await window.kapsul.apps.scanLeftovers({
        name: leftoverTarget.name,
        publisher: leftoverTarget.publisher,
        installLocation: leftoverTarget.installLocation,
      });
      setLeftoverResult(res);
      setSelectedLeftovers(
        new Set(res.candidates.filter((c) => c.confidence === 'high').map((c) => c.path))
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : ui.leftoverScanFailed, true);
    } finally {
      setLeftoverScanning(false);
    }
  };

  const handleCleanLeftovers = async () => {
    if (!leftoverTarget || selectedLeftovers.size === 0) return;
    setCleaningLeftovers(true);
    try {
      const res = await window.kapsul.apps.cleanLeftovers({
        paths: Array.from(selectedLeftovers),
        allowedInstallLocation: leftoverTarget.installLocation,
      });
      if (res.cleanedCount > 0) {
        onToast(ui.leftoverMovedToast(res.cleanedCount, formatBytes(res.freedBytes)));
      } else if (res.failedCount > 0) {
        onToast(res.errors[0]?.message || ui.leftoverCleanFailed, true);
      }
      setLeftoverTarget(null);
      setLeftoverResult(null);
      setSelectedLeftovers(new Set());
      onRescan();
    } finally {
      setCleaningLeftovers(false);
    }
  };

  useEffect(() => {
    if (!detailAppId || uninstallTarget || leftoverTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDetailAppId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailAppId, uninstallTarget, leftoverTarget]);

  const copyPathToClipboard = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onToast(ui.pathCopied);
    } catch {
      onToast(ui.pathCopyFailed, true);
    }
  };

  const formatLaunchTypeLabel = (lt: InstalledApp['launchType']): string => {
    switch (lt) {
      case 'exe':
        return ui.launchTypeExe;
      case 'lnk':
        return ui.launchTypeLnk;
      case 'uwp':
        return 'Microsoft Store (UWP)';
      case 'uri':
        return ui.launchTypeUri;
      default:
        return lt;
    }
  };

  const formatSourceLabel = (src: InstalledApp['sources'][number]): string => {
    switch (src) {
      case 'steam':
        return 'Steam';
      case 'epic':
        return 'Epic Games';
      case 'riot':
        return 'Riot';
      case 'startmenu':
        return ui.sourceStartMenu;
      case 'registry':
        return ui.sourceRegistry;
      case 'uwp':
        return 'Microsoft Store';
      case 'desktop':
        return ui.sourceDesktop;
      default:
        return src;
    }
  };

  const formatInstallDate = (isoDate?: string): string => {
    if (!isoDate) return '—';
    const d = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(getLocaleTag(lang), {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const apps = scanResult?.apps ?? [];

  useEffect(() => {
    if (detailAppId && !apps.some((a) => a.id === detailAppId)) {
      setDetailAppId(null);
    }
  }, [apps, detailAppId]);

  const systemComponentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const app of apps) {
      if (isSystemComponentApp(app)) ids.add(app.id);
    }
    return ids;
  }, [apps]);

  const visiblePool = useMemo(() => {
    if (showSystemComponents) return apps;
    return apps.filter((a) => !systemComponentIds.has(a.id));
  }, [apps, showSystemComponents, systemComponentIds]);

  const appUsageMap = useMemo(() => {
    const map = new Map<string, AppUsageSummary>();
    if (usageItems.length === 0) return map;
    for (const app of apps) {
      const matched = matchAppToUsage(app, usageItems);
      if (matched) map.set(app.id, matched);
    }
    return map;
  }, [apps, usageItems]);

  const detailApp = useMemo(
    () => (detailAppId ? apps.find((a) => a.id === detailAppId) ?? null : null),
    [apps, detailAppId]
  );

  const menuApp = useMemo(
    () => (openMenu ? apps.find((a) => a.id === openMenu.appId) ?? null : null),
    [apps, openMenu]
  );

  const { appUpgradeMap, unmatchedUpgrades } = useMemo(() => {
    const map = new Map<string, WingetUpgradeItem>();
    const usedIds = new Set<string>();
    if (wingetUpgrades.length > 0) {
      for (const app of apps) {
        const match = matchWingetUpgradeToApp(app, wingetUpgrades);
        if (match) {
          map.set(app.id, match);
          usedIds.add(match.id);
        }
      }
    }
    const unmatched = wingetUpgrades.filter((u) => !usedIds.has(u.id));
    return { appUpgradeMap: map, unmatchedUpgrades: unmatched };
  }, [apps, wingetUpgrades]);

  const unusedHeavySet = useMemo(() => new Set(unusedHeavyIds), [unusedHeavyIds]);
  const visibleUnusedCount = useMemo(
    () => visiblePool.filter((a) => unusedHeavySet.has(a.id)).length,
    [visiblePool, unusedHeavySet]
  );

  const filteredApps = useMemo(() => {
    const q = normalizeTurkishSearch(searchQuery.trim());
    const list = visiblePool.filter((app) => {
      if (filterMode === 'games' && app.category !== 'games') return false;
      if (filterMode === 'favorites' && !app.isFavorite) return false;
      if (filterMode === 'updates' && !appUpgradeMap.has(app.id)) return false;
      if (filterMode === 'unused-heavy' && !unusedHeavySet.has(app.id)) return false;
      if (selectedCategory !== 'all' && app.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        normalizeTurkishSearch(app.name).includes(q) ||
        normalizeTurkishSearch(app.publisher).includes(q) ||
        normalizeTurkishSearch(catText[app.category].label).includes(q) ||
        normalizeTurkishSearch(app.platformBadge || '').includes(q)
      );
    });
    const locale = getLocaleTag(lang);
    const byName = (a: InstalledApp, b: InstalledApp) =>
      a.name.localeCompare(b.name, locale, { sensitivity: 'base' });

    return list.sort((a, b) => {
      if (sortMode === 'name-asc') return byName(a, b);
      if (sortMode === 'name-desc') return byName(b, a);
      if (sortMode === 'size-desc') {
        const sa = a.sizeBytes ?? 0;
        const sb = b.sizeBytes ?? 0;
        if (sa !== sb) return sb - sa;
        return byName(a, b);
      }
      if (sortMode === 'size-asc') {
        const sa = a.sizeBytes ?? 0;
        const sb = b.sizeBytes ?? 0;
        if (sa === 0 && sb > 0) return 1;
        if (sb === 0 && sa > 0) return -1;
        if (sa !== sb) return sa - sb;
        return byName(a, b);
      }
      if (sortMode === 'recently-opened') {
        const ta = appUsageMap.get(a.id)?.lastSeenAt ? Date.parse(appUsageMap.get(a.id)!.lastSeenAt) : 0;
        const tb = appUsageMap.get(b.id)?.lastSeenAt ? Date.parse(appUsageMap.get(b.id)!.lastSeenAt) : 0;
        if (ta !== tb) return tb - ta;
        return byName(a, b);
      }
      if (sortMode === 'recently-installed') {
        const da = a.installDate || '';
        const db = b.installDate || '';
        if (da !== db) return db.localeCompare(da);
        return byName(a, b);
      }
      // 'most-used': real foreground active time, then total open time, then A-Z
      const ua = appUsageMap.get(a.id);
      const ub = appUsageMap.get(b.id);
      const actA = ua?.activeSeconds ?? 0;
      const actB = ub?.activeSeconds ?? 0;
      if (actA !== actB) return actB - actA;
      const runA = ua?.runningSeconds ?? 0;
      const runB = ub?.runningSeconds ?? 0;
      if (runA !== runB) return runB - runA;
      return byName(a, b);
    });
  }, [
    visiblePool,
    filterMode,
    selectedCategory,
    searchQuery,
    catText,
    appUpgradeMap,
    unusedHeavySet,
    appUsageMap,
    lang,
    sortMode,
  ]);

  const showPinnedSection = filterMode !== 'favorites';
  const pinnedApps = useMemo(
    () => (showPinnedSection ? filteredApps.filter((a) => a.isFavorite) : []),
    [filteredApps, showPinnedSection]
  );
  const regularApps = useMemo(
    () => (showPinnedSection ? filteredApps.filter((a) => !a.isFavorite) : filteredApps),
    [filteredApps, showPinnedSection]
  );

  const gameCount = useMemo(
    () => visiblePool.filter((a) => a.category === 'games').length,
    [visiblePool]
  );
  const favCount = useMemo(
    () => visiblePool.filter((a) => a.isFavorite).length,
    [visiblePool]
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const app of visiblePool) {
      counts[app.category] = (counts[app.category] ?? 0) + 1;
    }
    return counts;
  }, [visiblePool]);

  const availableCategories = useMemo(
    () => APP_CATEGORIES.filter((cat) => (categoryCounts[cat.id] ?? 0) > 0),
    [categoryCounts]
  );

  const handleRowClick = (app: InstalledApp) => {
    if (rowClickTimerRef.current !== null) {
      window.clearTimeout(rowClickTimerRef.current);
    }
    rowClickTimerRef.current = window.setTimeout(() => {
      rowClickTimerRef.current = null;
      setDetailAppId(app.id);
    }, 200);
  };

  const handleRowDoubleClick = (app: InstalledApp) => {
    if (rowClickTimerRef.current !== null) {
      window.clearTimeout(rowClickTimerRef.current);
      rowClickTimerRef.current = null;
    }
    if (app.launchTarget) {
      onLaunch(app);
    }
  };

  const handleOpenEllipsisMenu = (e: React.MouseEvent<HTMLButtonElement>, appId: string) => {
    e.stopPropagation();
    if (openMenu?.appId === appId) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < 180;
    setOpenMenu({
      appId,
      top: placeAbove ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      placeAbove,
    });
  };

  const renderCategoryControl = (app: InstalledApp) => {
    const catMeta = CATEGORY_MAP[app.category] ?? APP_CATEGORIES[0];
    const catLabel = catText[app.category]?.shortLabel ?? app.category;
    const isEditing = editingCatAppId === app.id;

    if (isEditing) {
      return (
        <div className="app-cat-inline">
          <select
            className="cat-select"
            autoFocus
            value={app.category}
            title={t('changeCatTitle')}
            onBlur={() => setEditingCatAppId(null)}
            onChange={(e) => {
              onChangeCategory(app.id, e.target.value as AppCategoryId);
              setEditingCatAppId(null);
            }}
          >
            {APP_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {catText[c.id].label}
              </option>
            ))}
          </select>
          {app.categoryOverridden && (
            <button
              type="button"
              className="icon-btn"
              title={t('resetCatTitle')}
              onMouseDown={(e) => {
                e.preventDefault();
                onChangeCategory(app.id, null);
                setEditingCatAppId(null);
              }}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      );
    }

    return (
      <button
        type="button"
        className="app-cat-chip"
        title={t('changeCatTitle')}
        onClick={() => setEditingCatAppId(app.id)}
      >
        <span className="cat-dot" style={{ background: catMeta.accent, width: 6, height: 6 }} />
        <span>{catLabel}</span>
      </button>
    );
  };

  const renderListHeader = () => (
    <div className="apps-list-head" aria-hidden="true">
      <div />
      <div>{ui.colApplication}</div>
      <div>{ui.colCategory}</div>
      <div className="apps-col-right">{ui.colSize}</div>
      <div className="apps-col-right">{ui.colLastUsed}</div>
      <div className="apps-col-right">{ui.colActions}</div>
    </div>
  );

  const renderListRow = (app: InstalledApp) => {
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const usage = appUsageMap.get(app.id);
    const isUpdatingThis = upgrade
      ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id
      : false;
    const publisherDisplay = formatPublisher(app.publisher);
    const lastUsedText = usage?.lastSeenAt ? formatRelativeTime(usage.lastSeenAt, lang) : '';
    const lastUsedTitle =
      usage && usage.activeSeconds > 0
        ? ui.trackedUsage(formatDuration(usage.activeSeconds, lang))
        : undefined;
    const menuOpenForRow = openMenu?.appId === app.id;

    return (
      <div
        className={`app-row clickable ${upgrade ? 'has-update' : ''} ${menuOpenForRow ? 'menu-open' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        title={ui.rowHint}
        onClick={() => handleRowClick(app)}
        onDoubleClick={() => handleRowDoubleClick(app)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (app.launchTarget) onLaunch(app);
          } else if (e.key === ' ') {
            e.preventDefault();
            setDetailAppId(app.id);
          }
        }}
      >
        <div className="app-row-icon">
          {iconSrc ? <img src={iconSrc} alt={app.name} /> : <span>{getInitials(app.name)}</span>}
        </div>

        <div className="app-row-main">
          <div className="app-row-title-line">
            <span className="app-row-name" title={app.name}>
              {app.name}
            </span>
            {app.platformBadge && <span className="app-badge">{app.platformBadge}</span>}
            {app.systemCriticalLevel === 'critical' && (
              <span className="risk-pill danger" title={reasonText(app.systemCriticalReasonKey)}>
                <ShieldAlert size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                {t('systemImportantBadge')}
              </span>
            )}
          </div>
          <div className="app-row-meta">
            <span title={publisherDisplay}>{publisherDisplay}</span>
            {app.version && <span className="mono">v{app.version}</span>}
          </div>
        </div>

        <div
          className="app-row-cat"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {renderCategoryControl(app)}
        </div>

        <div className="app-row-size mono">
          {app.sizeBytes && app.sizeBytes > 0 ? formatBytes(app.sizeBytes) : '—'}
        </div>

        <div className="app-row-lastused" title={lastUsedTitle}>
          {usage?.isRunningNow ? (
            <span className="app-live-indicator">
              <span className="app-live-dot" />
              {ui.activeNow}
            </span>
          ) : lastUsedText ? (
            <span>{lastUsedText}</span>
          ) : (
            <span className="app-cell-empty">—</span>
          )}
        </div>

        <div
          className="app-row-actions"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {upgrade && (
            <button
              type="button"
              className="btn btn-sm btn-soft app-row-update-btn"
              title={`${upgrade.currentVersion} -> ${upgrade.availableVersion}`}
              disabled={isUpdatingThis || batchUpdating}
              onClick={() => void handleUpgradeSingle(upgrade)}
            >
              {isUpdatingThis ? <RefreshCw size={11} className="spin" /> : <Download size={11} />}
              <span className="mono">{upgrade.availableVersion}</span>
            </button>
          )}

          <button
            type="button"
            className={`icon-btn app-row-subtle-btn ${app.isFavorite ? 'fav-active visible' : ''}`}
            title={app.isFavorite ? ui.unpin : ui.pinToTop}
            aria-label={app.isFavorite ? ui.unpin : ui.pinToTop}
            onClick={() => onToggleFavorite(app.id)}
          >
            <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary app-launch-btn"
            title={t('launchTitle')}
            onClick={() => onLaunch(app)}
            disabled={!app.launchTarget}
          >
            <Play size={10} fill="currentColor" />
            {t('launchBtn')}
          </button>

          <button
            type="button"
            className={`icon-btn app-row-more-btn ${menuOpenForRow ? 'active' : ''}`}
            title={ui.moreActions}
            aria-label={ui.moreActions}
            aria-haspopup="menu"
            aria-expanded={menuOpenForRow}
            onClick={(e) => handleOpenEllipsisMenu(e, app.id)}
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      </div>
    );
  };

  const renderGridCard = (app: InstalledApp) => {
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const usage = appUsageMap.get(app.id);
    const isUpdatingThis = upgrade
      ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id
      : false;
    const publisherDisplay = formatPublisher(app.publisher);
    const menuOpenForCard = openMenu?.appId === app.id;

    return (
      <article
        className={`app-card-v2 clickable ${upgrade ? 'has-update' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        title={ui.rowHint}
        onClick={() => handleRowClick(app)}
        onDoubleClick={() => handleRowDoubleClick(app)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (app.launchTarget) onLaunch(app);
          } else if (e.key === ' ') {
            e.preventDefault();
            setDetailAppId(app.id);
          }
        }}
      >
        <div className="app-card-v2-top">
          <div className="app-row-icon">
            {iconSrc ? <img src={iconSrc} alt={app.name} /> : <span>{getInitials(app.name)}</span>}
          </div>
          <div className="app-info">
            <div className="app-name" title={app.name}>
              {app.name}
            </div>
            <div className="app-meta">
              <span title={publisherDisplay}>{publisherDisplay}</span>
              {app.sizeBytes ? <span className="mono">{formatBytes(app.sizeBytes)}</span> : null}
              {usage?.lastSeenAt ? (
                <span>{formatRelativeTime(usage.lastSeenAt, lang)}</span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className={`icon-btn ${app.isFavorite ? 'fav-active' : ''}`}
            style={{ width: 28, height: 28 }}
            title={app.isFavorite ? t('removeFavTitle') : t('addFavTitle')}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(app.id);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        {upgrade && (
          <div
            className="winget-update-row"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <span className="winget-version-pill">
              <ArrowUpCircle size={12} style={{ flexShrink: 0 }} />
              <span>
                {upgrade.currentVersion} → {upgrade.availableVersion}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ height: 24, padding: '0 9px', fontSize: 11 }}
              disabled={isUpdatingThis || batchUpdating}
              onClick={() => void handleUpgradeSingle(upgrade)}
            >
              {isUpdatingThis ? <RefreshCw size={11} className="spin" /> : <Download size={11} />}
              {isUpdatingThis ? t('wingetUpdatingBtn') : t('wingetUpdateSingleBtn')}
            </button>
          </div>
        )}

        <div
          className="app-card-v2-foot"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {renderCategoryControl(app)}
          <div className="app-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary app-launch-btn"
              title={t('launchTitle')}
              onClick={() => onLaunch(app)}
              disabled={!app.launchTarget}
            >
              <Play size={10} fill="currentColor" />
              {t('launchBtn')}
            </button>
            <button
              type="button"
              className={`icon-btn app-row-more-btn ${menuOpenForCard ? 'active' : ''}`}
              title={ui.moreActions}
              aria-label={ui.moreActions}
              onClick={(e) => handleOpenEllipsisMenu(e, app.id)}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="apps-view-v2">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('appsHeading')}</h1>
          <div className="inline-stats-line">
            <span>
              <strong className="mono">{visiblePool.length}</strong> {ui.statApps}
            </span>
            <span className="inline-stats-sep">·</span>
            <span>
              <strong className="mono">{gameCount}</strong> {ui.statGames}
            </span>
            {favCount > 0 && (
              <>
                <span className="inline-stats-sep">·</span>
                <span>
                  <strong className="mono">{favCount}</strong> {ui.statPinned}
                </span>
              </>
            )}
            {systemComponentIds.size > 0 && !showSystemComponents && (
              <>
                <span className="inline-stats-sep">·</span>
                <span className="apps-hidden-sys-note">
                  {ui.hiddenSysNote(systemComponentIds.size)}
                </span>
              </>
            )}
            {wingetUpgrades.length > 0 && (
              <>
                <span className="inline-stats-sep">·</span>
                <span style={{ color: 'var(--ink-primary)' }}>
                  <strong className="mono">{wingetUpgrades.length}</strong>{' '}
                  {ui.statUpdatesReady}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="page-actions">
          {wingetAvailable && (
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => void handleCheckWinget()}
              disabled={wingetChecking || batchUpdating}
            >
              <ArrowUpCircle size={14} className={wingetChecking ? 'spin' : ''} />
              {wingetChecking ? t('wingetCheckingBtn') : t('wingetCheckBtn')}
            </button>
          )}
          <button type="button" className="btn" onClick={onRescan} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {loading ? t('scanning') : t('rescan')}
          </button>
        </div>
      </div>

      {/* Slim Contextual WinGet Status Strip */}
      {wingetAvailable && wingetChecking && (
        <div className="winget-strip" role="status">
          <RefreshCw size={14} className="spin" />
          <span>{ui.wingetCheckingMsg}</span>
        </div>
      )}

      {wingetAvailable && !wingetChecking && wingetError && !wingetBannerDismissed && (
        <div className="winget-strip error" role="alert">
          <ShieldAlert size={14} color="var(--status-danger)" />
          <span style={{ flex: 1 }}>{wingetError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void handleCheckWinget()}>
            {ui.retry}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setWingetBannerDismissed(true)}
            aria-label={ui.dismiss}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {wingetAvailable && !wingetChecking && (wingetUpgrades.length > 0 || batchUpdating) && (
        <div className="winget-strip active" role="status">
          {batchUpdating ? <RefreshCw size={14} className="spin" /> : <Package size={14} />}
          <span style={{ flex: 1, fontWeight: 500, color: 'var(--ink-primary)' }}>
            {batchUpdating && batchProgress
              ? `${t('wingetUpdatingBtn')} · ${batchProgress.completed}/${batchProgress.total} · ${batchProgress.activeName}`
              : ui.wingetUpdatesAvailable(wingetUpgrades.length)}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {!batchUpdating && filterMode !== 'updates' && appUpgradeMap.size > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setFilterMode('updates');
                  setSelectedCategory('all');
                }}
              >
                {ui.filterBtn}
              </button>
            )}
            {batchUpdating ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => void window.kapsul.winget.cancel()}
              >
                <Square size={10} fill="currentColor" />
                {t('wingetCancelBatchBtn')}
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleUpgradeAll()}>
                <Download size={12} />
                <span>{t('wingetUpdateAllBtn')}</span>
                <span className="btn-count">{wingetUpgrades.length}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {wingetAvailable &&
        !wingetChecking &&
        wingetCheckedOnce &&
        !wingetError &&
        wingetUpgrades.length === 0 &&
        !batchUpdating &&
        !wingetBannerDismissed && (
          <div className="winget-strip safe" role="status">
            <CheckCircle2 size={14} color="var(--status-safe)" />
            <span style={{ flex: 1 }}>{ui.allUpToDate}</span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={() => setWingetBannerDismissed(true)}
              aria-label={ui.dismiss}
            >
              <X size={13} />
            </button>
          </div>
        )}

      {/* Single Unified Command Toolbar */}
      <div className="apps-toolbar">
        <div className="segmented">
          <button
            type="button"
            className={filterMode === 'all' ? 'active' : ''}
            onClick={() => setFilterMode('all')}
          >
            <span>{t('filterAll')}</span>
            <span className="seg-count">{visiblePool.length}</span>
          </button>
          {wingetAvailable && appUpgradeMap.size > 0 && (
            <button
              type="button"
              className={filterMode === 'updates' ? 'active' : ''}
              onClick={() => {
                setFilterMode('updates');
                setSelectedCategory('all');
              }}
            >
              <ArrowUpCircle size={12} />
              <span>{t('wingetFilterUpdates')}</span>
              <span className="seg-count">{appUpgradeMap.size}</span>
            </button>
          )}
          {visibleUnusedCount > 0 && (
            <button
              type="button"
              className={filterMode === 'unused-heavy' ? 'active' : ''}
              title={ui.unusedHeavyTitle}
              onClick={() => {
                setFilterMode('unused-heavy');
                setSelectedCategory('all');
              }}
            >
              <span>{ui.unusedHeavyLabel}</span>
              <span className="seg-count">{visibleUnusedCount}</span>
            </button>
          )}
          <button
            type="button"
            className={filterMode === 'games' ? 'active' : ''}
            onClick={() => {
              setFilterMode('games');
              setSelectedCategory('all');
            }}
          >
            <Gamepad2 size={12} />
            <span>{t('filterGamesOnly')}</span>
            <span className="seg-count">{gameCount}</span>
          </button>
          <button
            type="button"
            className={filterMode === 'favorites' ? 'active' : ''}
            onClick={() => setFilterMode('favorites')}
          >
            <Star size={12} />
            <span>{ui.pinnedLabel}</span>
            <span className="seg-count">{favCount}</span>
          </button>
        </div>

        <div className="apps-toolbar-right">
          <div className="apps-search-wrap">
            <Search size={13} className="apps-search-ico" />
            <input
              className="text-input apps-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={ui.searchPlaceholder}
            />
            {searchQuery && (
              <button
                type="button"
                className="apps-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label={ui.clearSearch}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <select
            className="text-input apps-cat-filter"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as AppCategoryId | 'all')}
            aria-label={ui.filterByCategory}
          >
            <option value="all">{t('allCategories')}</option>
            {availableCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {catText[cat.id].shortLabel} ({categoryCounts[cat.id] ?? 0})
              </option>
            ))}
          </select>

          <div className="apps-sort-wrap">
            <ArrowUpDown size={12} className="apps-sort-ico" aria-hidden="true" />
            <select
              className="text-input apps-sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label={ui.sortAppsAria}
            >
              <option value="most-used">{ui.sortMostUsed}</option>
              <option value="recently-opened">{ui.sortRecentlyOpened}</option>
              <option value="recently-installed">{ui.sortRecentlyInstalled}</option>
              <option value="size-desc">{ui.sortSizeDesc}</option>
              <option value="size-asc">{ui.sortSizeAsc}</option>
              <option value="name-asc">{ui.sortNameAsc}</option>
              <option value="name-desc">{ui.sortNameDesc}</option>
            </select>
          </div>

          {systemComponentIds.size > 0 && (
            <button
              type="button"
              className={`btn btn-sm apps-sys-toggle ${showSystemComponents ? 'active' : ''}`}
              title={ui.sysCompTooltip}
              onClick={() => setShowSystemComponents((v) => !v)}
            >
              <SlidersHorizontal size={12} />
              <span>{ui.sysCompLabel}</span>
              <span className="seg-count">{systemComponentIds.size}</span>
            </button>
          )}

          <div className="segmented apps-view-switch">
            <button
              type="button"
              className={viewMode === 'list' ? 'active' : ''}
              onClick={() => setViewMode('list')}
              title={ui.listView}
            >
              <List size={13} />
            </button>
            <button
              type="button"
              className={viewMode === 'grid' ? 'active' : ''}
              onClick={() => setViewMode('grid')}
              title={ui.gridView}
            >
              <Grid2x2 size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Transparent criteria note when Unused filter is active */}
      {filterMode === 'unused-heavy' && (
        <div className="apps-criteria-note">
          <Info size={13} />
          <span>{ui.unusedCriteriaNote}</span>
        </div>
      )}

      {/* Unmatched WinGet packages (CLI / runtimes / SDKs) */}
      {wingetAvailable && unmatchedUpgrades.length > 0 && (filterMode === 'all' || filterMode === 'updates') && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Package size={15} color="var(--ink-secondary)" />
              <h3>{t('wingetUnmatchedHeading')}</h3>
              <span className="nav-badge">{unmatchedUpgrades.length}</span>
            </div>
          </div>
          <div className="plan-table-wrap" style={{ maxHeight: 210 }}>
            <table className="plan-table">
              <thead>
                <tr>
                  <th>{t('colApp')}</th>
                  <th>WinGet ID</th>
                  <th>{t('updateCurrentLabel')}</th>
                  <th>{t('updateLatestLabel')}</th>
                  <th style={{ textAlign: 'right' }}>{t('colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {unmatchedUpgrades.map((u) => {
                  const busy = upgradingIds.has(u.id) || batchProgress?.activeId === u.id;
                  return (
                    <tr key={u.id}>
                      <td style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>{u.name}</td>
                      <td className="mono" style={{ fontSize: 11.5 }}>{u.id}</td>
                      <td className="mono">{u.currentVersion}</td>
                      <td className="mono" style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
                        {u.availableVersion}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={busy || batchUpdating}
                          onClick={() => void handleUpgradeSingle(u)}
                        >
                          {busy ? <RefreshCw size={12} className="spin" /> : <Download size={12} />}
                          {busy ? t('wingetUpdatingBtn') : t('wingetUpdateSingleBtn')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main App Directory */}
      {loading && apps.length === 0 ? (
        <div className="empty-state">
          <RefreshCw size={22} className="spin" />
          <div>{t('appsScanningMsg')}</div>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="empty-state">
          <div>{t('appsEmptyMsg')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {(searchQuery || selectedCategory !== 'all' || filterMode !== 'all') && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                  setFilterMode('all');
                }}
              >
                {ui.resetFilters}
              </button>
            )}
            {!showSystemComponents && systemComponentIds.size > 0 && searchQuery.trim().length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-soft"
                onClick={() => setShowSystemComponents(true)}
              >
                {ui.showSysComp}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="apps-sections-stack">
          {/* Dedicated Pinned / Favorites Section */}
          {pinnedApps.length > 0 && (
            <section className="apps-section" aria-label={ui.pinnedAppsAria}>
              <div className="apps-section-head">
                <Pin size={12} />
                <span>{ui.pinnedLabel}</span>
                <span className="apps-section-count mono">{pinnedApps.length}</span>
              </div>
              {viewMode === 'list' ? (
                <div className="apps-list-shell">
                  {renderListHeader()}
                  {pinnedApps.map(renderListRow)}
                </div>
              ) : (
                <div className="apps-grid-v2">{pinnedApps.map(renderGridCard)}</div>
              )}
            </section>
          )}

          {/* Main Applications Section */}
          {regularApps.length > 0 && (
            <section className="apps-section" aria-label={ui.appsAria}>
              {pinnedApps.length > 0 && (
                <div className="apps-section-head">
                  <span>{filterMode === 'games' ? ui.allGames : ui.allApps}</span>
                  <span className="apps-section-count mono">{regularApps.length}</span>
                </div>
              )}
              {viewMode === 'list' ? (
                <div className="apps-list-shell">
                  {renderListHeader()}
                  {regularApps.map(renderListRow)}
                </div>
              ) : (
                <div className="apps-grid-v2">{regularApps.map(renderGridCard)}</div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Portal Ellipsis (⋯) Action Menu */}
      {openMenu &&
        menuApp &&
        createPortal(
          (() => {
            const hasFolder = Boolean(
              menuApp.installLocation ||
                (menuApp.launchType !== 'uri' && menuApp.launchType !== 'uwp' && menuApp.launchTarget)
            );
            const isCritical = menuApp.systemCriticalLevel === 'critical';
            return (
              <div
                className="app-row-popover"
                role="menu"
                style={{
                  top: openMenu.top,
                  right: openMenu.right,
                  transform: openMenu.placeAbove ? 'translateY(-100%)' : undefined,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="app-row-popover-item"
                  onClick={() => {
                    setOpenMenu(null);
                    setDetailAppId(menuApp.id);
                  }}
                >
                  <Info size={13} />
                  <span>{ui.details}</span>
                </button>

                {hasFolder && (
                  <button
                    type="button"
                    role="menuitem"
                    className="app-row-popover-item"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenFolder(menuApp.installLocation || menuApp.launchTarget);
                    }}
                  >
                    <FolderOpen size={13} />
                    <span>{ui.fileLocation}</span>
                  </button>
                )}

                {!isCritical && (
                  <>
                    <div className="app-row-popover-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="app-row-popover-item danger"
                      onClick={() => {
                        setOpenMenu(null);
                        setRiskAck(false);
                        setUninstallTarget(menuApp);
                      }}
                    >
                      <Trash2 size={13} />
                      <span>{ui.uninstall}</span>
                    </button>
                  </>
                )}
              </div>
            );
          })(),
          document.body
        )}

      {/* Application Details Inspector Modal */}
      {detailApp &&
        createPortal(
          (() => {
            const detailIcon = icons[detailApp.id];
            const detailUpgrade = appUpgradeMap.get(detailApp.id);
            const detailUsage = appUsageMap.get(detailApp.id);
            const isUpdatingDetail = detailUpgrade
              ? upgradingIds.has(detailUpgrade.id) || batchProgress?.activeId === detailUpgrade.id
              : false;
            const detailPublisher = formatPublisher(detailApp.publisher);
            const detailFolderPath =
              detailApp.installLocation ||
              (detailApp.launchType !== 'uri' && detailApp.launchType !== 'uwp' && detailApp.launchTarget
                ? detailApp.launchTarget
                : '');
            const catMeta = CATEGORY_MAP[detailApp.category] ?? APP_CATEGORIES[0];
            const isCritical = detailApp.systemCriticalLevel === 'critical';

            return (
              <div className="modal-backdrop" onClick={() => setDetailAppId(null)}>
                <div
                  className="modal-box app-detail-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label={detailApp.name}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Top Header */}
                  <div className="app-detail-head">
                    <div className="app-detail-icon">
                      {detailIcon ? (
                        <img src={detailIcon} alt={detailApp.name} />
                      ) : (
                        <span>{getInitials(detailApp.name)}</span>
                      )}
                    </div>
                    <div className="app-detail-title-wrap">
                      <div className="app-detail-title-row">
                        <h3>{detailApp.name}</h3>
                        {detailApp.platformBadge && (
                          <span className="app-badge">{detailApp.platformBadge}</span>
                        )}
                      </div>
                      <div className="app-detail-sub">{detailPublisher}</div>
                    </div>
                    <div className="app-detail-head-actions">
                      <button
                        type="button"
                        className={`icon-btn ${detailApp.isFavorite ? 'fav-active' : ''}`}
                        title={detailApp.isFavorite ? t('removeFavTitle') : t('addFavTitle')}
                        onClick={() => onToggleFavorite(detailApp.id)}
                      >
                        <Star size={15} fill={detailApp.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={ui.close}
                        onClick={() => setDetailAppId(null)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Quick Actions Strip */}
                  <div className="app-detail-actions-bar">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!detailApp.launchTarget}
                      onClick={() => onLaunch(detailApp)}
                    >
                      <Play size={11} fill="currentColor" />
                      {t('launchBtn')}
                    </button>

                    {detailUpgrade && (
                      <button
                        type="button"
                        className="btn btn-sm btn-soft"
                        disabled={isUpdatingDetail || batchUpdating}
                        onClick={() => void handleUpgradeSingle(detailUpgrade)}
                      >
                        {isUpdatingDetail ? (
                          <RefreshCw size={12} className="spin" />
                        ) : (
                          <Download size={12} />
                        )}
                        <span>
                          {detailUpgrade.currentVersion} → {detailUpgrade.availableVersion}
                        </span>
                      </button>
                    )}

                    {detailFolderPath && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenFolder(detailFolderPath)}
                      >
                        <FolderOpen size={12} />
                        {ui.fileLocation}
                      </button>
                    )}

                    {!isCritical && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setLeftoverTarget(detailApp);
                          setLeftoverResult(null);
                          setSelectedLeftovers(new Set());
                        }}
                      >
                        <Search size={12} />
                        {ui.scanLeftovers}
                      </button>
                    )}
                  </div>

                  {/* System Critical Notice if any */}
                  {detailApp.systemCriticalLevel !== 'none' && (
                    <div className={`crit-alert-box ${detailApp.systemCriticalLevel}`}>
                      <div className="mono" style={{ fontSize: 11, fontWeight: 700, marginBottom: 3 }}>
                        {detailApp.systemCriticalLevel === 'critical'
                          ? t('modalCriticalBanner')
                          : t('modalWarningBanner')}
                      </div>
                      <div style={{ fontSize: 12, lineHeight: 1.45 }}>
                        {reasonText(detailApp.systemCriticalReasonKey)}
                      </div>
                    </div>
                  )}

                  {/* Metadata Grid */}
                  <div className="app-detail-grid">
                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Tag size={11} />
                        {ui.version}
                      </span>
                      <strong className="mono">
                        {detailApp.version ? `v${detailApp.version}` : '—'}
                      </strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <HardDrive size={11} />
                        {ui.diskSize}
                      </span>
                      <strong className="mono">
                        {detailApp.sizeBytes ? formatBytes(detailApp.sizeBytes) : '—'}
                      </strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Clock size={11} />
                        {ui.colLastUsed}
                      </span>
                      <strong>
                        {detailUsage?.lastSeenAt
                          ? formatRelativeTime(detailUsage.lastSeenAt, lang)
                          : '—'}
                      </strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Calendar size={11} />
                        {ui.installed}
                      </span>
                      <strong>{formatInstallDate(detailApp.installDate)}</strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Terminal size={11} />
                        {ui.launchType}
                      </span>
                      <strong>{formatLaunchTypeLabel(detailApp.launchType)}</strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Package size={11} />
                        {ui.source}
                      </span>
                      <strong>
                        {detailApp.sources && detailApp.sources.length > 0
                          ? detailApp.sources.map(formatSourceLabel).join(', ')
                          : '—'}
                      </strong>
                    </div>
                  </div>

                  {/* Category Editor Row */}
                  <div className="app-detail-cat-row">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <span className="cat-dot" style={{ background: catMeta.accent, width: 7, height: 7 }} />
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                        {ui.colCategory}
                      </span>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <select
                        className="cat-select"
                        style={{ maxWidth: 190 }}
                        value={detailApp.category}
                        onChange={(e) =>
                          onChangeCategory(detailApp.id, e.target.value as AppCategoryId)
                        }
                      >
                        {APP_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {catText[c.id].label}
                          </option>
                        ))}
                      </select>
                      {detailApp.categoryOverridden && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={t('resetCatTitle')}
                          onClick={() => onChangeCategory(detailApp.id, null)}
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Technical Paths */}
                  {(detailApp.installLocation || detailApp.launchTarget) && (
                    <div className="app-detail-paths">
                      {detailApp.installLocation && (
                        <div className="app-detail-path-row">
                          <span className="app-detail-path-label">{ui.installLocation}</span>
                          <div className="app-detail-path-val">
                            <span className="mono" title={detailApp.installLocation}>
                              {detailApp.installLocation}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title={ui.copyPath}
                              onClick={() => void copyPathToClipboard(detailApp.installLocation!)}
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                      {detailApp.launchTarget && (
                        <div className="app-detail-path-row">
                          <span className="app-detail-path-label">{ui.launchTarget}</span>
                          <div className="app-detail-path-val">
                            <span className="mono" title={detailApp.launchTarget}>
                              {detailApp.launchTarget}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title={ui.copyPath}
                              onClick={() => void copyPathToClipboard(detailApp.launchTarget)}
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer — Uninstall strictly omitted for System Critical items */}
                  <div className="app-detail-foot">
                    {isCritical ? (
                      <span className="app-detail-protected">
                        <ShieldCheck size={13} />
                        {ui.protectedSysComp}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => {
                          setDetailAppId(null);
                          setRiskAck(false);
                          setUninstallTarget(detailApp);
                        }}
                      >
                        <Trash2 size={13} />
                        {ui.uninstall}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setDetailAppId(null)}
                    >
                      {ui.close}
                    </button>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* Uninstall Confirmation Modal */}
      <ConfirmModal
        open={Boolean(uninstallTarget)}
        title={t('modalUninstallTitle')}
        variant={uninstallTarget?.systemCriticalLevel === 'critical' ? 'danger' : 'warning'}
        busy={uninstalling}
        confirmDisabled={Boolean(
          uninstallTarget && uninstallTarget.systemCriticalLevel === 'critical' && !riskAck
        )}
        confirmLabel={uninstalling ? t('uninstallingBtn') : t('confirmUninstallBtn')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void confirmUninstall()}
        onCancel={() => {
          if (!uninstalling) setUninstallTarget(null);
        }}
      >
        {uninstallTarget && (
          <div>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: 'var(--ink-primary)' }}>
              {uninstallTarget.name}
            </div>
            <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 12 }}>
              {formatPublisher(uninstallTarget.publisher)}
              {uninstallTarget.version ? ` · v${uninstallTarget.version}` : ''}
              {uninstallTarget.sizeBytes ? ` · ${formatBytes(uninstallTarget.sizeBytes)}` : ''}
            </div>

            {uninstallTarget.systemCriticalLevel !== 'none' && (
              <div
                className={`crit-alert-box ${uninstallTarget.systemCriticalLevel}`}
                style={{ marginBottom: 12 }}
              >
                <div className="mono" style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                  {uninstallTarget.systemCriticalLevel === 'critical'
                    ? t('modalCriticalBanner')
                    : t('modalWarningBanner')}
                </div>
                <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                  {reasonText(uninstallTarget.systemCriticalReasonKey)}
                </div>
              </div>
            )}

            {uninstallTarget.systemCriticalLevel === 'critical' && (
              <label className="toggle-label" style={{ color: 'var(--ink-primary)' }}>
                <input
                  type="checkbox"
                  checked={riskAck}
                  onChange={(e) => setRiskAck(e.target.checked)}
                />
                {t('confirmRiskCheckbox')}
              </label>
            )}
          </div>
        )}
      </ConfirmModal>

      {/* Post-Uninstall Safe Leftover Scanner Modal */}
      {leftoverTarget &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={() => {
              if (!leftoverScanning && !cleaningLeftovers) {
                setLeftoverTarget(null);
                setLeftoverResult(null);
              }
            }}
          >
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={t('leftoverPromptTitle')}
              style={{ maxWidth: 560 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
                <ShieldCheck size={20} color="var(--status-safe)" />
                <h3 style={{ margin: 0 }}>{t('leftoverPromptTitle')}</h3>
              </div>
              <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>
                {leftoverTarget.name}
              </div>
              <p style={{ marginBottom: 12 }}>{t('leftoverPromptDesc')}</p>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '8px 11px',
                  borderRadius: 8,
                  background: 'var(--status-safe-dim)',
                  border: '1px solid var(--status-safe-border)',
                  color: 'var(--status-safe-ink)',
                  fontSize: 11.5,
                  marginBottom: 12,
                }}
              >
                <ShieldCheck size={14} style={{ flexShrink: 0 }} />
                <span>{t('leftoverSafeNotice')}</span>
              </div>

              {leftoverResult && (
                <>
                  {leftoverResult.candidates.length === 0 ? (
                    <div className="empty-state" style={{ padding: '22px 16px', marginBottom: 14 }}>
                      <CheckCircle2 size={22} color="var(--status-safe)" />
                      <div>{t('leftoverNoneFound')}</div>
                    </div>
                  ) : (
                    <div className="leftover-list">
                      {leftoverResult.candidates.map((cand) => {
                        const checked = selectedLeftovers.has(cand.path);
                        return (
                          <label key={cand.path} className="leftover-row" style={{ cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                              onChange={(e) => {
                                setSelectedLeftovers((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(cand.path);
                                  else next.delete(cand.path);
                                  return next;
                                });
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: 12.5, color: 'var(--ink-primary)' }}>
                                  {cand.name}
                                </strong>
                                <span className={`risk-pill ${cand.confidence === 'high' ? 'safe' : 'review'}`}>
                                  {cand.confidence === 'high'
                                    ? t('leftoverConfidenceHigh')
                                    : t('leftoverConfidenceMed')}
                                </span>
                              </div>
                              <div
                                className="mono"
                                style={{
                                  fontSize: 10.5,
                                  color: 'var(--ink-muted)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={cand.path}
                              >
                                {cand.path}
                              </div>
                            </div>
                            <div style={{ textAlign: 'right', flexShrink: 0 }}>
                              <div className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-primary)' }}>
                                {formatBytes(cand.sizeBytes)}
                              </div>
                              <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                                {cand.fileCount} {t('itemsWord')}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={leftoverScanning || cleaningLeftovers}
                  onClick={() => {
                    setLeftoverTarget(null);
                    setLeftoverResult(null);
                  }}
                >
                  {t('leftoverSkipBtn')}
                </button>

                {!leftoverResult ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={leftoverScanning}
                    onClick={() => void handleScanLeftovers()}
                  >
                    {leftoverScanning ? <RefreshCw size={13} className="spin" /> : <Search size={13} />}
                    {leftoverScanning ? t('leftoverScanningBtn') : t('leftoverScanBtn')}
                  </button>
                ) : leftoverResult.candidates.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={cleaningLeftovers || selectedLeftovers.size === 0}
                    onClick={() => void handleCleanLeftovers()}
                  >
                    <Trash2 size={13} />
                    <span>{t('leftoverCleanSelectedBtn')}</span>
                    <span className="btn-count">{selectedLeftovers.size}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
