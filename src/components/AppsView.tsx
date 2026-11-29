import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FolderOpen,
  Gamepad2,
  Grid2x2,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import type { AppCategoryId, AppScanResult, InstalledApp, SystemCriticalReasonKey } from '@shared/types';
import { APP_CATEGORIES, CATEGORY_MAP } from '@shared/categories';
import { CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes, getInitials } from '../utils/format';

interface AppsViewProps {
  scanResult: AppScanResult | null;
  icons: Record<string, string>;
  loading: boolean;
  searchQuery: string;
  onRescan: () => void;
  onLaunch: (app: InstalledApp) => void;
  onUninstall: (app: InstalledApp) => Promise<void>;
  onOpenFolder: (targetPath: string) => void;
  onChangeCategory: (appId: string, category: AppCategoryId | null) => void;
  onToggleFavorite: (appId: string) => void;
}

type ViewMode = 'grouped' | 'grid';
type FilterMode = 'all' | 'games' | 'favorites';

export function AppsView({
  scanResult,
  icons,
  loading,
  searchQuery,
  onRescan,
  onLaunch,
  onUninstall,
  onOpenFolder,
  onChangeCategory,
  onToggleFavorite,
}: AppsViewProps) {
  const { lang, t } = useI18n();
  const catText = CATEGORY_I18N[lang];
  const [selectedCategory, setSelectedCategory] = useState<AppCategoryId | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [uninstallTarget, setUninstallTarget] = useState<InstalledApp | null>(null);
  const [riskAck, setRiskAck] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);

  useEffect(() => {
    if (!uninstallTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uninstalling) setUninstallTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [uninstallTarget, uninstalling]);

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

  const confirmUninstall = async () => {
    if (!uninstallTarget) return;
    setUninstalling(true);
    try {
      await onUninstall(uninstallTarget);
      setUninstallTarget(null);
      setRiskAck(false);
    } finally {
      setUninstalling(false);
    }
  };

  const apps = scanResult?.apps ?? [];

  const filteredApps = useMemo(() => {
    const norm = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
    const q = norm(searchQuery.trim());
    return apps.filter((app) => {
      if (filterMode === 'games' && app.category !== 'games') return false;
      if (filterMode === 'favorites' && !app.isFavorite) return false;
      if (selectedCategory !== 'all' && app.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        norm(app.name).includes(q) ||
        norm(app.publisher).includes(q) ||
        norm(catText[app.category].label).includes(q) ||
        norm(app.platformBadge || '').includes(q)
      );
    });
  }, [apps, filterMode, selectedCategory, searchQuery, catText]);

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
      <article className="app-card" key={app.id}>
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

        <div className="app-card-foot">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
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
              className="btn btn-sm btn-primary"
              title={t('launchTitle')}
              onClick={() => onLaunch(app)}
              disabled={!app.launchTarget}
            >
              <Play size={12} fill="currentColor" />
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
          <span className="kpi-value" style={{ color: '#38bdf8' }}>
            {devCount}
          </span>
          <span className="kpi-sub">{t('kpiDevSub')}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{catText.browsers.label}</span>
          <span className="kpi-value" style={{ color: '#fb923c' }}>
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

      <div className="toolbar-row">
        <div className="segmented">
          <button
            className={filterMode === 'all' ? 'active' : ''}
            onClick={() => setFilterMode('all')}
          >
            {t('filterAll')} ({apps.length})
          </button>
          <button
            className={filterMode === 'games' ? 'active' : ''}
            onClick={() => {
              setFilterMode('games');
              setSelectedCategory('all');
            }}
          >
            <Gamepad2 size={13} />
            {t('filterGamesOnly')} ({gameCount})
          </button>
          <button
            className={filterMode === 'favorites' ? 'active' : ''}
            onClick={() => setFilterMode('favorites')}
          >
            <Star size={13} />
            {t('filterFavorites')} ({apps.filter((a) => a.isFavorite).length})
          </button>
        </div>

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

      {uninstallTarget && (
        <div className="modal-backdrop" onClick={() => !uninstalling && setUninstallTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
              <AlertTriangle
                size={20}
                color={
                  uninstallTarget.systemCriticalLevel === 'critical'
                    ? 'var(--status-danger)'
                    : 'var(--accent-amber)'
                }
              />
              <h3 style={{ margin: 0 }}>{t('modalUninstallTitle')}</h3>
            </div>

            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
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
                style={{ marginBottom: 14 }}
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
              <label className="toggle-label" style={{ marginBottom: 14, color: 'var(--ink-primary)' }}>
                <input
                  type="checkbox"
                  checked={riskAck}
                  onChange={(e) => setRiskAck(e.target.checked)}
                />
                {t('confirmRiskCheckbox')}
              </label>
            )}

            <div className="modal-actions">
              <button className="btn" disabled={uninstalling} onClick={() => setUninstallTarget(null)}>
                {t('cancelBtn')}
              </button>
              <button
                className="btn btn-danger"
                disabled={
                  uninstalling ||
                  (uninstallTarget.systemCriticalLevel === 'critical' && !riskAck)
                }
                onClick={confirmUninstall}
              >
                <Trash2 size={13} />
                {uninstalling ? t('uninstallingBtn') : t('confirmUninstallBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
