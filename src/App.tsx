import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  AppCategoryId,
  AppLanguage,
  AppScanResult,
  AppSettings,
  AutoWatchStatus,
  DesktopAnalyzeResult,
  HistoryTransaction,
  InstalledApp,
  JunkCleanResult,
  JunkScanResult,
  SystemTelemetry,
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
import { formatBytes } from './utils/format';

interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

const INITIAL_SETTINGS: AppSettings = {
  language: 'tr',
  autoWatchDesktop: false,
  autoWatchDelayMs: 2000,
  minimizeToTray: false,
  launchAtStartup: false,
  defaultCleanMode: 'trash',
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('apps');
  const [globalQuery, setGlobalQuery] = useState('');
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [watchStatus, setWatchStatus] = useState<AutoWatchStatus | null>(null);

  const [appScan, setAppScan] = useState<AppScanResult | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [appsLoading, setAppsLoading] = useState(false);

  const [desktopData, setDesktopData] = useState<DesktopAnalyzeResult | null>(null);
  const [desktopLoading, setDesktopLoading] = useState(false);

  const [junkScan, setJunkScan] = useState<JunkScanResult | null>(null);
  const [junkLoading, setJunkLoading] = useState(false);

  const [history, setHistory] = useState<HistoryTransaction[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);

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
      const [s, ws] = await Promise.all([
        window.kapsul.settings.get(),
        window.kapsul.autowatch.status(),
      ]);
      setSettings(s);
      setWatchStatus(ws);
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

    const unsubWatch = window.kapsul.autowatch.onEvent((ev) => {
      void loadSettingsAndWatch();
      showToast(
        `${ev.iconName} -> ${ev.zoneTitle}`
      );
    });
    const unsubSettings = window.kapsul.settings.onChanged(() => {
      void loadSettingsAndWatch();
    });

    return () => {
      unsubWatch();
      unsubSettings();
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
    const ws = await window.kapsul.autowatch.status();
    setWatchStatus(ws);
    if (patch.autoWatchDesktop !== undefined) {
      showToast(
        updated.language === 'en'
          ? `Desktop Auto-Watch ${updated.autoWatchDesktop ? 'enabled' : 'disabled'}.`
          : `Otomatik Masaüstü İzleyici ${updated.autoWatchDesktop ? 'açıldı' : 'kapatıldı'}.`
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

  const handleUndo = async (txId: string) => {
    try {
      const res = await window.kapsul.history.undo(txId);
      await Promise.all([loadHistory(), analyzeDesktop()]);
      showToast(
        lang === 'en'
          ? `Restored ${res.restoredCount} items (${res.removedDirs} empty folders removed).`
          : `${res.restoredCount} öğe eski konumuna geri alındı (${res.removedDirs} boş klasör kaldırıldı).`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Undo failed.', 'error');
    }
  };

  const handleCleaned = (res: JunkCleanResult) => {
    void loadTelemetry();
    showToast(
      lang === 'en'
        ? `Cleaned ${res.cleanedFiles} items (${formatBytes(res.freedBytes)} freed).`
        : `${res.cleanedFiles} öğe temizlendi (${formatBytes(res.freedBytes)} alan açıldı).`
    );
  };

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

  return (
    <I18nProvider lang={settings.language} setLang={handleSetLang}>
      <div className="app-shell">
        <TitleBar
          activeTab={activeTab}
          globalQuery={globalQuery}
          onGlobalQueryChange={handleGlobalSearch}
        />

        <div className="workspace-body">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            appCount={appScan?.stats.total ?? 0}
            desktopItemCount={desktopData?.userItemCount ?? 0}
            reclaimableBytes={junkScan ? junkScan.totalReclaimableBytes : null}
            autoWatchRunning={Boolean(watchStatus?.running)}
            telemetry={telemetry}
          />

          <main className="stage">
            {activeTab === 'apps' && (
              <AppsView
                scanResult={appScan}
                icons={icons}
                loading={appsLoading}
                searchQuery={globalQuery}
                onRescan={scanApps}
                onLaunch={handleLaunchApp}
                onUninstall={handleUninstallApp}
                onOpenFolder={(p) => window.kapsul.apps.openFolder(p)}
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
                loading={desktopLoading}
                onRefresh={async () => {
                  await Promise.all([analyzeDesktop(), loadHistory()]);
                }}
                onUpdateSettings={handleUpdateSettings}
                onApplyComplete={(msg, isError) => {
                  void loadHistory();
                  showToast(msg, isError ? 'error' : 'success');
                }}
                onUndo={handleUndo}
              />
            )}

            {activeTab === 'folder' && (
              <FolderOrganizerView
                telemetry={telemetry}
                history={history}
                onApplyComplete={(msg, isError) => {
                  void loadHistory();
                  showToast(msg, isError ? 'error' : 'success');
                }}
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
                onError={(msg) => showToast(msg, 'error')}
              />
            )}

            {activeTab === 'startup' && (
              <StartupView
                installedApps={appScan?.apps ?? []}
                onToast={(msg, isError) => showToast(msg, isError ? 'error' : 'success')}
              />
            )}

            {activeTab === 'usage' && (
              <UsageView
                onToast={(msg, isError) => showToast(msg, isError ? 'error' : 'success')}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                watchStatus={watchStatus}
                onUpdateSettings={handleUpdateSettings}
                onResetOverrides={handleResetOverrides}
                onClearHistory={handleClearHistory}
              />
            )}

            {activeTab === 'about' && <AboutView />}
          </main>
        </div>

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
