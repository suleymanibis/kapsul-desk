import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type {
  AntiScrambleStatus,
  AppCategoryId,
  AppLanguage,
  AppScanResult,
  AppSettings,
  AppTheme,
  AppUsageSummary,
  AutoWatchStatus,
  DesktopAnalyzeResult,
  FolderAutoWatchStatus,
  HistoryTransaction,
  InstalledApp,
  JunkCleanResult,
  JunkScanResult,
  NamedDesktopGroupProfile,
  PcHealthSummary,
  SystemTelemetry,
  UndoRedoStatus,
  UndoResult,
  UpdateState,
} from '@shared/types';
import { APP_CATEGORIES } from '@shared/categories';
import { I18nProvider } from './i18n';
import { TitleBar, type ActiveTab } from './components/TitleBar';
import { HomeHub } from './components/HomeHub';
import { FloatingDock } from './components/FloatingDock';
import { DiskRail } from './components/DiskRail';
import { UpdateBanner, UpdateModal } from './components/UpdateBanner';
import type { CommandPaletteQuickAction } from './components/CommandPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import { formatBytes } from './utils/format';

const AppsView = lazy(() => import('./components/AppsView').then((m) => ({ default: m.AppsView })));
const DesktopView = lazy(() =>
  import('./components/DesktopView').then((m) => ({ default: m.DesktopView }))
);
const FolderOrganizerView = lazy(() =>
  import('./components/FolderOrganizerView').then((m) => ({ default: m.FolderOrganizerView }))
);
const CleanerView = lazy(() =>
  import('./components/CleanerView').then((m) => ({ default: m.CleanerView }))
);
const StartupView = lazy(() =>
  import('./components/StartupView').then((m) => ({ default: m.StartupView }))
);
const UsageView = lazy(() => import('./components/UsageView').then((m) => ({ default: m.UsageView })));
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AboutView = lazy(() => import('./components/AboutView').then((m) => ({ default: m.AboutView })));
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const OnboardingTour = lazy(() =>
  import('./components/OnboardingTour').then((m) => ({ default: m.OnboardingTour }))
);
const FirstRunSetupModal = lazy(() =>
  import('./components/FirstRunSetupModal').then((m) => ({ default: m.FirstRunSetupModal }))
);

interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

const UI: Record<
  AppLanguage,
  {
    scanFailed: string;
    appUninstalledOne: (name: string) => string;
    appUninstalledMany: (count: number) => string;
    desktopScanFailed: string;
    junkScanFailed: string;
    autoWatchDesktopToggled: (enabled: boolean) => string;
    autoWatchFolderToggled: (enabled: boolean) => string;
    watchedFoldersUpdated: (count: number) => string;
    antiScrambleToggled: (enabled: boolean) => string;
    desktopGroupsToggled: (enabled: boolean) => string;
    desktopContextMenuToggled: (enabled: boolean) => string;
    defaultCleanModeUpdated: (mode: 'trash' | 'permanent') => string;
    restoredIconsOk: (count: number) => string;
    restoredIconsNeedLayout: string;
    backupExported: (filePath: string) => string;
    exportFailed: string;
    backupImported: (profiles: number, rules: number, overrides: number, favorites: number) => string;
    importFailed: string;
    profileSwitched: (name: string) => string;
    groupProfileApplied: (name: string) => string;
    groupProfileFailed: string;
    desktopGroupCreated: (title: string) => string;
    genericError: string;
    focusedExistingApp: (name: string) => string;
    launchedApp: (name: string) => string;
    launchAppFailed: (name: string) => string;
    uninstalledApp: (name: string) => string;
    uninstallerRunning: (name: string) => string;
    openedWindowsAppsSettings: string;
    uninstallerLaunched: (name: string) => string;
    uninstallAppFailed: (name: string) => string;
    categoryUpdateFailed: string;
    categoryResetAuto: string;
    categoryUpdated: string;
    pinnedStateFailed: string;
    undoPartial: (restored: number, failed: number, removedDirs: number) => string;
    undoSuccess: (restored: number, removedDirs: number) => string;
    undoFailed: string;
    cleanupStopped: (files: number, freed: string) => string;
    cleanupDone: (files: number, freed: string) => string;
    overridesReset: string;
    historyCleared: string;
    updateAvailable: (version: string) => string;
    updateAlreadyDownloaded: (version: string) => string;
    updatePendingStore: (version: string) => string;
    updateLatest: (version: string) => string;
    updateCheckFailed: string;
    updateDownloaded: (version: string) => string;
    downloadFailed: string;
    downloadCancelled: string;
    installerStartFailed: string;
    updateSkipped: (version: string) => string;
    globalUndone: (label?: string | null) => string;
    globalRedone: (label?: string | null) => string;
    dismissNotification: string;
  }
