import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, powerMonitor, screen, shell, Tray } from 'electron';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import type {
  ActiveWallpaperInfo,
  AddStartupAppInput,
  AppCategoryId,
  AppLanguage,
  AppSettings,
  BackupExportResult,
  BackupImportResult,
  BulkRenameOptions,
  CustomFolderRule,
  DesktopGroupAppearanceFields,
  DesktopGroupKind,
  DesktopGroupProfileSlot,
  DesktopGroupRect,
  DesktopGroupTemplateId,
  DesktopGroupUpdatePatch,
  DesktopGroupWindow,
  DesktopItem,
  DesktopPatternId,
  DesktopWeatherConfig,
  DesktopZoneDef,
  DiagnosticsExportResult,
  FolderAnalyzeOptions,
  InstalledApp,
  JunkCategoryId,
  JunkCleanMode,
  LiveDesktopState,
  NamedDesktopGroupProfile,
  NamedZoneProfile,
  OrganizePlanOptions,
  PlannedMove,
  SemanticDesktopGroup,
  StartupAppEntry,
  SubfolderEntry,
  SystemDesktopIconId,
  UsageRange,
  ZonePatternId,
  ZoneVisualStyle,
} from '../shared/types';
import {
  GROUP_APPEARANCE_KEYS,
  resolveGroupAppearance,
} from '../shared/groupAppearance';
import { invalidateAppScanCache, scanInstalledApps } from './services/appScanner';
import { uninstallApplication } from './services/appUninstaller';
import { clearIconCache, getFileIconsBatch } from './services/iconService';
import { buildDiagnosticsReport } from './services/diagnosticsService';
import { analyzeDesktop, buildDesktopPlan } from './services/desktopOrganizer';
import {
  applyDesktopZoneLayout,
  getImagePreviewDataUrl,
  readLiveDesktopState,
  reapplyActiveZoneIconPositions,
  restoreDesktopZoneSnapshot,
} from './services/desktopZoneEngine';
import { computeZoneLayoutPlan } from './services/zonePlanner';
import { desktopAutoWatcher } from './services/desktopWatcher';
import { folderAutoWatcher, normalizeWatchedFolderPaths } from './services/folderWatcher';
import { tryFocusRunningAppWindow } from './services/windowActivator';
import { antiScrambleGuard } from './services/antiScrambleGuard';
import { buildPortableBackup, parseAndValidateBackup } from './services/backupService';
import {
  addItemsToDesktopGroup,
  addSystemIconsToDesktopGroup,
  addTodoToDesktopGroup,
  applyDesktopGroupProfile,
  applyDesktopGroupStyleToAll,
  applyDesktopGroupTemplate,
  buildGroupProfileSlotsFromGroups,
  createDesktopGroup,
  deleteDesktopGroup,
  deleteTodoFromDesktopGroup,
  emergencyResetLegacyLockedGroup,
  isGroupPasswordLocked,
  isPathInsideLockedGroup,
  isPointOutsideAllGroups,
  listDesktopGroups,
  lockDesktopGroup,
  moveItemBetweenDesktopGroups,
  recoverDesktopGroupPassword,
  refreshDesktopGroups,
  removeDesktopGroupPassword,
  removeItemFromDesktopGroup,
  restoreAllVaultedDesktopItems,
  restoreDeletedDesktopGroupSnapshot,
  restoreDesktopGroupStylesBatch,
  sanitizeDesktopGroupsForRenderer,
  setDesktopGroupPassword,
  toggleTodoInDesktopGroup,
  unlockDesktopGroup,
  updateDesktopGroupProps,
  updateWeatherConfigInDesktopGroup,
} from './services/desktopGroupManager';
import { fetchWeatherForConfig, searchWeatherCities } from './services/weatherService';
import { uptimeNotifier } from './services/uptimeNotifier';
import {
  launchSystemDesktopIcon,
  readVisibleSystemDesktopIcons,
} from './services/systemDesktopIcons';
import {
  desktopWindowBridge,
  extractNativeHwndDecimal,
} from './services/desktopWindowBridge';
import {
  registerDesktopContextMenu,
  unregisterDesktopContextMenu,
} from './services/desktopContextMenu';
import { analyzeFolderStats, buildFolderPlan } from './services/folderOrganizer';
import {
  buildSubfolderAutoGroupPlan,
  createSubfolder,
  listSubfolders,
  moveSubfoldersToDestination,
  previewBulkRename,
  renameSubfoldersBatch,
} from './services/subfolderManager';
import { applyPlannedMoves, redoHistoryTransaction, undoHistoryTransaction } from './services/moveExecutor';
import { undoRedoManager, type UndoRedoOperation } from './services/undoRedoManager';
import { cancelJunkClean, cleanSelectedJunk, isCleanerWorkerBusy, scanJunkFiles } from './services/junkCleaner';
import {
  cancelWingetBatchUpgrade,
  checkWingetAvailability,
  checkWingetUpgrades,
  upgradeWingetPackage,
  upgradeWingetPackagesBatch,
} from './services/wingetUpdater';
import { cleanLeftoverPaths, scanAppLeftovers } from './services/leftoverScanner';
import {
  analyzeDuplicatesAndLargeFiles,
  cleanStaleNodeModules,
  scanStaleNodeModules,
  trashAnalyzedFiles,
} from './services/diskAnalyzer';
import { buildPcHealthSummary } from './services/pcHealthService';
import { addStartupApp, listStartupApps, removeStartupApp, toggleStartupApp } from './services/startupManager';
import {
  applyAutoLaunch,
  getAutoLaunchStatus,
  reconcileAutoLaunchOnBoot,
  type AutoLaunchRuntimeOptions,
} from './services/autoLaunchService';
import { usageTracker } from './services/usageTracker';
import { appUpdater } from './services/appUpdater';
import {
  applyImportedBackup,
  clearHistoryLog,
  deleteNamedGroupProfile,
  deleteNamedZoneProfile,
  getDataDir,
  listSavedGroupProfiles,
  listSavedZoneProfiles,
  loadUserData,
  recordLastJunkCleanedAt,
  savePalettePinnedApps,
  resetCategoryOverrides,
  saveCustomFolderRules,
  saveNamedGroupProfile,
  saveNamedZoneProfile,
  setAppCategoryOverride,
  setDataDir,
  toggleAppFavorite,
  updateAppSettings,
} from './services/storageService';
import { getSystemTelemetry } from './services/systemInfo';
import {
  getActiveWallpaperDataUrl,
  getActiveWallpaperInfo,
  invalidateWallpaperCache,
  isWallpaperWatcherRunning,
  startWallpaperWatcher,
  stopWallpaperWatcher,
} from './services/wallpaperService';
import {
  reconcileWindowsStartMenuAumid,
  registerWindowsAppUserModelRegistry,
  resolveWindowsAumid,
} from './services/windowIconService';

// Set Windows AppUserModelId BEFORE app.whenReady() so Taskbar & Notifications bind cleanly.
// Dev uses a separate AUMID so running `npm run dev` (electron.exe) never poisons the
// packaged production icon cache; Microsoft Store MSIX owns its own AUMID automatically.
const isWindowsStorePkg = Boolean((process as NodeJS.Process & { windowsStore?: boolean }).windowsStore);
const windowsAppUserModelId = resolveWindowsAumid(app.isPackaged);
if (process.platform === 'win32' && !isWindowsStorePkg) {
  app.setAppUserModelId(windowsAppUserModelId);
}

function broadcastWallpaperUpdate(info: ActiveWallpaperInfo): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('groups:wallpaper-changed', info.dataUrl);
    mainWindow.webContents.send('groups:wallpaper-info-changed', info);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('groups:wallpaper-changed', info.dataUrl);
    overlayWindow.webContents.send('groups:wallpaper-info-changed', info);
  }
}

async function getDesktopWallpaperBlurDataUrl(force = false): Promise<string | null> {
  return getActiveWallpaperDataUrl(force, 1440);
}

function getAppWindowIconPath(): string {
  const icoPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '..', '..', 'build', 'icon.ico');
  if (fsSync.existsSync(icoPath)) return icoPath;
  return getAppIconPath();
}

function registerWindowsAppUserModelIcon(): void {
  if (process.platform !== 'win32') return;
  const icoPath = getAppWindowIconPath();
  registerWindowsAppUserModelRegistry({
    aumid: windowsAppUserModelId,
    displayName: 'Kapsül',
    icoPath,
    isStorePackage: isWindowsStorePkg,
  });
  void reconcileWindowsStartMenuAumid({
    aumid: windowsAppUserModelId,
    execPath: process.execPath,
    icoPath,
    displayName: 'Kapsül',
    isStorePackage: isWindowsStorePkg,
    isPackaged: app.isPackaged,
  });
}

function applyMainWindowTaskbarIcon(win: BrowserWindow): void {
  if (process.platform !== 'win32' || win.isDestroyed()) return;
  try {
    win.setIcon(getAppWindowIconPath());
  } catch {
    // ignore if unsupported
  }
}

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let currentMinimizeToTray = false;
let currentAutoCheckUpdates = false;
let currentUpdateCheckPrompted = false;
let currentDesktopGroupsEnabled = false;
let currentLanguage: AppLanguage = 'en';
let cachedSavedProfiles: NamedZoneProfile[] = [];
let cachedSavedGroupProfiles: NamedDesktopGroupProfile[] = [];
let cachedActiveProfileId: string | null = null;
let currentUptimeAlertsEnabled = false;
let lastJunkScanCache: Awaited<ReturnType<typeof scanJunkFiles>> | null = null;
let updateCheckInterval: NodeJS.Timeout | null = null;
let initialUpdateCheckTimer: NodeJS.Timeout | null = null;
let aumidReconcileTimer: NodeJS.Timeout | null = null;
let hiddenWindowReclaimTimer: NodeJS.Timeout | null = null;
let isSystemSuspendedOrLocked = false;
let activeWingetJobs = 0;

const HIDDEN_WINDOW_RECLAIM_DELAY_MS = 30_000;

function cancelHiddenWindowReclaim(): void {
  if (hiddenWindowReclaimTimer) {
    clearTimeout(hiddenWindowReclaimTimer);
    hiddenWindowReclaimTimer = null;
  }
}

function scheduleHiddenWindowReclaim(): void {
  cancelHiddenWindowReclaim();
  if (process.env.KAPSUL_SMOKE_TEST === '1') return;
  hiddenWindowReclaimTimer = setTimeout(() => {
    hiddenWindowReclaimTimer = null;
    if (isQuitting || !mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    if (!shouldKeepTray()) return;
    if (isCleanerWorkerBusy() || activeWingetJobs > 0) {
      scheduleHiddenWindowReclaim();
      return;
    }
    clearIconCache();
    if (!currentDesktopGroupsEnabled) {
      invalidateWallpaperCache();
    }
    mainWindow.destroy();
    mainWindow = null;
    syncBackgroundServicesState();
  }, HIDDEN_WINDOW_RECLAIM_DELAY_MS);
}

function syncBackgroundServicesState(): void {
  if (process.env.KAPSUL_SMOKE_TEST === '1' || isQuitting) return;
  const mainVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());

  if (isSystemSuspendedOrLocked) {
    usageTracker.pause();
    stopWallpaperWatcher();
    return;
  }

  usageTracker.resume();
  usageTracker.setMode(mainVisible ? 'window' : 'background');

  const needsWallpaperWatcher = currentDesktopGroupsEnabled || mainVisible;
  if (needsWallpaperWatcher) {
    if (!isWallpaperWatcherRunning()) {
      startWallpaperWatcher((info) => {
        broadcastWallpaperUpdate(info);
      });
    }
  } else if (isWallpaperWatcherRunning()) {
    stopWallpaperWatcher();
  }
}

function showOrCreateMainWindow(options?: { openPalette?: boolean }): void {
  cancelHiddenWindowReclaim();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (options?.openPalette) {
      safeSend('palette:open');
    }
    return;
  }
  createWindow({ forceShow: true, openPaletteOnLoad: options?.openPalette });
}

function syncGlobalPaletteShortcut(enabled: boolean): void {
  if (process.env.KAPSUL_SMOKE_TEST === '1') return;
  try {
    globalShortcut.unregister('Alt+Space');
  } catch {
    // ignore
  }
  if (!enabled) return;
  try {
    globalShortcut.register('Alt+Space', () => {
      showOrCreateMainWindow({ openPalette: true });
    });
  } catch {
    // ignore if Alt+Space is claimed by another tool
  }
}
const isAutostartLaunch = process.argv.includes('--autostart');
const isNewGroupLaunch = process.argv.includes('--new-desktop-group');
const isNewTodoLaunch = process.argv.includes('--new-todo-group');
const isNewWeatherLaunch = process.argv.includes('--new-weather-group');
const isAnyGroupSpawnLaunch = isNewGroupLaunch || isNewTodoLaunch || isNewWeatherLaunch;
const UPDATE_POLL_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getPrimaryWorkArea(): { x: number; y: number; width: number; height: number } {
  try {
    const primary = screen.getPrimaryDisplay();
    if (primary) return { ...primary.workArea };
  } catch {
    // fallback
  }
  return { x: 0, y: 0, width: 1920, height: 1032 };
}

function getAutoLaunchRuntimeOpts(): AutoLaunchRuntimeOptions {
  return {
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    isWindowsStore: Boolean((process as NodeJS.Process & { windowsStore?: boolean }).windowsStore),
  };
}

function getAppIcoPath(): string {
  return app.isPackaged
    ? process.execPath
    : path.join(__dirname, '..', '..', 'build', 'icon.ico');
}

function getPhysicalPrimaryResolution(): { width: number; height: number } | null {
  try {
    const primary = screen.getPrimaryDisplay();
    if (!primary) return null;
    const scale = primary.scaleFactor || 1;
    return {
      width: Math.round(primary.size.width * scale),
      height: Math.round(primary.size.height * scale),
    };
  } catch {
    return null;
  }
}

