import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Folder,
  History,
  Image as ImageIcon,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  DesktopZoneDef,
  DesktopZoneSnapshot,
  LiveDesktopState,
  ZoneLayoutPlan,
  ZonePatternId,
  ZoneVisualStyle,
  ZoneWallpaperTheme,
} from '@shared/types';
import { ZONE_PATTERNS } from '@shared/zonePatterns';
import { formatRelativeTime } from '../utils/format';

interface DesktopZonesStudioProps {
  onToast: (msg: string, isError?: boolean) => void;
}

const ACCENT_SWATCHES = ['#38bdf8', '#f59e0b', '#f43f5e', '#34d399', '#e879f9', '#fb923c', '#a3a8b8'];

const THEMES: Array<{ id: ZoneWallpaperTheme; label: string }> = [
  { id: 'current-wallpaper', label: 'Mevcut Duvar Kağıdım' },
  { id: 'obsidian-grid', label: 'Obsidyen Izgara' },
  { id: 'midnight-slate', label: 'Gece Slate' },
  { id: 'amber-studio', label: 'Amber Stüdyo' },
  { id: 'custom-image', label: 'Özel Görsel' },
];

export function DesktopZonesStudio({ onToast }: DesktopZonesStudioProps) {
  const [liveState, setLiveState] = useState<LiveDesktopState | null>(null);
  const [iconImages, setIconImages] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const [patternId, setPatternId] = useState<ZonePatternId>('command-quad');
  const [zones, setZones] = useState<DesktopZoneDef[]>(() =>
    ZONE_PATTERNS[0].zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }))
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string>(ZONE_PATTERNS[0].zones[0].id);
  const [manualOverrides, setManualOverrides] = useState<Record<string, string>>({});

  const [style, setStyle] = useState<ZoneVisualStyle>({
    theme: 'current-wallpaper',
    panelOpacity: 0.72,
    showSubtitles: true,
    showGridOverlay: true,
    applyWallpaper: true,
    applyIconPositions: true,
  });
  const [customPreviewUrl, setCustomPreviewUrl] = useState<string | null>(null);

  const [plan, setPlan] = useState<ZoneLayoutPlan | null>(null);
  const [snapshots, setSnapshots] = useState<DesktopZoneSnapshot[]>([]);
  const [applying, setApplying] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadDesktopAndSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const [st, snaps] = await Promise.all([
        window.kapsul.zones.readState(),
        window.kapsul.zones.snapshots(),
      ]);
      setLiveState(st);
      setSnapshots(snaps);

      // Extract native icons for real desktop file/shortcut entries
      const iconReq = st.icons
        .filter((i) => i.parsingPath && !i.isSystemIcon)
        .map((i) => ({ id: i.parsingPath, iconPath: i.parsingPath }));
      if (iconReq.length > 0) {
        const imgs = await window.kapsul.apps.getIcons(iconReq);
        setIconImages(imgs);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Canlı masaüstü durumu okunamadı.', true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadDesktopAndSnapshots();
  }, [loadDesktopAndSnapshots]);

  // Recompute pixel placement plan live whenever state, zones, or overrides change
  useEffect(() => {
    if (!liveState) return;
    window.kapsul.zones
      .plan({
        state: {
          workArea: liveState.workArea,
          dpi: liveState.dpi,
          spacing: liveState.spacing,
          icons: liveState.icons,
        },
        zones,
        manualOverrides,
      })
      .then(setPlan)
      .catch(() => {});
  }, [liveState, zones, manualOverrides]);

  const handleSelectPattern = (id: ZonePatternId) => {
    const found = ZONE_PATTERNS.find((p) => p.id === id);
    if (!found) return;
    setPatternId(id);
    const cloned = found.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }));
    setZones(cloned);
    setSelectedZoneId(cloned[0]?.id ?? '');
    setManualOverrides({});
  };

  const handlePickCustomImage = async () => {
    const res = await window.kapsul.zones.pickImage();
    if (!res) return;
    setCustomPreviewUrl(res.previewDataUrl);
    setStyle((prev) => ({ ...prev, theme: 'custom-image', customImagePath: res.path }));
  };

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) ?? zones[0],
    [zones, selectedZoneId]
  );

  const updateSelectedZone = (patch: Partial<DesktopZoneDef>) => {
    setZones((prev) => prev.map((z) => (z.id === selectedZone.id ? { ...z, ...patch } : z)));
  };

  const handleApply = async () => {
    if (!liveState || !plan) return;
    setConfirmOpen(false);
    setApplying(true);
    try {
      const patMeta = ZONE_PATTERNS.find((p) => p.id === patternId);
      const res = await window.kapsul.zones.apply({
        label: `Görsel Bölgeler: ${patMeta?.name ?? 'Özel Düzen'}`,
        zones,
        style,
        manualOverrides,
      });
      await loadDesktopAndSnapshots();
      onToast(
        `${res.positionedCount} masaüstü ikonu bölgelere yerleştirildi${
          res.wallpaperPath ? ' ve bölge arkaplanı uygulandı' : ''
        }.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bölge düzeni uygulanamadı.', true);
    } finally {
      setApplying(false);
    }
  };

  const handleRestore = async (snapshotId: string) => {
    setRestoringId(snapshotId);
    try {
      const res = await window.kapsul.zones.restore(snapshotId);
      await loadDesktopAndSnapshots();
      onToast(
        `Eski masaüstü geri yüklendi (${res.restoredIcons} ikon${
          res.restoredWallpaper ? ' + orijinal duvar kağıdı' : ''
        }).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Geri yükleme başarısız.', true);
    } finally {
      setRestoringId(null);
    }
  };

  const monitorBgStyle = useMemo<CSSProperties>(() => {
    const activeImg =
      style.theme === 'custom-image'
        ? customPreviewUrl
        : style.theme === 'current-wallpaper'
          ? liveState?.wallpaperPreviewDataUrl
          : null;

    if (activeImg) {
      return {
        backgroundImage: `linear-gradient(rgba(8,10,15,0.22), rgba(8,10,15,0.22)), url("${activeImg}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    if (style.theme === 'midnight-slate') {
      return { background: 'linear-gradient(135deg, #0a101d 0%, #11192a 100%)' };
    }
    if (style.theme === 'amber-studio') {
      return { background: 'linear-gradient(135deg, #110f0d 0%, #191511 100%)' };
    }
    return {
      backgroundColor: '#0b0c10',
      backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
      backgroundSize: '14px 14px',
    };
  }, [style.theme, customPreviewUrl, liveState?.wallpaperPreviewDataUrl]);

  const iconLookup = useMemo(() => {
    const map = new Map<string, LiveDesktopState['icons'][number]>();
    for (const ic of liveState?.icons ?? []) {
      map.set(ic.parsingPath || ic.name, ic);
    }
    return map;
  }, [liveState]);

  const workRatioH = liveState
    ? Math.max(85, Math.min(100, (liveState.workArea.height / Math.max(1, liveState.screenHeight)) * 100))
    : 95.5;

  return (
    <div>
      {/* Pattern Wireframe Picker */}
      <div className="zone-patterns-strip">
        {ZONE_PATTERNS.map((pat) => (
          <button
            key={pat.id}
            className={`zone-pat-card ${patternId === pat.id ? 'selected' : ''}`}
            onClick={() => handleSelectPattern(pat.id)}
          >
            <div className="zone-wireframe">
              {pat.zones.map((z) => (
                <div
                  key={z.id}
                  className="zone-wire-box"
                  style={{
                    left: `${z.xPct}%`,
                    top: `${z.yPct}%`,
                    width: `${z.wPct}%`,
                    height: `${z.hPct}%`,
                    borderColor: `${z.accent}aa`,
                    background: `${z.accent}1f`,
                  }}
                />
              ))}
            </div>
            <div className="zone-pat-meta">
              <span className="pattern-name" style={{ fontSize: 13 }}>
                {pat.name}
              </span>
              <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{pat.tagline}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Main Action & Telemetry Strip */}
      <div className="options-bar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
            {liveState
              ? `${liveState.screenWidth}x${liveState.screenHeight} · ${liveState.icons.length} masaüstü ikonu`
              : 'Masaüstü okunuyor...'}
          </span>
          {liveState?.autoArrange && (
            <span className="risk-pill review">
              Otomatik Düzenle açık (uygulanınca kapatılır, geri almada açılır)
            </span>
          )}
          {plan && plan.overflowCount > 0 && (
            <span className="risk-pill review">
              +{plan.overflowCount} ikon bölgede sıkıştı — başka düzen seçebilirsin
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-sm" onClick={loadDesktopAndSnapshots} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            İkonları Yenile
          </button>
          <button
            className="btn btn-sm btn-primary"
            disabled={applying || !liveState || !plan || (!style.applyWallpaper && !style.applyIconPositions)}
            onClick={() => setConfirmOpen(true)}
          >
            <Play size={12} fill="currentColor" />
            {applying ? 'Uygulanıyor...' : 'Masaüstüne Uygula'}
          </button>
        </div>
      </div>

      {/* Interactive Live Monitor Preview + Zone Inspector Split */}
      <div className="zone-studio-grid">
        {/* Live 16:9 Monitor Stage */}
        <div className="monitor-bezel">
          <div className="monitor-top-meta">
            <div className="blueprint-label">
              <Sparkles size={13} />
              <span>CANLI MASAÜSTÜ ÖNİZLEMESİ (BÖLGEYE TIKLA VE DÜZENLE)</span>
            </div>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
              Sıfır arka plan servisi · Yerel Windows IFolderView2
            </span>
          </div>

          <div
            className="monitor-screen"
            style={{
              ...monitorBgStyle,
              aspectRatio: liveState ? `${liveState.screenWidth} / ${liveState.screenHeight}` : '16 / 9',
            }}
          >
            <div className="monitor-workarea" style={{ height: `${workRatioH}%` }}>
              {(plan?.zones ?? []).map((z) => {
                const isSelected = z.id === selectedZone?.id;
                return (
                  <div
                    key={z.id}
                    className={`live-zone-box ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedZoneId(z.id)}
                    style={{
                      left: `${z.xPct}%`,
                      top: `${z.yPct}%`,
                      width: `${z.wPct}%`,
                      height: `${z.hPct}%`,
                      background: `rgba(13, 15, 21, ${style.panelOpacity})`,
                      borderColor: isSelected ? z.accent : `${z.accent}66`,
                      backgroundImage: style.showGridOverlay
                        ? 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)'
                        : undefined,
                      backgroundSize: '12px 12px',
                    }}
                  >
                    <div
                      className="live-zone-header"
                      style={{ borderTop: `2.5px solid ${z.accent}` }}
                    >
                      <span className="cat-dot" style={{ background: z.accent, width: 6, height: 6 }} />
                      <span className="live-zone-title">{z.title}</span>
                      <span className="live-zone-count">{z.icons.length}</span>
                    </div>

                    <div className="live-zone-body">
                      {z.icons.slice(0, 14).map((p) => {
                        const meta = iconLookup.get(p.parsingPath || p.name);
                        const imgSrc = iconImages[p.parsingPath];
                        return (
                          <div
                            key={`${p.parsingPath}-${p.name}`}
                            className={`mini-desk-icon ${p.overflow ? 'overflow' : ''}`}
                            title={`${p.name} (${p.x}, ${p.y})`}
                          >
                            <div className="mini-desk-glyph">
                              {imgSrc ? (
                                <img src={imgSrc} alt="" />
                              ) : meta?.isSystemIcon ? (
                                <Monitor size={13} color={z.accent} />
                              ) : meta?.isDirectory ? (
                                <Folder size={13} color="#f59e0b" />
                              ) : (
                                <AppWindow size={13} color="var(--ink-secondary)" />
                              )}
                            </div>
                            <span className="mini-desk-label">{p.name}</span>
                          </div>
                        );
                      })}
                      {z.icons.length > 14 && (
                        <div className="mini-desk-more">+{z.icons.length - 14}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Taskbar indicator strip */}
            <div className="monitor-taskbar" style={{ height: `${100 - workRatioH}%` }}>
              <span>WINDOWS GÖREV ÇUBUĞU ALANI (KORUNUR)</span>
            </div>
          </div>
        </div>

        {/* Right Controls: Style + Selected Zone Editor */}
        <div className="zone-inspector">
          <div className="panel" style={{ marginBottom: 12 }}>
            <div className="panel-head" style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <SlidersHorizontal size={15} color="var(--accent-amber)" />
                <h3>Arkaplan &amp; Görünüm</h3>
              </div>
            </div>

            <div className="theme-grid">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`theme-chip ${style.theme === t.id ? 'active' : ''}`}
                  onClick={() => {
                    if (t.id === 'custom-image') {
                      void handlePickCustomImage();
                    } else {
                      setStyle((prev) => ({ ...prev, theme: t.id }));
                    }
                  }}
                >
                  {t.id === 'custom-image' && <ImageIcon size={12} />}
                  {t.label}
                </button>
              ))}
            </div>

            <div className="slider-row">
              <div className="meter-label">
                <span>Bölge Panel Opaklığı</span>
                <strong>{Math.round(style.panelOpacity * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.92}
                step={0.03}
                value={style.panelOpacity}
                onChange={(e) => setStyle({ ...style, panelOpacity: Number(e.target.value) })}
                style={{ width: '100%', accentColor: 'var(--accent-amber)' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 10 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={style.applyWallpaper}
                  onChange={(e) => setStyle({ ...style, applyWallpaper: e.target.checked })}
                />
                Etiketli bölge arkaplanını uygula
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={style.applyIconPositions}
                  onChange={(e) => setStyle({ ...style, applyIconPositions: e.target.checked })}
                />
                Masaüstü ikonlarını bölgelere hizala
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={style.showSubtitles}
                  onChange={(e) => setStyle({ ...style, showSubtitles: e.target.checked })}
                />
                Bölge alt başlıklarını göster
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={style.showGridOverlay}
                  onChange={(e) => setStyle({ ...style, showGridOverlay: e.target.checked })}
                />
                Panel içi teknik nokta ızgarası
              </label>
            </div>
          </div>

          {selectedZone && (
            <div className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head" style={{ marginBottom: 10 }}>
                <h3>Seçili Bölgeyi Düzenle</h3>
                <span className="cat-dot" style={{ background: selectedZone.accent, width: 9, height: 9 }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label className="field-label">
                  <span>Bölge Başlığı</span>
                  <input
                    className="text-input"
                    value={selectedZone.title}
                    onChange={(e) => updateSelectedZone({ title: e.target.value })}
                  />
                </label>

                <label className="field-label">
                  <span>Alt Açıklama</span>
                  <input
                    className="text-input"
                    value={selectedZone.subtitle}
                    onChange={(e) => updateSelectedZone({ subtitle: e.target.value })}
                  />
                </label>

                <div className="field-label">
                  <span>Vurgu Rengi</span>
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        className={`color-swatch ${selectedZone.accent === hex ? 'active' : ''}`}
                        style={{ background: hex }}
                        onClick={() => updateSelectedZone({ accent: hex })}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Icon-to-Zone Assignment Table */}
      {liveState && liveState.icons.length > 0 && plan && (
        <div className="panel">
          <div className="panel-head">
            <h3>İkon Bölge Atamaları ({liveState.icons.length} öğe)</h3>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              İstediğin ikonu buradan farklı bir bölgeye alabilirsin
            </span>
          </div>
          <div className="plan-table-wrap">
            <table className="plan-table">
              <thead>
                <tr>
                  <th>Masaüstü İkonu</th>
                  <th>Algılanan Tür</th>
                  <th>Atanan Bölge</th>
                  <th style={{ textAlign: 'right' }}>Hedef Koordinat</th>
                </tr>
              </thead>
              <tbody>
                {plan.placements.map((pl) => {
                  const meta = iconLookup.get(pl.parsingPath || pl.name);
                  const key = pl.parsingPath || pl.name;
                  return (
                    <tr key={key}>
                      <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{pl.name}</td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {meta?.semanticGroup ?? 'misc'}
                      </td>
                      <td>
                        <select
                          className="cat-select"
                          style={{ maxWidth: 200 }}
                          value={pl.zoneId}
                          onChange={(e) =>
                            setManualOverrides((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                        >
                          {zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.title}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        ({pl.x}, {pl.y})
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Snapshot Undo History */}
      {snapshots.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <History size={16} color="var(--ink-secondary)" />
              <h3>Bölge &amp; Duvar Kağıdı Yedekleri (Tek Tıkla Eski Masaüstüne Dön)</h3>
            </div>
          </div>
          <div className="history-list">
            {snapshots.slice(0, 6).map((snap) => (
              <div className="history-row" key={snap.id}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{snap.label}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {snap.icons.length} ikon koordinatı + orijinal duvar kağıdı ·{' '}
                    {formatRelativeTime(snap.createdAt)}
                  </div>
                </div>
                {snap.restored ? (
                  <span className="nav-badge">Geri Yüklendi</span>
                ) : (
                  <button
                    className="btn btn-sm"
                    disabled={restoringId === snap.id}
                    onClick={() => handleRestore(snap.id)}
                  >
                    <RotateCcw size={12} />
                    {restoringId === snap.id ? 'Yükleniyor...' : 'Eski Masaüstüne Dön'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmOpen && (
        <div className="modal-backdrop" onClick={() => setConfirmOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <AlertTriangle size={18} color="var(--accent-amber)" />
              <h3 style={{ margin: 0 }}>Görsel Bölge Düzenini Uygula</h3>
            </div>
            <p>
              Hiçbir dosya klasöre taşınmaz; mevcut duvar kağıdın ve tüm ikon koordinatların otomatik yedeklenir.
              {style.applyWallpaper && ' Etiketli bölge arkaplanı uygulanacak.'}
              {style.applyIconPositions &&
                ` ${plan?.placements.length ?? 0} masaüstü ikonu kendi bölgelerine yerleştirilecek.`}
              {' '}İstediğin zaman tek tıkla <strong>Eski Masaüstüne Dön</strong> yapabilirsin.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmOpen(false)}>
                Vazgeç
              </button>
              <button className="btn btn-primary" onClick={handleApply}>
                Evet, Uygula
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
