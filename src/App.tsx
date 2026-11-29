import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  AppCategoryId,
  AppScanResult,
  DesktopAnalyzeResult,
  HistoryTransaction,
  InstalledApp,
  JunkCleanResult,
  JunkScanResult,
  SystemTelemetry,
} from '@shared/types';
import { APP_CATEGORIES } from '@shared/categories';
import { TitleBar, type ActiveTab } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { AppsView } from './components/AppsView';
import { DesktopView } from './components/DesktopView';
import { FolderOrganizerView } from './components/FolderOrganizerView';
import { CleanerView } from './components/CleanerView';
import { formatBytes } from './utils/format';

interface ToastState {
  message: string;
  kind: 'success' | 'error';
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('apps');
  const [globalQuery, setGlobalQuery] = useState('');
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);

  const [appScan, setAppScan] = useState<AppScanResult | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [appsLoading, setAppsLoading] = useState(false);

  const [desktopData, setDesktopData] = useState<DesktopAnalyzeResult | null>(null);
  const [desktopLoading, setDesktopLoading] = useState(false);

  const [junkScan, setJunkScan] = useState<JunkScanResult | null>(null);
  const [junkLoading, setJunkLoading] = useState(false);

  const [history, setHistory] = useState<HistoryTransaction[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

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

      // Lazily load native Windows icons in batches so UI stays responsive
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
      showToast(err instanceof Error ? err.message : 'Uygulamalar taranamadı.', 'error');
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
      showToast(err instanceof Error ? err.message : 'Masaüstü okunamadı.', 'error');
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
      showToast(err instanceof Error ? err.message : 'Gereksiz dosya taraması başarısız.', 'error');
    } finally {
      setJunkLoading(false);
    }
  }, [showToast]);

  // Initial automatic scan on open
  useEffect(() => {
    void loadTelemetry();
    void loadHistory();
    void scanApps();
    void analyzeDesktop();
  }, [loadTelemetry, loadHistory, scanApps, analyzeDesktop]);

  // Auto-scan junk when switching to cleaner tab for the first time
  useEffect(() => {
    if (activeTab === 'cleaner' && !junkScan && !junkLoading) {
      void scanJunk();
    }
  }, [activeTab, junkScan, junkLoading, scanJunk]);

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
      showToast(`${app.name} başlatıldı.`);
    } else {
      showToast(res.error || `${app.name} başlatılamadı.`, 'error');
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
    showToast(category === null ? 'Otomatik kategoriye sıfırlandı.' : 'Uygulama kategorisi güncellendi.');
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
      showToast(`${res.restoredCount} öğe eski konumuna geri alındı (${res.removedDirs} boş klasör kaldırıldı).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Geri alma başarısız oldu.', 'error');
    }
  };

  const handleCleaned = (res: JunkCleanResult) => {
    void loadTelemetry();
    showToast(
      `${res.cleanedFiles} öğe temizlendi (${formatBytes(res.freedBytes)} alan açıldı).`
    );
  };

  return (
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
              onOpenFolder={(p) => window.kapsul.apps.openFolder(p)}
              onChangeCategory={handleChangeCategory}
              onToggleFavorite={handleToggleFavorite}
            />
          )}

          {activeTab === 'desktop' && (
            <DesktopView
              desktopData={desktopData}
              history={history}
              loading={desktopLoading}
              onRefresh={async () => {
                await Promise.all([analyzeDesktop(), loadHistory()]);
              }}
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
              loading={junkLoading}
              onScan={scanJunk}
              onCleaned={handleCleaned}
              onError={(msg) => showToast(msg, 'error')}
            />
          )}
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
  );
}
