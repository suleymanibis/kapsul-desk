import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Gamepad2,
  Grid2x2,
  Layers,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppCategoryId,
  AppScanResult,
  InstalledApp,
  LeftoverScanResult,
  SystemCriticalReasonKey,
  WingetUpgradeItem,
  WingetUpgradeProgress,
} from '@shared/types';
import { APP_CATEGORIES, CATEGORY_MAP } from '@shared/categories';
import { matchWingetUpgradeToApp } from '@shared/wingetMatch';
import { CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes, getInitials, normalizeTurkishSearch } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface AppsViewProps {
  scanResult: AppScanResult | null;
  icons: Record<string, string>;
  loading: boolean;
  unusedHeavyIds?: string[];
  initialFilter?: 'all' | 'unused-heavy' | null;
  onClearInitialFilter?: () => void;
  wingetCheckNonce?: number;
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

type ViewMode = 'grouped' | 'grid';
type FilterMode = 'all' | 'games' | 'favorites' | 'updates' | 'unused-heavy';

export function AppsView({
  scanResult,
  icons,
  loading,
  unusedHeavyIds = [],
  initialFilter,
  onClearInitialFilter,
  wingetCheckNonce = 0,
  onRescan,
  onLaunch,
  onUninstall,
  onOpenFolder,
  onChangeCategory,
  onToggleFavorite,
  onToast,
}: AppsViewProps) {
  const { lang, t } = useI18n();
  const catText = CATEGORY_I18N[lang];
  const [selectedCategory, setSelectedCategory] = useState<AppCategoryId | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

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
    window.kapsul.winget
      .availability()
      .then((res) => setWingetAvailable(Boolean(res?.available)))
      .catch(() => setWingetAvailable(false));

    const unsub = window.kapsul.winget.onProgress((p) => {
      setBatchProgress(p);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (initialFilter) {
      setFilterMode(initialFilter);
      setSelectedCategory('all');
      onClearInitialFilter?.();
    }
  }, [initialFilter, onClearInitialFilter]);

  useEffect(() => {
    if (wingetCheckNonce > 0) {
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
        onToast(
          lang === 'en'
            ? `Found ${res.upgrades.length} WinGet app updates.`
            : `${res.upgrades.length} uygulama güncellemesi bulundu.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WinGet error';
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
        onToast(
          lang === 'en'
            ? `Updated ${item.name} to ${item.availableVersion}.`
            : `${item.name} -> ${item.availableVersion} güncellendi.`
        );
        onRescan();
      } else {
        onToast(
          res.message ||
            (lang === 'en' ? `Could not update ${item.name}.` : `${item.name} güncellenemedi.`),
          true
        );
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
        lang === 'en'
          ? `WinGet finished: ${res.succeeded} updated${res.failed > 0 ? `, ${res.failed} failed` : ''}${res.cancelled ? ' (stopped)' : ''}.`
          : `WinGet tamamlandı: ${res.succeeded} güncellendi${res.failed > 0 ? `, ${res.failed} başarısız` : ''}${res.cancelled ? ' (durduruldu)' : ''}.`,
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
        // Offer Safe Leftover Scanner after uninstaller closes (never auto-deletes)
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
      // Pre-check only high-confidence leftovers; user explicitly confirms before moving to Recycle Bin
      setSelectedLeftovers(
        new Set(res.candidates.filter((c) => c.confidence === 'high').map((c) => c.path))
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Leftover scan failed.', true);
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
        onToast(
          lang === 'en'
            ? `Moved ${res.cleanedCount} leftover folder(s) (${formatBytes(res.freedBytes)}) to Recycle Bin.`
            : `${res.cleanedCount} artık klasör (${formatBytes(res.freedBytes)}) Geri Dönüşüm Kutusuna taşındı.`
        );
      } else if (res.failedCount > 0) {
        onToast(res.errors[0]?.message || 'Could not clean leftover items.', true);
      }
      setLeftoverTarget(null);
      setLeftoverResult(null);
      setSelectedLeftovers(new Set());
    } finally {
      setCleaningLeftovers(false);
    }
  };

  const apps = scanResult?.apps ?? [];

  // Map WinGet upgrades onto installed app cards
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

  const filteredApps = useMemo(() => {
    const q = normalizeTurkishSearch(searchQuery.trim());
    return apps.filter((app) => {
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
  }, [apps, filterMode, selectedCategory, searchQuery, catText, appUpgradeMap, unusedHeavySet]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<AppCategoryId, InstalledApp[]>();
    for (const app of filteredApps) {
      const list = map.get(app.category) ?? [];
      list.push(app);
      map.set(app.category, list);
    }
    return APP_CATEGORIES.filter((cat) => (map.get(cat.id)?.length ?? 0) > 0).map((cat) => ({
      meta: cat,
      text: catText[cat.id],
      items: map.get(cat.id) ?? [],
    }));
  }, [filteredApps, catText]);

  const devCount = scanResult?.stats.byCategory.dev ?? 0;
  const browserCount = scanResult?.stats.byCategory.browsers ?? 0;
  const gameCount = scanResult?.stats.games ?? 0;

  const renderCard = (app: InstalledApp) => {
    const catMeta = CATEGORY_MAP[app.category];
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const isUpdatingThis = upgrade ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id : false;

    const badgeClass =
      app.platformBadge === 'Steam'
        ? 'steam'
        : app.platformBadge === 'Epic'
          ? 'epic'
          : app.platformBadge === 'Riot'
            ? 'riot'
            : '';

    const publisherDisplay =
      app.publisher === 'Bilinmeyen Yayıncı' && lang === 'en' ? 'Unknown Publisher' : app.publisher;

    return (
      <article className={`app-card ${upgrade ? 'has-update' : ''}`} key={app.id}>
        <div className="app-card-top">
          <div
            className="app-icon-box"
            style={{
              borderColor: iconSrc ? undefined : `${catMeta.accent}44`,
              color: catMeta.accent,
            }}
          >
            {iconSrc ? <img src={iconSrc} alt={app.name} /> : getInitials(app.name)}
          </div>
          <div className="app-info">
            <div className="app-name" title={app.name}>
              {app.name}
            </div>
            <div className="app-meta">
              <span title={publisherDisplay}>{publisherDisplay}</span>
              {app.version && <span className="mono">v{app.version}</span>}
              {app.sizeBytes ? <span className="mono">{formatBytes(app.sizeBytes)}</span> : null}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            {app.platformBadge && <span className={`app-badge ${badgeClass}`}>{app.platformBadge}</span>}
            {app.systemCriticalLevel === 'critical' && (
              <span className="risk-pill danger" title={reasonText(app.systemCriticalReasonKey)}>
                <ShieldAlert size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                {t('systemImportantBadge')}
              </span>
            )}
          </div>
        </div>

        {upgrade && (
          <div className="winget-update-row">
            <span
              className="winget-version-pill"
              title={`${upgrade.id}: ${upgrade.currentVersion} -> ${upgrade.availableVersion}`}
            >
              <ArrowUpCircle size={13} style={{ flexShrink: 0 }} />
              <span>
                {t('wingetBadgePrefix')}: {upgrade.currentVersion} &rarr; {upgrade.availableVersion}
              </span>
            </span>
            <button
              className="btn btn-sm btn-primary"
              style={{ height: 24, padding: '0 9px', fontSize: 11 }}
              disabled={isUpdatingThis || batchUpdating}
              onClick={() => void handleUpgradeSingle(upgrade)}
            >
              {isUpdatingThis ? (
                <RefreshCw size={11} className="spin" />
              ) : (
                <Download size={11} />
              )}
              {isUpdatingThis ? t('wingetUpdatingBtn') : t('wingetUpdateSingleBtn')}
            </button>
          </div>
        )}

        <div className="app-card-foot">
          <div className="app-cat-wrap">
            <span className="cat-dot" style={{ background: catMeta.accent }} />
            <select
              className="cat-select"
              value={app.category}
              title={t('changeCatTitle')}
              onChange={(e) => onChangeCategory(app.id, e.target.value as AppCategoryId)}
            >
              {APP_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {catText[c.id].label}
                </option>
              ))}
            </select>
            {app.categoryOverridden && (
              <button
                className="icon-btn"
                title={t('resetCatTitle')}
                onClick={() => onChangeCategory(app.id, null)}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>

          <div className="app-actions">
            <button
              className={`icon-btn ${app.isFavorite ? 'fav-active' : ''}`}
              title={app.isFavorite ? t('removeFavTitle') : t('addFavTitle')}
              onClick={() => onToggleFavorite(app.id)}
            >
              <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
            </button>
            {(app.installLocation || (app.launchType !== 'uri' && app.launchType !== 'uwp' && app.launchTarget)) && (
              <button
                className="icon-btn"
                title={t('openFolderTitle')}
                onClick={() => onOpenFolder(app.installLocation || app.launchTarget)}
              >
                <FolderOpen size={14} />
              </button>
            )}
            <button
              className="icon-btn"
              title={t('uninstallTitle')}
              onClick={() => {
                setRiskAck(false);
                setUninstallTarget(app);
              }}
            >
              <Trash2 size={14} />
            </button>
            <button
              className="btn btn-sm btn-primary app-launch-btn"
              title={t('launchTitle')}
              onClick={() => onLaunch(app)}
              disabled={!app.launchTarget}
            >
              <Play size={11} fill="currentColor" />
              {t('launchBtn')}
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('appsHeading')}</h1>
          <p>{t('appsDesc')}</p>
        </div>
        <div className="page-actions">
          {wingetAvailable && (
            <button
              className="btn btn-soft"
              onClick={() => void handleCheckWinget()}
              disabled={wingetChecking || batchUpdating}
            >
              <ArrowUpCircle size={14} className={wingetChecking ? 'spin' : ''} />
              {wingetChecking ? t('wingetCheckingBtn') : t('wingetCheckBtn')}
            </button>
          )}
          <button className="btn" onClick={onRescan} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {loading ? t('scanning') : t('rescan')}
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">{t('totalApps')}</span>
          <span className="kpi-value">{scanResult?.stats.total ?? 0}</span>
          <span className="kpi-sub">
            {scanResult ? `${scanResult.durationMs} ${t('scanDuration')}` : t('preparing')}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{catText.dev.label}</span>
          <span className="kpi-value" style={{ color: 'var(--accent-primary)' }}>
            {devCount}
          </span>
          <span className="kpi-sub">{t('kpiDevSub')}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{catText.browsers.label}</span>
          <span className="kpi-value" style={{ color: 'var(--status-info)' }}>
            {browserCount}
          </span>
          <span className="kpi-sub">{t('kpiBrowsersSub')}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{catText.games.label}</span>
          <span className="kpi-value" style={{ color: '#f43f5e' }}>
            {gameCount}
          </span>
          <span className="kpi-sub">{t('kpiGamesSub')}</span>
        </div>
      </div>

      {/* Clear, Unmistakable WinGet Status & Action Panel */}
      {wingetAvailable && wingetChecking && (
        <div className="winget-banner scanning" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 240 }}>
            <div className="update-banner-icon">
              <RefreshCw size={16} className="spin" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-primary)' }}>
                {lang === 'en'
                  ? 'Scanning installed apps via Microsoft WinGet...'
                  : 'Kurulu uygulamalar Microsoft WinGet ile taranıyor...'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {lang === 'en'
                  ? 'Checking official package versions. This usually takes a few seconds.'
                  : 'Resmi paket sürümleri kontrol ediliyor. Birkaç saniye içinde sonuç gösterilecek.'}
              </div>
            </div>
          </div>
        </div>
      )}

      {wingetAvailable && !wingetChecking && wingetError && !wingetBannerDismissed && (
        <div className="winget-banner error" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 240 }}>
            <div className="update-banner-icon danger">
              <ShieldAlert size={16} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-primary)' }}>
                {lang === 'en' ? 'WinGet check could not complete' : 'Güncelleme taraması tamamlanamadı'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{wingetError}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="btn btn-sm btn-soft" onClick={() => void handleCheckWinget()}>
              <RefreshCw size={12} />
              {lang === 'en' ? 'Retry' : 'Tekrar Dene'}
            </button>
            <button
              className="icon-btn"
              onClick={() => setWingetBannerDismissed(true)}
              aria-label={lang === 'en' ? 'Dismiss' : 'Kapat'}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {wingetAvailable && !wingetChecking && (wingetUpgrades.length > 0 || batchUpdating) && (
        <div className="winget-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 240 }}>
            <div className="update-banner-icon">
              {batchUpdating ? <RefreshCw size={16} className="spin" /> : <Package size={16} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-primary)' }}>
                {batchUpdating && batchProgress
                  ? `${t('wingetUpdatingBtn')} · ${batchProgress.completed}/${batchProgress.total} · ${batchProgress.activeName}`
                  : lang === 'en'
                    ? `${wingetUpgrades.length} app updates ready via Microsoft WinGet`
                    : `${wingetUpgrades.length} uygulama için yeni sürüm bulundu`}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {t('wingetBannerSub')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {!batchUpdating && filterMode !== 'updates' && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  setFilterMode('updates');
                  setSelectedCategory('all');
                }}
              >
                {lang === 'en' ? 'Show Updates' : 'Güncellemeleri Göster'}
              </button>
            )}
            {batchUpdating ? (
              <button
                className="btn btn-sm btn-danger"
                onClick={() => void window.kapsul.winget.cancel()}
              >
                <Square size={11} fill="currentColor" />
                {t('wingetCancelBatchBtn')}
              </button>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => void handleUpgradeAll()}>
                <Download size={13} />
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
          <div className="winget-banner uptodate" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 11, flex: 1, minWidth: 240 }}>
              <div className="update-banner-icon safe">
                <CheckCircle2 size={16} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-primary)' }}>
                  {lang === 'en' ? 'All applications are up to date' : 'Tüm uygulamalar güncel'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {lang === 'en'
                    ? 'Microsoft WinGet checked your installed packages and found no pending updates.'
                    : 'Microsoft WinGet kurulu paketleri taradı; bekleyen bir güncelleme bulunmadı.'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button className="btn btn-sm" onClick={() => void handleCheckWinget()}>
                <RefreshCw size={12} />
                {lang === 'en' ? 'Scan Again' : 'Tekrar Tara'}
              </button>
              <button
                className="icon-btn"
                onClick={() => setWingetBannerDismissed(true)}
                aria-label={lang === 'en' ? 'Dismiss' : 'Kapat'}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

      <div className="toolbar-row">
        <div className="segmented">
          <button
            className={filterMode === 'all' ? 'active' : ''}
            onClick={() => setFilterMode('all')}
          >
            <span>{t('filterAll')}</span>
            <span className="seg-count">{apps.length}</span>
          </button>
          {wingetAvailable && wingetUpgrades.length > 0 && (
            <button
              className={filterMode === 'updates' ? 'active' : ''}
              onClick={() => {
                setFilterMode('updates');
                setSelectedCategory('all');
              }}
            >
              <ArrowUpCircle size={13} />
              <span>{t('wingetFilterUpdates')}</span>
              <span className="seg-count">{appUpgradeMap.size}</span>
            </button>
          )}
          {unusedHeavySet.size > 0 && (
            <button
              className={filterMode === 'unused-heavy' ? 'active' : ''}
              onClick={() => {
                setFilterMode('unused-heavy');
                setSelectedCategory('all');
              }}
            >
              <span>{lang === 'en' ? 'Unused 500 MB+' : 'Kullanılmayan 500 MB+'}</span>
              <span className="seg-count">{unusedHeavySet.size}</span>
            </button>
          )}
          <button
            className={filterMode === 'games' ? 'active' : ''}
            onClick={() => {
              setFilterMode('games');
              setSelectedCategory('all');
            }}
          >
            <Gamepad2 size={13} />
            <span>{t('filterGamesOnly')}</span>
            <span className="seg-count">{gameCount}</span>
          </button>
          <button
            className={filterMode === 'favorites' ? 'active' : ''}
            onClick={() => setFilterMode('favorites')}
          >
            <Star size={13} />
            <span>{t('filterFavorites')}</span>
            <span className="seg-count">{apps.filter((a) => a.isFavorite).length}</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            className="text-input"
            style={{ width: 210 }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={lang === 'en' ? 'Filter apps...' : 'Uygulama filtrele...'}
          />
          <div className="segmented">
            <button
              className={viewMode === 'grouped' ? 'active' : ''}
              onClick={() => setViewMode('grouped')}
            >
              <Layers size={13} />
              {t('viewGrouped')}
            </button>
            <button
              className={viewMode === 'grid' ? 'active' : ''}
              onClick={() => setViewMode('grid')}
            >
              <Grid2x2 size={13} />
              {t('viewGrid')}
            </button>
          </div>
        </div>
      </div>

      <div className="category-rail">
        <button
          className={`cat-pill ${selectedCategory === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedCategory('all')}
        >
          <span>{t('allCategories')}</span>
          <span className="cat-count">{apps.length}</span>
        </button>
        {APP_CATEGORIES.map((cat) => {
          const count = scanResult?.stats.byCategory[cat.id] ?? 0;
          if (count === 0) return null;
          return (
            <button
              key={cat.id}
              className={`cat-pill ${selectedCategory === cat.id ? 'active' : ''}`}
              onClick={() => {
                setFilterMode('all');
                setSelectedCategory(cat.id);
              }}
            >
              <span className="cat-dot" style={{ background: cat.accent }} />
              <span>{catText[cat.id].shortLabel}</span>
              <span className="cat-count">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Unmatched WinGet packages (CLI / runtimes / SDKs not in GUI app cards) */}
      {wingetAvailable && unmatchedUpgrades.length > 0 && (filterMode === 'all' || filterMode === 'updates') && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Package size={16} color="var(--accent-primary)" />
              <h3>{t('wingetUnmatchedHeading')}</h3>
              <span className="nav-badge">{unmatchedUpgrades.length}</span>
            </div>
          </div>
          <div className="plan-table-wrap" style={{ maxHeight: 230 }}>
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
                      <td className="mono" style={{ color: 'var(--accent-primary-hover)', fontWeight: 600 }}>
                        {u.availableVersion}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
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

      {loading && apps.length === 0 ? (
        <div className="empty-state">
          <RefreshCw size={24} className="spin" />
          <div>{t('appsScanningMsg')}</div>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="empty-state">
          <div>{t('appsEmptyMsg')}</div>
        </div>
      ) : viewMode === 'grouped' && selectedCategory === 'all' ? (
        groupedByCategory.map(({ meta, text, items }) => (
          <section className="cat-section" key={meta.id}>
            <div className="cat-section-head">
              <div className="cat-section-title">
                <span className="cat-dot" style={{ background: meta.accent, width: 9, height: 9 }} />
                <h2>{text.label}</h2>
                <span className="nav-badge">{items.length}</span>
              </div>
              <span className="cat-section-desc">{text.description}</span>
            </div>
            <div className="apps-grid">{items.map(renderCard)}</div>
          </section>
        ))
      ) : (
        <div className="apps-grid">{filteredApps.map(renderCard)}</div>
      )}

      {/* Uninstall Confirmation Modal (Accessible Shared ConfirmModal) */}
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
              {uninstallTarget.publisher === 'Bilinmeyen Yayıncı' && lang === 'en'
                ? 'Unknown Publisher'
                : uninstallTarget.publisher}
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

      {/* Post-Uninstall Safe Leftover Scanner Modal (Never auto-deletes) */}
      {leftoverTarget && createPortal(
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!leftoverScanning && !cleaningLeftovers) {
              setLeftoverTarget(null);
              setLeftoverResult(null);
            }
          }}
        >
          <div className="modal-box" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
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
                  className="btn btn-primary"
                  disabled={leftoverScanning}
                  onClick={() => void handleScanLeftovers()}
                >
                  {leftoverScanning ? <RefreshCw size={13} className="spin" /> : <Search size={13} />}
                  {leftoverScanning ? t('leftoverScanningBtn') : t('leftoverScanBtn')}
                </button>
              ) : leftoverResult.candidates.length > 0 ? (
                <button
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