function shouldKeepTray(settings?: AppSettings): boolean {
  const minTray = settings ? settings.minimizeToTray : currentMinimizeToTray;
  const watchDesk = settings ? settings.autoWatchDesktop : desktopAutoWatcher.isRunning();
  const watchDir = settings ? settings.autoWatchFolder : folderAutoWatcher.isRunning();
  const antiScr = settings ? settings.antiScrambleDesktop : antiScrambleGuard.getStatus().enabled;
  const grpEnabled = settings ? settings.desktopGroupsEnabled : currentDesktopGroupsEnabled;
  const uptimeOn = settings ? settings.uptimeAlertsEnabled : currentUptimeAlertsEnabled;
  return Boolean(minTray || watchDesk || watchDir || antiScr || grpEnabled || uptimeOn);
}

function safeSendToOverlay(channel: string, ...args: unknown[]): void {
  if (overlayWindow && !overlayWindow.isDestroyed() && !overlayWindow.webContents.isDestroyed()) {
    overlayWindow.webContents.send(channel, ...args);
  }
}

async function broadcastDesktopGroupsState(): Promise<void> {
  const data = await loadUserData();
  const safeGroups = sanitizeDesktopGroupsForRenderer(data.desktopGroups);
  const state = {
    enabled: data.settings.desktopGroupsEnabled,
    contextMenuEnabled: data.settings.desktopContextMenuEnabled,
    groups: safeGroups,
    workArea: getPrimaryWorkArea(),
  };
  safeSend('groups:changed', state);
  safeSendToOverlay('groups:changed', state);
}

function broadcastUndoRedoStatus(): void {
  const status = undoRedoManager.getStatus();
  safeSend('actions:status-changed', status);
  safeSendToOverlay('actions:status-changed', status);
}

function makeHistoryTxOperation(transactionId: string, label: string): UndoRedoOperation {
  return {
    id: transactionId,
    label,
    undo: async () => {
      await undoHistoryTransaction(transactionId);
    },
    redo: async () => {
      await redoHistoryTransaction(transactionId);
    },
  };
}

function ensureOverlayWindow(): void {
  if (process.env.KAPSUL_SMOKE_TEST === '1') return;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    const wa = getPrimaryWorkArea();
    overlayWindow.setBounds(wa);
    if (!overlayWindow.isVisible()) overlayWindow.showInactive();
    desktopWindowBridge.sendToBottom();
    return;
  }

  const wa = getPrimaryWorkArea();
  const overlayIconPath = getAppWindowIconPath();
  overlayWindow = new BrowserWindow({
    x: wa.x,
    y: wa.y,
    width: wa.width,
    height: wa.height,
    icon: overlayIconPath,
    transparent: true,
    frame: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    focusable: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: true,
    },
  });

  overlayWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  overlayWindow.once('ready-to-show', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    overlayWindow.showInactive();
    const hwndDecimal = extractNativeHwndDecimal(overlayWindow.getNativeWindowHandle());
    void desktopWindowBridge.attach(hwndDecimal);
  });

  overlayWindow.on('focus', () => {
    desktopWindowBridge.sendToBottom();
  });

  overlayWindow.on('closed', () => {
    desktopWindowBridge.detach();
    overlayWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void overlayWindow.loadURL(`${devUrl}#overlay`);
  } else {
    void overlayWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), {
      hash: 'overlay',
    });
  }
}

function destroyOverlayWindow(): void {
  desktopWindowBridge.detach();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
  }
  overlayWindow = null;
}

async function spawnNewGroupAtCursor(kind: DesktopGroupKind = 'files'): Promise<void> {
  const workArea = getPrimaryWorkArea();
  let cursor: { x: number; y: number } | undefined;
  try {
    cursor = screen.getCursorScreenPoint();
  } catch {
    cursor = undefined;
  }

  if (!currentDesktopGroupsEnabled) {
    currentDesktopGroupsEnabled = true;
    await updateAppSettings({ desktopGroupsEnabled: true });
    safeSend('settings:changed');
  }

  try {
    await createDesktopGroup({
      kind,
      x: cursor?.x,
      y: cursor?.y,
      isScreenPoint: Boolean(cursor),
      workArea,
      lang: currentLanguage,
    });
  } catch {
    // Already at group or widget instance limit — keep existing overlay visible without error
    ensureOverlayWindow();
    return;
  }

  ensureOverlayWindow();
  ensureTray();
  updateTrayMenu();
  await broadcastDesktopGroupsState();
}

function safeSend(channel: string, ...args: unknown[]): void {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
}

// Enforce single instance (restores minimized-to-tray window on relaunch)
const hasSingleInstanceLock =
  process.env.KAPSUL_SMOKE_TEST === '1' ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--new-desktop-group')) {
      void spawnNewGroupAtCursor('files');
      return;
    }
    if (argv.includes('--new-todo-group')) {
      void spawnNewGroupAtCursor('todo');
      return;
    }
    if (argv.includes('--new-weather-group')) {
      void spawnNewGroupAtCursor('weather');
      return;
    }
    showOrCreateMainWindow();
  });
}

function getAppIconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(__dirname, '..', '..', 'build', 'icon.png');
}

const MAIN_TEXT: Record<
  AppLanguage,
  {
    profilePrefix: string;
    profileNotFound: string;
    createGroupPrefix: string;
    updateGroupPrefix: string;
    applyStyleAllPrefix: string;
    moveItemPrefix: string;
    addItemsPrefix: string;
    removeItemPrefix: string;
    deleteGroupPrefix: string;
    restoreAllPrefix: string;
    createSubfolderPrefix: string;
    groupProfileNotFound: string;
    lockedGroupError: string;
    emptyPathError: string;
    renameSubfolders: string;
    moveSubfolders: string;
    windowNotReady: string;
    exportBackupTitle: string;
    importBackupTitle: string;
  }
> = {
  tr: {
    profilePrefix: 'Profil',
    profileNotFound: 'Kayıtlı masaüstü profili bulunamadı.',
    createGroupPrefix: 'Grup oluştur',
    updateGroupPrefix: 'Grubu düzenle',
    applyStyleAllPrefix: 'Stili tüm gruplara uygula',
    moveItemPrefix: 'Öğe taşı',
    addItemsPrefix: 'Gruba öğe ekle',
    removeItemPrefix: 'Gruptan çıkar',
    deleteGroupPrefix: 'Grubu sil',
    restoreAllPrefix: 'Kasayı masaüstüne geri yükle',
    createSubfolderPrefix: 'Alt klasör oluştur',
    groupProfileNotFound: 'Grup profili bulunamadı.',
    lockedGroupError: 'Bu grup şifre ile kilitli. Önce kilidi açın.',
    emptyPathError: 'Dosya yolu boş.',
    renameSubfolders: 'Alt klasör adlandır',
    moveSubfolders: 'Alt klasör taşı',
    windowNotReady: 'Pencere hazır değil.',
    exportBackupTitle: 'Kapsül Profil Yedeğini Dışa Aktar',
    importBackupTitle: 'Kapsül Profil Yedeğini İçe Aktar',
  },
  en: {
    profilePrefix: 'Profile',
    profileNotFound: 'Saved desktop profile not found.',
    createGroupPrefix: 'Create group',
    updateGroupPrefix: 'Update group',
    applyStyleAllPrefix: 'Apply style to all groups',
    moveItemPrefix: 'Move item',
    addItemsPrefix: 'Add items to group',
    removeItemPrefix: 'Remove from group',
    deleteGroupPrefix: 'Delete group',
    restoreAllPrefix: 'Restore vault to desktop',
    createSubfolderPrefix: 'Create subfolder',
    groupProfileNotFound: 'Group profile not found.',
    lockedGroupError: 'This group is password-locked. Unlock it first.',
    emptyPathError: 'File path is empty.',
    renameSubfolders: 'Rename subfolders',
    moveSubfolders: 'Move subfolders',
    windowNotReady: 'Window is not ready.',
    exportBackupTitle: 'Export Kapsül Profile Backup',
    importBackupTitle: 'Import Kapsül Profile Backup',
  },
  de: {
    profilePrefix: 'Profil',
    profileNotFound: 'Gespeichertes Desktop-Profil nicht gefunden.',
    createGroupPrefix: 'Gruppe erstellen',
    updateGroupPrefix: 'Gruppe bearbeiten',
    applyStyleAllPrefix: 'Stil auf alle Gruppen anwenden',
    moveItemPrefix: 'Element verschieben',
    addItemsPrefix: 'Elemente zur Gruppe hinzufügen',
    removeItemPrefix: 'Aus Gruppe entfernen',
    deleteGroupPrefix: 'Gruppe löschen',
    restoreAllPrefix: 'Tresor auf Desktop wiederherstellen',
    createSubfolderPrefix: 'Unterordner erstellen',
    groupProfileNotFound: 'Gruppenprofil nicht gefunden.',
    lockedGroupError: 'Diese Gruppe ist passwortgeschützt. Entsperre sie zuerst.',
    emptyPathError: 'Dateipfad ist leer.',
    renameSubfolders: 'Unterordner umbenennen',
    moveSubfolders: 'Unterordner verschieben',
    windowNotReady: 'Fenster ist nicht bereit.',
    exportBackupTitle: 'Kapsül-Profilsicherung exportieren',
    importBackupTitle: 'Kapsül-Profilsicherung importieren',
  },
  es: {
    profilePrefix: 'Perfil',
    profileNotFound: 'No se encontró el perfil de escritorio guardado.',
    createGroupPrefix: 'Crear grupo',
    updateGroupPrefix: 'Actualizar grupo',
    applyStyleAllPrefix: 'Aplicar estilo a todos los grupos',
    moveItemPrefix: 'Mover elemento',
    addItemsPrefix: 'Agregar elementos al grupo',
    removeItemPrefix: 'Quitar del grupo',
    deleteGroupPrefix: 'Eliminar grupo',
    restoreAllPrefix: 'Restaurar bóveda al escritorio',
    createSubfolderPrefix: 'Crear subcarpeta',
    groupProfileNotFound: 'No se encontró el perfil de grupo.',
    lockedGroupError: 'Este grupo está protegido con contraseña. Desbloquéalo primero.',
    emptyPathError: 'La ruta del archivo está vacía.',
    renameSubfolders: 'Renombrar subcarpetas',
    moveSubfolders: 'Mover subcarpetas',
    windowNotReady: 'La ventana no está lista.',
    exportBackupTitle: 'Exportar copia de seguridad de perfil de Kapsül',
    importBackupTitle: 'Importar copia de seguridad de perfil de Kapsül',
  },
  fr: {
    profilePrefix: 'Profil',
    profileNotFound: 'Profil de bureau enregistré introuvable.',
    createGroupPrefix: 'Créer un groupe',
    updateGroupPrefix: 'Modifier le groupe',
    applyStyleAllPrefix: 'Appliquer le style à tous les groupes',
    moveItemPrefix: 'Déplacer un élément',
    addItemsPrefix: 'Ajouter des éléments au groupe',
    removeItemPrefix: 'Retirer du groupe',
    deleteGroupPrefix: 'Supprimer le groupe',
    restoreAllPrefix: 'Restaurer le coffre sur le bureau',
    createSubfolderPrefix: 'Créer un sous-dossier',
    groupProfileNotFound: 'Profil de groupe introuvable.',
    lockedGroupError: 'Ce groupe est protégé par mot de passe. Déverrouillez-le d’abord.',
    emptyPathError: 'Le chemin du fichier est vide.',
    renameSubfolders: 'Renommer des sous-dossiers',
    moveSubfolders: 'Déplacer des sous-dossiers',
    windowNotReady: 'La fenêtre n’est pas prête.',
    exportBackupTitle: 'Exporter la sauvegarde du profil Kapsül',
    importBackupTitle: 'Importer une sauvegarde du profil Kapsül',
  },
  pt: {
    profilePrefix: 'Perfil',
    profileNotFound: 'Perfil da área de trabalho salvo não encontrado.',
    createGroupPrefix: 'Criar grupo',
    updateGroupPrefix: 'Atualizar grupo',
    applyStyleAllPrefix: 'Aplicar estilo a todos os grupos',
    moveItemPrefix: 'Mover item',
    addItemsPrefix: 'Adicionar itens ao grupo',
    removeItemPrefix: 'Remover do grupo',
    deleteGroupPrefix: 'Excluir grupo',
    restoreAllPrefix: 'Restaurar cofre para a área de trabalho',
    createSubfolderPrefix: 'Criar subpasta',
    groupProfileNotFound: 'Perfil de grupo não encontrado.',
    lockedGroupError: 'Este grupo está protegido por senha. Desbloqueie-o primeiro.',
    emptyPathError: 'O caminho do arquivo está vazio.',
    renameSubfolders: 'Renomear subpastas',
    moveSubfolders: 'Mover subpastas',
    windowNotReady: 'A janela não está pronta.',
    exportBackupTitle: 'Exportar backup de perfil do Kapsül',
    importBackupTitle: 'Importar backup de perfil do Kapsül',
  },
};

function mt() {
  return MAIN_TEXT[currentLanguage] ?? MAIN_TEXT.en;
}

