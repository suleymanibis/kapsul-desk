import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpCircle,
  ArrowUpDown,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  Gamepad2,
  Grid2x2,
  HardDrive,
  List,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Star,
  Tag,
  Terminal,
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

type ViewMode = 'list' | 'grid';
type FilterMode = 'all' | 'games' | 'favorites' | 'updates' | 'unused-heavy';
type SortMode = 'default' | 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc';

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
  const isEn = lang === 'en';
  const catText = CATEGORY_I18N[lang];
  const [selectedCategory, setSelectedCategory] = useState<AppCategoryId | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCatAppId, setEditingCatAppId] = useState<string | null>(null);
  const [detailAppId, setDetailAppId] = useState<string | null>(null);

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
          isEn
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
          isEn
            ? `Updated ${item.name} to ${item.availableVersion}.`
            : `${item.name} ${item.availableVersion} sürümüne güncellendi.`
        );
        onRescan();
      } else {
        onToast(
          res.message ||
            (isEn ? `Could not update ${item.name}.` : `${item.name} güncellenemedi.`),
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
        isEn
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
          isEn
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
      onToast(isEn ? 'Path copied to clipboard.' : 'Yol panoya kopyalandı.');
    } catch {
      onToast(isEn ? 'Could not copy path.' : 'Yol kopyalanamadı.', true);
    }
  };

  const formatLaunchTypeLabel = (lt: InstalledApp['launchType']): string => {
    switch (lt) {
      case 'exe':
        return isEn ? 'Executable (.exe)' : 'Uygulama (.exe)';
      case 'lnk':
        return isEn ? 'Shortcut (.lnk)' : 'Kısayol (.lnk)';
      case 'uwp':
        return 'Microsoft Store (UWP)';
      case 'uri':
        return isEn ? 'Protocol (URI)' : 'Protokol (URI)';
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
        return isEn ? 'Start Menu' : 'Başlat Menüsü';
      case 'registry':
        return isEn ? 'Windows Registry' : 'Kayıt Defteri';
      case 'uwp':
        return 'Microsoft Store';
      case 'desktop':
        return isEn ? 'Desktop' : 'Masaüstü';
      default:
        return src;
    }
  };

  const apps = scanResult?.apps ?? [];
  const detailApp = useMemo(
    () => (detailAppId ? apps.find((a) => a.id === detailAppId) ?? null : null),
    [apps, detailAppId]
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

  const filteredApps = useMemo(() => {
    const q = normalizeTurkishSearch(searchQuery.trim());
    const list = apps.filter((app) => {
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
    const locale = lang === 'tr' ? 'tr' : 'en';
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
        // Keep unknown/0-byte apps cleanly at the bottom when sorting smallest-first
        if (sa === 0 && sb > 0) return 1;
        if (sb === 0 && sa > 0) return -1;
        if (sa !== sb) return sa - sb;
        return byName(a, b);
      }
      const aUp = appUpgradeMap.has(a.id) ? 1 : 0;
      const bUp = appUpgradeMap.has(b.id) ? 1 : 0;
      if (aUp !== bUp) return bUp - aUp;
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      return byName(a, b);
    });
  }, [apps, filterMode, selectedCategory, searchQuery, catText, appUpgradeMap, unusedHeavySet, lang, sortMode]);

  const gameCount = scanResult?.stats.games ?? 0;
  const favCount = useMemo(() => apps.filter((a) => a.isFavorite).length, [apps]);
  const availableCategories = useMemo(
    () => APP_CATEGORIES.filter((cat) => (scanResult?.stats.byCategory[cat.id] ?? 0) > 0),
    [scanResult]
  );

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

  const renderListRow = (app: InstalledApp) => {
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const isUpdatingThis = upgrade
      ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id
      : false;
    const publisherDisplay =
      app.publisher === 'Bilinmeyen Yayıncı' && isEn ? 'Unknown Publisher' : app.publisher;
    const hasFolder = Boolean(
      app.installLocation || (app.launchType !== 'uri' && app.launchType !== 'uwp' && app.launchTarget)
    );

    return (
      <div
        className={`app-row clickable ${upgrade ? 'has-update' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        onClick={() => setDetailAppId(app.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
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
            {app.platformBadge && (
              <span className="app-badge">{app.platformBadge}</span>
            )}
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
            {app.sizeBytes ? <span className="mono">{formatBytes(app.sizeBytes)}</span> : null}
          </div>
        </div>

        <div className="app-row-cat" onClick={(e) => e.stopPropagation()}>
          {renderCategoryControl(app)}
        </div>

        <div className="app-row-actions" onClick={(e) => e.stopPropagation()}>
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
            title={app.isFavorite ? t('removeFavTitle') : t('addFavTitle')}
            onClick={() => onToggleFavorite(app.id)}
          >
            <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
          </button>

          {hasFolder && (
            <button
              type="button"
              className="icon-btn app-row-subtle-btn"
              title={t('openFolderTitle')}
              onClick={() => onOpenFolder(app.installLocation || app.launchTarget)}
            >
              <FolderOpen size={14} />
            </button>
          )}

          <button
            type="button"
            className="icon-btn app-row-subtle-btn"
            title={t('uninstallTitle')}
            onClick={() => {
              setRiskAck(false);
              setUninstallTarget(app);
            }}
          >
            <Trash2 size={14} />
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
        </div>
      </div>
    );
  };

  const renderGridCard = (app: InstalledApp) => {
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const isUpdatingThis = upgrade
      ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id
      : false;
    const publisherDisplay =
      app.publisher === 'Bilinmeyen Yayıncı' && isEn ? 'Unknown Publisher' : app.publisher;
    const hasFolder = Boolean(
      app.installLocation || (app.launchType !== 'uri' && app.launchType !== 'uwp' && app.launchTarget)
    );

    return (
      <article
        className={`app-card-v2 clickable ${upgrade ? 'has-update' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        onClick={() => setDetailAppId(app.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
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
          >
            <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        {upgrade && (
          <div className="winget-update-row" onClick={(e) => e.stopPropagation()}>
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

        <div className="app-card-v2-foot" onClick={(e) => e.stopPropagation()}>
          {renderCategoryControl(app)}
          <div className="app-actions">
            {hasFolder && (
              <button
                type="button"
                className="icon-btn"
                title={t('openFolderTitle')}
                onClick={() => onOpenFolder(app.installLocation || app.launchTarget)}
              >
                <FolderOpen size={13} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              title={t('uninstallTitle')}
              onClick={() => {
                setRiskAck(false);
                setUninstallTarget(app);
              }}
            >
              <Trash2 size={13} />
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
              <strong className="mono">{apps.length}</strong> {isEn ? 'apps' : 'uygulama'}
            </span>
            <span className="inline-stats-sep">·</span>
            <span>
              <strong className="mono">{gameCount}</strong> {isEn ? 'games' : 'oyun'}
            </span>
            {favCount > 0 && (
              <>
                <span className="inline-stats-sep">·</span>
                <span>
                  <strong className="mono">{favCount}</strong> {isEn ? 'favorites' : 'favori'}
                </span>
              </>
            )}
            {wingetUpgrades.length > 0 && (
              <>
                <span className="inline-stats-sep">·</span>
                <span style={{ color: 'var(--ink-primary)' }}>
                  <strong className="mono">{wingetUpgrades.length}</strong>{' '}
                  {isEn ? 'updates ready' : 'güncelleme hazır'}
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
          <span>
            {isEn
              ? 'Checking installed packages with Microsoft WinGet...'
              : 'Kurulu paketler Microsoft WinGet ile kontrol ediliyor...'}
          </span>
        </div>
      )}

      {wingetAvailable && !wingetChecking && wingetError && !wingetBannerDismissed && (
        <div className="winget-strip error" role="alert">
          <ShieldAlert size={14} color="var(--status-danger)" />
          <span style={{ flex: 1 }}>{wingetError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void handleCheckWinget()}>
            {isEn ? 'Retry' : 'Tekrar Dene'}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setWingetBannerDismissed(true)}
            aria-label={isEn ? 'Dismiss' : 'Kapat'}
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
              : isEn
                ? `${wingetUpgrades.length} app updates available via WinGet`
                : `WinGet ile ${wingetUpgrades.length} uygulama güncellenebilir`}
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
                {isEn ? 'Filter' : 'Göster'}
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
            <span style={{ flex: 1 }}>
              {isEn ? 'All installed packages are up to date.' : 'Tüm uygulamalar güncel.'}
            </span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={() => setWingetBannerDismissed(true)}
              aria-label={isEn ? 'Dismiss' : 'Kapat'}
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
            <span className="seg-count">{apps.length}</span>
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
          {unusedHeavySet.size > 0 && (
            <button
              type="button"
              className={filterMode === 'unused-heavy' ? 'active' : ''}
              onClick={() => {
                setFilterMode('unused-heavy');
                setSelectedCategory('all');
              }}
            >
              <span>{isEn ? 'Unused 500 MB+' : 'Kullanılmayan'}</span>
              <span className="seg-count">{unusedHeavySet.size}</span>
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
            <span>{t('filterFavorites')}</span>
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
              placeholder={isEn ? 'Search apps...' : 'Uygulama ara...'}
            />
            {searchQuery && (
              <button
                type="button"
                className="apps-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label={isEn ? 'Clear search' : 'Temizle'}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <select
            className="text-input apps-cat-filter"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as AppCategoryId | 'all')}
            aria-label={isEn ? 'Filter by category' : 'Kategoriye göre filtrele'}
          >
            <option value="all">{t('allCategories')}</option>
            {availableCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {catText[cat.id].shortLabel} ({scanResult?.stats.byCategory[cat.id] ?? 0})
              </option>
            ))}
          </select>

          <div className="apps-sort-wrap">
            <ArrowUpDown size={12} className="apps-sort-ico" aria-hidden="true" />
            <select
              className="text-input apps-sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label={isEn ? 'Sort applications' : 'Uygulamaları sırala'}
            >
              <option value="default">{isEn ? 'Sort: Recommended' : 'Sırala: Önerilen'}</option>
              <option value="name-asc">{isEn ? 'Name (A–Z)' : 'Ad (A–Z)'}</option>
              <option value="name-desc">{isEn ? 'Name (Z–A)' : 'Ad (Z–A)'}</option>
              <option value="size-desc">{isEn ? 'Size (Largest)' : 'Boyut (Büyük → Küçük)'}</option>
              <option value="size-asc">{isEn ? 'Size (Smallest)' : 'Boyut (Küçük → Büyük)'}</option>
            </select>
          </div>

          <div className="segmented apps-view-switch">
            <button
              type="button"
              className={viewMode === 'list' ? 'active' : ''}
              onClick={() => setViewMode('list')}
              title={isEn ? 'List view' : 'Liste görünümü'}
            >
              <List size={13} />
            </button>
            <button
              type="button"
              className={viewMode === 'grid' ? 'active' : ''}
              onClick={() => setViewMode('grid')}
              title={isEn ? 'Grid view' : 'Izgara görünümü'}
            >
              <Grid2x2 size={13} />
            </button>
          </div>
        </div>
      </div>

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
              {isEn ? 'Reset Filters' : 'Filtreleri Sıfırla'}
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        <div className="apps-list-shell">{filteredApps.map(renderListRow)}</div>
      ) : (
        <div className="apps-grid-v2">{filteredApps.map(renderGridCard)}</div>
      )}

      {/* Application Details Inspector Modal */}
      {detailApp &&
        createPortal(
          (() => {
            const detailIcon = icons[detailApp.id];
            const detailUpgrade = appUpgradeMap.get(detailApp.id);
            const isUpdatingDetail = detailUpgrade
              ? upgradingIds.has(detailUpgrade.id) || batchProgress?.activeId === detailUpgrade.id
              : false;
            const detailPublisher =
              detailApp.publisher === 'Bilinmeyen Yayıncı' && isEn
                ? 'Unknown Publisher'
                : detailApp.publisher;
            const detailFolderPath =
              detailApp.installLocation ||
              (detailApp.launchType !== 'uri' && detailApp.launchType !== 'uwp' && detailApp.launchTarget
                ? detailApp.launchTarget
                : '');
            const catMeta = CATEGORY_MAP[detailApp.category] ?? APP_CATEGORIES[0];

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
                        aria-label={isEn ? 'Close' : 'Kapat'}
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
                        {isEn ? 'Open Folder' : 'Klasörü Aç'}
                      </button>
                    )}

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
                      {isEn ? 'Scan Leftovers' : 'Artıkları Tara'}
                    </button>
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
                        {isEn ? 'Version' : 'Sürüm'}
                      </span>
                      <strong className="mono">
                        {detailApp.version ? `v${detailApp.version}` : '—'}
                      </strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <HardDrive size={11} />
                        {isEn ? 'Disk Size' : 'Disk Boyutu'}
                      </span>
                      <strong className="mono">
                        {detailApp.sizeBytes ? formatBytes(detailApp.sizeBytes) : '—'}
                      </strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Terminal size={11} />
                        {isEn ? 'Launch Type' : 'Başlatma Türü'}
                      </span>
                      <strong>{formatLaunchTypeLabel(detailApp.launchType)}</strong>
                    </div>

                    <div className="app-detail-cell">
                      <span className="app-detail-label">
                        <Package size={11} />
                        {isEn ? 'Source' : 'Kaynak'}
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
                        {isEn ? 'Category' : 'Kategori'}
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
                          <span className="app-detail-path-label">
                            {isEn ? 'Install Location' : 'Kurulum Konumu'}
                          </span>
                          <div className="app-detail-path-val">
                            <span className="mono" title={detailApp.installLocation}>
                              {detailApp.installLocation}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title={isEn ? 'Copy path' : 'Yolu kopyala'}
                              onClick={() => void copyPathToClipboard(detailApp.installLocation!)}
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                      {detailApp.launchTarget && (
                        <div className="app-detail-path-row">
                          <span className="app-detail-path-label">
                            {isEn ? 'Launch Target' : 'Başlatma Hedefi'}
                          </span>
                          <div className="app-detail-path-val">
                            <span className="mono" title={detailApp.launchTarget}>
                              {detailApp.launchTarget}
                            </span>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title={isEn ? 'Copy path' : 'Yolu kopyala'}
                              onClick={() => void copyPathToClipboard(detailApp.launchTarget)}
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer with Remove from Computer */}
                  <div className="app-detail-foot">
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
                      {isEn ? 'Remove from Computer' : 'Bilgisayardan Kaldır'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setDetailAppId(null)}
                    >
                      {isEn ? 'Close' : 'Kapat'}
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
              {uninstallTarget.publisher === 'Bilinmeyen Yayıncı' && isEn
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