> = {
  tr: {
    scanFailed: 'Tarama başarısız.',
    appUninstalledOne: (name) => `${name} kaldırıldı, uygulama listesi güncellendi.`,
    appUninstalledMany: (count) => `${count} uygulama kaldırıldı, liste güncellendi.`,
    desktopScanFailed: 'Masaüstü taraması başarısız.',
    junkScanFailed: 'Temizlik taraması başarısız.',
    autoWatchDesktopToggled: (enabled) =>
      `Otomatik Masaüstü İzleyici ${enabled ? 'açıldı' : 'kapatıldı'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Klasör Otomatik Gözcüsü ${enabled ? 'açıldı' : 'kapatıldı'}.`,
    watchedFoldersUpdated: (count) => `İzlenen klasörler güncellendi (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `İkon Koruma Kilidi ${enabled ? 'açıldı' : 'kapatıldı'}.`,
    desktopGroupsToggled: (enabled) =>
      `Masaüstü Grup Pencereleri ${enabled ? 'açıldı' : 'kapatıldı'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Masaüstü sağ tık menüsü ${enabled ? 'eklendi' : 'kaldırıldı'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Varsayılan silme modu: ${mode === 'permanent' ? 'Kalıcı Sil' : 'Geri Dönüşüm Kutusu'}`,
    restoredIconsOk: (count) => `${count} masaüstü ikonu kayıtlı konumuna oturtuldu.`,
    restoredIconsNeedLayout:
      'Kapsül ikon konumlarını kilitlemek için önce bir görsel bölge düzeni uygula.',
    backupExported: (filePath) => `Profil yedeği dışa aktarıldı: ${filePath}`,
    exportFailed: 'Dışa aktarma başarısız.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `${profiles} profil, ${rules} kural, ${overrides} kategori düzeltmesi ve ${favorites} favori içe aktarıldı.`,
    importFailed: 'İçe aktarma başarısız.',
    profileSwitched: (name) => `"${name}" profiline geçildi.`,
    groupProfileApplied: (name) => `"${name}" grup profili uygulandı.`,
    groupProfileFailed: 'Grup profili uygulanamadı.',
    desktopGroupCreated: (title) => `"${title}" grup penceresi eklendi.`,
    genericError: 'Hata',
    focusedExistingApp: (name) => `${name} açık penceresi öne getirildi.`,
    launchedApp: (name) => `${name} başlatıldı.`,
    launchAppFailed: (name) => `${name} başlatılamadı.`,
    uninstalledApp: (name) => `${name} kaldırıldı.`,
    uninstallerRunning: (name) =>
      `${name} kaldırıcısı çalışıyor. Tamamlanınca liste otomatik güncellenecek.`,
    openedWindowsAppsSettings:
      'Windows Yüklü Uygulamalar açıldı. Kaldırma bitince liste otomatik güncellenecek.',
    uninstallerLaunched: (name) =>
      `${name} kaldırıcısı başlatıldı. Tamamlanınca liste otomatik güncellenecek.`,
    uninstallAppFailed: (name) => `${name} kaldırılamadı.`,
    categoryUpdateFailed: 'Kategori güncellenemedi.',
    categoryResetAuto: 'Otomatik kategoriye sıfırlandı.',
    categoryUpdated: 'Uygulama kategorisi güncellendi.',
    pinnedStateFailed: 'Sabitleme güncellenemedi.',
    undoPartial: (restored, failed, removedDirs) =>
      `${restored} öğe geri alındı, ${failed} öğe geri alınamadı (${removedDirs} boş klasör kaldırıldı).`,
    undoSuccess: (restored, removedDirs) =>
      `${restored} öğe eski konumuna geri alındı (${removedDirs} boş klasör kaldırıldı).`,
    undoFailed: 'Geri alma başarısız.',
    cleanupStopped: (files, freed) =>
      `Temizlik durduruldu: ${files} öğe temizlendi (${freed} alan açıldı).`,
    cleanupDone: (files, freed) => `${files} öğe temizlendi (${freed} alan açıldı).`,
    overridesReset: 'Uygulama kategori değişiklikleri sıfırlandı.',
    historyCleared: 'İşlem geçmişi temizlendi.',
    updateAvailable: (version) => `Yeni sürüm mevcut: v${version} (isteğe bağlı).`,
    updateAlreadyDownloaded: (version) => `v${version} indirildi ve kuruluma hazır.`,
    updatePendingStore: (version) =>
      `v${version} GitHub'da yayınlandı, Microsoft Store onayı bekleniyor.`,
    updateLatest: (version) => `En güncel sürümü kullanıyorsun (v${version}).`,
    updateCheckFailed: 'Güncelleme kontrolü başarısız.',
    updateDownloaded: (version) =>
      `v${version} indirildi. Hazır olunca Yeniden Başlat ve Kur'a tıkla.`,
    downloadFailed: 'İndirme başarısız.',
    downloadCancelled: 'Güncelleme indirmesi iptal edildi.',
    installerStartFailed: 'Güncelleme başlatılamadı.',
    updateSkipped: (version) => `v${version} atlandı. Mevcut sürümü kullanmaya devam edebilirsin.`,
    globalUndone: (label) => `Geri alındı: ${label || 'Son işlem'}`,
    globalRedone: (label) => `Yinelendi: ${label || 'Geri alınan işlem'}`,
    dismissNotification: 'Bildirimi kapat',
  },
  en: {
    scanFailed: 'Scan failed.',
    appUninstalledOne: (name) => `${name} uninstalled. App list updated.`,
    appUninstalledMany: (count) => `${count} apps uninstalled. App list updated.`,
    desktopScanFailed: 'Desktop scan failed.',
    junkScanFailed: 'Junk scan failed.',
    autoWatchDesktopToggled: (enabled) =>
      `Desktop Auto-Watch ${enabled ? 'enabled' : 'disabled'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Folder Auto-Watch ${enabled ? 'enabled' : 'disabled'}.`,
    watchedFoldersUpdated: (count) => `Watched folders updated (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `Icon Anti-Scramble Lock ${enabled ? 'enabled' : 'disabled'}.`,
    desktopGroupsToggled: (enabled) =>
      `Desktop Group Windows ${enabled ? 'enabled' : 'disabled'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Desktop right-click menu ${enabled ? 'registered' : 'removed'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Default delete mode: ${mode === 'permanent' ? 'Permanent Delete' : 'Recycle Bin'}`,
    restoredIconsOk: (count) => `Snapped ${count} desktop icons back into place.`,
    restoredIconsNeedLayout:
      'Apply a visual zone layout first so Kapsül knows your saved icon positions.',
    backupExported: (filePath) => `Profile backup exported to ${filePath}`,
    exportFailed: 'Export failed.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `Imported ${profiles} profiles, ${rules} rules, ${overrides} overrides, ${favorites} favorites.`,
    importFailed: 'Import failed.',
    profileSwitched: (name) => `Switched to "${name}" profile.`,
    groupProfileApplied: (name) => `Applied "${name}" group profile.`,
    groupProfileFailed: 'Could not apply group profile.',
    desktopGroupCreated: (title) => `Created desktop group "${title}".`,
    genericError: 'Error',
    focusedExistingApp: (name) => `Switched to open ${name} window.`,
    launchedApp: (name) => `Launched ${name}.`,
    launchAppFailed: (name) => `Could not launch ${name}.`,
    uninstalledApp: (name) => `Uninstalled ${name}.`,
    uninstallerRunning: (name) =>
      `Uninstaller running for ${name}. App list will update automatically.`,
    openedWindowsAppsSettings:
      'Opened Windows Installed Apps settings. List will refresh automatically after removal.',
    uninstallerLaunched: (name) =>
      `Uninstaller launched for ${name}. List will refresh automatically after completion.`,
    uninstallAppFailed: (name) => `Could not uninstall ${name}.`,
    categoryUpdateFailed: 'Could not update category.',
    categoryResetAuto: 'Reset to automatic category.',
    categoryUpdated: 'Application category updated.',
    pinnedStateFailed: 'Could not update pinned state.',
    undoPartial: (restored, failed, removedDirs) =>
      `Restored ${restored} items, ${failed} could not be restored (${removedDirs} empty folders removed).`,
    undoSuccess: (restored, removedDirs) =>
      `Restored ${restored} items (${removedDirs} empty folders removed).`,
    undoFailed: 'Undo failed.',
    cleanupStopped: (files, freed) =>
      `Cleanup stopped: ${files} items cleaned (${freed} freed).`,
    cleanupDone: (files, freed) => `Cleaned ${files} items (${freed} freed).`,
    overridesReset: 'Custom app categories reset.',
    historyCleared: 'History log cleared.',
    updateAvailable: (version) => `New version available: v${version} (optional).`,
    updateAlreadyDownloaded: (version) =>
      `v${version} is already downloaded and ready to install.`,
    updatePendingStore: (version) =>
      `v${version} is published on GitHub and awaiting Microsoft Store certification.`,
    updateLatest: (version) => `You are on the latest version (v${version}).`,
    updateCheckFailed: 'Update check failed.',
    updateDownloaded: (version) =>
      `v${version} downloaded. Click Restart & Install whenever ready.`,
    downloadFailed: 'Download failed.',
    downloadCancelled: 'Update download cancelled.',
    installerStartFailed: 'Could not start update installer.',
    updateSkipped: (version) => `Skipped v${version}. You can keep using your current version.`,
    globalUndone: (label) => `Undone: ${label || 'Last action'}`,
    globalRedone: (label) => `Redone: ${label || 'Last undone action'}`,
    dismissNotification: 'Dismiss notification',
  },
  de: {
    scanFailed: 'Scan fehlgeschlagen.',
    appUninstalledOne: (name) => `${name} deinstalliert. App-Liste aktualisiert.`,
    appUninstalledMany: (count) => `${count} Apps deinstalliert. App-Liste aktualisiert.`,
    desktopScanFailed: 'Desktop-Scan fehlgeschlagen.',
    junkScanFailed: 'Bereinigungsscan fehlgeschlagen.',
    autoWatchDesktopToggled: (enabled) =>
      `Automatische Desktop-Überwachung ${enabled ? 'aktiviert' : 'deaktiviert'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Automatische Ordnerüberwachung ${enabled ? 'aktiviert' : 'deaktiviert'}.`,
    watchedFoldersUpdated: (count) => `Überwachte Ordner aktualisiert (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `Symbol-Schutzsperre ${enabled ? 'aktiviert' : 'deaktiviert'}.`,
    desktopGroupsToggled: (enabled) =>
      `Desktop-Gruppenfenster ${enabled ? 'aktiviert' : 'deaktiviert'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Desktop-Kontextmenü ${enabled ? 'registriert' : 'entfernt'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Standard-Löschmodus: ${mode === 'permanent' ? 'Dauerhaft löschen' : 'Papierkorb'}`,
    restoredIconsOk: (count) => `${count} Desktopsymbole wieder an ihren Platz gesetzt.`,
    restoredIconsNeedLayout:
      'Wenden Sie zuerst ein Zonenlayout an, damit Kapsül Ihre gespeicherten Symbolpositionen kennt.',
    backupExported: (filePath) => `Profilsicherung exportiert nach ${filePath}`,
    exportFailed: 'Export fehlgeschlagen.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `${profiles} Profile, ${rules} Regeln, ${overrides} Anpassungen und ${favorites} Favoriten importiert.`,
    importFailed: 'Import fehlgeschlagen.',
    profileSwitched: (name) => `Zu Profil „${name}“ gewechselt.`,
    groupProfileApplied: (name) => `Gruppenprofil „${name}“ angewendet.`,
    groupProfileFailed: 'Gruppenprofil konnte nicht angewendet werden.',
    desktopGroupCreated: (title) => `Desktop-Gruppe „${title}“ erstellt.`,
    genericError: 'Fehler',
    focusedExistingApp: (name) => `Zum offenen Fenster von ${name} gewechselt.`,
    launchedApp: (name) => `${name} gestartet.`,
    launchAppFailed: (name) => `${name} konnte nicht gestartet werden.`,
    uninstalledApp: (name) => `${name} deinstalliert.`,
    uninstallerRunning: (name) =>
      `Deinstallationsprogramm für ${name} läuft. Die App-Liste wird automatisch aktualisiert.`,
    openedWindowsAppsSettings:
      'Windows-Einstellungen für installierte Apps geöffnet. Die Liste wird nach dem Entfernen automatisch aktualisiert.',
    uninstallerLaunched: (name) =>
      `Deinstallationsprogramm für ${name} gestartet. Die Liste wird nach Abschluss automatisch aktualisiert.`,
    uninstallAppFailed: (name) => `${name} konnte nicht deinstalliert werden.`,
    categoryUpdateFailed: 'Kategorie konnte nicht aktualisiert werden.',
    categoryResetAuto: 'Auf automatische Kategorie zurückgesetzt.',
    categoryUpdated: 'App-Kategorie aktualisiert.',
    pinnedStateFailed: 'Anheften-Status konnte nicht aktualisiert werden.',
    undoPartial: (restored, failed, removedDirs) =>
      `${restored} Elemente wiederhergestellt, ${failed} konnten nicht wiederhergestellt werden (${removedDirs} leere Ordner entfernt).`,
    undoSuccess: (restored, removedDirs) =>
      `${restored} Elemente wiederhergestellt (${removedDirs} leere Ordner entfernt).`,
    undoFailed: 'Rückgängig fehlgeschlagen.',
    cleanupStopped: (files, freed) =>
      `Bereinigung gestoppt: ${files} Elemente bereinigt (${freed} freigegeben).`,
    cleanupDone: (files, freed) => `${files} Elemente bereinigt (${freed} freigegeben).`,
    overridesReset: 'Benutzerdefinierte App-Kategorien zurückgesetzt.',
    historyCleared: 'Verlaufsprotokoll gelöscht.',
    updateAvailable: (version) => `Neue Version verfügbar: v${version} (optional).`,
    updateAlreadyDownloaded: (version) =>
      `v${version} ist bereits heruntergeladen und zur Installation bereit.`,
    updatePendingStore: (version) =>
      `v${version} wurde auf GitHub veröffentlicht und wartet auf die Microsoft Store-Zertifizierung.`,
    updateLatest: (version) => `Sie verwenden die neueste Version (v${version}).`,
    updateCheckFailed: 'Update-Prüfung fehlgeschlagen.',
    updateDownloaded: (version) =>
      `v${version} heruntergeladen. Klicken Sie auf „Neu starten & installieren“, sobald Sie bereit sind.`,
    downloadFailed: 'Download fehlgeschlagen.',
    downloadCancelled: 'Update-Download abgebrochen.',
    installerStartFailed: 'Update-Installer konnte nicht gestartet werden.',
    updateSkipped: (version) =>
      `v${version} übersprungen. Sie können Ihre aktuelle Version weiter nutzen.`,
    globalUndone: (label) => `Rückgängig gemacht: ${label || 'Letzte Aktion'}`,
    globalRedone: (label) => `Wiederhergestellt: ${label || 'Rückgängig gemachte Aktion'}`,
    dismissNotification: 'Benachrichtigung schließen',
  },
  es: {
    scanFailed: 'Error en el análisis.',
    appUninstalledOne: (name) => `${name} desinstalada. Lista de apps actualizada.`,
    appUninstalledMany: (count) => `${count} apps desinstaladas. Lista actualizada.`,
    desktopScanFailed: 'Error al analizar el escritorio.',
    junkScanFailed: 'Error en el análisis de limpieza.',
    autoWatchDesktopToggled: (enabled) =>
      `Vigilancia automática del escritorio ${enabled ? 'activada' : 'desactivada'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Vigilancia automática de carpetas ${enabled ? 'activada' : 'desactivada'}.`,
    watchedFoldersUpdated: (count) => `Carpetas supervisadas actualizadas (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `Bloqueo antidesorden de iconos ${enabled ? 'activado' : 'desactivado'}.`,
    desktopGroupsToggled: (enabled) =>
      `Ventanas de grupos de escritorio ${enabled ? 'activadas' : 'desactivadas'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Menú contextual del escritorio ${enabled ? 'registrado' : 'eliminado'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Modo de eliminación predeterminado: ${mode === 'permanent' ? 'Eliminación permanente' : 'Papelera de reciclaje'}`,
    restoredIconsOk: (count) => `${count} iconos del escritorio devueltos a su posición.`,
    restoredIconsNeedLayout:
      'Aplica primero un diseño de zonas para que Kapsül guarde la posición de tus iconos.',
    backupExported: (filePath) => `Copia de perfil exportada a ${filePath}`,
    exportFailed: 'Error al exportar.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `Se importaron ${profiles} perfiles, ${rules} reglas, ${overrides} ajustes y ${favorites} favoritos.`,
    importFailed: 'Error al importar.',
    profileSwitched: (name) => `Cambiado al perfil «${name}».`,
    groupProfileApplied: (name) => `Perfil de grupo «${name}» aplicado.`,
    groupProfileFailed: 'No se pudo aplicar el perfil de grupo.',
    desktopGroupCreated: (title) => `Grupo de escritorio «${title}» creado.`,
    genericError: 'Error',
    focusedExistingApp: (name) => `Ventana abierta de ${name} traída al frente.`,
    launchedApp: (name) => `${name} iniciada.`,
    launchAppFailed: (name) => `No se pudo iniciar ${name}.`,
    uninstalledApp: (name) => `${name} desinstalada.`,
    uninstallerRunning: (name) =>
      `Desinstalador de ${name} en ejecución. La lista se actualizará automáticamente.`,
    openedWindowsAppsSettings:
      'Se abrió Aplicaciones instaladas de Windows. La lista se actualizará automáticamente tras desinstalar.',
    uninstallerLaunched: (name) =>
      `Desinstalador de ${name} iniciado. La lista se actualizará automáticamente al finalizar.`,
    uninstallAppFailed: (name) => `No se pudo desinstalar ${name}.`,
    categoryUpdateFailed: 'No se pudo actualizar la categoría.',
    categoryResetAuto: 'Restablecido a categoría automática.',
    categoryUpdated: 'Categoría de la aplicación actualizada.',
    pinnedStateFailed: 'No se pudo actualizar el estado de fijación.',
    undoPartial: (restored, failed, removedDirs) =>
      `${restored} elementos restaurados, ${failed} no se pudieron restaurar (${removedDirs} carpetas vacías eliminadas).`,
    undoSuccess: (restored, removedDirs) =>
      `${restored} elementos restaurados (${removedDirs} carpetas vacías eliminadas).`,
    undoFailed: 'Error al deshacer.',
    cleanupStopped: (files, freed) =>
      `Limpieza detenida: ${files} elementos limpiados (${freed} liberados).`,
    cleanupDone: (files, freed) => `${files} elementos limpiados (${freed} liberados).`,
    overridesReset: 'Categorías personalizadas restablecidas.',
    historyCleared: 'Historial borrado.',
    updateAvailable: (version) => `Nueva versión disponible: v${version} (opcional).`,
    updateAlreadyDownloaded: (version) =>
      `v${version} ya está descargada y lista para instalar.`,
    updatePendingStore: (version) =>
      `v${version} está publicada en GitHub y espera la certificación de Microsoft Store.`,
    updateLatest: (version) => `Tienes la última versión (v${version}).`,
    updateCheckFailed: 'Error al buscar actualizaciones.',
    updateDownloaded: (version) =>
      `v${version} descargada. Pulsa Reiniciar e instalar cuando estés listo.`,
    downloadFailed: 'Error en la descarga.',
    downloadCancelled: 'Descarga de actualización cancelada.',
    installerStartFailed: 'No se pudo iniciar el instalador de la actualización.',
    updateSkipped: (version) =>
      `v${version} omitida. Puedes seguir usando tu versión actual.`,
    globalUndone: (label) => `Deshecho: ${label || 'Última acción'}`,
    globalRedone: (label) => `Rehecho: ${label || 'Última acción deshecha'}`,
    dismissNotification: 'Cerrar notificación',
  },
  fr: {
    scanFailed: 'Échec de l’analyse.',
    appUninstalledOne: (name) => `${name} désinstallée. Liste des applications mise à jour.`,
    appUninstalledMany: (count) => `${count} applications désinstallées. Liste mise à jour.`,
    desktopScanFailed: 'Échec de l’analyse du bureau.',
    junkScanFailed: 'Échec de l’analyse de nettoyage.',
    autoWatchDesktopToggled: (enabled) =>
      `Surveillance automatique du bureau ${enabled ? 'activée' : 'désactivée'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Surveillance automatique des dossiers ${enabled ? 'activée' : 'désactivée'}.`,
    watchedFoldersUpdated: (count) => `Dossiers surveillés mis à jour (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `Verrouillage anti-désordre des icônes ${enabled ? 'activé' : 'désactivé'}.`,
    desktopGroupsToggled: (enabled) =>
      `Fenêtres de groupes du bureau ${enabled ? 'activées' : 'désactivées'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Menu contextuel du bureau ${enabled ? 'ajouté' : 'retiré'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Mode de suppression par défaut : ${mode === 'permanent' ? 'Suppression définitive' : 'Corbeille'}`,
    restoredIconsOk: (count) => `${count} icônes du bureau replacées à leur position.`,
    restoredIconsNeedLayout:
      'Appliquez d’abord une disposition en zones pour que Kapsül enregistre la position de vos icônes.',
    backupExported: (filePath) => `Sauvegarde du profil exportée vers ${filePath}`,
    exportFailed: 'Échec de l’exportation.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `${profiles} profils, ${rules} règles, ${overrides} ajustements et ${favorites} favoris importés.`,
    importFailed: 'Échec de l’importation.',
    profileSwitched: (name) => `Profil « ${name} » activé.`,
    groupProfileApplied: (name) => `Profil de groupe « ${name} » appliqué.`,
    groupProfileFailed: 'Impossible d’appliquer le profil de groupe.',
    desktopGroupCreated: (title) => `Groupe de bureau « ${title} » créé.`,
    genericError: 'Erreur',
    focusedExistingApp: (name) => `Fenêtre ouverte de ${name} mise au premier plan.`,
    launchedApp: (name) => `${name} lancée.`,
    launchAppFailed: (name) => `Impossible de lancer ${name}.`,
    uninstalledApp: (name) => `${name} désinstallée.`,
    uninstallerRunning: (name) =>
      `Désinstallation de ${name} en cours. La liste se mettra à jour automatiquement.`,
    openedWindowsAppsSettings:
      'Applications installées de Windows ouvertes. La liste s’actualisera automatiquement après la suppression.',
    uninstallerLaunched: (name) =>
      `Programme de désinstallation de ${name} lancé. La liste s’actualisera automatiquement à la fin.`,
    uninstallAppFailed: (name) => `Impossible de désinstaller ${name}.`,
    categoryUpdateFailed: 'Impossible de mettre à jour la catégorie.',
    categoryResetAuto: 'Réinitialisé à la catégorie automatique.',
    categoryUpdated: 'Catégorie de l’application mise à jour.',
    pinnedStateFailed: 'Impossible de mettre à jour l’épinglage.',
    undoPartial: (restored, failed, removedDirs) =>
      `${restored} éléments restaurés, ${failed} non restaurés (${removedDirs} dossiers vides supprimés).`,
    undoSuccess: (restored, removedDirs) =>
      `${restored} éléments restaurés (${removedDirs} dossiers vides supprimés).`,
    undoFailed: 'Échec de l’annulation.',
    cleanupStopped: (files, freed) =>
      `Nettoyage interrompu : ${files} éléments nettoyés (${freed} libérés).`,
    cleanupDone: (files, freed) => `${files} éléments nettoyés (${freed} libérés).`,
    overridesReset: 'Catégories personnalisées réinitialisées.',
    historyCleared: 'Historique effacé.',
    updateAvailable: (version) => `Nouvelle version disponible : v${version} (facultative).`,
    updateAlreadyDownloaded: (version) =>
      `v${version} est déjà téléchargée et prête à être installée.`,
    updatePendingStore: (version) =>
      `v${version} est publiée sur GitHub et en attente de certification Microsoft Store.`,
    updateLatest: (version) => `Vous utilisez déjà la dernière version (v${version}).`,
    updateCheckFailed: 'Échec de la vérification des mises à jour.',
    updateDownloaded: (version) =>
      `v${version} téléchargée. Cliquez sur Redémarrer et installer quand vous êtes prêt.`,
    downloadFailed: 'Échec du téléchargement.',
    downloadCancelled: 'Téléchargement de la mise à jour annulé.',
    installerStartFailed: 'Impossible de lancer l’installateur de mise à jour.',
    updateSkipped: (version) =>
      `v${version} ignorée. Vous pouvez continuer à utiliser votre version actuelle.`,
    globalUndone: (label) => `Annulé : ${label || 'Dernière action'}`,
    globalRedone: (label) => `Rétabli : ${label || 'Dernière action annulée'}`,
    dismissNotification: 'Fermer la notification',
  },
  pt: {
    scanFailed: 'Falha na verificação.',
    appUninstalledOne: (name) => `${name} desinstalado. Lista de aplicativos atualizada.`,
    appUninstalledMany: (count) => `${count} aplicativos desinstalados. Lista atualizada.`,
    desktopScanFailed: 'Falha ao analisar a Área de Trabalho.',
    junkScanFailed: 'Falha na verificação de limpeza.',
    autoWatchDesktopToggled: (enabled) =>
      `Monitoramento automático da Área de Trabalho ${enabled ? 'ativado' : 'desativado'}.`,
    autoWatchFolderToggled: (enabled) =>
      `Monitoramento automático de pastas ${enabled ? 'ativado' : 'desativado'}.`,
    watchedFoldersUpdated: (count) => `Pastas monitoradas atualizadas (${count}/2).`,
    antiScrambleToggled: (enabled) =>
      `Trava antidesordem de ícones ${enabled ? 'ativada' : 'desativada'}.`,
    desktopGroupsToggled: (enabled) =>
      `Janelas de grupos na Área de Trabalho ${enabled ? 'ativadas' : 'desativadas'}.`,
    desktopContextMenuToggled: (enabled) =>
      `Menu de contexto da Área de Trabalho ${enabled ? 'registrado' : 'removido'}.`,
    defaultCleanModeUpdated: (mode) =>
      `Modo de exclusão padrão: ${mode === 'permanent' ? 'Exclusão permanente' : 'Lixeira'}`,
    restoredIconsOk: (count) => `${count} ícones da Área de Trabalho restaurados à posição.`,
    restoredIconsNeedLayout:
      'Aplique primeiro um layout de zonas para que o Kapsül salve as posições dos ícones.',
    backupExported: (filePath) => `Backup do perfil exportado para ${filePath}`,
    exportFailed: 'Falha ao exportar.',
    backupImported: (profiles, rules, overrides, favorites) =>
      `${profiles} perfis, ${rules} regras, ${overrides} ajustes e ${favorites} favoritos importados.`,
    importFailed: 'Falha ao importar.',
    profileSwitched: (name) => `Perfil "${name}" ativado.`,
    groupProfileApplied: (name) => `Perfil de grupo "${name}" aplicado.`,
    groupProfileFailed: 'Não foi possível aplicar o perfil de grupo.',
    desktopGroupCreated: (title) => `Grupo da Área de Trabalho "${title}" criado.`,
    genericError: 'Erro',
    focusedExistingApp: (name) => `Janela aberta de ${name} trazida para frente.`,
    launchedApp: (name) => `${name} iniciado.`,
    launchAppFailed: (name) => `Não foi possível iniciar ${name}.`,
    uninstalledApp: (name) => `${name} desinstalado.`,
    uninstallerRunning: (name) =>
      `Desinstalador de ${name} em execução. A lista será atualizada automaticamente.`,
    openedWindowsAppsSettings:
      'Configurações de Aplicativos Instalados do Windows abertas. A lista será atualizada após a remoção.',
    uninstallerLaunched: (name) =>
      `Desinstalador de ${name} iniciado. A lista será atualizada automaticamente ao concluir.`,
    uninstallAppFailed: (name) => `Não foi possível desinstalar ${name}.`,
    categoryUpdateFailed: 'Não foi possível atualizar a categoria.',
    categoryResetAuto: 'Redefinido para a categoria automática.',
    categoryUpdated: 'Categoria do aplicativo atualizada.',
    pinnedStateFailed: 'Não foi possível atualizar o estado de fixação.',
    undoPartial: (restored, failed, removedDirs) =>
      `${restored} itens restaurados, ${failed} não puderam ser restaurados (${removedDirs} pastas vazias removidas).`,
    undoSuccess: (restored, removedDirs) =>
      `${restored} itens restaurados (${removedDirs} pastas vazias removidas).`,
    undoFailed: 'Falha ao desfazer.',
    cleanupStopped: (files, freed) =>
      `Limpeza interrompida: ${files} itens limpos (${freed} liberados).`,
    cleanupDone: (files, freed) => `${files} itens limpos (${freed} liberados).`,
    overridesReset: 'Categorias personalizadas redefinidas.',
    historyCleared: 'Histórico limpo.',
    updateAvailable: (version) => `Nova versão disponível: v${version} (opcional).`,
    updateAlreadyDownloaded: (version) =>
      `v${version} já foi baixada e está pronta para instalar.`,
    updatePendingStore: (version) =>
      `v${version} foi publicada no GitHub e aguarda aprovação da Microsoft Store.`,
    updateLatest: (version) => `Você está na versão mais recente (v${version}).`,
    updateCheckFailed: 'Falha ao verificar atualizações.',
    updateDownloaded: (version) =>
      `v${version} baixada. Clique em Reiniciar e instalar quando estiver pronto.`,
    downloadFailed: 'Falha no download.',
    downloadCancelled: 'Download da atualização cancelado.',
    installerStartFailed: 'Não foi possível iniciar o instalador da atualização.',
    updateSkipped: (version) =>
      `v${version} ignorada. Você pode continuar usando sua versão atual.`,
    globalUndone: (label) => `Desfeito: ${label || 'Última ação'}`,
    globalRedone: (label) => `Refeito: ${label || 'Última ação desfeita'}`,
    dismissNotification: 'Fechar notificação',
  },
};

const INITIAL_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  autoWatchDesktop: false,
  autoWatchDelayMs: 2000,
  autoWatchFolder: false,
  autoWatchFolderPath: '',
  autoWatchFolderMode: 'smart-category',
  autoWatchFolderPrefixNumbers: false,
  antiScrambleDesktop: false,
  desktopGroupsEnabled: false,
  desktopContextMenuEnabled: false,
  minimizeToTray: false,
  launchAtStartup: false,
  defaultCleanMode: 'trash',
  autoCheckUpdates: false,
  updateCheckPrompted: true,
  skippedUpdateVersion: null,
  globalPaletteShortcut: false,
  uptimeAlertsEnabled: false,
  uptimeThresholdHours: 4,
  uptimeMaxNotifications: 3,
  uptimeIntervalMinutes: 30,
  onboardingCompleted: true,
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const stageRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (stageRef.current) {
      stageRef.current.scrollTop = 0;
    }
  }, [activeTab]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteEditFrequent, setPaletteEditFrequent] = useState(false);
  const [palettePinnedIds, setPalettePinnedIds] = useState<string[] | null>(null);
  const [usageSnapshotItems, setUsageSnapshotItems] = useState<AppUsageSummary[]>([]);
  const [savedGroupProfiles, setSavedGroupProfiles] = useState<NamedDesktopGroupProfile[]>([]);
  const [focusGroupRequest, setFocusGroupRequest] = useState<{ groupId: string; nonce: number } | null>(null);
  const [healthSummary, setHealthSummary] = useState<PcHealthSummary | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [folderJumpPath, setFolderJumpPath] = useState<string | null>(null);
  const [appsInitialFilter, setAppsInitialFilter] = useState<'all' | 'unused-heavy' | null>(null);
  const [wingetCheckNonce, setWingetCheckNonce] = useState(0);
  const [folderRefreshNonce, setFolderRefreshNonce] = useState(0);
  const scanAppsReqRef = useRef(0);
  const pendingUninstallsRef = useRef<Map<string, { id: string; name: string; startedAt: number }>>(new Map());
  const uninstallPollTimerRef = useRef<number | null>(null);
  const uninstallCheckBusyRef = useRef(false);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [diskRailCollapsed, setDiskRailCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kapsul:diskRailCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [watchStatus, setWatchStatus] = useState<AutoWatchStatus | null>(null);
  const [folderWatchStatus, setFolderWatchStatus] = useState<FolderAutoWatchStatus | null>(null);
  const [antiScrambleStatus, setAntiScrambleStatus] = useState<AntiScrambleStatus | null>(null);

  const [appScan, setAppScan] = useState<AppScanResult | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [appsLoading, setAppsLoading] = useState(false);

  const [desktopData, setDesktopData] = useState<DesktopAnalyzeResult | null>(null);
  const [desktopLoading, setDesktopLoading] = useState(false);

  const [junkScan, setJunkScan] = useState<JunkScanResult | null>(null);
  const [junkLoading, setJunkLoading] = useState(false);
  const junkAutoScannedRef = useRef(false);
  const healthAutoLoadedRef = useRef(false);

  const [history, setHistory] = useState<HistoryTransaction[]>([]);
  const [undoRedoStatus, setUndoRedoStatus] = useState<UndoRedoStatus>({
    canUndo: false,
    canRedo: false,
    nextUndoLabel: null,
    nextRedoLabel: null,
  });
  const [toast, setToast] = useState<ToastState | null>(null);

  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [firstRunSetupOpen, setFirstRunSetupOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const tourAutoCheckedRef = useRef(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );

  const lang = settings.language;
  const langRef = useRef<AppLanguage>(lang);
  langRef.current = lang;
  const ui = UI[lang];
  const resolvedTheme: 'dark' | 'light' =
    settings.theme === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : settings.theme === 'light'
        ? 'light'
        : 'dark';

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadSettingsAndWatch = useCallback(async () => {
    try {
      const [s, ws, fws, anti] = await Promise.all([
        window.kapsul.settings.get(),
        window.kapsul.autowatch.status(),
        window.kapsul.folderwatch.status(),
        window.kapsul.antiscramble.status(),
      ]);
      setSettings(s);
      setWatchStatus(ws);
      setFolderWatchStatus(fws);
      setAntiScrambleStatus(anti);
      if (!tourAutoCheckedRef.current) {
        tourAutoCheckedRef.current = true;
        if (s.updateCheckPrompted === false) {
          setFirstRunSetupOpen(true);
        } else if (s.onboardingCompleted === false) {
          setTourOpen(true);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const loadTelemetry = useCallback(async (forceRefresh = false, silent = false) => {
    if (!silent) setTelemetryLoading(true);
    try {
      const t = await window.kapsul.system.getTelemetry(forceRefresh);
      setTelemetry(t);
    } catch {
      // ignore
    } finally {
      if (!silent) setTelemetryLoading(false);
    }
  }, []);

  const handleToggleDiskRail = useCallback(() => {
    setDiskRailCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('kapsul:diskRailCollapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const loadProfiles = useCallback(async () => {
    try {
      const groupList = await window.kapsul.groups
        .listProfiles()
        .catch(() => [] as NamedDesktopGroupProfile[]);
      setSavedGroupProfiles(groupList);
    } catch {
      // ignore
    }
  }, []);

  const loadHealthSummary = useCallback(async (forceJunkScan = false) => {
    setHealthLoading(true);
    try {
      const summary = await window.kapsul.health.getSummary(forceJunkScan);
      setHealthSummary(summary);
    } catch {
      // ignore
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const list = await window.kapsul.history.list();
      setHistory(list);
    } catch {
      // ignore
    }
  }, []);

  const scanApps = useCallback(
    async (options?: { silent?: boolean; forceRefresh?: boolean }): Promise<AppScanResult | null> => {
      const silent = Boolean(options?.silent);
      const reqId = ++scanAppsReqRef.current;
      if (!silent) setAppsLoading(true);
      try {
        const res = await window.kapsul.apps.scan(options?.forceRefresh);
        if (reqId !== scanAppsReqRef.current) return null;
        setAppScan(res);

        const withIcons = res.apps
          .filter((a) => a.iconPath)
          .map((a) => ({ id: a.id, iconPath: a.iconPath }));

        const batchSize = 24;
        for (let i = 0; i < withIcons.length; i += batchSize) {
          if (reqId !== scanAppsReqRef.current) return res;
          const chunk = withIcons.slice(i, i + batchSize);
          const batchMap = await window.kapsul.apps.getIcons(chunk);
          if (reqId !== scanAppsReqRef.current) return res;
          setIcons((prev) => ({ ...prev, ...batchMap }));
          if (i + batchSize < withIcons.length) {
            await new Promise((r) => window.setTimeout(r, 25));
          }
        }
        return res;
      } catch (err) {
        if (reqId !== scanAppsReqRef.current) return null;
        if (!silent) {
          showToast(
            err instanceof Error ? err.message : UI[langRef.current].scanFailed,
            'error'
          );
        }
        return null;
      } finally {
        if (!silent && reqId === scanAppsReqRef.current) {
          setAppsLoading(false);
        }
      }
    },
    [showToast]
  );

  const clearUninstallPollTimer = useCallback(() => {
    if (uninstallPollTimerRef.current !== null) {
      window.clearTimeout(uninstallPollTimerRef.current);
      uninstallPollTimerRef.current = null;
    }
  }, []);

  const checkPendingUninstalls = useCallback(async () => {
    if (uninstallCheckBusyRef.current) return;
    const pending = pendingUninstallsRef.current;
    if (pending.size === 0) {
      clearUninstallPollTimer();
      return;
    }

    const now = Date.now();
    for (const [id, entry] of pending.entries()) {
      if (now - entry.startedAt > 180_000) {
        pending.delete(id);
      }
    }
    if (pending.size === 0) {
      clearUninstallPollTimer();
      return;
    }

    uninstallCheckBusyRef.current = true;
    try {
      const fresh = await scanApps({ silent: true, forceRefresh: true });
      if (fresh) {
        const presentIds = new Set(fresh.apps.map((a) => a.id));
        const removedNames: string[] = [];
        for (const [id, entry] of pending.entries()) {
          if (!presentIds.has(id)) {
            pending.delete(id);
            removedNames.push(entry.name);
          }
        }
        if (removedNames.length > 0) {
          void loadHealthSummary(false);
          const u = UI[langRef.current];
          showToast(
            removedNames.length === 1
              ? u.appUninstalledOne(removedNames[0])
              : u.appUninstalledMany(removedNames.length)
          );
        }
      }
    } finally {
      uninstallCheckBusyRef.current = false;
      clearUninstallPollTimer();
      if (pending.size > 0) {
        const newestStart = Math.max(...Array.from(pending.values()).map((p) => p.startedAt));
        const elapsed = Date.now() - newestStart;
        const nextDelayMs = elapsed < 35_000 ? 3500 : 8000;
        uninstallPollTimerRef.current = window.setTimeout(() => {
          void checkPendingUninstalls();
        }, nextDelayMs);
      }
    }
  }, [clearUninstallPollTimer, loadHealthSummary, scanApps, showToast]);

  const trackPendingUninstall = useCallback(
    (app: Pick<InstalledApp, 'id' | 'name'>) => {
      pendingUninstallsRef.current.set(app.id, {
        id: app.id,
        name: app.name,
        startedAt: Date.now(),
      });
      clearUninstallPollTimer();
      uninstallPollTimerRef.current = window.setTimeout(() => {
        void checkPendingUninstalls();
      }, 3000);
    },
    [checkPendingUninstalls, clearUninstallPollTimer]
  );

  useEffect(() => {
    let focusTimer: number | null = null;
    const onWindowFocus = () => {
      if (pendingUninstallsRef.current.size === 0) return;
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        focusTimer = null;
        void checkPendingUninstalls();
      }, 450);
    };
    window.addEventListener('focus', onWindowFocus);
    return () => {
      window.removeEventListener('focus', onWindowFocus);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      clearUninstallPollTimer();
    };
  }, [checkPendingUninstalls, clearUninstallPollTimer]);

  const analyzeDesktop = useCallback(async () => {
    setDesktopLoading(true);
    try {
      const res = await window.kapsul.desktop.analyze();
      setDesktopData(res);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : UI[langRef.current].desktopScanFailed,
        'error'
      );
    } finally {
      setDesktopLoading(false);
    }
  }, [showToast]);

  const scanJunk = useCallback(async () => {
    setJunkLoading(true);
    try {
      const res = await window.kapsul.junk.scan();
      setJunkScan(res);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : UI[langRef.current].junkScanFailed,
        'error'
      );
    } finally {
      setJunkLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSettingsAndWatch();
    void loadTelemetry();
    void loadHistory();
    void loadProfiles();
    void scanApps();
    window.kapsul.updater.getState().then(setUpdateState).catch(() => {});
    window.kapsul.palette.getPinnedApps().then(setPalettePinnedIds).catch(() => {});
    window.kapsul.actions?.status().then(setUndoRedoStatus).catch(() => {});
    window.kapsul.usage
      .snapshot('7d')
      .then((snap) => setUsageSnapshotItems(snap.items ?? []))
      .catch(() => {});

    const openPaletteNow = () => {
      void loadProfiles();
      window.kapsul.usage
        .snapshot('7d')
        .then((snap) => setUsageSnapshotItems(snap.items ?? []))
        .catch(() => {});
      setPaletteEditFrequent(false);
      setPaletteOpen(true);
    };
    const unsubPalette = window.kapsul.palette.onOpen(openPaletteNow);
    void window.kapsul.palette
      .takePendingOpen?.()
      .then((shouldOpen) => {
        if (shouldOpen) openPaletteNow();
      })
      .catch(() => {});

    const unsubWatch = window.kapsul.autowatch.onEvent((ev) => {
      void loadSettingsAndWatch();
      showToast(
        `${ev.iconName} -> ${ev.zoneTitle}`
      );
    });
    const unsubFolderWatch = window.kapsul.folderwatch.onEvent((events) => {
      void loadSettingsAndWatch();
      void loadHistory();
      if (events.length === 1) {
        showToast(`${events[0].fileName} -> ${events[0].targetBucket}/`);
      } else if (events.length > 1) {
        showToast(
          `${events.length} ${events[0]?.targetBucket ? `-> ${events[0].targetBucket}/` : ''}`
        );
      }
    });
    const unsubAntiScramble = window.kapsul.antiscramble.onRestored((info) => {
      void loadSettingsAndWatch();
      showToast(
        `Anti-Scramble: ${info.restoredIcons}`
      );
    });
    const openGroupCustomize = (groupId: string) => {
      if (!groupId) return;
      setActiveTab('desktop');
      setFocusGroupRequest({ groupId, nonce: Date.now() });
    };
    const unsubOpenCustomize = window.kapsul.groups.onOpenCustomize?.(openGroupCustomize);
    void window.kapsul.groups
      .takePendingCustomize?.()
      .then((pendingId) => {
        if (pendingId) openGroupCustomize(pendingId);
      })
      .catch(() => {});
    const unsubSettings = window.kapsul.settings.onChanged(() => {
      void loadSettingsAndWatch();
    });
    const unsubUpdater = window.kapsul.updater.onStateChange((next) => {
      setUpdateState(next);
    });
    const unsubUndoRedo = window.kapsul.actions?.onStatusChanged((st) => {
      setUndoRedoStatus(st);
    });
    const unsubUptime = window.kapsul.uptime?.onNotify((payload) => {
      showToast(`${payload.title} — ${payload.body}`);
    });

    const telemetryInterval = setInterval(() => {
      if (!document.hidden) {
        void loadTelemetry(false, true);
      }
    }, 10000);

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void loadTelemetry(false, true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Preload PC Health Summary after initial render settles (uses cached app scan, zero startup junk disk walk)
    const initialHealthTimer = setTimeout(() => {
      if (!healthAutoLoadedRef.current) {
        healthAutoLoadedRef.current = true;
        void loadHealthSummary(false);
      }
    }, 1200);

    return () => {
      clearInterval(telemetryInterval);
      clearTimeout(initialHealthTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubPalette();
      unsubWatch();
      unsubFolderWatch();
      unsubAntiScramble();
      unsubOpenCustomize?.();
      unsubSettings();
      unsubUpdater();
      unsubUndoRedo?.();
      unsubUptime?.();
    };
  }, [loadSettingsAndWatch, loadTelemetry, loadHistory, loadProfiles, loadHealthSummary, scanApps, showToast]);

  useEffect(() => {
    if (activeTab === 'desktop' && !desktopData && !desktopLoading) {
      void analyzeDesktop();
    }
  }, [activeTab, desktopData, desktopLoading, analyzeDesktop]);

  useEffect(() => {
    if (activeTab === 'usage' && !healthSummary && !healthLoading && !healthAutoLoadedRef.current) {
      healthAutoLoadedRef.current = true;
      void loadHealthSummary(false);
    }
  }, [activeTab, healthSummary, healthLoading, loadHealthSummary]);

  useEffect(() => {
    if (activeTab === 'cleaner' && !junkScan && !junkLoading && !junkAutoScannedRef.current) {
      junkAutoScannedRef.current = true;
      void scanJunk();
    }
  }, [activeTab, junkScan, junkLoading, scanJunk]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    try {
      const updated = await window.kapsul.settings.update(patch);
      setSettings(updated);
      const [ws, fws, anti] = await Promise.all([
        window.kapsul.autowatch.status(),
        window.kapsul.folderwatch.status(),
        window.kapsul.antiscramble.status(),
      ]);
      setWatchStatus(ws);
      setFolderWatchStatus(fws);
      setAntiScrambleStatus(anti);
      const nextUi = UI[updated.language];
      if (patch.autoWatchDesktop !== undefined) {
        showToast(nextUi.autoWatchDesktopToggled(updated.autoWatchDesktop));
      } else if (patch.autoWatchFolder !== undefined) {
        showToast(nextUi.autoWatchFolderToggled(updated.autoWatchFolder));
      } else if (patch.autoWatchFolderPaths !== undefined) {
        const count = updated.autoWatchFolderPaths?.length ?? 1;
        showToast(nextUi.watchedFoldersUpdated(count));
      } else if (patch.antiScrambleDesktop !== undefined) {
        showToast(nextUi.antiScrambleToggled(updated.antiScrambleDesktop));
      } else if (patch.desktopGroupsEnabled !== undefined) {
        showToast(nextUi.desktopGroupsToggled(updated.desktopGroupsEnabled));
      } else if (patch.desktopContextMenuEnabled !== undefined) {
        showToast(nextUi.desktopContextMenuToggled(updated.desktopContextMenuEnabled));
      } else if (patch.defaultCleanMode !== undefined) {
        showToast(
          nextUi.defaultCleanModeUpdated(
            updated.defaultCleanMode === 'permanent' ? 'permanent' : 'trash'
          )
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleRestoreIconsNow = async () => {
    try {
      const res = await window.kapsul.antiscramble.restoreNow();
      const anti = await window.kapsul.antiscramble.status();
      setAntiScrambleStatus(anti);
      if (res.restoredIcons > 0) {
        showToast(ui.restoredIconsOk(res.restoredIcons));
      } else {
        showToast(ui.restoredIconsNeedLayout, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.restoredIconsNeedLayout, 'error');
    }
  };

  const handleExportBackup = async () => {
    try {
      const res = await window.kapsul.backup.exportJson();
      if (res.canceled) return;
      if (res.ok) {
        showToast(ui.backupExported(res.filePath || ''));
      } else {
        showToast(res.error || ui.exportFailed, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.exportFailed, 'error');
    }
  };

  const handleImportBackup = async () => {
    try {
      const res = await window.kapsul.backup.importJson();
      if (res.canceled) return;
      if (res.ok && res.summary) {
        await Promise.all([
          loadSettingsAndWatch(),
          scanApps({ forceRefresh: true }),
          loadHistory(),
          loadProfiles(),
          window.kapsul.palette.getPinnedApps().then(setPalettePinnedIds).catch(() => {}),
        ]);
        void loadHealthSummary(false);
        showToast(
          ui.backupImported(
            res.summary.profilesCount,
            res.summary.rulesCount,
            res.summary.overridesCount,
            res.summary.favoritesCount
          )
        );
      } else {
        showToast(res.error || ui.importFailed, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.importFailed, 'error');
    }
  };

  const handleSetLang = (nextLang: AppLanguage) => {
    void handleUpdateSettings({ language: nextLang });
  };

  const handleSetTheme = (nextTheme: AppTheme) => {
    void handleUpdateSettings({ theme: nextTheme });
  };

  const handleApplyPaletteGroupProfile = async (profileId: string) => {
    try {
      const res = await window.kapsul.groups.applyProfile(profileId, true);
      showToast(ui.groupProfileApplied(res.profileName));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : ui.groupProfileFailed,
        'error'
      );
    }
  };

  const handlePaletteQuickAction = async (action: CommandPaletteQuickAction) => {
    switch (action) {
      case 'organize-downloads':
        if (telemetry?.quickPaths.downloads) {
          setFolderJumpPath(telemetry.quickPaths.downloads);
        }
        setActiveTab('folder');
        break;
      case 'clean-temp':
        setActiveTab('cleaner');
        void scanJunk();
        break;
      case 'open-startup':
        setActiveTab('startup');
        break;
      case 'toggle-theme':
        handleSetTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
        break;
      case 'check-winget':
        setActiveTab('apps');
        setWingetCheckNonce((n) => n + 1);
        break;
      case 'new-desktop-group':
        try {
          const res = await window.kapsul.groups.create();
          showToast(ui.desktopGroupCreated(res.group.title));
          setActiveTab('desktop');
        } catch (err) {
          showToast(err instanceof Error ? err.message : ui.genericError, 'error');
        }
        break;
    }
  };

  const handleLaunchApp = async (app: InstalledApp) => {
    const res = await window.kapsul.apps.launch({
      launchTarget: app.launchTarget,
      launchType: app.launchType,
      name: app.name,
      preferFocusExisting: true,
    });
    if (res.ok) {
      showToast(
        res.focusedExisting ? ui.focusedExistingApp(app.name) : ui.launchedApp(app.name)
      );
    } else {
      showToast(res.error || ui.launchAppFailed(app.name), 'error');
    }
  };

  const handleUninstallApp = async (
    app: InstalledApp
  ): Promise<{ ok: boolean; method: 'registry' | 'steam' | 'uwp' | 'settings'; waited?: boolean }> => {
    const res = await window.kapsul.apps.uninstall({
      name: app.name,
      launchType: app.launchType,
      launchTarget: app.launchTarget,
      uninstallString: app.uninstallString,
      steamAppId: app.steamAppId,
    });
    if (res.ok) {
      if (res.method === 'uwp' || res.waited) {
        const fresh = await scanApps({ silent: true, forceRefresh: true });
        const stillPresent = Boolean(fresh && fresh.apps.some((a) => a.id === app.id));
        if (!stillPresent) {
          void loadHealthSummary(false);
          showToast(ui.uninstalledApp(app.name));
        } else {
          trackPendingUninstall(app);
          showToast(ui.uninstallerRunning(app.name));
        }
      } else if (res.method === 'settings') {
        trackPendingUninstall(app);
        showToast(ui.openedWindowsAppsSettings);
      } else {
        trackPendingUninstall(app);
        showToast(ui.uninstallerLaunched(app.name));
      }
    } else {
      showToast(res.message || ui.uninstallAppFailed(app.name), 'error');
    }
    return { ok: res.ok, method: res.method, waited: res.waited };
  };

  const handleChangeCategory = async (appId: string, category: AppCategoryId | null) => {
    try {
      await window.kapsul.apps.setCategory(appId, category);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : ui.categoryUpdateFailed,
        'error'
      );
      return;
    }
    setAppScan((prev) => {
      if (!prev) return prev;
      const updatedApps = prev.apps.map((a) => {
        if (a.id !== appId) return a;
        const nextCat = category ?? a.categoryAuto;
        return {
          ...a,
          category: nextCat,
          categoryOverridden: category !== null,
          isGame: nextCat === 'games',
        };
      });
      const byCategory = {} as Record<AppCategoryId, number>;
      for (const c of APP_CATEGORIES) byCategory[c.id] = 0;
      let games = 0;
      for (const a of updatedApps) {
        byCategory[a.category] = (byCategory[a.category] ?? 0) + 1;
        if (a.category === 'games') games++;
      }
      return {
        ...prev,
        apps: updatedApps,
        stats: { total: updatedApps.length, games, byCategory },
      };
    });
    showToast(category === null ? ui.categoryResetAuto : ui.categoryUpdated);
  };

  const handleToggleFavorite = async (appId: string) => {
    try {
      const { favorites } = await window.kapsul.apps.toggleFavorite(appId);
      setAppScan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          apps: prev.apps.map((a) => ({ ...a, isFavorite: favorites.includes(a.id) })),
        };
      });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : ui.pinnedStateFailed,
        'error'
      );
    }
  };

  const handleUndo = async (txId: string): Promise<UndoResult | null> => {
    try {
      const res = await window.kapsul.history.undo(txId);
      await Promise.all([loadHistory(), analyzeDesktop()]);
      showToast(
        res.failedCount > 0
          ? ui.undoPartial(res.restoredCount, res.failedCount, res.removedDirs)
          : ui.undoSuccess(res.restoredCount, res.removedDirs),
        res.failedCount > 0 ? 'error' : 'success'
      );
      return res;
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : ui.undoFailed,
        'error'
      );
      return null;
    }
  };

  const handleCleaned = useCallback(
    (res: JunkCleanResult) => {
      void loadTelemetry();
      void loadHealthSummary(true);
      const u = UI[lang];
      const freed = formatBytes(res.freedBytes);
      showToast(
        res.cancelled
          ? u.cleanupStopped(res.cleanedFiles, freed)
          : u.cleanupDone(res.cleanedFiles, freed)
      );
    },
    [lang, loadHealthSummary, loadTelemetry, showToast]
  );

  const handleApplyToast = useCallback(
    (msg: string, isError?: boolean) => {
      void loadHistory();
      showToast(msg, isError ? 'error' : 'success');
    },
    [loadHistory, showToast]
  );

  const handleSimpleToast = useCallback(
    (msg: string, isError?: boolean) => {
      showToast(msg, isError ? 'error' : 'success');
    },
    [showToast]
  );

  const handleDesktopRefresh = useCallback(async () => {
    await Promise.all([analyzeDesktop(), loadHistory()]);
  }, [analyzeDesktop, loadHistory]);

  const handleOpenAppFolder = useCallback((p: string) => {
    void window.kapsul.apps.openFolder(p).catch(() => {});
  }, []);

  const handleCleanerError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);

  const handleResetOverrides = async () => {
    try {
      await window.kapsul.settings.resetOverrides();
      await scanApps({ forceRefresh: true });
      showToast(ui.overridesReset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleClearHistory = async () => {
    try {
      await window.kapsul.settings.clearHistory();
      await loadHistory();
      showToast(ui.historyCleared);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCheckUpdates = async () => {
    try {
      const next = await window.kapsul.updater.check();
      setUpdateState(next);
      if (next.status === 'available' && next.release) {
        setDismissedUpdateVersion(null);
        showToast(ui.updateAvailable(next.release.version));
      } else if (next.status === 'downloaded' && next.release) {
        setDismissedUpdateVersion(null);
        showToast(ui.updateAlreadyDownloaded(next.release.version));
      } else if (next.status === 'up-to-date' && next.pendingStoreVersion) {
        showToast(ui.updatePendingStore(next.pendingStoreVersion));
      } else if (next.status === 'up-to-date') {
        showToast(ui.updateLatest(next.currentVersion));
      } else if (next.status === 'error') {
        showToast(next.errorMessage || ui.updateCheckFailed, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.updateCheckFailed, 'error');
    }
  };

  const handleDownloadUpdate = async () => {
    try {
      setDismissedUpdateVersion(null);
      const next = await window.kapsul.updater.download();
      setUpdateState(next);
      if (next.status === 'downloaded' && next.release) {
        showToast(ui.updateDownloaded(next.release.version));
      } else if (next.status === 'error') {
        showToast(next.errorMessage || ui.downloadFailed, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.downloadFailed, 'error');
    }
  };

  const handleCancelDownload = async () => {
    try {
      const next = await window.kapsul.updater.cancel();
      setUpdateState(next);
      showToast(ui.downloadCancelled);
    } catch {
      // ignore
    }
  };

  const handleInstallUpdate = async () => {
    try {
      const res = await window.kapsul.updater.install();
      if (!res.ok) {
        showToast(res.error || ui.installerStartFailed, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : ui.installerStartFailed, 'error');
    }
  };

  const handleSkipUpdateVersion = async (version: string) => {
    try {
      const next = await window.kapsul.updater.skip(version);
      setUpdateState(next);
      setSettings((prev) => ({ ...prev, skippedUpdateVersion: version }));
      showToast(ui.updateSkipped(version));
    } catch {
      // ignore
    }
  };

  const handleSavePinnedApps = useCallback(
    async (ids: string[] | null) => {
      setPalettePinnedIds(ids);
      try {
        const saved = await window.kapsul.palette.savePinnedApps(ids);
        setPalettePinnedIds(saved);
      } catch {
        // keep optimistic local state
      }
    },
    []
  );

  const frequentApps = useMemo<InstalledApp[]>(() => {
    const allApps = appScan?.apps ?? [];
    if (allApps.length === 0) return [];
    const byId = new Map(allApps.map((a) => [a.id, a]));

    if (palettePinnedIds !== null) {
      return palettePinnedIds
        .map((id) => byId.get(id))
        .filter((a): a is InstalledApp => Boolean(a));
    }

    // Automatic mode: rank by 7-day active/running usage + favorites
    const usageScoreByName = new Map<string, number>();
    const usageScoreByExe = new Map<string, number>();
    for (const u of usageSnapshotItems) {
      const score = u.activeSeconds * 2 + u.runningSeconds + (u.isRunningNow ? 300 : 0);
      if (score <= 0) continue;
      const dn = u.displayName.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '').trim();
      if (dn) usageScoreByName.set(dn, Math.max(usageScoreByName.get(dn) ?? 0, score));
      const exe = (u.executablePath || '').toLowerCase();
      if (exe) usageScoreByExe.set(exe, Math.max(usageScoreByExe.get(exe) ?? 0, score));
    }

    return [...allApps]
      .map((app) => {
        const dn = app.name.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '').trim();
        const exe = (app.launchTarget || '').toLowerCase();
        const uScore = Math.max(usageScoreByExe.get(exe) ?? 0, usageScoreByName.get(dn) ?? 0);
        const total = uScore + (app.isFavorite ? 100_000 : 0);
        return { app, total };
      })
      .sort((a, b) => b.total - a.total || a.app.name.localeCompare(b.app.name))
      .slice(0, 6)
      .map((x) => x.app);
  }, [appScan, palettePinnedIds, usageSnapshotItems]);

  const handleGlobalUndo = useCallback(async () => {
    const res = await window.kapsul.actions?.undo();
    if (!res) return;
    setUndoRedoStatus(res.status);
    if (res.ok) {
      setFolderRefreshNonce((n) => n + 1);
      await Promise.all([loadHistory(), analyzeDesktop()]);
      showToast(UI[lang].globalUndone(res.label));
    } else if (res.error) {
      showToast(res.error, 'error');
    }
  }, [analyzeDesktop, lang, loadHistory, showToast]);

  const handleGlobalRedo = useCallback(async () => {
    const res = await window.kapsul.actions?.redo();
    if (!res) return;
    setUndoRedoStatus(res.status);
    if (res.ok) {
      setFolderRefreshNonce((n) => n + 1);
      await Promise.all([loadHistory(), analyzeDesktop()]);
      showToast(UI[lang].globalRedone(res.label));
    } else if (res.error) {
      showToast(res.error, 'error');
    }
  }, [analyzeDesktop, lang, loadHistory, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Handle Alt+Space cleanly inside Kapsul so WebView2/Win32 never opens the legacy system menu
      // when globalPaletteShortcut is OFF, and still opens the palette in-app when ON.
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        if (settings.globalPaletteShortcut) {
          setPaletteEditFrequent(false);
          setPaletteOpen(true);
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void handleGlobalUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void handleGlobalRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleGlobalRedo, handleGlobalUndo, settings.globalPaletteShortcut]);

  const lastPaletteRefreshRef = useRef(0);

  const openCommandPalette = useCallback(
    (editFrequent = false) => {
      setPaletteEditFrequent(editFrequent);
      setPaletteOpen(true);

      // Always refresh lightweight local profiles so newly created group/zone profiles appear immediately
      void loadProfiles();

      // Refresh 7d usage lazily if stale (>30s) so palette opens at 0ms
      const now = Date.now();
      if (now - lastPaletteRefreshRef.current > 30_000) {
        lastPaletteRefreshRef.current = now;
        setTimeout(() => {
          window.kapsul.usage
            .snapshot('7d')
            .then((snap) => setUsageSnapshotItems(snap.items ?? []))
            .catch(() => {});
        }, 120);
      }
    },
    [loadProfiles]
  );

  return (
    <I18nProvider lang={settings.language} setLang={handleSetLang}>
      <div className="app-shell">
        <TitleBar
          activeTab={activeTab}
          onGoHome={() => setActiveTab('home')}
          onOpenPalette={() => openCommandPalette(false)}
          updateState={updateState}
          onOpenUpdateModal={() => setUpdateModalOpen(true)}
          resolvedTheme={resolvedTheme}
          onToggleTheme={handleSetTheme}
          undoRedoStatus={undoRedoStatus}
          onUndoAction={() => void handleGlobalUndo()}
          onRedoAction={() => void handleGlobalRedo()}
          onStartTour={() => setTourOpen(true)}
        />

        <div className={`workspace-body ${diskRailCollapsed ? 'disk-rail-collapsed' : ''}`}>
          <DiskRail
            drives={telemetry?.drives ?? []}
            loading={telemetryLoading}
            collapsed={diskRailCollapsed}
            onToggleCollapse={handleToggleDiskRail}
            onRefresh={() => loadTelemetry(true)}
            onOpenDrive={(mount) => {
              void window.kapsul.folder.openPath(mount);
            }}
          />

          <main className="stage" ref={stageRef}>
            <div className="stage-inner" key={activeTab}>
              {updateState && (
                <UpdateBanner
                  state={updateState}
                  dismissed={Boolean(
                    updateState.release && dismissedUpdateVersion === updateState.release.version
                  )}
                  onDismiss={() => setDismissedUpdateVersion(updateState.release?.version ?? '__dismissed__')}
                  onDownload={() => void handleDownloadUpdate()}
                  onCancelDownload={() => void handleCancelDownload()}
                  onInstall={() => void handleInstallUpdate()}
                  onOpenModal={() => setUpdateModalOpen(true)}
                />
              )}

              <ErrorBoundary key={activeTab} lang={lang}>
                {activeTab === 'home' && (
                  <HomeHub
                    onSelectTab={setActiveTab}
                    onOpenPalette={openCommandPalette}
                    onLaunchApp={(app) => void handleLaunchApp(app)}
                    appCount={appScan?.stats.total ?? 0}
                    desktopItemCount={desktopData?.userItemCount ?? 0}
                    reclaimableBytes={junkScan ? junkScan.totalReclaimableBytes : null}
                    autoWatchRunning={Boolean(watchStatus?.running || folderWatchStatus?.running)}
                    telemetry={telemetry}
                    healthSummary={healthSummary}
                    frequentApps={frequentApps}
                    icons={icons}
                  />
                )}

                <Suspense fallback={null}>
                {activeTab === 'apps' && (
              <AppsView
                scanResult={appScan}
                icons={icons}
                loading={appsLoading}
                unusedHeavyIds={healthSummary?.unusedHeavyApps.map((a) => a.id) ?? []}
                initialFilter={appsInitialFilter}
                onClearInitialFilter={() => setAppsInitialFilter(null)}
                wingetCheckNonce={wingetCheckNonce}
                onConsumeWingetCheck={() => setWingetCheckNonce(0)}
                onRescan={() => scanApps({ forceRefresh: true })}
                onLaunch={handleLaunchApp}
                onUninstall={handleUninstallApp}
                onOpenFolder={handleOpenAppFolder}
                onChangeCategory={handleChangeCategory}
                onToggleFavorite={handleToggleFavorite}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'desktop' && (
              <DesktopView
                desktopData={desktopData}
                history={history}
                settings={settings}
                watchStatus={watchStatus}
                antiScrambleStatus={antiScrambleStatus}
                loading={desktopLoading}
                focusGroupRequest={focusGroupRequest}
                onRefresh={handleDesktopRefresh}
                onUpdateSettings={handleUpdateSettings}
                onRestoreIconsNow={handleRestoreIconsNow}
                onApplyComplete={handleApplyToast}
                onUndo={handleUndo}
              />
            )}

            {activeTab === 'folder' && (
              <FolderOrganizerView
                telemetry={telemetry}
                history={history}
                settings={settings}
                folderWatchStatus={folderWatchStatus}
                initialFolderPath={folderJumpPath}
                refreshNonce={folderRefreshNonce}
                onConsumeInitialFolder={() => setFolderJumpPath(null)}
                onUpdateSettings={handleUpdateSettings}
                onApplyComplete={handleApplyToast}
                onUndo={handleUndo}
              />
            )}

            {activeTab === 'cleaner' && (
              <CleanerView
                scanResult={junkScan}
                defaultMode={settings.defaultCleanMode}
                loading={junkLoading}
                telemetry={telemetry}
                onScan={scanJunk}
                onCleaned={handleCleaned}
                onError={handleCleanerError}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'startup' && (
              <StartupView
                installedApps={appScan?.apps ?? []}
                onChanged={() => void loadHealthSummary(false)}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'usage' && (
              <UsageView
                healthSummary={healthSummary}
                healthLoading={healthLoading}
                onRefreshHealth={() => void loadHealthSummary(true)}
                onOpenApps={(filterUnused) => {
                  setAppsInitialFilter(filterUnused ? 'unused-heavy' : 'all');
                  setActiveTab('apps');
                }}
                onOpenStartup={() => setActiveTab('startup')}
                onOpenCleaner={() => setActiveTab('cleaner')}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                watchStatus={watchStatus}
                folderWatchStatus={folderWatchStatus}
                antiScrambleStatus={antiScrambleStatus}
                updateState={updateState}
                onUpdateSettings={handleUpdateSettings}
                onRestoreIconsNow={handleRestoreIconsNow}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onResetOverrides={handleResetOverrides}
                onClearHistory={handleClearHistory}
                onCheckUpdates={handleCheckUpdates}
                onDownloadUpdate={handleDownloadUpdate}
                onInstallUpdate={handleInstallUpdate}
                onOpenUpdateModal={() => setUpdateModalOpen(true)}
                onStartTour={() => setTourOpen(true)}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'about' && (
              <AboutView
                updateState={updateState}
                onCheckUpdates={handleCheckUpdates}
                onDownloadUpdate={handleDownloadUpdate}
                onInstallUpdate={handleInstallUpdate}
                onOpenUpdateModal={() => setUpdateModalOpen(true)}
              />
            )}
                </Suspense>
              </ErrorBoundary>
            </div>
          </main>

          <FloatingDock activeTab={activeTab} onSelectTab={setActiveTab} />
        </div>

        <Suspense fallback={null}>
        {paletteOpen && (
          <CommandPalette
            open={paletteOpen}
            initialEditFrequent={paletteEditFrequent}
            lang={lang}
            apps={appScan?.apps ?? []}
            frequentApps={frequentApps}
            isCustomFrequent={palettePinnedIds !== null}
            icons={icons}
            groupProfiles={savedGroupProfiles}
            resolvedTheme={resolvedTheme}
            onClose={() => {
              setPaletteOpen(false);
              setPaletteEditFrequent(false);
            }}
            onLaunchApp={(app) => void handleLaunchApp(app)}
            onSavePinnedApps={(ids) => void handleSavePinnedApps(ids)}
            onApplyGroupProfile={(profileId) => void handleApplyPaletteGroupProfile(profileId)}
            onNavigate={setActiveTab}
            onQuickAction={(act) => void handlePaletteQuickAction(act)}
          />
        )}

        {updateState && updateModalOpen && (
          <UpdateModal
            open={updateModalOpen}
            state={updateState}
            onClose={() => setUpdateModalOpen(false)}
            onCheck={() => void handleCheckUpdates()}
            onDownload={() => void handleDownloadUpdate()}
            onCancelDownload={() => void handleCancelDownload()}
            onInstall={() => void handleInstallUpdate()}
            onSkipVersion={(v) => void handleSkipUpdateVersion(v)}
          />
        )}

        {firstRunSetupOpen && (
          <FirstRunSetupModal
            open={firstRunSetupOpen}
            language={settings.language}
            installMode={updateState?.installMode ?? 'installer'}
            onSelectLanguage={(nextLang) => {
              void handleUpdateSettings({ language: nextLang });
            }}
            onComplete={({ language: chosenLang, autoCheckUpdates, startTour }) => {
              setFirstRunSetupOpen(false);
              void handleUpdateSettings({
                language: chosenLang,
                autoCheckUpdates,
                updateCheckPrompted: true,
                ...(startTour ? {} : { onboardingCompleted: true }),
              });
              if (startTour) {
                setTourOpen(true);
              }
            }}
          />
        )}

        {tourOpen && (
          <OnboardingTour
            open={tourOpen}
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onFinish={() => {
              setTourOpen(false);
              if (!settings.onboardingCompleted) {
                void handleUpdateSettings({ onboardingCompleted: true });
              }
            }}
          />
        )}
        </Suspense>

        {toast && (
          <div className={`toast ${toast.kind}`} role="status" aria-live="polite">
            <span className={`toast-icon ${toast.kind}`} aria-hidden="true">
              {toast.kind === 'error' ? (
                <AlertCircle size={15} />
              ) : (
                <CheckCircle2 size={15} />
              )}
            </span>
            <span className="toast-msg">{toast.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => setToast(null)}
              aria-label={ui.dismissNotification}
            >
              <X size={13} />
            </button>
          </div>
        )}
      </div>
    </I18nProvider>
  );
}