async function applyNamedProfileById(profileId: string): Promise<{
  ok: boolean;
  profileName?: string;
  positionedCount?: number;
  error?: string;
}> {
  const profiles = await listSavedZoneProfiles();
  const target = profiles.find((p) => p.id === profileId);
  if (!target) {
    return { ok: false, error: mt().profileNotFound };
  }
  try {
    const res = await applyDesktopZoneLayout({
      label: `${mt().profilePrefix}: ${target.name}`,
      profileId: target.id,
      profileName: target.name,
      patternId: target.patternId,
      zones: target.zones,
      style: target.style,
      manualOverrides: target.manualOverrides,
    });
    cachedActiveProfileId = target.id;
    const updatedData = await loadUserData();
    if (updatedData.activeZoneProfile?.screenWidth && updatedData.activeZoneProfile?.screenHeight) {
      antiScrambleGuard.setExpectedResolution({
        width: updatedData.activeZoneProfile.screenWidth,
        height: updatedData.activeZoneProfile.screenHeight,
      });
    }
    updateTrayMenu();
    safeSend('zones:profile-switched', {
      profileId: target.id,
      profileName: target.name,
      positionedCount: res.positionedCount,
    });
    return { ok: true, profileName: target.name, positionedCount: res.positionedCount };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function updateTrayMenu(): void {
  if (!tray) return;
  const trayCopy: Record<
    AppLanguage,
    {
      open: string;
      addGroup: string;
      fileGroup: string;
      todoGroup: string;
      weatherGroup: string;
      groupsWin: string;
      applyGrpProfile: string;
      switchProfile: string;
      deskWatch: string;
      folderWatch: string;
      on: string;
      off: string;
      quit: string;
    }
  > = {
    tr: {
      open: 'Kapsül Penceresini Aç',
      addGroup: 'Yeni Masaüstü Grubu Ekle',
      fileGroup: 'Dosya ve Uygulama Grubu',
      todoGroup: 'Yapılacaklar Grubu',
      weatherGroup: 'Hava Durumu Grubu',
      groupsWin: 'Masaüstü Grup Pencereleri',
      applyGrpProfile: 'Grup Profilini Uygula',
      switchProfile: 'Masaüstü Profili Değiştir',
      deskWatch: 'Masaüstü İzleyici',
      folderWatch: 'İndirilenler Gözcüsü',
      on: 'AÇIK',
      off: 'KAPALI',
      quit: 'Çıkış',
    },
    en: {
      open: 'Open Kapsül',
      addGroup: 'Add New Desktop Group',
      fileGroup: 'File & App Group',
      todoGroup: 'To-Do List Group',
      weatherGroup: 'Weather Group',
      groupsWin: 'Desktop Group Windows',
      applyGrpProfile: 'Apply Group Profile',
      switchProfile: 'Switch Desktop Profile',
      deskWatch: 'Desktop Auto-Watch',
      folderWatch: 'Folder Auto-Watch',
      on: 'ON',
      off: 'OFF',
      quit: 'Quit',
    },
    de: {
      open: 'Kapsül öffnen',
      addGroup: 'Neue Desktop-Gruppe hinzufügen',
      fileGroup: 'Datei- & App-Gruppe',
      todoGroup: 'Aufgabenliste',
      weatherGroup: 'Wetter-Gruppe',
      groupsWin: 'Desktop-Gruppenfenster',
      applyGrpProfile: 'Gruppenprofil anwenden',
      switchProfile: 'Desktop-Profil wechseln',
      deskWatch: 'Desktop-Auto-Überwachung',
      folderWatch: 'Ordner-Auto-Überwachung',
      on: 'EIN',
      off: 'AUS',
      quit: 'Beenden',
    },
    es: {
      open: 'Abrir Kapsül',
      addGroup: 'Agregar grupo de escritorio',
      fileGroup: 'Grupo de archivos y apps',
      todoGroup: 'Grupo de tareas',
      weatherGroup: 'Grupo del clima',
      groupsWin: 'Ventanas de grupo',
      applyGrpProfile: 'Aplicar perfil de grupo',
      switchProfile: 'Cambiar perfil de escritorio',
      deskWatch: 'Observador de escritorio',
      folderWatch: 'Observador de carpetas',
      on: 'ACTIVO',
      off: 'INACTIVO',
      quit: 'Salir',
    },
    fr: {
      open: 'Ouvrir Kapsül',
      addGroup: 'Ajouter un groupe de bureau',
      fileGroup: 'Groupe fichiers et apps',
      todoGroup: 'Groupe de tâches',
      weatherGroup: 'Groupe météo',
      groupsWin: 'Fenêtres de groupe',
      applyGrpProfile: 'Appliquer un profil de groupe',
      switchProfile: 'Changer de profil de bureau',
      deskWatch: 'Surveillance du bureau',
      folderWatch: 'Surveillance des dossiers',
      on: 'ACTIF',
      off: 'INACTIF',
      quit: 'Quitter',
    },
    pt: {
      open: 'Abrir Kapsül',
      addGroup: 'Adicionar grupo na área de trabalho',
      fileGroup: 'Grupo de arquivos e apps',
      todoGroup: 'Grupo de tarefas',
      weatherGroup: 'Grupo de clima',
      groupsWin: 'Janelas de grupo',
      applyGrpProfile: 'Aplicar perfil de grupo',
      switchProfile: 'Trocar perfil da área de trabalho',
      deskWatch: 'Monitor da área de trabalho',
      folderWatch: 'Monitor de pastas',
      on: 'LIGADO',
      off: 'DESLIGADO',
      quit: 'Sair',
    },
  };
  const tc = trayCopy[currentLanguage] ?? trayCopy.en;
  const watchingDesktop = desktopAutoWatcher.isRunning();
  const watchingFolder = folderAutoWatcher.isRunning();
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: tc.open,
      click: () => {
        showOrCreateMainWindow();
      },
    },
    {
      label: tc.addGroup,
      submenu: [
        {
          label: tc.fileGroup,
          click: () => {
            void spawnNewGroupAtCursor('files');
          },
        },
        {
          label: tc.todoGroup,
          click: () => {
            void spawnNewGroupAtCursor('todo');
          },
        },
        {
          label: tc.weatherGroup,
          click: () => {
            void spawnNewGroupAtCursor('weather');
          },
        },
      ],
    },
    {
      label: `${tc.groupsWin}: ${currentDesktopGroupsEnabled ? tc.on : tc.off}`,
      click: async () => {
        const next = !currentDesktopGroupsEnabled;
        currentDesktopGroupsEnabled = next;
        await updateAppSettings({ desktopGroupsEnabled: next });
        if (next) ensureOverlayWindow();
        else destroyOverlayWindow();
        syncBackgroundServicesState();
        if (shouldKeepTray()) updateTrayMenu();
        else destroyTray();
        safeSend('settings:changed');
        await broadcastDesktopGroupsState();
      },
    },
  ];

  if (cachedSavedGroupProfiles.length > 0) {
    template.push({
      label: tc.applyGrpProfile,
      submenu: cachedSavedGroupProfiles.map((p) => ({
        label: p.name,
        click: async () => {
          desktopAutoWatcher.suspend();
          try {
            await applyDesktopGroupProfile({
              profile: p,
              workArea: getPrimaryWorkArea(),
              lang: currentLanguage,
              autoPopulateDesktop: true,
            });
          } finally {
            await desktopAutoWatcher.resume();
          }
          if (!currentDesktopGroupsEnabled) {
            currentDesktopGroupsEnabled = true;
            await updateAppSettings({ desktopGroupsEnabled: true });
            safeSend('settings:changed');
          }
          ensureOverlayWindow();
          ensureTray();
          updateTrayMenu();
          await broadcastDesktopGroupsState();
        },
      })),
    });
  }

  if (cachedSavedProfiles.length > 0) {
    template.push({
      label: tc.switchProfile,
      submenu: cachedSavedProfiles.map((p) => ({
        label: p.name,
        type: 'radio' as const,
        checked: p.id === cachedActiveProfileId,
        click: () => {
          void applyNamedProfileById(p.id);
        },
      })),
    });
  }

  template.push(
    { type: 'separator' },
    {
      label: `${tc.deskWatch}: ${watchingDesktop ? tc.on : tc.off}`,
      click: async () => {
        const next = !desktopAutoWatcher.isRunning();
        await updateAppSettings({ autoWatchDesktop: next });
        if (next) await desktopAutoWatcher.start();
        else desktopAutoWatcher.stop();
        if (shouldKeepTray()) updateTrayMenu();
        else destroyTray();
        safeSend('settings:changed');
      },
    },
    {
      label: `${tc.folderWatch}: ${watchingFolder ? tc.on : tc.off}`,
      click: async () => {
        const next = !folderAutoWatcher.isRunning();
        const updated = await updateAppSettings({ autoWatchFolder: next });
        await folderAutoWatcher.configure({
          enabled: updated.autoWatchFolder,
          targetPath: updated.autoWatchFolderPath,
          targetPaths: updated.autoWatchFolderPaths,
          mode: updated.autoWatchFolderMode,
          prefixNumbers: updated.autoWatchFolderPrefixNumbers,
          delayMs: updated.autoWatchDelayMs,
        });
        if (shouldKeepTray()) updateTrayMenu();
        else destroyTray();
        safeSend('settings:changed');
      },
    },
    { type: 'separator' },
    {
      label: tc.quit,
      click: () => {
        isQuitting = true;
        desktopAutoWatcher.stop();
        folderAutoWatcher.stop();
        antiScrambleGuard.cancelPending();
        destroyOverlayWindow();
        destroyTray();
        app.quit();
      },
    }
  );

  const menu = Menu.buildFromTemplate(template);
  tray.setContextMenu(menu);
}

function ensureTray(): void {
  if (tray) {
    updateTrayMenu();
    return;
  }
  try {
    const img = nativeImage.createFromPath(getAppIconPath()).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('Kapsül');
    tray.on('double-click', () => {
      showOrCreateMainWindow();
    });
    updateTrayMenu();
  } catch {
    // ignore tray init errors on headless test runs
  }
}

