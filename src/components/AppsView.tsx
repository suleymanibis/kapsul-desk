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
import { CATEGORY_I18N, useI18n } from '../i18n';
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
  const isEn = lang !== 'tr';
  const catText = CATEGORY_I18N[lang];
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

  const formatInstallDate = (isoDate?: string): string => {
    if (!isoDate) return '—';
    const d = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(isEn ? 'en-US' : 'tr-TR', {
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
      <div>{isEn ? 'Application' : 'Uygulama'}</div>
      <div>{isEn ? 'Category' : 'Kategori'}</div>
      <div className="apps-col-right">{isEn ? 'Size' : 'Boyut'}</div>
      <div className="apps-col-right">{isEn ? 'Last Used' : 'Son Kullanım'}</div>
      <div className="apps-col-right">{isEn ? 'Actions' : 'İşlemler'}</div>
    </div>
  );

  const renderListRow = (app: InstalledApp) => {
    const iconSrc = icons[app.id];
    const upgrade = appUpgradeMap.get(app.id);
    const usage = appUsageMap.get(app.id);
    const isUpdatingThis = upgrade
      ? upgradingIds.has(upgrade.id) || batchProgress?.activeId === upgrade.id
      : false;
    const publisherDisplay =
      app.publisher === 'Bilinmeyen Yayıncı' && isEn ? 'Unknown Publisher' : app.publisher;
    const lastUsedText = usage?.lastSeenAt ? formatRelativeTime(usage.lastSeenAt, lang) : '';
    const lastUsedTitle =
      usage && usage.activeSeconds > 0
        ? isEn
          ? `Tracked foreground usage: ${formatDuration(usage.activeSeconds, 'en')}`
          : `Takip edilen ön plan kullanımı: ${formatDuration(usage.activeSeconds, 'tr')}`
        : undefined;
    const menuOpenForRow = openMenu?.appId === app.id;

    return (
      <div
        className={`app-row clickable ${upgrade ? 'has-update' : ''} ${menuOpenForRow ? 'menu-open' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        title={isEn ? 'Click for details · Double-click to open' : 'Detaylar için tıkla · Açmak için çift tıkla'}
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
              {isEn ? 'Active now' : 'Şu an açık'}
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
            title={app.isFavorite ? (isEn ? 'Unpin' : 'Sabitlemeyi kaldır') : isEn ? 'Pin to top' : 'Üste sabitle'}
            aria-label={app.isFavorite ? (isEn ? 'Unpin' : 'Sabitlemeyi kaldır') : isEn ? 'Pin to top' : 'Üste sabitle'}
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
            title={isEn ? 'More actions' : 'Diğer işlemler'}
            aria-label={isEn ? 'More actions' : 'Diğer işlemler'}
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
    const publisherDisplay =
      app.publisher === 'Bilinmeyen Yayıncı' && isEn ? 'Unknown Publisher' : app.publisher;
    const menuOpenForCard = openMenu?.appId === app.id;

    return (
      <article
        className={`app-card-v2 clickable ${upgrade ? 'has-update' : ''}`}
        key={app.id}
        role="button"
        tabIndex={0}
        title={isEn ? 'Click for details · Double-click to open' : 'Detaylar için tıkla · Açmak için çift tıkla'}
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
              title={isEn ? 'More actions' : 'Diğer işlemler'}
              aria-label={isEn ? 'More actions' : 'Diğer işlemler'}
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
              <strong className="mono">{visiblePool.length}</strong> {isEn ? 'apps' : 'uygulama'}
            </span>
            <span className="inline-stats-sep">·</span>
            <span>
              <strong className="mono">{gameCount}</strong> {isEn ? 'games' : 'oyun'}
            </span>
            {favCount > 0 && (
              <>
                <span className="inline-stats-sep">·</span>
                <span>
                  <strong className="mono">{favCount}</strong> {isEn ? 'pinned' : 'sabitlenen'}
                </span>
              </>
            )}
            {systemComponentIds.size > 0 && !showSystemComponents && (
              <>
                <span className="inline-stats-sep">·</span>
                <span className="apps-hidden-sys-note">
                  {isEn
                    ? `${systemComponentIds.size} system components hidden`
                    : `${systemComponentIds.size} sistem bileşeni gizli`}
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
              title={
                isEn
                  ? 'Not opened in the last 60 days and larger than 500 MB'
                  : 'Son 60 gündür açılmamış ve 500 MB üstü uygulamalar'
              }
              onClick={() => {
                setFilterMode('unused-heavy');
                setSelectedCategory('all');
              }}
            >
              <span>{isEn ? 'Not opened in 60+ days' : '60+ gündür açılmayan'}</span>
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
            <span>{isEn ? 'Pinned' : 'Sabitlenenler'}</span>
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
              aria-label={isEn ? 'Sort applications' : 'Uygulamaları sırala'}
            >
              <option value="most-used">
                {isEn ? 'Most Frequently Used' : 'En Sık Kullanılan'}
              </option>
              <option value="recently-opened">
                {isEn ? 'Recently Opened' : 'Son Açılan'}
              </option>
              <option value="recently-installed">
                {isEn ? 'Recently Installed' : 'Son Kurulan'}
              </option>
              <option value="size-desc">{isEn ? 'Size: Largest' : 'Boyut: En Büyük'}</option>
              <option value="size-asc">{isEn ? 'Size: Smallest' : 'Boyut: En Küçük'}</option>
              <option value="name-asc">{isEn ? 'Name: A–Z' : 'Ad: A–Z'}</option>
              <option value="name-desc">{isEn ? 'Name: Z–A' : 'Ad: Z–A'}</option>
            </select>
          </div>

          {systemComponentIds.size > 0 && (
            <button
              type="button"
              className={`btn btn-sm apps-sys-toggle ${showSystemComponents ? 'active' : ''}`}
              title={
                isEn
                  ? 'Show or hide built-in Windows tools such as Administrative Tools, Character Map, and Settings'
                  : 'Yönetimsel Araçlar, Karakter Eşlem ve Ayarlar gibi yerleşik Windows bileşenlerini göster veya gizle'
              }
              onClick={() => setShowSystemComponents((v) => !v)}
            >
              <SlidersHorizontal size={12} />
              <span>{isEn ? 'System components' : 'Sistem bileşenleri'}</span>
              <span className="seg-count">{systemComponentIds.size}</span>
            </button>
          )}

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

      {/* Transparent criteria note when Unused filter is active */}
      {filterMode === 'unused-heavy' && (
        <div className="apps-criteria-note">
          <Info size={13} />
          <span>
            {isEn
              ? 'Showing apps over 500 MB with no recorded launch in the last 60 days. Not all infrequent apps are unnecessary—review before uninstalling.'
              : 'Son 60 gündür açıldığı kaydedilmeyen ve 500 MB üstündeki uygulamalar listeleniyor. Seyrek kullanılan her uygulama gereksiz değildir; kaldırmadan önce kontrol et.'}
          </span>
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
                {isEn ? 'Reset Filters' : 'Filtreleri Sıfırla'}
              </button>
            )}
            {!showSystemComponents && systemComponentIds.size > 0 && searchQuery.trim().length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-soft"
                onClick={() => setShowSystemComponents(true)}
              >
                {isEn ? 'Show system components' : 'Sistem bileşenlerini göster'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="apps-sections-stack">
          {/* Dedicated Pinned / Favorites Section */}
          {pinnedApps.length > 0 && (
            <section className="apps-section" aria-label={isEn ? 'Pinned applications' : 'Sabitlenen uygulamalar'}>
              <div className="apps-section-head">
                <Pin size={12} />
                <span>{isEn ? 'Pinned' : 'Sabitlenenler'}</span>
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
            <section className="apps-section" aria-label={isEn ? 'Applications' : 'Uygulamalar'}>
              {pinnedApps.length > 0 && (
                <div className="apps-section-head">
                  <span>
                    {filterMode === 'games'
                      ? isEn
                        ? 'All Games'
                        : 'Tüm Oyunlar'
                      : isEn
                        ? 'All Applications'
                        : 'Tüm Uygulamalar'}
                  </span>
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
                  <span>{isEn ? 'Details' : 'Detaylar'}</span>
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
                    <span>{isEn ? 'File Location' : 'Dosya Konumu'}</span>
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
                      <span>{isEn ? 'Uninstall' : 'Kaldır'}</span>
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
                        {isEn ? 'File Location' : 'Dosya Konumu'}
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
                        {isEn ? 'Scan Leftovers' : 'Artıkları Tara'}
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
                        <Clock size={11} />
                        {isEn ? 'Last Used' : 'Son Kullanım'}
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
                        {isEn ? 'Installed' : 'Kurulum Tarihi'}
                      </span>
                      <strong>{formatInstallDate(detailApp.installDate)}</strong>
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

                  {/* Footer — Uninstall strictly omitted for System Critical items */}
                  <div className="app-detail-foot">
                    {isCritical ? (
                      <span className="app-detail-protected">
                        <ShieldCheck size={13} />
                        {isEn ? 'Protected system component' : 'Korumalı sistem bileşeni'}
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
                        {isEn ? 'Uninstall' : 'Kaldır'}
                      </button>
                    )}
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
