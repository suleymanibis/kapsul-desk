import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  AntiScrambleStatus,
  AppCategoryId,
  AppLanguage,
  AppScanResult,
  AppSettings,
  AutoWatchStatus,
  DesktopAnalyzeResult,
  FolderAutoWatchStatus,
  HistoryTransaction,
  InstalledApp,
  JunkCleanResult,
  JunkScanResult,
  SystemTelemetry,
  UndoResult,
  UpdateState,
} from '@shared/types';
import { APP_CATEGORIES } from '@shared/categories';
import { I18nProvider } from './i18n';
import { TitleBar, type ActiveTab } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { AppsView } from './components/AppsView';
import { DesktopView } from './components/DesktopView';
import { FolderOrganizerView } from './components/FolderOrganizerView';
import { CleanerView } from './components/CleanerView';
import { StartupView } from './components/StartupView';
import { UsageView } from './components/UsageView';
import { SettingsView } from './components/SettingsView';
import { AboutView } from './components/AboutView';
import { UpdateBanner, UpdateModal } from './components/UpdateBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { formatBytes } from './utils/format';

interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

const INITIAL_SETTINGS: AppSettings = {
  language: 'tr',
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
  autoCheckUpdates: true,
  skippedUpdateVersion: null,
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('desktop');
  const [globalQuery, setGlobalQuery] = useState('');
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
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

  const [history, setHistory] = useState<HistoryTransaction[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  const lang = settings.language;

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
    } catch {
      // ignore
    }
  }, []);

  const loadTelemetry = useCallback(async () => {
    try {
      const t = await window.kapsul.system.getTelemetry();
      setTelemetry(t);
    } catch {
      // ignore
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

  const scanApps = useCallback(async () => {
    setAppsLoading(true);
    try {
      const res = await window.kapsul.apps.scan();
      setAppScan(res);

      const withIcons = res.apps
        .filter((a) => a.iconPath)
        .map((a) => ({ id: a.id, iconPath: a.iconPath }));

      const batchSize = 36;
      for (let i = 0; i < withIcons.length; i += batchSize) {
        const chunk = withIcons.slice(i, i + batchSize);
        const batchMap = await window.kapsul.apps.getIcons(chunk);
        setIcons((prev) => ({ ...prev, ...batchMap }));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scan failed.', 'error');
    } finally {
      setAppsLoading(false);
    }
  }, [showToast]);

  const analyzeDesktop = useCallback(async () => {
    setDesktopLoading(true);
    try {
      const res = await window.kapsul.desktop.analyze();
      setDesktopData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Desktop scan failed.', 'error');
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
      showToast(err instanceof Error ? err.message : 'Junk scan failed.', 'error');
    } finally {
      setJunkLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSettingsAndWatch();
    void loadTelemetry();
    void loadHistory();
    void scanApps();
    void analyzeDesktop();
    window.kapsul.updater.getState().then(setUpdateState).catch(() => {});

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
    const unsubProfileSwitched = window.kapsul.zones.onProfileSwitched((info) => {
      void loadSettingsAndWatch();
      if (info.profileName) {
        showToast(`${info.profileName} (${info.positionedCount ?? 0})`);
      }
    });
    const unsubSettings = window.kapsul.settings.onChanged(() => {
      void loadSettingsAndWatch();
    });
    const unsubUpdater = window.kapsul.updater.onStateChange((next) => {
      setUpdateState(next);
    });

    const telemetryInterval = setInterval(() => {
      void loadTelemetry();
    }, 15000);

    return () => {
      clearInterval(telemetryInterval);
      unsubWatch();
      unsubFolderWatch();
      unsubAntiScramble();
      unsubProfileSwitched();
      unsubSettings();
      unsubUpdater();
    };
  }, [loadSettingsAndWatch, loadTelemetry, loadHistory, scanApps, analyzeDesktop, showToast]);

  useEffect(() => {
    if (activeTab === 'cleaner' && !junkScan && !junkLoading) {
      void scanJunk();
    }
  }, [activeTab, junkScan, junkLoading, scanJunk]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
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
    if (patch.autoWatchDesktop !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Desktop Auto-Watch ${updated.autoWatchDesktop ? 'enabled' : 'disabled'}.`
          : `Otomatik Masaüstü İzleyici ${updated.autoWatchDesktop ? 'açıldı' : 'kapatıldı'}.`
      );
    } else if (patch.autoWatchFolder !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Folder Auto-Watch ${updated.autoWatchFolder ? 'enabled' : 'disabled'}.`
          : `İndirilenler / Klasör Gözcüsü ${updated.autoWatchFolder ? 'açıldı' : 'kapatıldı'}.`
      );
    } else if (patch.antiScrambleDesktop !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Icon Anti-Scramble Lock ${updated.antiScrambleDesktop ? 'enabled' : 'disabled'}.`
          : `İkon Koruma Kilidi ${updated.antiScrambleDesktop ? 'açıldı' : 'kapatıldı'}.`
      );
    } else if (patch.desktopGroupsEnabled !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Desktop Group Windows ${updated.desktopGroupsEnabled ? 'enabled' : 'disabled'}.`
          : `Masaüstü Grup Pencereleri ${updated.desktopGroupsEnabled ? 'açıldı' : 'kapatıldı'}.`
      );
    } else if (patch.desktopContextMenuEnabled !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Desktop right-click menu ${updated.desktopContextMenuEnabled ? 'registered' : 'removed'}.`
          : `Masaüstü sağ tık menüsü ${updated.desktopContextMenuEnabled ? 'eklendi' : 'kaldırıldı'}.`
      );
    }
  };

  const handleRestoreIconsNow = async () => {
    const res = await window.kapsul.antiscramble.restoreNow();
    const anti = await window.kapsul.antiscramble.status();
    setAntiScrambleStatus(anti);
    if (res.restoredIcons > 0) {
      showToast(
        lang === 'en'
          ? `Snapped ${res.restoredIcons} desktop icons back into place.`
          : `${res.restoredIcons} masaüstü ikonu kayıtlı konumuna oturtuldu.`
      );
    } else {
      showToast(
        lang === 'en'
          ? 'Apply a visual zone layout first so Kapsül knows your saved icon positions.'
          : 'Kapsül ikon konumlarını kilitlemek için önce bir görsel bölge düzeni uygula.',
        'error'
      );
    }
  };

  const handleExportBackup = async () => {
    const res = await window.kapsul.backup.exportJson();
    if (res.canceled) return;
    if (res.ok) {
      showToast(
        lang === 'en'
          ? `Profile backup exported to ${res.filePath}`
          : `Profil yedeği dışa aktarıldı: ${res.filePath}`
      );
    } else {
      showToast(
        res.error || (lang === 'en' ? 'Export failed.' : 'Dışa aktarma başarısız.'),
        'error'
      );
    }
  };

  const handleImportBackup = async () => {
    const res = await window.kapsul.backup.importJson();
    if (res.canceled) return;
    if (res.ok && res.summary) {
      await Promise.all([loadSettingsAndWatch(), scanApps(), loadHistory()]);
      showToast(
        lang === 'en'
          ? `Imported ${res.summary.profilesCount} profiles, ${res.summary.rulesCount} rules, ${res.summary.overridesCount} overrides, ${res.summary.favoritesCount} favorites.`
          : `${res.summary.profilesCount} profil, ${res.summary.rulesCount} kural, ${res.summary.overridesCount} kategori düzeltmesi ve ${res.summary.favoritesCount} favori içe aktarıldı.`
      );
    } else {
      showToast(
        res.error || (lang === 'en' ? 'Import failed.' : 'İçe aktarma başarısız.'),
        'error'
      );
    }
  };

  const handleSetLang = (nextLang: AppLanguage) => {
    void handleUpdateSettings({ language: nextLang });
  };

  const handleGlobalSearch = (q: string) => {
    setGlobalQuery(q);
    if (q.trim() && activeTab !== 'apps') {
      setActiveTab('apps');
    }
  };

  const handleLaunchApp = async (app: InstalledApp) => {
    const res = await window.kapsul.apps.launch({
      launchTarget: app.launchTarget,
      launchType: app.launchType,
    });
    if (res.ok) {
      showToast(lang === 'en' ? `Launched ${app.name}.` : `${app.name} başlatıldı.`);
    } else {
      showToast(
        res.error || (lang === 'en' ? `Could not launch ${app.name}.` : `${app.name} başlatılamadı.`),
        'error'
      );
    }
  };

  const handleUninstallApp = async (app: InstalledApp) => {
    const res = await window.kapsul.apps.uninstall({
      name: app.name,
      launchType: app.launchType,
      launchTarget: app.launchTarget,
      uninstallString: app.uninstallString,
      steamAppId: app.steamAppId,
    });
    if (res.ok) {
      if (res.method === 'uwp') {
        await scanApps();
        showToast(lang === 'en' ? `Uninstalled ${app.name}.` : `${app.name} kaldırıldı.`);
      } else if (res.method === 'settings') {
        showToast(
          lang === 'en'
            ? 'Opened Windows Installed Apps settings.'
            : 'Windows Yüklü Uygulamalar ekranı açıldı.'
        );
      } else {
        showToast(
          lang === 'en'
            ? `Uninstaller launched for ${app.name}. Rescan after completion.`
            : `${app.name} kaldırıcısı başlatıldı. Tamamlanınca Yeniden Tara yapabilirsin.`
        );
      }
    } else {
      showToast(
        res.message || (lang === 'en' ? `Could not uninstall ${app.name}.` : `${app.name} kaldırılamadı.`),
        'error'
      );
    }
  };

  const handleChangeCategory = async (appId: string, category: AppCategoryId | null) => {
    await window.kapsul.apps.setCategory(appId, category);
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
    showToast(
      category === null
        ? lang === 'en'
          ? 'Reset to automatic category.'
          : 'Otomatik kategoriye sıfırlandı.'
        : lang === 'en'
          ? 'Application category updated.'
          : 'Uygulama kategorisi güncellendi.'
    );
  };

  const handleToggleFavorite = async (appId: string) => {
    const { favorites } = await window.kapsul.apps.toggleFavorite(appId);
    setAppScan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        apps: prev.apps.map((a) => ({ ...a, isFavorite: favorites.includes(a.id) })),
      };
    });
  };

  const handleUndo = async (txId: string): Promise<UndoResult | null> => {
    try {
      const res = await window.kapsul.history.undo(txId);
      await Promise.all([loadHistory(), analyzeDesktop()]);
      showToast(
        lang === 'en'
          ? res.failedCount > 0
            ? `Restored ${res.restoredCount} items, ${res.failedCount} could not be restored (${res.removedDirs} empty folders removed).`
            : `Restored ${res.restoredCount} items (${res.removedDirs} empty folders removed).`
          : res.failedCount > 0
            ? `${res.restoredCount} öğe geri alındı, ${res.failedCount} öğe geri alınamadı (${res.removedDirs} boş klasör kaldırıldı).`
            : `${res.restoredCount} öğe eski konumuna geri alındı (${res.removedDirs} boş klasör kaldırıldı).`,
        res.failedCount > 0 ? 'error' : 'success'
      );
      return res;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Undo failed.', 'error');
      return null;
    }
  };

  const handleCleaned = useCallback(
    (res: JunkCleanResult) => {
      void loadTelemetry();
      if (res.cancelled) {
        showToast(
          lang === 'en'
            ? `Cleanup stopped: ${res.cleanedFiles} items cleaned (${formatBytes(res.freedBytes)} freed).`
            : `Temizlik durduruldu: ${res.cleanedFiles} öğe temizlendi (${formatBytes(res.freedBytes)} alan açıldı).`
        );
      } else {
        showToast(
          lang === 'en'
            ? `Cleaned ${res.cleanedFiles} items (${formatBytes(res.freedBytes)} freed).`
            : `${res.cleanedFiles} öğe temizlendi (${formatBytes(res.freedBytes)} alan açıldı).`
        );
      }
    },
    [lang, loadTelemetry, showToast]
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
    void window.kapsul.apps.openFolder(p);
  }, []);

  const handleCleanerError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);

  const handleResetOverrides = async () => {
    await window.kapsul.settings.resetOverrides();
    await scanApps();
    showToast(
      lang === 'en' ? 'Custom app categories reset.' : 'Uygulama kategori değişiklikleri sıfırlandı.'
    );
  };

  const handleClearHistory = async () => {
    await window.kapsul.settings.clearHistory();
    await loadHistory();
    showToast(lang === 'en' ? 'History log cleared.' : 'İşlem geçmişi temizlendi.');
  };

  const handleCheckUpdates = async () => {
    const next = await window.kapsul.updater.check();
    setUpdateState(next);
    if (next.status === 'available' && next.release) {
      setDismissedUpdateVersion(null);
      showToast(
        lang === 'en'
          ? `New version available: v${next.release.version} (optional).`
          : `Yeni sürüm mevcut: v${next.release.version} (isteğe bağlı).`
      );
    } else if (next.status === 'downloaded' && next.release) {
      setDismissedUpdateVersion(null);
      showToast(
        lang === 'en'
          ? `v${next.release.version} is already downloaded and ready to install.`
          : `v${next.release.version} indirildi ve kuruluma hazır.`
      );
    } else if (next.status === 'up-to-date' && next.pendingStoreVersion) {
      showToast(
        lang === 'en'
          ? `v${next.pendingStoreVersion} is published on GitHub and awaiting Microsoft Store certification.`
          : `v${next.pendingStoreVersion} GitHub'da yayınlandı, Microsoft Store onayı bekleniyor.`
      );
    } else if (next.status === 'up-to-date') {
      showToast(
        lang === 'en'
          ? `You are on the latest version (v${next.currentVersion}).`
          : `En güncel sürümü kullanıyorsun (v${next.currentVersion}).`
      );
    } else if (next.status === 'error') {
      showToast(
        next.errorMessage || (lang === 'en' ? 'Update check failed.' : 'Güncelleme kontrolü başarısız.'),
        'error'
      );
    }
  };

  const handleDownloadUpdate = async () => {
    setDismissedUpdateVersion(null);
    const next = await window.kapsul.updater.download();
    setUpdateState(next);
    if (next.status === 'downloaded' && next.release) {
      showToast(
        lang === 'en'
          ? `v${next.release.version} downloaded. Click Restart & Install whenever ready.`
          : `v${next.release.version} indirildi. Hazır olunca Yeniden Başlat ve Kur'a tıkla.`
      );
    } else if (next.status === 'error') {
      showToast(
        next.errorMessage || (lang === 'en' ? 'Download failed.' : 'İndirme başarısız.'),
        'error'
      );
    }
  };

  const handleCancelDownload = async () => {
    const next = await window.kapsul.updater.cancel();
    setUpdateState(next);
    showToast(lang === 'en' ? 'Update download cancelled.' : 'Güncelleme indirmesi iptal edildi.');
  };

  const handleInstallUpdate = async () => {
    const res = await window.kapsul.updater.install();
    if (!res.ok) {
      showToast(
        res.error || (lang === 'en' ? 'Could not start update installer.' : 'Güncelleme başlatılamadı.'),
        'error'
      );
    }
  };

  const handleSkipUpdateVersion = async (version: string) => {
    const next = await window.kapsul.updater.skip(version);
    setUpdateState(next);
    setSettings((prev) => ({ ...prev, skippedUpdateVersion: version }));
    showToast(
      lang === 'en'
        ? `Skipped v${version}. You can keep using your current version.`
        : `v${version} atlandı. Mevcut sürümü kullanmaya devam edebilirsin.`
    );
  };

  return (
    <I18nProvider lang={settings.language} setLang={handleSetLang}>
      <div className="app-shell">
        <TitleBar
          activeTab={activeTab}
          globalQuery={globalQuery}
          onGlobalQueryChange={handleGlobalSearch}
          updateState={updateState}
          onOpenUpdateModal={() => setUpdateModalOpen(true)}
        />

        <div className="workspace-body">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            appCount={appScan?.stats.total ?? 0}
            desktopItemCount={desktopData?.userItemCount ?? 0}
            reclaimableBytes={junkScan ? junkScan.totalReclaimableBytes : null}
            autoWatchRunning={Boolean(watchStatus?.running || folderWatchStatus?.running)}
            telemetry={telemetry}
          />

          <main className="stage">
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
            {activeTab === 'apps' && (
              <AppsView
                scanResult={appScan}
                icons={icons}
                loading={appsLoading}
                searchQuery={globalQuery}
                onRescan={scanApps}
                onLaunch={handleLaunchApp}
                onUninstall={handleUninstallApp}
                onOpenFolder={handleOpenAppFolder}
                onChangeCategory={handleChangeCategory}
                onToggleFavorite={handleToggleFavorite}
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
                onScan={scanJunk}
                onCleaned={handleCleaned}
                onError={handleCleanerError}
              />
            )}

            {activeTab === 'startup' && (
              <StartupView
                installedApps={appScan?.apps ?? []}
                onToast={handleSimpleToast}
              />
            )}

            {activeTab === 'usage' && (
              <UsageView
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
            </ErrorBoundary>
          </main>
        </div>

        {updateState && (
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

        {toast && (
          <div className={`toast ${toast.kind}`} role="status">
            {toast.kind === 'error' ? (
              <AlertCircle size={16} color="var(--status-danger)" />
            ) : (
              <CheckCircle2 size={16} color="var(--status-safe)" />
            )}
            <span>{toast.message}</span>
          </div>
        )}
      </div>
    </I18nProvider>
  );
}