function destroyTray(): void {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

function createWindow(options?: { forceShow?: boolean; openPaletteOnLoad?: boolean }): void {
  cancelHiddenWindowReclaim();
  const winIconPath = getAppWindowIconPath();

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#070708',
    icon: winIconPath,
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: true,
    },
  });

  applyMainWindowTaskbarIcon(mainWindow);

  mainWindow.on('close', (event) => {
    if (!isQuitting && shouldKeepTray() && process.env.KAPSUL_SMOKE_TEST !== '1') {
      event.preventDefault();
      ensureTray();
      mainWindow?.hide();
      syncBackgroundServicesState();
      scheduleHiddenWindowReclaim();
    }
  });

  mainWindow.on('hide', () => {
    syncBackgroundServicesState();
  });

  mainWindow.on('show', () => {
    cancelHiddenWindowReclaim();
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyMainWindowTaskbarIcon(mainWindow);
    }
    syncBackgroundServicesState();
  });

  mainWindow.on('closed', () => {
    cancelHiddenWindowReclaim();
    mainWindow = null;
    syncBackgroundServicesState();
  });

  mainWindow.once('ready-to-show', () => {
    if (process.env.KAPSUL_SMOKE_TEST === '1') return;
    if (!options?.forceShow && (isAutostartLaunch || isAnyGroupSpawnLaunch) && shouldKeepTray()) {
      ensureTray();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      applyMainWindowTaskbarIcon(mainWindow);
      mainWindow.show();
    }
  });

  if (options?.openPaletteOnLoad) {
    mainWindow.webContents.once('did-finish-load', () => {
      safeSend('palette:open');
    });
  }

  // Keep desktop groups overlay strictly beneath every open app (including during screenshots)
  const keepOverlayBehindApps = () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      desktopWindowBridge.sendToBottom();
    }
  };
  mainWindow.on('focus', keepOverlayBehindApps);
  mainWindow.on('blur', keepOverlayBehindApps);
  mainWindow.on('show', keepOverlayBehindApps);

  // Security guardrails: deny unexpected popups and external in-window navigation
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  if (process.env.KAPSUL_SMOKE_TEST === '1') {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const info = await mainWindow?.webContents.executeJavaScript(`(async () => {
          const deadline = Date.now() + 3000;
          while ((document.getElementById('root')?.children.length ?? 0) === 0 && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 30));
          }
          return {
            hasApi: typeof window.kapsul === 'object' && typeof window.kapsul.apps?.scan === 'function' && typeof window.kapsul.groups?.create === 'function' && typeof window.kapsul.updater?.check === 'function',
            title: document.title,
            rootChildren: document.getElementById('root')?.children.length ?? 0
          };
        })()`);
        console.log('ELECTRON_SMOKE_OK:', JSON.stringify(info));
        app.exit(info?.hasApi && info?.rootChildren > 0 ? 0 : 1);
      } catch (err) {
        console.error('ELECTRON_SMOKE_ERR:', err);
        app.exit(1);
      }
    });
  }

  mainWindow.on('maximize', () => {
    safeSend('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    safeSend('window:maximized-changed', false);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    // Compiled main.js lives in dist-electron/electron/main.js -> ../../dist/index.html
    void mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }
}

function registerIpcHandlers(): void {
  // Window controls
  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  ipcMain.handle('window:isMaximized', () =>
    mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false
  );

  // System telemetry
  ipcMain.handle('system:getTelemetry', async (_event, forceRefresh?: boolean) =>
    getSystemTelemetry(Boolean(forceRefresh))
  );

  // Installed apps
  ipcMain.handle('apps:scan', async (_event, forceRefresh = false) => {
    const res = await scanInstalledApps({ force: Boolean(forceRefresh) });
    usageTracker.seedInstalledApps(res.apps);
    return res;
  });
  ipcMain.handle(
    'apps:uninstall',
    async (
      _event,
      target: Pick<InstalledApp, 'name' | 'launchType' | 'launchTarget' | 'uninstallString' | 'steamAppId'>
    ) => {
      const res = await uninstallApplication(target);
      invalidateAppScanCache();
      return res;
    }
  );
  ipcMain.handle(
    'apps:scanLeftovers',
    async (_event, target: { name: string; publisher?: string; installLocation?: string }) =>
      scanAppLeftovers(target)
  );
  ipcMain.handle(
    'apps:cleanLeftovers',
    async (_event, payload: { paths: string[]; allowedInstallLocation?: string }) =>
      cleanLeftoverPaths({
        paths: payload.paths,
        allowedInstallLocation: payload.allowedInstallLocation,
        trashItemFn: (targetPath) => shell.trashItem(targetPath),
      })
  );

  // WinGet App Updater (Official Microsoft Package Manager)
  ipcMain.handle('winget:availability', async () => checkWingetAvailability());
  ipcMain.handle('winget:check', async () => checkWingetUpgrades());
  ipcMain.handle('winget:upgrade', async (_event, id: string, name?: string) => {
    activeWingetJobs++;
    try {
      return await upgradeWingetPackage(id, name);
    } finally {
      activeWingetJobs = Math.max(0, activeWingetJobs - 1);
    }
  });
  ipcMain.handle('winget:upgradeAll', async (_event, packages: Array<{ id: string; name: string }>) => {
    activeWingetJobs++;
    try {
      return await upgradeWingetPackagesBatch(packages, (progress) => {
        safeSend('winget:progress', progress);
      });
    } finally {
      activeWingetJobs = Math.max(0, activeWingetJobs - 1);
    }
  });
  ipcMain.handle('winget:cancel', async () => {
    cancelWingetBatchUpgrade();
    return { ok: true };
  });
  ipcMain.handle(
    'apps:getIcons',
    async (_event, items: Array<{ id: string; iconPath?: string }>, forceRefresh = false) =>
      getFileIconsBatch(items, forceRefresh)
  );
  ipcMain.handle(
    'apps:launch',
    async (
      _event,
      target: Pick<InstalledApp, 'launchTarget' | 'launchType'> & {
        name?: string;
        preferFocusExisting?: boolean;
      }
    ) => {
      if (!target.launchTarget) {
        return { ok: false, error: 'Bu uygulama için başlatma yolu bulunamadı.' };
      }
      try {
        if (target.preferFocusExisting !== false && target.launchType !== 'uri') {
          const focusRes = await tryFocusRunningAppWindow({
            launchTarget: target.launchTarget,
            launchType: target.launchType,
            appName: target.name,
          });
          if (focusRes.focused) {
            return { ok: true, focusedExisting: true };
          }
        }
        if (target.launchType === 'uri') {
          await shell.openExternal(target.launchTarget);
          return { ok: true };
        }
        if (target.launchType === 'uwp') {
          const child = spawn('explorer.exe', [`shell:AppsFolder\\${target.launchTarget}`], {
            detached: true,
            stdio: 'ignore',
          });
          child.unref();
          return { ok: true };
        }
        const errMsg = await shell.openPath(target.launchTarget);
        if (errMsg) return { ok: false, error: errMsg };
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );
  ipcMain.handle('apps:openFolder', async (_event, targetPath: string) => {
    if (!targetPath) return;
    try {
      const st = await fs.stat(targetPath);
      if (st.isDirectory()) {
        await shell.openPath(targetPath);
        return;
      }
    } catch {
      // fall through to showItemInFolder
    }
    shell.showItemInFolder(targetPath);
  });
  ipcMain.handle('apps:setCategory', async (_event, appId: string, category: AppCategoryId | null) => {
    await setAppCategoryOverride(appId, category);
    invalidateAppScanCache();
    return { ok: true };
  });
  ipcMain.handle('apps:toggleFavorite', async (_event, appId: string) => {
    const data = await toggleAppFavorite(appId);
    invalidateAppScanCache();
    return { favorites: data.favorites };
  });

  // Desktop Organizer
  ipcMain.handle('desktop:analyze', async () => analyzeDesktop());
  ipcMain.handle(
    'desktop:plan',
    async (
      _event,
      payload: {
        items: DesktopItem[];
        rootPath: string;
        patternId: DesktopPatternId;
        options: OrganizePlanOptions;
      }
    ) => buildDesktopPlan(payload.items, payload.rootPath, payload.patternId, payload.options)
  );
  ipcMain.handle(
    'desktop:apply',
    async (
      _event,
      payload: {
        label: string;
        rootPath: string;
        moves: PlannedMove[];
      }
    ) => {
      const res = await applyPlannedMoves({
        kind: 'desktop',
        label: payload.label,
        rootPath: payload.rootPath,
        moves: payload.moves,
      });
      if (res.movedCount > 0) {
        undoRedoManager.push(makeHistoryTxOperation(res.transactionId, payload.label));
        broadcastUndoRedoStatus();
      }
      return res;
    }
  );

  // Visual Desktop Zones (Wallpaper + Native Icon Positioning)
  ipcMain.handle('zones:readState', async () => {
    const st = await readLiveDesktopState();
    try {
      const wpInfo = await getActiveWallpaperInfo(false, 960);
      if (wpInfo.dataUrl && (!st.wallpaperPreviewDataUrl || wpInfo.isSolidColor)) {
        st.wallpaperPreviewDataUrl = wpInfo.dataUrl;
      }
    } catch {
      // keep state as-is
    }
    return st;
  });
  ipcMain.handle(
    'zones:plan',
    async (
      _event,
      payload: {
        state: Pick<LiveDesktopState, 'workArea' | 'dpi' | 'spacing' | 'icons'>;
        zones: DesktopZoneDef[];
        manualOverrides: Record<string, string>;
      }
    ) => computeZoneLayoutPlan(payload.state, payload.zones, payload.manualOverrides)
  );
  ipcMain.handle(
    'zones:apply',
    async (
      _event,
      payload: {
        label: string;
        profileId?: string | null;
        profileName?: string | null;
        patternId?: ZonePatternId;
        zones: DesktopZoneDef[];
        style: ZoneVisualStyle;
        manualOverrides: Record<string, string>;
      }
    ) => {
      const res = await applyDesktopZoneLayout(payload);
      cachedActiveProfileId = payload.profileId ?? null;
      const updated = await loadUserData();
      if (updated.activeZoneProfile?.screenWidth && updated.activeZoneProfile?.screenHeight) {
        antiScrambleGuard.setExpectedResolution({
          width: updated.activeZoneProfile.screenWidth,
          height: updated.activeZoneProfile.screenHeight,
        });
      }
      updateTrayMenu();
      return res;
    }
  );
  ipcMain.handle('zones:snapshots', async () => {
    const data = await loadUserData();
    return data.zoneSnapshots;
  });
  ipcMain.handle('zones:getActiveProfile', async () => {
    const data = await loadUserData();
    return data.activeZoneProfile;
  });
  ipcMain.handle('zones:listProfiles', async () => {
    const profiles = await listSavedZoneProfiles();
    cachedSavedProfiles = profiles;
    return profiles;
  });
  ipcMain.handle(
    'zones:saveProfile',
    async (
      _event,
      input: {
        id?: string;
        name: string;
        patternId: ZonePatternId;
        zones: DesktopZoneDef[];
        style: ZoneVisualStyle;
        manualOverrides: Record<string, string>;
      }
    ) => {
      const res = await saveNamedZoneProfile(input);
      cachedSavedProfiles = res.profiles;
      updateTrayMenu();
      return res;
    }
  );
  ipcMain.handle('zones:deleteProfile', async (_event, profileId: string) => {
    const profiles = await deleteNamedZoneProfile(profileId);
    cachedSavedProfiles = profiles;
    if (cachedActiveProfileId === profileId) {
      cachedActiveProfileId = null;
    }
    updateTrayMenu();
    return profiles;
  });
  ipcMain.handle('zones:applyProfile', async (_event, profileId: string) =>
    applyNamedProfileById(profileId)
  );
  ipcMain.handle('zones:restore', async (_event, snapshotId: string) => {
    const res = await restoreDesktopZoneSnapshot(snapshotId);
    invalidateWallpaperCache();
    void getActiveWallpaperInfo(true, 1440).then(broadcastWallpaperUpdate).catch(() => {});
    return res;
  });
  ipcMain.handle('zones:pickImage', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Masaüstü Arkaplan Görseli Seç',
      properties: ['openFile'],
      filters: [{ name: 'Görseller', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const imagePath = res.filePaths[0];
    const previewDataUrl = await getImagePreviewDataUrl(imagePath);
    return { path: imagePath, previewDataUrl };
  });

  // Floating Desktop Group Windows (Fences-Style Overlay)
  ipcMain.handle('groups:getState', async () => {
    const data = await loadUserData();
    return {
      enabled: data.settings.desktopGroupsEnabled,
      contextMenuEnabled: data.settings.desktopContextMenuEnabled,
      groups: sanitizeDesktopGroupsForRenderer(data.desktopGroups),
      workArea: getPrimaryWorkArea(),
    };
  });
  ipcMain.handle(
    'groups:create',
    async (
      _event,
      params?: {
        title?: string;
        kind?: DesktopGroupKind;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        color?: string;
        bgOpacity?: number;
        matchGroups?: SemanticDesktopGroup[];
        password?: string;
        securityQuestion?: string;
        securityAnswer?: string;
      } & DesktopGroupAppearanceFields
    ) => {
      const res = await createDesktopGroup({
        ...(params ?? {}),
        workArea: getPrimaryWorkArea(),
        lang: currentLanguage,
      });
      let createdId = res.group.id;
      const createdSnapshot = { ...res.group };
      if (!res.group.passwordProtected) {
        undoRedoManager.push({
          id: `grp-create-${createdId}-${Date.now()}`,
          label: `${mt().createGroupPrefix}: ${res.group.title}`,
          undo: async () => {
            const beforeDel = (await listDesktopGroups()).find((g) => g.id === createdId);
            for (const it of beforeDel?.items ?? []) {
              if (it.storageMode === 'vaulted' && it.originalPath) {
                desktopAutoWatcher.markKnownPath(it.originalPath);
              }
            }
            await deleteDesktopGroup(createdId, { lang: currentLanguage });
            await broadcastDesktopGroupsState();
          },
          redo: async () => {
            const recreated = await createDesktopGroup({
              title: createdSnapshot.title,
              kind: createdSnapshot.kind,
              x: createdSnapshot.x,
              y: createdSnapshot.y,
              width: createdSnapshot.width,
              height: createdSnapshot.height,
              color: createdSnapshot.color,
              bgOpacity: createdSnapshot.bgOpacity,
              blurEnabled: createdSnapshot.blurEnabled,
              matchGroups: createdSnapshot.matchGroups,
              workArea: getPrimaryWorkArea(),
              lang: currentLanguage,
            });
            createdId = recreated.group.id;
            await broadcastDesktopGroupsState();
          },
        });
        broadcastUndoRedoStatus();
      }
      if (!currentDesktopGroupsEnabled) {
        currentDesktopGroupsEnabled = true;
        await updateAppSettings({ desktopGroupsEnabled: true });
        ensureOverlayWindow();
        ensureTray();
        updateTrayMenu();
        safeSend('settings:changed');
      } else {
        ensureOverlayWindow();
      }
      await broadcastDesktopGroupsState();
      const safeGroups = sanitizeDesktopGroupsForRenderer(res.groups);
      return {
        group: safeGroups.find((g) => g.id === res.group.id) ?? sanitizeDesktopGroupsForRenderer([res.group])[0],
        groups: safeGroups,
        recoveryKey: res.recoveryKey,
      };
    }
  );
  ipcMain.handle(
    'groups:update',
    async (_event, groupId: string, patch: DesktopGroupUpdatePatch) => {
      const beforeGroups = await listDesktopGroups();
      const beforeGroup = beforeGroups.find((g) => g.id === groupId);
      const wa = getPrimaryWorkArea();
      const groups = await updateDesktopGroupProps(groupId, patch, wa);
      const afterGroup = groups.find((g) => g.id === groupId);
      if (beforeGroup && afterGroup) {
        const beforePatch: DesktopGroupUpdatePatch = {};
        const afterPatch: DesktopGroupUpdatePatch = {};
        const beforeResolved = resolveGroupAppearance(beforeGroup);
        const afterResolved = resolveGroupAppearance(afterGroup);
        const coreKeys = [
          'title',
          'x',
          'y',
          'width',
          'height',
          'color',
          'bgOpacity',
          'locked',
          'collapsed',
        ] as const;
        let changed = false;
        for (const k of coreKeys) {
          if (patch[k] !== undefined && beforeGroup[k] !== afterGroup[k]) {
            (beforePatch as Record<string, unknown>)[k] = beforeGroup[k];
            (afterPatch as Record<string, unknown>)[k] = afterGroup[k];
            changed = true;
          }
        }
        for (const k of GROUP_APPEARANCE_KEYS) {
          if (patch[k] !== undefined && beforeResolved[k] !== afterResolved[k]) {
            (beforePatch as Record<string, unknown>)[k] = beforeResolved[k];
            (afterPatch as Record<string, unknown>)[k] = afterResolved[k];
            changed = true;
          }
        }
        if (changed) {
          undoRedoManager.push({
            id: `grp-upd-${groupId}-${Date.now()}`,
            label: `${mt().updateGroupPrefix}: ${afterGroup.title}`,
            undo: async () => {
              await updateDesktopGroupProps(groupId, beforePatch, getPrimaryWorkArea());
              await broadcastDesktopGroupsState();
            },
            redo: async () => {
              await updateDesktopGroupProps(groupId, afterPatch, getPrimaryWorkArea());
              await broadcastDesktopGroupsState();
            },
          });
          broadcastUndoRedoStatus();
        }
      }
      await broadcastDesktopGroupsState();
      return sanitizeDesktopGroupsForRenderer(groups);
    }
  );
  ipcMain.handle('groups:applyStyleToAll', async (_event, sourceGroupId: string) => {
    const res = await applyDesktopGroupStyleToAll(sourceGroupId);
    if (res.updatedCount > 0) {
      const sourceTitle = res.groups.find((g) => g.id === sourceGroupId)?.title || '';
      const beforeMap = res.previousByGroupId;
      const redoMap: Record<string, DesktopGroupUpdatePatch> = {};
      for (const gid of Object.keys(beforeMap)) {
        redoMap[gid] = res.appliedPatch;
      }
      undoRedoManager.push({
        id: `grp-style-all-${sourceGroupId}-${Date.now()}`,
        label: sourceTitle
          ? `${mt().applyStyleAllPrefix}: ${sourceTitle}`
          : mt().applyStyleAllPrefix,
        undo: async () => {
          await restoreDesktopGroupStylesBatch(beforeMap);
          await broadcastDesktopGroupsState();
        },
        redo: async () => {
          await restoreDesktopGroupStylesBatch(redoMap);
          await broadcastDesktopGroupsState();
        },
      });
      broadcastUndoRedoStatus();
    }
    await broadcastDesktopGroupsState();
    return {
      updatedCount: res.updatedCount,
      groups: sanitizeDesktopGroupsForRenderer(res.groups),
    };
  });
  ipcMain.handle('groups:addItems', async (_event, groupId: string, filePaths: string[]) => {
    const res = await addItemsToDesktopGroup(groupId, filePaths);
    if (res.addedCount > 0 && res.addedItems.length > 0) {
      let currentIds = res.addedItems.map((it) => it.id);
      let restoredPathsForRedo: string[] = [];
      const firstTitle =
        res.addedItems.length === 1
          ? res.addedItems[0].name
          : `${res.addedItems.length}`;
      undoRedoManager.push({
        id: `grp-add-${groupId}-${Date.now()}`,
        label: `${mt().addItemsPrefix}: ${firstTitle}`,
        undo: async () => {
          desktopAutoWatcher.suspend();
          restoredPathsForRedo = [];
          try {
            for (const itemId of [...currentIds].reverse()) {
              const rem = await removeItemFromDesktopGroup(groupId, itemId);
              if (rem.restoredPath) {
                desktopAutoWatcher.markKnownPath(rem.restoredPath);
                restoredPathsForRedo.push(rem.restoredPath);
              }
            }
          } finally {
            await desktopAutoWatcher.resume();
          }
          await broadcastDesktopGroupsState();
        },
        redo: async () => {
          if (restoredPathsForRedo.length === 0) return;
          desktopAutoWatcher.suspend();
          try {
            const readded = await addItemsToDesktopGroup(groupId, [...restoredPathsForRedo].reverse());
            currentIds = readded.addedItems.map((it) => it.id);
          } finally {
            await desktopAutoWatcher.resume();
          }
          await broadcastDesktopGroupsState();
        },
      });
      broadcastUndoRedoStatus();
    }
    await broadcastDesktopGroupsState();
    return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
  });
  ipcMain.handle(
    'groups:addSystemIcons',
    async (_event, groupId: string, iconIds?: SystemDesktopIconId[]) => {
      const ids = iconIds && iconIds.length > 0 ? iconIds : await readVisibleSystemDesktopIcons();
      const res = await addSystemIconsToDesktopGroup(groupId, ids, {
        lang: currentLanguage,
        hideOnDesktop: true,
      });
      await broadcastDesktopGroupsState();
      return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    }
  );
  ipcMain.handle('groups:refresh', async () => {
    const groups = await refreshDesktopGroups();
    await broadcastDesktopGroupsState();
    return sanitizeDesktopGroupsForRenderer(groups);
  });
  const registerRemoveItemUndo = (
    groupId: string,
    removedItem: { id: string; name: string; storageMode: 'vaulted' | 'reference' | 'system'; systemIconId?: SystemDesktopIconId },
    restoredPath?: string
  ) => {
    let activeItemId = removedItem.id;
    let currentRestoredPath = restoredPath;
    undoRedoManager.push({
      id: `grp-rem-${groupId}-${removedItem.id}-${Date.now()}`,
      label: `${mt().removeItemPrefix}: ${removedItem.name}`,
      undo: async () => {
        desktopAutoWatcher.suspend();
        try {
          if (removedItem.storageMode === 'system' && removedItem.systemIconId) {
            const added = await addSystemIconsToDesktopGroup(groupId, [removedItem.systemIconId], {
              lang: currentLanguage,
              hideOnDesktop: true,
            });
            const found = added.groups
              .find((g) => g.id === groupId)
              ?.items.find((i) => i.systemIconId === removedItem.systemIconId);
            if (found) activeItemId = found.id;
          } else if (currentRestoredPath) {
            const added = await addItemsToDesktopGroup(groupId, [currentRestoredPath]);
            if (added.addedItems[0]) activeItemId = added.addedItems[0].id;
          }
        } finally {
          await desktopAutoWatcher.resume();
        }
        await broadcastDesktopGroupsState();
      },
      redo: async () => {
        desktopAutoWatcher.suspend();
        try {
          const rem = await removeItemFromDesktopGroup(groupId, activeItemId);
          if (rem.restoredPath) {
            currentRestoredPath = rem.restoredPath;
            desktopAutoWatcher.markKnownPath(rem.restoredPath);
          }
        } finally {
          await desktopAutoWatcher.resume();
        }
        await broadcastDesktopGroupsState();
      },
    });
    broadcastUndoRedoStatus();
  };

  ipcMain.handle('groups:removeItem', async (_event, groupId: string, itemId: string) => {
    const before = await listDesktopGroups();
    const targetItem = before.find((g) => g.id === groupId)?.items.find((i) => i.id === itemId);
    if (targetItem?.originalPath) {
      desktopAutoWatcher.markKnownPath(targetItem.originalPath);
    }
    const res = await removeItemFromDesktopGroup(groupId, itemId);
    if (res.restoredPath) {
      desktopAutoWatcher.markKnownPath(res.restoredPath);
    }
    if (res.removedItem && !res.failed) {
      registerRemoveItemUndo(groupId, res.removedItem, res.restoredPath);
    }
    await broadcastDesktopGroupsState();
    return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
  });
  ipcMain.handle('groups:dropOutToDesktop', async (_event, groupId: string, itemId: string) => {
    const groups = await listDesktopGroups();
    const workArea = getPrimaryWorkArea();
    let cursor: { x: number; y: number };
    try {
      cursor = screen.getCursorScreenPoint();
    } catch {
      return {
        droppedToDesktop: false,
        restoredToDesktop: false,
        groups: sanitizeDesktopGroupsForRenderer(groups),
      };
    }
    if (!isPointOutsideAllGroups(cursor, workArea, groups)) {
      return {
        droppedToDesktop: false,
        restoredToDesktop: false,
        groups: sanitizeDesktopGroupsForRenderer(groups),
      };
    }
    const targetItem = groups.find((g) => g.id === groupId)?.items.find((i) => i.id === itemId);
    if (targetItem?.originalPath) {
      desktopAutoWatcher.markKnownPath(targetItem.originalPath);
    }
    const res = await removeItemFromDesktopGroup(groupId, itemId);
    if (res.restoredPath) {
      desktopAutoWatcher.markKnownPath(res.restoredPath);
    }
    if (res.removedItem && !res.failed) {
      registerRemoveItemUndo(groupId, res.removedItem, res.restoredPath);
    }
    await broadcastDesktopGroupsState();
    return {
      droppedToDesktop: !res.failed,
      restoredToDesktop: res.restoredToDesktop,
      groups: sanitizeDesktopGroupsForRenderer(res.groups),
    };
  });
  ipcMain.handle(
    'groups:moveItem',
    async (
      _event,
      payload: { fromGroupId: string; toGroupId: string; itemId: string; targetIndex?: number }
    ) => {
      const beforeGroups = await listDesktopGroups();
      const srcGrp = beforeGroups.find((g) => g.id === payload.fromGroupId);
      const dstGrp = beforeGroups.find((g) => g.id === payload.toGroupId);
      const canMove =
        Boolean(srcGrp && dstGrp) &&
        !isGroupPasswordLocked(srcGrp!) &&
        !isGroupPasswordLocked(dstGrp!);
      const beforeIdx = canMove && srcGrp ? srcGrp.items.findIndex((i) => i.id === payload.itemId) : -1;
      const movedItemName = beforeIdx >= 0 && srcGrp ? srcGrp.items[beforeIdx]?.name ?? '' : '';
      const groups = await moveItemBetweenDesktopGroups(payload);
      if (canMove && beforeIdx >= 0) {
        const afterIndex = payload.targetIndex ?? 0;
        undoRedoManager.push({
          id: `grp-move-${payload.itemId}-${Date.now()}`,
          label: `${mt().moveItemPrefix}: ${movedItemName}`,
          undo: async () => {
            await moveItemBetweenDesktopGroups({
              fromGroupId: payload.toGroupId,
              toGroupId: payload.fromGroupId,
              itemId: payload.itemId,
              targetIndex: beforeIdx,
            });
            await broadcastDesktopGroupsState();
          },
          redo: async () => {
            await moveItemBetweenDesktopGroups({
              fromGroupId: payload.fromGroupId,
              toGroupId: payload.toGroupId,
              itemId: payload.itemId,
              targetIndex: afterIndex,
            });
            await broadcastDesktopGroupsState();
          },
        });
        broadcastUndoRedoStatus();
      }
      await broadcastDesktopGroupsState();
      return sanitizeDesktopGroupsForRenderer(groups);
    }
  );
  ipcMain.handle('groups:delete', async (_event, groupId: string) => {
    desktopAutoWatcher.suspend();
    try {
      const target = (await listDesktopGroups()).find((g) => g.id === groupId);
      for (const it of target?.items ?? []) {
        if (it.storageMode === 'vaulted' && it.originalPath) {
          desktopAutoWatcher.markKnownPath(it.originalPath);
        }
      }
      const res = await deleteDesktopGroup(groupId, { lang: currentLanguage });
      for (const entry of res.restoredEntries) {
        if (entry.restoredPath) desktopAutoWatcher.markKnownPath(entry.restoredPath);
      }
      if (res.deletedGroup) {
        let snapshot = res.deletedGroup;
        let currentEntries = res.restoredEntries;
        undoRedoManager.push({
          id: `grp-del-${groupId}-${Date.now()}`,
          label: `${mt().deleteGroupPrefix}: ${snapshot.title}`,
          undo: async () => {
            desktopAutoWatcher.suspend();
            try {
              await restoreDeletedDesktopGroupSnapshot(snapshot);
              const filePathsToAdd = currentEntries
                .filter((e) => e.item.storageMode !== 'system' && e.restoredPath)
                .map((e) => e.restoredPath!);
              const sysIds = currentEntries
                .filter((e) => e.item.storageMode === 'system' && e.item.systemIconId)
                .map((e) => e.item.systemIconId!);
              if (filePathsToAdd.length > 0) {
                await addItemsToDesktopGroup(snapshot.id, filePathsToAdd, {
                  insertAtStart: false,
                  expandOnAdd: false,
                });
              }
              if (sysIds.length > 0) {
                await addSystemIconsToDesktopGroup(snapshot.id, sysIds, {
                  lang: currentLanguage,
                  hideOnDesktop: true,
                  insertAtStart: false,
                  expandOnAdd: false,
                });
              }
            } finally {
              await desktopAutoWatcher.resume();
            }
            await broadcastDesktopGroupsState();
          },
          redo: async () => {
            desktopAutoWatcher.suspend();
            try {
              const delAgain = await deleteDesktopGroup(snapshot.id, { lang: currentLanguage });
              if (delAgain.deletedGroup) snapshot = delAgain.deletedGroup;
              currentEntries = delAgain.restoredEntries;
              for (const entry of currentEntries) {
                if (entry.restoredPath) desktopAutoWatcher.markKnownPath(entry.restoredPath);
              }
            } finally {
              await desktopAutoWatcher.resume();
            }
            await broadcastDesktopGroupsState();
          },
        });
        broadcastUndoRedoStatus();
      }
      await broadcastDesktopGroupsState();
      return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    } finally {
      await desktopAutoWatcher.resume();
    }
  });
  ipcMain.handle('groups:restoreAll', async (_event, clearGroups?: boolean) => {
    desktopAutoWatcher.suspend();
    try {
      const existingGroups = await listDesktopGroups();
      for (const g of existingGroups) {
        for (const it of g.items) {
          if (it.storageMode === 'vaulted' && it.originalPath) {
            desktopAutoWatcher.markKnownPath(it.originalPath);
          }
        }
      }
      const clearFlag = Boolean(clearGroups);
      const res = await restoreAllVaultedDesktopItems({ clearGroups: clearFlag });
      for (const entry of res.restoredEntries) {
        if (entry.restoredPath) desktopAutoWatcher.markKnownPath(entry.restoredPath);
      }
      if (res.restoredEntries.length > 0 || res.clearedGroups.length > 0) {
        let currentEntries = res.restoredEntries;
        let currentCleared = res.clearedGroups;
        undoRedoManager.push({
          id: `grp-restore-all-${Date.now()}`,
          label: mt().restoreAllPrefix,
          undo: async () => {
            desktopAutoWatcher.suspend();
            try {
              for (const snap of currentCleared) {
                await restoreDeletedDesktopGroupSnapshot(snap);
              }
              const byGroup = new Map<string, { files: string[]; sys: SystemDesktopIconId[] }>();
              for (const entry of currentEntries) {
                const bucket = byGroup.get(entry.groupId) ?? { files: [], sys: [] };
                if (entry.item.storageMode === 'system' && entry.item.systemIconId) {
                  bucket.sys.push(entry.item.systemIconId);
                } else if (entry.restoredPath) {
                  bucket.files.push(entry.restoredPath);
                }
                byGroup.set(entry.groupId, bucket);
              }
              for (const [gId, bucket] of byGroup.entries()) {
                if (bucket.files.length > 0) {
                  await addItemsToDesktopGroup(gId, bucket.files, {
                    insertAtStart: false,
                    expandOnAdd: false,
                  });
                }
                if (bucket.sys.length > 0) {
                  await addSystemIconsToDesktopGroup(gId, bucket.sys, {
                    lang: currentLanguage,
                    hideOnDesktop: true,
                    insertAtStart: false,
                    expandOnAdd: false,
                  });
                }
              }
            } finally {
              await desktopAutoWatcher.resume();
            }
            await broadcastDesktopGroupsState();
          },
          redo: async () => {
            desktopAutoWatcher.suspend();
            try {
              const again = await restoreAllVaultedDesktopItems({ clearGroups: clearFlag });
              currentEntries = again.restoredEntries;
              currentCleared = again.clearedGroups;
              for (const entry of currentEntries) {
                if (entry.restoredPath) desktopAutoWatcher.markKnownPath(entry.restoredPath);
              }
            } finally {
              await desktopAutoWatcher.resume();
            }
            await broadcastDesktopGroupsState();
          },
        });
        broadcastUndoRedoStatus();
      }
      await broadcastDesktopGroupsState();
      return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    } finally {
      await desktopAutoWatcher.resume();
    }
  });
  ipcMain.handle(
    'groups:setPassword',
    async (
      _event,
      groupId: string,
      newPassword: string,
      currentPassword?: string,
      securityQuestion?: string,
      securityAnswer?: string
    ) => {
      const res = await setDesktopGroupPassword({
        groupId,
        newPassword,
        currentPassword,
        securityQuestion,
        securityAnswer,
        lang: currentLanguage,
      });
      await broadcastDesktopGroupsState();
      return {
        ok: res.ok,
        error: res.error,
        recoveryKey: res.recoveryKey,
        groups: sanitizeDesktopGroupsForRenderer(res.groups),
      };
    }
  );
  ipcMain.handle(
    'groups:recoverPassword',
    async (
      _event,
      payload: {
        groupId: string;
        method: 'recovery-key' | 'security-question';
        secret: string;
        newPassword: string;
      }
    ) => {
      const res = await recoverDesktopGroupPassword({
        ...payload,
        lang: currentLanguage,
      });
      if (res.ok) {
        await broadcastDesktopGroupsState();
      }
      return {
        ok: res.ok,
        error: res.error,
        newRecoveryKey: res.newRecoveryKey,
        groups: sanitizeDesktopGroupsForRenderer(res.groups),
      };
    }
  );
  ipcMain.handle(
    'groups:emergencyResetLegacy',
    async (_event, groupId: string, confirmTitle: string) => {
      const before = (await listDesktopGroups()).find((g) => g.id === groupId);
      for (const it of before?.items ?? []) {
        if (it.storageMode === 'vaulted' && it.originalPath) {
          desktopAutoWatcher.markKnownPath(it.originalPath);
        }
      }
      const res = await emergencyResetLegacyLockedGroup({
        groupId,
        confirmTitle,
        lang: currentLanguage,
      });
      if (res.ok) {
        await broadcastDesktopGroupsState();
      }
      return {
        ok: res.ok,
        restoredCount: res.restoredCount,
        error: res.error,
        groups: sanitizeDesktopGroupsForRenderer(res.groups),
      };
    }
  );
  ipcMain.handle(
    'groups:removePassword',
    async (_event, groupId: string, currentPassword: string) => {
      const res = await removeDesktopGroupPassword({
        groupId,
        currentPassword,
        lang: currentLanguage,
      });
      await broadcastDesktopGroupsState();
      return { ok: res.ok, error: res.error, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    }
  );
  ipcMain.handle('groups:unlock', async (_event, groupId: string, password: string) => {
    const res = await unlockDesktopGroup({
      groupId,
      password,
      lang: currentLanguage,
    });
    if (res.ok) {
      await broadcastDesktopGroupsState();
    }
    return { ok: res.ok, error: res.error, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
  });
  ipcMain.handle('groups:lock', async (_event, groupId: string) => {
    const groups = await lockDesktopGroup(groupId);
    await broadcastDesktopGroupsState();
    return sanitizeDesktopGroupsForRenderer(groups);
  });
  ipcMain.handle(
    'groups:applyTemplate',
    async (_event, templateId: DesktopGroupTemplateId, autoPopulateDesktop = true) => {
      desktopAutoWatcher.suspend();
      let res: { groups: DesktopGroupWindow[]; populatedCount: number };
      try {
        res = await applyDesktopGroupTemplate({
          templateId,
          workArea: getPrimaryWorkArea(),
          lang: currentLanguage,
          autoPopulateDesktop,
        });
      } finally {
        await desktopAutoWatcher.resume();
      }
      if (!currentDesktopGroupsEnabled) {
        currentDesktopGroupsEnabled = true;
        await updateAppSettings({ desktopGroupsEnabled: true });
        safeSend('settings:changed');
      }
      ensureOverlayWindow();
      ensureTray();
      updateTrayMenu();
      await broadcastDesktopGroupsState();
      return { ...res, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    }
  );
  ipcMain.handle('groups:listProfiles', async () => {
    const profiles = await listSavedGroupProfiles();
    cachedSavedGroupProfiles = profiles;
    return profiles;
  });
  ipcMain.handle(
    'groups:saveProfile',
    async (
      _event,
      input: {
        id?: string;
        name: string;
        groups?: DesktopGroupProfileSlot[];
        captureCurrent?: boolean;
      }
    ) => {
      const slots =
        input.captureCurrent || !input.groups
          ? buildGroupProfileSlotsFromGroups(await listDesktopGroups(), getPrimaryWorkArea())
          : input.groups;
      const res = await saveNamedGroupProfile({
        id: input.id,
        name: input.name,
        groups: slots,
      });
      cachedSavedGroupProfiles = res.profiles;
      updateTrayMenu();
      return res;
    }
  );
  ipcMain.handle('groups:deleteProfile', async (_event, profileId: string) => {
    const profiles = await deleteNamedGroupProfile(profileId);
    cachedSavedGroupProfiles = profiles;
    updateTrayMenu();
    return profiles;
  });
  ipcMain.handle(
    'groups:applyProfile',
    async (_event, profileId: string, autoPopulateDesktop = true) => {
      const profiles = await listSavedGroupProfiles();
      const target = profiles.find((p) => p.id === profileId);
      if (!target) {
        throw new Error(mt().groupProfileNotFound);
      }
      desktopAutoWatcher.suspend();
      let res: { groups: DesktopGroupWindow[]; populatedCount: number };
      try {
        res = await applyDesktopGroupProfile({
          profile: target,
          workArea: getPrimaryWorkArea(),
          lang: currentLanguage,
          autoPopulateDesktop,
        });
      } finally {
        await desktopAutoWatcher.resume();
      }
      if (!currentDesktopGroupsEnabled) {
        currentDesktopGroupsEnabled = true;
        await updateAppSettings({ desktopGroupsEnabled: true });
        safeSend('settings:changed');
      }
      ensureOverlayWindow();
      ensureTray();
      updateTrayMenu();
      await broadcastDesktopGroupsState();
      return { ...res, profileName: target.name, groups: sanitizeDesktopGroupsForRenderer(res.groups) };
    }
  );
  ipcMain.handle(
    'groups:todoAdd',
    async (_event, groupId: string, input: { text: string; dueDate: string }) => {
      const groups = await addTodoToDesktopGroup(groupId, input);
      await broadcastDesktopGroupsState();
      return sanitizeDesktopGroupsForRenderer(groups);
    }
  );
  ipcMain.handle('groups:todoToggle', async (_event, groupId: string, todoId: string) => {
    const groups = await toggleTodoInDesktopGroup(groupId, todoId);
    await broadcastDesktopGroupsState();
    return sanitizeDesktopGroupsForRenderer(groups);
  });
  ipcMain.handle('groups:todoDelete', async (_event, groupId: string, todoId: string) => {
    const groups = await deleteTodoFromDesktopGroup(groupId, todoId);
    await broadcastDesktopGroupsState();
    return sanitizeDesktopGroupsForRenderer(groups);
  });
  ipcMain.handle(
    'groups:weatherUpdateConfig',
    async (_event, groupId: string, patch: Partial<DesktopWeatherConfig>) => {
      const groups = await updateWeatherConfigInDesktopGroup(groupId, patch);
      await broadcastDesktopGroupsState();
      return sanitizeDesktopGroupsForRenderer(groups);
    }
  );
  ipcMain.handle(
    'groups:weatherFetch',
    async (_event, config: DesktopWeatherConfig, forceRefresh = false) =>
      fetchWeatherForConfig(config, { forceRefresh, lang: currentLanguage })
  );
  ipcMain.handle('groups:weatherSearchCities', async (_event, query: string) =>
    searchWeatherCities(query, currentLanguage)
  );
  ipcMain.handle('groups:getWallpaper', async (_event, force = false) =>
    getDesktopWallpaperBlurDataUrl(Boolean(force))
  );
  ipcMain.handle('groups:getWallpaperInfo', async (_event, force = false) =>
    getActiveWallpaperInfo(Boolean(force), 1440)
  );
  ipcMain.handle('groups:openItem', async (_event, itemPath: string) => {
    if (!itemPath) return { ok: false, error: mt().emptyPathError };
    const storedGroups = await listDesktopGroups();
    if (isPathInsideLockedGroup(itemPath, storedGroups)) {
      return {
        ok: false,
        error: mt().lockedGroupError,
      };
    }
    if (itemPath.startsWith('system://')) {
      const sysId = itemPath.slice('system://'.length) as SystemDesktopIconId;
      return launchSystemDesktopIcon(sysId);
    }
    try {
      if (/\.url$/i.test(itemPath)) {
        const raw = await fs.readFile(itemPath, 'utf-8').catch(() => '');
        const match = /^URL=(.+)$/im.exec(raw);
        if (match && /^https?:\/\/|^steam:\/\/|^com\.epicgames/i.test(match[1].trim())) {
          await shell.openExternal(match[1].trim());
          return { ok: true };
        }
      }
      const errMsg = await shell.openPath(itemPath);
      if (errMsg) return { ok: false, error: errMsg };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('groups:showItemInFolder', async (_event, itemPath: string) => {
    if (!itemPath) return;
    const storedGroups = await listDesktopGroups();
    if (isPathInsideLockedGroup(itemPath, storedGroups)) return;
    shell.showItemInFolder(itemPath);
  });
  ipcMain.on('groups:syncRegions', (_event, rects: DesktopGroupRect[]) => {
    let scale = 1;
    try {
      scale = screen.getPrimaryDisplay().scaleFactor || 1;
    } catch {
      scale = 1;
    }
    desktopWindowBridge.setRegions(Array.isArray(rects) ? rects : [], scale);
  });
  ipcMain.on('groups:setInteractiveMode', (_event, full: boolean) => {
    if (full) {
      desktopWindowBridge.setFullInteractive();
    } else {
      desktopWindowBridge.sendToBottom();
    }
  });
  ipcMain.on('groups:setFocusable', (_event, focusable: boolean) => {
    desktopWindowBridge.setFocusable(Boolean(focusable));
  });
  ipcMain.on('groups:sendToBottom', () => {
    desktopWindowBridge.sendToBottom();
  });

  // Folder Organizer
  ipcMain.handle('folder:pick', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Kategorilendirilecek Klasörü Seç',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('folder:stats', async (_event, folderPath: string, includeSubfolders: boolean) =>
    analyzeFolderStats(folderPath, includeSubfolders)
  );
  ipcMain.handle('folder:plan', async (_event, folderPath: string, options: FolderAnalyzeOptions) =>
    buildFolderPlan(folderPath, options)
  );
  ipcMain.handle(
    'folder:apply',
    async (
      _event,
      payload: {
        label: string;
        rootPath: string;
        moves: PlannedMove[];
      }
    ) => {
      const res = await applyPlannedMoves({
        kind: 'folder',
        label: payload.label,
        rootPath: payload.rootPath,
        moves: payload.moves,
      });
      if (res.movedCount > 0) {
        undoRedoManager.push(makeHistoryTxOperation(res.transactionId, payload.label));
        broadcastUndoRedoStatus();
      }
      return res;
    }
  );
  ipcMain.handle('folder:getRules', async () => {
    const data = await loadUserData();
    return data.customFolderRules;
  });
  ipcMain.handle('folder:saveRules', async (_event, rules: CustomFolderRule[]) => {
    const data = await saveCustomFolderRules(rules);
    return data.customFolderRules;
  });
  ipcMain.handle('folder:openPath', async (_event, targetPath: string) => {
    if (!targetPath) return;
    await shell.openPath(targetPath);
  });

  // Subfolder Management (Rename, Move, Create, Auto-Group)
  ipcMain.handle('subfolder:list', async (_event, parentDir: string) => listSubfolders(parentDir));
  ipcMain.handle(
    'subfolder:previewBulkRename',
    async (
      _event,
      folders: Array<{ fullPath: string; name: string }>,
      options: BulkRenameOptions,
      allSiblingNames?: string[]
    ) => previewBulkRename(folders, options, allSiblingNames)
  );
  ipcMain.handle(
    'subfolder:renameBatch',
    async (
      _event,
      payload: {
        parentDir: string;
        items: Array<{ fullPath: string; newName: string }>;
        label?: string;
      }
    ) => {
      const res = await renameSubfoldersBatch(payload);
      if (res.renamedCount > 0 && res.transactionId) {
        undoRedoManager.push(
          makeHistoryTxOperation(
            res.transactionId,
            payload.label || mt().renameSubfolders
          )
        );
        broadcastUndoRedoStatus();
      }
      return res;
    }
  );
  ipcMain.handle(
    'subfolder:create',
    async (_event, parentDir: string, folderName: string) => {
      const created = await createSubfolder(parentDir, folderName);
      undoRedoManager.push({
        id: `sub-create-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `${mt().createSubfolderPrefix}: ${path.basename(created.path)}`,
        undo: async () => {
          // Only remove if empty so user files added afterwards are never lost
          const entries = await fs.readdir(created.path).catch(() => null);
          if (entries && entries.length === 0) {
            await fs.rmdir(created.path);
          }
        },
        redo: async () => {
          await fs.mkdir(created.path, { recursive: true });
        },
      });
      broadcastUndoRedoStatus();
      return created;
    }
  );
  ipcMain.handle(
    'subfolder:move',
    async (
      _event,
      payload: {
        parentDir: string;
        sourcePaths: string[];
        destinationDir: string;
        label?: string;
      }
    ) => {
      const res = await moveSubfoldersToDestination(payload);
      if (res.movedCount > 0 && res.transactionId) {
        undoRedoManager.push(
          makeHistoryTxOperation(
            res.transactionId,
            payload.label || mt().moveSubfolders
          )
        );
        broadcastUndoRedoStatus();
      }
      return res;
    }
  );
  ipcMain.handle(
    'subfolder:autoGroupPlan',
    async (_event, parentDir: string, subfolders: SubfolderEntry[], prefixNumbers: boolean) =>
      buildSubfolderAutoGroupPlan(parentDir, subfolders, prefixNumbers)
  );

  // History / Undo / Redo
  ipcMain.handle('history:list', async () => {
    const data = await loadUserData();
    return data.history;
  });
  ipcMain.handle('history:undo', async (_event, transactionId: string) => {
    const data = await loadUserData();
    const tx = data.history.find((h) => h.id === transactionId);
    const res = await undoHistoryTransaction(transactionId);
    if (tx) {
      undoRedoManager.syncHistoryManualUndo(transactionId, makeHistoryTxOperation(tx.id, tx.label));
      broadcastUndoRedoStatus();
    }
    return res;
  });
  ipcMain.handle('history:redo', async (_event, transactionId: string) => {
    const data = await loadUserData();
    const tx = data.history.find((h) => h.id === transactionId);
    const res = await redoHistoryTransaction(transactionId);
    if (tx) {
      undoRedoManager.syncHistoryManualRedo(transactionId, makeHistoryTxOperation(tx.id, tx.label));
      broadcastUndoRedoStatus();
    }
    return res;
  });
  ipcMain.handle('actions:status', async () => undoRedoManager.getStatus());
  ipcMain.handle('actions:undo', async () => {
    const res = await undoRedoManager.undo();
    broadcastUndoRedoStatus();
    return res;
  });
  ipcMain.handle('actions:redo', async () => {
    const res = await undoRedoManager.redo();
    broadcastUndoRedoStatus();
    return res;
  });

  // Junk Cleaner (Declarative Command-Based Cleaning Engine)
  ipcMain.handle('junk:scan', async (_event, options?: { whitelistPatterns?: string[] }) => {
    const res = await scanJunkFiles(options);
    lastJunkScanCache = res;
    return res;
  });
  ipcMain.handle('junk:cancel', async () => {
    cancelJunkClean();
    return { ok: true };
  });
  ipcMain.handle(
    'junk:clean',
    async (
      _event,
      payload: {
        categoryIds: JunkCategoryId[];
        mode: JunkCleanMode;
        excludedPaths?: string[];
        whitelistPatterns?: string[];
        deferLockedToReboot?: boolean;
      }
    ) => {
      const res = await cleanSelectedJunk({
        categoryIds: payload.categoryIds,
        mode: payload.mode,
        excludedPaths: payload.excludedPaths,
        whitelistPatterns: payload.whitelistPatterns,
        deferLockedToReboot: payload.deferLockedToReboot,
        trashItemFn: (targetPath) => shell.trashItem(targetPath),
        onProgress: (progress) => {
          safeSend('junk:progress', progress);
        },
      });
      if (res.cleanedFiles > 0) {
        lastJunkScanCache = null;
        await recordLastJunkCleanedAt();
      }
      return res;
    }
  );

  // PC Health Summary & Unused App Radar
  ipcMain.handle('health:getSummary', async (_event, forceJunkScan = false) => {
    const [data, appsRes, startupApps, usageSnap] = await Promise.all([
      loadUserData(),
      scanInstalledApps({ force: false }),
      listStartupApps().catch(() => []),
      Promise.resolve(usageTracker.getSnapshot('all', { allowImmediateSample: false })),
    ]);
    let junkScan = lastJunkScanCache;
    if (forceJunkScan) {
      junkScan = await scanJunkFiles().catch(() => lastJunkScanCache);
      if (junkScan) lastJunkScanCache = junkScan;
    }
    return buildPcHealthSummary({
      apps: appsRes.apps,
      usageItems: usageSnap.items,
      startupApps,
      junkScan,
      lastJunkCleanedAt: data.lastJunkCleanedAt ?? null,
    });
  });

  // Disk Analyzer (3-Stage Duplicates, Large Files & Stale node_modules Hunter)
  ipcMain.handle(
    'disk:analyze',
    async (
      _event,
      options: { roots: string[]; minDuplicateBytes?: number; minLargeFileBytes?: number }
    ) => analyzeDuplicatesAndLargeFiles(options)
  );
  ipcMain.handle('disk:trashFiles', async (_event, paths: string[]) =>
    trashAnalyzedFiles({
      paths,
      trashItemFn: (targetPath) => shell.trashItem(targetPath),
    })
  );
  ipcMain.handle(
    'disk:scanNodeModules',
    async (_event, options: { rootPath: string; minDays?: number }) =>
      scanStaleNodeModules(options)
  );
  ipcMain.handle(
    'disk:cleanNodeModules',
    async (_event, payload: { paths: string[]; mode: 'trash' | 'permanent' }) =>
      cleanStaleNodeModules({
        paths: payload.paths,
        mode: payload.mode,
        trashItemFn: (targetPath) => shell.trashItem(targetPath),
      })
  );

  // Startup Apps Manager
  ipcMain.handle('startup:list', async () => listStartupApps());
  ipcMain.handle(
    'startup:toggle',
    async (_event, entry: Pick<StartupAppEntry, 'name' | 'scope'>, enabled: boolean) =>
      toggleStartupApp(entry, enabled)
  );
  ipcMain.handle('startup:add', async (_event, input: AddStartupAppInput) => addStartupApp(input));
  ipcMain.handle(
    'startup:remove',
    async (_event, entry: Pick<StartupAppEntry, 'name' | 'scope' | 'command'>) =>
      removeStartupApp(entry)
  );
  ipcMain.handle('startup:pickExe', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Başlangıç Uygulaması Seç',
      properties: ['openFile'],
      filters: [{ name: 'Uygulamalar', extensions: ['exe', 'lnk', 'bat', 'cmd'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  // App Usage & Resource Telemetry
  ipcMain.handle('usage:snapshot', async (_event, range: UsageRange) => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      usageTracker.boostActiveMode();
    }
    return usageTracker.getSnapshot(range, { allowImmediateSample: false });
  });
  ipcMain.handle('usage:sampleNow', async () => {
    await usageTracker.sampleOnce({ includeGpu: true });
    return { ok: true };
  });
  ipcMain.handle('usage:reset', async () => {
    await usageTracker.resetStats();
    return { ok: true };
  });

  // Settings, Auto-Watch & About
  ipcMain.handle('settings:get', async () => {
    const data = await loadUserData();
    return data.settings;
  });
  ipcMain.handle('settings:update', async (_event, patch: Partial<AppSettings>) => {
    const normalizedPatch: Partial<AppSettings> = { ...patch };
    if (patch.autoWatchFolderPaths !== undefined) {
      const cleaned = normalizeWatchedFolderPaths(patch.autoWatchFolderPaths);
      normalizedPatch.autoWatchFolderPaths = cleaned;
      normalizedPatch.autoWatchFolderPath = cleaned[0] || '';
    } else if (patch.autoWatchFolderPath !== undefined) {
      const cleaned = normalizeWatchedFolderPaths(undefined, patch.autoWatchFolderPath);
      normalizedPatch.autoWatchFolderPaths = cleaned;
      normalizedPatch.autoWatchFolderPath = cleaned[0] || '';
    }
    const updated = await updateAppSettings(normalizedPatch);
    currentLanguage = updated.language;
    currentMinimizeToTray = updated.minimizeToTray;
    currentAutoCheckUpdates = updated.autoCheckUpdates;
    currentUpdateCheckPrompted = updated.updateCheckPrompted !== false;
    currentUptimeAlertsEnabled = Boolean(updated.uptimeAlertsEnabled);

    if (
      patch.updateCheckPrompted === true &&
      updated.autoCheckUpdates &&
      process.env.KAPSUL_SMOKE_TEST !== '1' &&
      !isQuitting
    ) {
      if (initialUpdateCheckTimer) {
        clearTimeout(initialUpdateCheckTimer);
      }
      initialUpdateCheckTimer = setTimeout(() => {
        initialUpdateCheckTimer = null;
        if (currentAutoCheckUpdates && currentUpdateCheckPrompted && !isQuitting) {
          void appUpdater.checkForUpdates({ silent: true });
        }
      }, 1500);
    }

    if (
      patch.uptimeAlertsEnabled !== undefined ||
      patch.uptimeThresholdHours !== undefined ||
      patch.uptimeMaxNotifications !== undefined ||
      patch.uptimeIntervalMinutes !== undefined ||
      patch.language !== undefined
    ) {
      uptimeNotifier.configure({
        enabled: Boolean(updated.uptimeAlertsEnabled),
        thresholdHours: updated.uptimeThresholdHours,
        maxNotifications: updated.uptimeMaxNotifications,
        intervalMinutes: updated.uptimeIntervalMinutes,
        lang: updated.language,
      });
    }

    if (patch.theme !== undefined && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(updated.theme === 'light' ? '#f7f7f8' : '#070708');
    }

    if (patch.globalPaletteShortcut !== undefined) {
      syncGlobalPaletteShortcut(Boolean(updated.globalPaletteShortcut));
    }

    if (patch.autoWatchDelayMs !== undefined) {
      desktopAutoWatcher.setDelayMs(updated.autoWatchDelayMs);
    }

    if (updated.autoWatchDesktop) {
      await desktopAutoWatcher.start();
    } else {
      desktopAutoWatcher.stop();
    }

    if (
      patch.autoWatchFolder !== undefined ||
      patch.autoWatchFolderPath !== undefined ||
      patch.autoWatchFolderPaths !== undefined ||
      patch.autoWatchFolderMode !== undefined ||
      patch.autoWatchFolderPrefixNumbers !== undefined ||
      patch.autoWatchDelayMs !== undefined
    ) {
      await folderAutoWatcher.configure({
        enabled: updated.autoWatchFolder,
        targetPath: updated.autoWatchFolderPath,
        targetPaths: updated.autoWatchFolderPaths,
        mode: updated.autoWatchFolderMode,
        prefixNumbers: updated.autoWatchFolderPrefixNumbers,
        delayMs: updated.autoWatchDelayMs,
      });
    }

    if (patch.antiScrambleDesktop !== undefined) {
      const data = await loadUserData();
      const lockedRes =
        data.activeZoneProfile?.screenWidth && data.activeZoneProfile?.screenHeight
          ? {
              width: data.activeZoneProfile.screenWidth,
              height: data.activeZoneProfile.screenHeight,
            }
          : getPhysicalPrimaryResolution();
      antiScrambleGuard.configure({
        enabled: updated.antiScrambleDesktop,
        lockedResolution: lockedRes,
      });
    }

    if (patch.desktopGroupsEnabled !== undefined) {
      currentDesktopGroupsEnabled = updated.desktopGroupsEnabled;
      if (updated.desktopGroupsEnabled) {
        ensureOverlayWindow();
      } else {
        destroyOverlayWindow();
      }
      syncBackgroundServicesState();
      await broadcastDesktopGroupsState();
    }

    if (
      patch.desktopContextMenuEnabled !== undefined ||
      (patch.language !== undefined && updated.desktopContextMenuEnabled)
    ) {
      if (updated.desktopContextMenuEnabled) {
        await registerDesktopContextMenu({
          isPackaged: app.isPackaged,
          execPath: process.execPath,
          appPath: app.getAppPath(),
          iconPath: getAppIcoPath(),
          language: updated.language,
        });
      } else {
        await unregisterDesktopContextMenu();
      }
      await broadcastDesktopGroupsState();
    }

    if (shouldKeepTray(updated)) {
      ensureTray();
    } else {
      destroyTray();
    }

    if (patch.launchAtStartup !== undefined && app.isPackaged) {
      const status = await applyAutoLaunch(updated.launchAtStartup, getAutoLaunchRuntimeOpts());
      if (status.supported && status.state !== 'unsupported' && status.enabled !== updated.launchAtStartup) {
        const reconciled = await updateAppSettings({ launchAtStartup: status.enabled });
        updateTrayMenu();
        return reconciled;
      }
    }

    updateTrayMenu();
    return updated;
  });
  ipcMain.handle('settings:getAutoLaunchStatus', async () =>
    getAutoLaunchStatus(getAutoLaunchRuntimeOpts())
  );
  ipcMain.handle('settings:openDataDir', async () => {
    await shell.openPath(getDataDir());
  });
  ipcMain.handle('settings:resetOverrides', async () => {
    await resetCategoryOverrides();
    invalidateAppScanCache();
    return { ok: true };
  });
  ipcMain.handle('settings:clearHistory', async () => {
    await clearHistoryLog();
    undoRedoManager.clear();
    broadcastUndoRedoStatus();
    return { ok: true };
  });

  ipcMain.handle('autowatch:status', async () => desktopAutoWatcher.getStatus());
  ipcMain.handle('folderwatch:status', async () => folderAutoWatcher.getStatus());
  ipcMain.handle('antiscramble:status', async () => antiScrambleGuard.getStatus());
  ipcMain.handle('antiscramble:restoreNow', async () => antiScrambleGuard.triggerRestore());
  ipcMain.handle('uptime:status', async () => uptimeNotifier.getStatus());
  ipcMain.handle('uptime:test', async () => uptimeNotifier.triggerTestNotification());

  // Portable JSON Backup (Export / Import)
  ipcMain.handle('backup:export', async (): Promise<BackupExportResult> => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: mt().windowNotReady };
    const dateStamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: mt().exportBackupTitle,
      defaultPath: `kapsul-profile-${dateStamp}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) {
      return { ok: false, canceled: true };
    }
    try {
      const data = await loadUserData();
      const payload = buildPortableBackup(data, app.getVersion());
      await fs.writeFile(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('backup:import', async (): Promise<BackupImportResult> => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: mt().windowNotReady };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: mt().importBackupTitle,
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    try {
      const raw = await fs.readFile(res.filePaths[0], 'utf-8');
      const validated = parseAndValidateBackup(raw);
      if (!validated.ok) {
        return { ok: false, error: validated.error };
      }
      const nextData = await applyImportedBackup(validated.payload);
      currentLanguage = nextData.settings.language;
      currentMinimizeToTray = nextData.settings.minimizeToTray;
      currentAutoCheckUpdates = nextData.settings.autoCheckUpdates;
      currentUpdateCheckPrompted = nextData.settings.updateCheckPrompted !== false;
      currentUptimeAlertsEnabled = Boolean(nextData.settings.uptimeAlertsEnabled);
      cachedSavedProfiles = nextData.savedZoneProfiles;
      cachedSavedGroupProfiles = nextData.savedGroupProfiles ?? [];
      desktopAutoWatcher.setDelayMs(nextData.settings.autoWatchDelayMs);
      uptimeNotifier.configure({
        enabled: Boolean(nextData.settings.uptimeAlertsEnabled),
        thresholdHours: nextData.settings.uptimeThresholdHours,
        maxNotifications: nextData.settings.uptimeMaxNotifications,
        intervalMinutes: nextData.settings.uptimeIntervalMinutes,
        lang: nextData.settings.language,
      });

      if (nextData.settings.autoWatchDesktop) await desktopAutoWatcher.start();
      else desktopAutoWatcher.stop();

      await folderAutoWatcher.configure({
        enabled: nextData.settings.autoWatchFolder,
        targetPath: nextData.settings.autoWatchFolderPath,
        targetPaths: nextData.settings.autoWatchFolderPaths,
        mode: nextData.settings.autoWatchFolderMode,
        prefixNumbers: nextData.settings.autoWatchFolderPrefixNumbers,
        delayMs: nextData.settings.autoWatchDelayMs,
      });

      antiScrambleGuard.configure({
        enabled: nextData.settings.antiScrambleDesktop,
      });

      if (shouldKeepTray(nextData.settings)) ensureTray();
      else destroyTray();
      syncGlobalPaletteShortcut(Boolean(nextData.settings.globalPaletteShortcut));
      if (mainWindow && !mainWindow.isDestroyed()) {
        const bg =
          nextData.settings.theme === 'light'
            ? '#f5f6f8'
            : nextData.settings.theme === 'dark'
              ? '#070708'
              : nativeTheme.shouldUseDarkColors
                ? '#070708'
                : '#f5f6f8';
        mainWindow.setBackgroundColor(bg);
      }
      if (app.isPackaged) {
        void applyAutoLaunch(nextData.settings.launchAtStartup, getAutoLaunchRuntimeOpts());
      }
      updateTrayMenu();

      safeSend('settings:changed');
      safeSend('zones:profile-switched', { profileId: cachedActiveProfileId, imported: true });

      return {
        ok: true,
        summary: {
          rulesCount: validated.payload.customFolderRules.length,
          overridesCount: Object.keys(validated.payload.categoryOverrides).length,
          favoritesCount: validated.payload.favorites.length,
          profilesCount: validated.payload.savedZoneProfiles.length,
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Command Palette Frequent / Pinned Apps
  ipcMain.handle('palette:getPinnedApps', async () => {
    const data = await loadUserData();
    return data.palettePinnedApps;
  });
  ipcMain.handle('palette:savePinnedApps', async (_event, appIds: string[] | null) =>
    savePalettePinnedApps(appIds)
  );

  ipcMain.handle('about:getInfo', async () => ({
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    chromeVersion: process.versions.chrome,
    dataDir: getDataDir(),
  }));

  ipcMain.handle('about:exportDiagnostics', async (): Promise<DiagnosticsExportResult> => {
    try {
      const userData = await loadUserData();
      const primaryId = screen.getPrimaryDisplay().id;
      const displays = screen.getAllDisplays().map((d) => ({
        primary: d.id === primaryId,
        width: d.bounds.width,
        height: d.bounds.height,
        workAreaWidth: d.workArea.width,
        workAreaHeight: d.workArea.height,
        scaleFactor: d.scaleFactor,
        rotation: d.rotation,
      }));
      const report = buildDiagnosticsReport({
        appVersion: app.getVersion(),
        packaged: app.isPackaged,
        userData,
        updateState: appUpdater.getState(),
        displays,
      });

      const dateTag = report.generatedAt.slice(0, 10);
      const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const saveOpts: Electron.SaveDialogOptions = {
        title: 'Export Diagnostics (JSON)',
        defaultPath: path.join(app.getPath('desktop'), `kapsul-diagnostics-${dateTag}.json`),
        filters: [{ name: 'JSON', extensions: ['json'] }],
      };
      const picked = owner
        ? await dialog.showSaveDialog(owner, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (picked.canceled || !picked.filePath) {
        return { canceled: true };
      }

      await fs.writeFile(picked.filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
      return {
        canceled: false,
        filePath: picked.filePath,
        generatedAt: report.generatedAt,
      };
    } catch (err) {
      return {
        canceled: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  // Optional Auto-Updater (GitHub Releases, user-controlled)
  ipcMain.handle('updater:getState', async () => appUpdater.getState());
  ipcMain.handle('updater:check', async () => appUpdater.checkForUpdates({ silent: false }));
  ipcMain.handle('updater:download', async () => appUpdater.downloadUpdate());
  ipcMain.handle('updater:cancel', async () => appUpdater.cancelDownload());
  ipcMain.handle('updater:install', async () => appUpdater.installUpdate());
  ipcMain.handle('updater:skip', async (_event, version: string | null) =>
    appUpdater.skipVersion(version)
  );

  ipcMain.handle('system:openExternal', async (_event, url: string) => {
    if (/^ms-settings:startupapps$/i.test(url)) {
      await shell.openExternal(url);
      return;
    }
    if (
      /^ms-windows-store:\/\/pdp\/\?productid=9NHKP673L85Z$/i.test(url) ||
      /^ms-windows-store:\/\/downloadsandupdates$/i.test(url)
    ) {
      try {
        await shell.openExternal(url);
      } catch {
        await shell.openExternal('https://apps.microsoft.com/detail/9NHKP673L85Z');
      }
      return;
    }
    if (!/^https?:\/\//i.test(url)) return;
    await shell.openExternal(url);
  });
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;

  setDataDir(path.join(app.getPath('userData'), 'kapsul-state'));
  const data = await loadUserData();
  currentLanguage = data.settings.language;
  currentMinimizeToTray = data.settings.minimizeToTray;
  currentAutoCheckUpdates = data.settings.autoCheckUpdates;
  currentUpdateCheckPrompted = data.settings.updateCheckPrompted !== false;
  currentDesktopGroupsEnabled = data.settings.desktopGroupsEnabled;
  currentUptimeAlertsEnabled = Boolean(data.settings.uptimeAlertsEnabled);
  cachedSavedProfiles = data.savedZoneProfiles;
  cachedSavedGroupProfiles = data.savedGroupProfiles ?? [];
  cachedActiveProfileId = data.activeZoneProfile?.profileId ?? null;
  desktopAutoWatcher.setDelayMs(data.settings.autoWatchDelayMs);
  aumidReconcileTimer = setTimeout(() => {
    aumidReconcileTimer = null;
    if (!isQuitting) registerWindowsAppUserModelIcon();
  }, 1500);
  uptimeNotifier.setIconPath(getAppIconPath());
  uptimeNotifier.onNotify((payload) => {
    safeSend('uptime:notify', payload);
  });

  // Seed unified Ctrl+Z / Ctrl+Y stack with persisted undoable file/folder transactions (oldest -> newest)
  const seedOps = [...data.history]
    .filter((tx) => !tx.undone)
    .reverse()
    .map((tx) => makeHistoryTxOperation(tx.id, tx.label));
  undoRedoManager.seedUndo(seedOps);

  appUpdater.init({
    currentVersion: app.getVersion(),
    skippedVersion: data.settings.skippedUpdateVersion,
    installDir: app.isPackaged ? path.dirname(process.execPath) : null,
    onQuitForInstall: () => {
      isQuitting = true;
      if (updateCheckInterval) {
        clearInterval(updateCheckInterval);
        updateCheckInterval = null;
      }
      desktopAutoWatcher.stop();
      folderAutoWatcher.stop();
      antiScrambleGuard.cancelPending();
      destroyOverlayWindow();
      usageTracker.stop();
      destroyTray();
      app.quit();
    },
  });
  appUpdater.onStateChange((updateState) => {
    safeSend('updater:state', updateState);
  });

  desktopAutoWatcher.onEvent((ev) => {
    safeSend('autowatch:event', ev);
  });
  desktopAutoWatcher.onGroupsChanged(() => {
    void broadcastDesktopGroupsState();
  });

  folderAutoWatcher.onEvents((events) => {
    const seenTx = new Set<string>();
    for (const ev of events) {
      if (ev.transactionId && !seenTx.has(ev.transactionId)) {
        seenTx.add(ev.transactionId);
        const label = `Auto-Watch (${path.basename(ev.folderPath) || ev.folderPath})`;
        undoRedoManager.push(makeHistoryTxOperation(ev.transactionId, label));
      }
    }
    if (seenTx.size > 0) {
      broadcastUndoRedoStatus();
    }
    safeSend('folderwatch:event', events);
  });

  antiScrambleGuard.configure({
    enabled: data.settings.antiScrambleDesktop,
    lockedResolution:
      data.activeZoneProfile?.screenWidth && data.activeZoneProfile?.screenHeight
        ? {
            width: data.activeZoneProfile.screenWidth,
            height: data.activeZoneProfile.screenHeight,
          }
        : getPhysicalPrimaryResolution(),
    debounceMs: 1500,
    restoreFn: () => reapplyActiveZoneIconPositions(),
  });
  antiScrambleGuard.onRestored((info) => {
    safeSend('antiscramble:restored', info);
  });

  if (process.env.KAPSUL_SMOKE_TEST !== '1') {
    if (data.settings.autoWatchDesktop) {
      await desktopAutoWatcher.start();
    }
    if (data.settings.autoWatchFolder) {
      await folderAutoWatcher.configure({
        enabled: true,
        targetPath: data.settings.autoWatchFolderPath,
        targetPaths: data.settings.autoWatchFolderPaths,
        mode: data.settings.autoWatchFolderMode,
        prefixNumbers: data.settings.autoWatchFolderPrefixNumbers,
        delayMs: data.settings.autoWatchDelayMs,
      });
    }
    if (data.settings.desktopGroupsEnabled) {
      ensureOverlayWindow();
    }
    if (isNewGroupLaunch) {
      await spawnNewGroupAtCursor('files');
    } else if (isNewTodoLaunch) {
      await spawnNewGroupAtCursor('todo');
    } else if (isNewWeatherLaunch) {
      await spawnNewGroupAtCursor('weather');
    }
    if (data.settings.uptimeAlertsEnabled) {
      uptimeNotifier.configure({
        enabled: true,
        thresholdHours: data.settings.uptimeThresholdHours,
        maxNotifications: data.settings.uptimeMaxNotifications,
        intervalMinutes: data.settings.uptimeIntervalMinutes,
        lang: data.settings.language,
      });
    }
    if (shouldKeepTray(data.settings) || isAnyGroupSpawnLaunch) {
      ensureTray();
    }

    screen.on('display-metrics-changed', (_event, _display, changedMetrics) => {
      if (
        changedMetrics.includes('bounds') ||
        changedMetrics.includes('workArea') ||
        changedMetrics.includes('scaleFactor')
      ) {
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.setBounds(getPrimaryWorkArea());
          desktopWindowBridge.sendToBottom();
        }
        invalidateWallpaperCache();
        if (currentDesktopGroupsEnabled || (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible())) {
          void getActiveWallpaperInfo(true, 1440).then(broadcastWallpaperUpdate).catch(() => {});
        }
        const res = getPhysicalPrimaryResolution();
        if (res) antiScrambleGuard.handleDisplayMetricsChanged(res);
      }
    });
    powerMonitor.on('suspend', () => {
      isSystemSuspendedOrLocked = true;
      syncBackgroundServicesState();
    });
    powerMonitor.on('lock-screen', () => {
      isSystemSuspendedOrLocked = true;
      syncBackgroundServicesState();
    });
    powerMonitor.on('resume', () => {
      isSystemSuspendedOrLocked = false;
      syncBackgroundServicesState();
    });
    powerMonitor.on('unlock-screen', () => {
      isSystemSuspendedOrLocked = false;
      syncBackgroundServicesState();
    });
    screen.on('display-added', () => {
      const res = getPhysicalPrimaryResolution();
      if (res) antiScrambleGuard.handleDisplayMetricsChanged(res, { topologyChanged: true });
    });
    screen.on('display-removed', () => {
      const res = getPhysicalPrimaryResolution();
      if (res) antiScrambleGuard.handleDisplayMetricsChanged(res, { topologyChanged: true });
    });

    if (data.settings.globalPaletteShortcut) {
      syncGlobalPaletteShortcut(true);
    }
    if (app.isPackaged) {
      void reconcileAutoLaunchOnBoot(data.settings.launchAtStartup, getAutoLaunchRuntimeOpts())
        .then(async (res) => {
          if (res.shouldPersistSetting) {
            await updateAppSettings({ launchAtStartup: res.syncedEnabled });
            safeSend('settings:changed');
          }
        })
        .catch(() => {
          // non-fatal startup reconciliation
        });
    }
    usageTracker.start();
  }

  registerIpcHandlers();
  const startSilentInTray =
    process.env.KAPSUL_SMOKE_TEST !== '1' &&
    (isAutostartLaunch || isAnyGroupSpawnLaunch) &&
    shouldKeepTray(data.settings);
  if (startSilentInTray) {
    ensureTray();
  } else {
    createWindow();
  }
  syncBackgroundServicesState();

  if (process.env.KAPSUL_SMOKE_TEST !== '1') {
    if (currentAutoCheckUpdates && currentUpdateCheckPrompted) {
      initialUpdateCheckTimer = setTimeout(() => {
        initialUpdateCheckTimer = null;
        if (currentAutoCheckUpdates && currentUpdateCheckPrompted && !isQuitting) {
          void appUpdater.checkForUpdates({ silent: true });
        }
      }, 4000);
    }

    updateCheckInterval = setInterval(() => {
      if (currentAutoCheckUpdates && currentUpdateCheckPrompted && !isQuitting) {
        void appUpdater.checkForUpdates({ silent: true });
      }
    }, UPDATE_POLL_INTERVAL_MS);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((err) => {
  console.error('[Kapsul] Startup error:', err);
});

app.on('before-quit', () => {
  isQuitting = true;
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
  if (aumidReconcileTimer) {
    clearTimeout(aumidReconcileTimer);
    aumidReconcileTimer = null;
  }
  cancelHiddenWindowReclaim();
  if (initialUpdateCheckTimer) {
    clearTimeout(initialUpdateCheckTimer);
    initialUpdateCheckTimer = null;
  }
  if (updateCheckInterval) {
    clearInterval(updateCheckInterval);
    updateCheckInterval = null;
  }
  appUpdater.cancelDownload();
  stopWallpaperWatcher();
  uptimeNotifier.stop();
  desktopAutoWatcher.stop();
  folderAutoWatcher.stop();
  antiScrambleGuard.cancelPending();
  destroyOverlayWindow();
  usageTracker.stop();
  destroyTray();
});

app.on('window-all-closed', () => {
  if (isQuitting || (process.platform !== 'darwin' && !shouldKeepTray())) {
    app.quit();
  }
});
