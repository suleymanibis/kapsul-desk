import { useMemo, useState } from 'react';
import {
  FolderOpen,
  Gamepad2,
  Grid2x2,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Star,
} from 'lucide-react';
import type { AppCategoryId, AppScanResult, InstalledApp } from '@shared/types';
import { APP_CATEGORIES, CATEGORY_MAP } from '@shared/categories';
import { formatBytes, getInitials } from '../utils/format';

interface AppsViewProps {
  scanResult: AppScanResult | null;
  icons: Record<string, string>;
  loading: boolean;
  searchQuery: string;
  onRescan: () => void;
  onLaunch: (app: InstalledApp) => void;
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
  onOpenFolder,
  onChangeCategory,
  onToggleFavorite,
}: AppsViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<AppCategoryId | 'all'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const apps = scanResult?.apps ?? [];

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apps.filter((app) => {
      if (filterMode === 'games' && app.category !== 'games') return false;
      if (filterMode === 'favorites' && !app.isFavorite) return false;
      if (selectedCategory !== 'all' && app.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.publisher.toLowerCase().includes(q) ||
        CATEGORY_MAP[app.category].label.toLowerCase().includes(q) ||
        (app.platformBadge || '').toLowerCase().includes(q)
      );
    });
  }, [apps, filterMode, selectedCategory, searchQuery]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<AppCategoryId, InstalledApp[]>();
    for (const app of filteredApps) {
      const list = map.get(app.category) ?? [];
      list.push(app);
      map.set(app.category, list);
    }
    return APP_CATEGORIES.filter((cat) => (map.get(cat.id)?.length ?? 0) > 0).map((cat) => ({
      meta: cat,
      items: map.get(cat.id) ?? [],
    }));
  }, [filteredApps]);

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
              <span title={app.publisher}>{app.publisher}</span>
              {app.version && <span className="mono">v{app.version}</span>}
              {app.sizeBytes ? <span className="mono">{formatBytes(app.sizeBytes)}</span> : null}
            </div>
          </div>
          {app.platformBadge && <span className={`app-badge ${badgeClass}`}>{app.platformBadge}</span>}
        </div>

        <div className="app-card-foot">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span className="cat-dot" style={{ background: catMeta.accent }} />
            <select
              className="cat-select"
              value={app.category}
              title="Kategoriyi değiştir"
              onChange={(e) => onChangeCategory(app.id, e.target.value as AppCategoryId)}
            >
              {APP_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            {app.categoryOverridden && (
              <button
                className="icon-btn"
                title="Otomatik kategoriye sıfırla"
                onClick={() => onChangeCategory(app.id, null)}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>

          <div className="app-actions">
            <button
              className={`icon-btn ${app.isFavorite ? 'fav-active' : ''}`}
              title={app.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              onClick={() => onToggleFavorite(app.id)}
            >
              <Star size={14} fill={app.isFavorite ? 'currentColor' : 'none'} />
            </button>
            {(app.installLocation || (app.launchType !== 'uri' && app.launchType !== 'uwp' && app.launchTarget)) && (
              <button
                className="icon-btn"
                title="Kurulum klasörünü aç"
                onClick={() => onOpenFolder(app.installLocation || app.launchTarget)}
              >
                <FolderOpen size={14} />
              </button>
            )}
            <button
              className="btn btn-sm btn-primary"
              title="Uygulamayı başlat"
              onClick={() => onLaunch(app)}
              disabled={!app.launchTarget}
            >
              <Play size={12} fill="currentColor" />
              Aç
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
          <h1>Yüklü Uygulamalar &amp; Oyunlar</h1>
          <p>
            Bilgisayardaki tüm programlar, Steam/Epic/Riot oyunları ve Store uygulamaları otomatik taranır ve akıllı kategorilere ayrılır.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={onRescan} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {loading ? 'Taranıyor...' : 'Yeniden Tara'}
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">Toplam Uygulama</span>
          <span className="kpi-value">{scanResult?.stats.total ?? 0}</span>
          <span className="kpi-sub">
            {scanResult ? `${scanResult.durationMs} ms tarama` : 'Hazırlanıyor'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Geliştirme &amp; IDE</span>
          <span className="kpi-value" style={{ color: '#38bdf8' }}>
            {devCount}
          </span>
          <span className="kpi-sub">VS Code, IntelliJ, SDK ve araçlar</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Tarayıcılar</span>
          <span className="kpi-value" style={{ color: '#fb923c' }}>
            {browserCount}
          </span>
          <span className="kpi-sub">Geliştirme araçlarından ayrı grup</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Oyunlar</span>
          <span className="kpi-value" style={{ color: '#f43f5e' }}>
            {gameCount}
          </span>
          <span className="kpi-sub">Steam, Epic, Riot ve PC oyunları</span>
        </div>
      </div>

      <div className="toolbar-row">
        <div className="segmented">
          <button
            className={filterMode === 'all' ? 'active' : ''}
            onClick={() => setFilterMode('all')}
          >
            Tümü ({apps.length})
          </button>
          <button
            className={filterMode === 'games' ? 'active' : ''}
            onClick={() => {
              setFilterMode('games');
              setSelectedCategory('all');
            }}
          >
            <Gamepad2 size={13} />
            Sadece Oyunlar ({gameCount})
          </button>
          <button
            className={filterMode === 'favorites' ? 'active' : ''}
            onClick={() => setFilterMode('favorites')}
          >
            <Star size={13} />
            Favoriler ({apps.filter((a) => a.isFavorite).length})
          </button>
        </div>

        <div className="segmented">
          <button
            className={viewMode === 'grouped' ? 'active' : ''}
            onClick={() => setViewMode('grouped')}
          >
            <Layers size={13} />
            Kategorili
          </button>
          <button
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => setViewMode('grid')}
          >
            <Grid2x2 size={13} />
            Düz Izgara
          </button>
        </div>
      </div>

      <div className="category-rail">
        <button
          className={`cat-pill ${selectedCategory === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedCategory('all')}
        >
          <span>Tüm Kategoriler</span>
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
              <span>{cat.shortLabel}</span>
              <span className="cat-count">{count}</span>
            </button>
          );
        })}
      </div>

      {loading && apps.length === 0 ? (
        <div className="empty-state">
          <RefreshCw size={24} className="spin" />
          <div>Yüklü uygulamalar, Başlat Menüsü, Registry, Steam ve Epic kütüphaneleri taranıyor...</div>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="empty-state">
          <div>Arama veya filtre kriterine uyan uygulama bulunamadı.</div>
        </div>
      ) : viewMode === 'grouped' && selectedCategory === 'all' ? (
        groupedByCategory.map(({ meta, items }) => (
          <section className="cat-section" key={meta.id}>
            <div className="cat-section-head">
              <div className="cat-section-title">
                <span className="cat-dot" style={{ background: meta.accent, width: 9, height: 9 }} />
                <h2>{meta.label}</h2>
                <span className="nav-badge">{items.length}</span>
              </div>
              <span className="cat-section-desc">{meta.description}</span>
            </div>
            <div className="apps-grid">{items.map(renderCard)}</div>
          </section>
        ))
      ) : (
        <div className="apps-grid">{filteredApps.map(renderCard)}</div>
      )}
    </div>
  );
}
