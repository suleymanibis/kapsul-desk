import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  AppUsageSummary,
  PcHealthSummary,
  UsageRange,
  UsageSnapshot,
  UsageTimelinePoint,
} from '@shared/types';
import { CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes, formatDuration, getInitials, normalizeTurkishSearch } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { PcHealthSummaryCard } from './PcHealthSummaryCard';

type SortMetric = 'active' | 'ram' | 'cpu' | 'gpu' | 'storage';

interface UsageViewProps {
  onToast: (msg: string, isError?: boolean) => void;
  healthSummary: PcHealthSummary | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  onOpenApps: (filterUnusedHeavy: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
}

export function UsageView({
  onToast,
  healthSummary,
  healthLoading,
  onRefreshHealth,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
}: UsageViewProps) {
  const { lang, t } = useI18n();
  const isEn = lang !== 'tr';
  const catText = CATEGORY_I18N[lang];

  const [range, setRange] = useState<UsageRange>('today');
  const [sortBy, setSortBy] = useState<SortMetric>('active');
  const [search, setSearch] = useState('');
  const [snapshot, setSnapshot] = useState<UsageSnapshot | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const fetchedIconKeysRef = useRef<Set<string>>(new Set());
  const snapshotReqRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);

  const loadSnapshot = useCallback(
    async (r: UsageRange, silent = false) => {
      const reqId = ++snapshotReqRef.current;
      if (!silent) setLoading(true);
      try {
        const snap = await window.kapsul.usage.snapshot(r);
        if (reqId !== snapshotReqRef.current) return;
        setSnapshot(snap);
        const targets = snap.items
          .filter((i) => i.iconPath && !fetchedIconKeysRef.current.has(i.key))
          .slice(0, 60)
          .map((i) => ({ id: i.key, iconPath: i.iconPath! }));
        if (targets.length > 0) {
          for (const tgt of targets) fetchedIconKeysRef.current.add(tgt.id);
          const loaded = await window.kapsul.apps.getIcons(targets);
          if (reqId !== snapshotReqRef.current) return;
          if (Object.keys(loaded).length > 0) {
            setIcons((prev) => ({ ...prev, ...loaded }));
          }
        }
      } catch (err) {
        if (!silent && reqId === snapshotReqRef.current) {
          onToast(
            err instanceof Error
              ? err.message
              : isEn
                ? 'Telemetry read failed.'
                : 'Kullanım verisi okunamadı.',
            true
          );
        }
      } finally {
        if (!silent && reqId === snapshotReqRef.current) setLoading(false);
      }
    },
    [isEn, onToast]
  );

  useEffect(() => {
    void loadSnapshot(range, false);
    const id = window.setInterval(() => {
      void loadSnapshot(range, true);
    }, 10000);
    return () => {
      snapshotReqRef.current++;
      window.clearInterval(id);
    };
  }, [range, loadSnapshot]);

  const handleReset = async () => {
    await window.kapsul.usage.reset();
    setConfirmReset(false);
    onToast(isEn ? 'Usage statistics reset.' : 'Kullanım istatistikleri sıfırlandı.');
    await loadSnapshot(range, false);
  };

  const getRamValue = (item: AppUsageSummary) => (item.liveRamBytes > 0 ? item.liveRamBytes : item.avgRamBytes);
  const getCpuValue = (item: AppUsageSummary) => (item.isRunningNow ? item.liveCpuPct : item.avgCpuPct);
  const getGpuValue = (item: AppUsageSummary) => (item.isRunningNow ? item.liveGpuPct : item.avgGpuPct);

  const filtered = useMemo(() => {
    const items = snapshot?.items ?? [];
    const q = normalizeTurkishSearch(search.trim());
    const list = q
      ? items.filter(
          (i) =>
            normalizeTurkishSearch(i.displayName).includes(q) ||
            normalizeTurkishSearch(i.processName).includes(q)
        )
      : [...items];

    list.sort((a, b) => {
      if (sortBy === 'ram') {
        const diff = getRamValue(b) - getRamValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'cpu') {
        const diff = getCpuValue(b) - getCpuValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'gpu') {
        const diff = getGpuValue(b) - getGpuValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'storage') {
        const diff = (b.storageBytes || 0) - (a.storageBytes || 0);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (b.activeSeconds !== a.activeSeconds) return b.activeSeconds - a.activeSeconds;
      return b.runningSeconds - a.runningSeconds;
    });
    return list;
  }, [snapshot, search, sortBy]);

  const maxActiveInTable = useMemo(
    () => Math.max(1, ...filtered.map((i) => i.activeSeconds)),
    [filtered]
  );

  const runningNowCount = useMemo(
    () => (snapshot?.items ?? []).filter((i) => i.isRunningNow).length,
    [snapshot]
  );

  const usedAppCount = useMemo(
    () => (snapshot?.items ?? []).filter((i) => i.activeSeconds > 0 || i.runningSeconds > 0).length,
    [snapshot]
  );

  const topActiveApp = useMemo(() => {
    const list = [...(snapshot?.items ?? [])].sort((a, b) => b.activeSeconds - a.activeSeconds);
    return list[0] ?? null;
  }, [snapshot]);

  const timeline: UsageTimelinePoint[] = useMemo(() => {
    if (snapshot?.timeline && snapshot.timeline.length > 0) {
      return snapshot.timeline;
    }
    return [];
  }, [snapshot]);

  const maxTimelineActive = useMemo(
    () => Math.max(60, ...timeline.map((p) => p.activeSeconds)),
    [timeline]
  );

  const timelineHasData = useMemo(
    () => timeline.some((p) => p.activeSeconds > 0),
    [timeline]
  );

  useEffect(() => {
    setSelectedPointKey(null);
  }, [range]);

  const peakPoint = useMemo(() => {
    let best: UsageTimelinePoint | null = null;
    for (const pt of timeline) {
      if (pt.activeSeconds > 0 && (!best || pt.activeSeconds > best.activeSeconds)) {
        best = pt;
      }
    }
    return best;
  }, [timeline]);

  const timelineTotalSeconds = useMemo(
    () => timeline.reduce((sum, pt) => sum + Math.max(0, pt.activeSeconds), 0),
    [timeline]
  );

  const activePointIndex = useMemo(() => {
    if (timeline.length === 0) return -1;
    if (selectedPointKey) {
      const idx = timeline.findIndex((p) => p.key === selectedPointKey);
      if (idx >= 0) return idx;
    }
    if (peakPoint) {
      const peakIdx = timeline.findIndex((p) => p.key === peakPoint.key);
      if (peakIdx >= 0) return peakIdx;
    }
    const curIdx = timeline.findIndex((p) => p.isCurrent);
    return curIdx >= 0 ? curIdx : timeline.length - 1;
  }, [peakPoint, selectedPointKey, timeline]);

  const activePoint = activePointIndex >= 0 ? timeline[activePointIndex] : null;

  const stepSelectedPoint = useCallback(
    (delta: -1 | 1) => {
      if (timeline.length === 0) return;
      const base = activePointIndex >= 0 ? activePointIndex : 0;
      const nextIdx = Math.max(0, Math.min(timeline.length - 1, base + delta));
      setSelectedPointKey(timeline[nextIdx].key);
    },
    [activePointIndex, timeline]
  );

  const formatHourlyRangeLabel = (pt: UsageTimelinePoint): string => {
    const m = /^(\d{2}):00$/.exec(pt.label);
    if (!m) return pt.label;
    const h = Number(m[1]);
    const nextH = String((h + 1) % 24).padStart(2, '0');
    return `${m[1]}:00 – ${nextH}:00`;
  };

  const formatTimelineDetailLabel = (pt: UsageTimelinePoint): string => {
    if (range === 'today') return formatHourlyRangeLabel(pt);
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    return d.toLocaleDateString(isEn ? 'en-US' : 'tr-TR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
  };

  const formatTimelineTick = (pt: UsageTimelinePoint, index: number, total: number): string => {
    if (range === 'today') {
      // Show every 3rd hour (00, 03, 06, 09, 12, 15, 18, 21) + 23
      if (index % 3 === 0 || index === total - 1) return pt.label.slice(0, 2);
      return '';
    }
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    if (range === '7d') {
      return d.toLocaleDateString(isEn ? 'en-US' : 'tr-TR', { weekday: 'short' });
    }
    // 14-day view: show every 2nd date
    if (index % 2 === 0 || index === total - 1) {
      return d.toLocaleDateString(isEn ? 'en-US' : 'tr-TR', { day: '2-digit', month: 'short' });
    }
    return '';
  };

  const formatTimelineTooltipLabel = (pt: UsageTimelinePoint): string => {
    if (range === 'today') return pt.label;
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    return d.toLocaleDateString(isEn ? 'en-US' : 'tr-TR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
  };

  const activePeriodHeading =
    range === 'today'
      ? isEn
        ? 'Active usage today'
        : 'Bugünkü aktif kullanım'
      : range === '7d'
        ? isEn
          ? 'Active usage (last 7 days)'
          : 'Aktif kullanım (son 7 gün)'
        : isEn
          ? 'Total active usage'
          : 'Toplam aktif kullanım';

  const chartTitle =
    range === 'today'
      ? isEn
        ? 'Usage Distribution Today (Hourly)'
        : 'Gün İçi Kullanım Dağılımı (Saatlik)'
      : range === '7d'
        ? isEn
          ? 'Daily Usage Distribution (Last 7 Days)'
          : 'Günlük Kullanım Dağılımı (Son 7 Gün)'
        : isEn
          ? 'Daily Usage Distribution (Last 14 Days)'
          : 'Günlük Kullanım Dağılımı (Son 14 Gün)';

  const rangeLabel =
    range === 'today' ? t('usageRangeToday') : range === '7d' ? t('usageRange7d') : t('usageRangeAll');

  return (
    <div className="usage-view-v2">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('titleUsage')}</h1>
          <p>{t('usageDesc')}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={() => void loadSnapshot(range, false)} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('usageRefreshBtn')}
          </button>
          <button type="button" className="btn" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={14} />
            {t('usageResetBtn')}
          </button>
        </div>
      </div>

      {/* 1. Condensed Single-Line PC Health Summary (Expandable on Click) */}
      <PcHealthSummaryCard
        summary={healthSummary}
        loading={healthLoading}
        onRefresh={onRefreshHealth}
        onOpenApps={onOpenApps}
        onOpenStartup={onOpenStartup}
        onOpenCleaner={onOpenCleaner}
      />

      {/* 2. Separate Real-Time Section (Clearly Independent of Period Filter) */}
      <section className="usage-live-strip" aria-label={isEn ? 'Real-time resource usage' : 'Anlık kaynak kullanımı'}>
        <div className="usage-live-head">
          <span className="usage-live-badge">
            <span className="usage-live-dot" />
            {isEn ? 'Live now' : 'Anlık durum'}
          </span>
          <span className="usage-live-note">
            {isEn ? 'Current snapshot · independent of period filter' : 'Anlık ölçüm · dönem filtresinden bağımsız'}
          </span>
        </div>

        <div className="usage-live-metrics">
          <div className="usage-live-item">
            <MemoryStick size={13} />
            <span className="usage-live-label">{isEn ? 'Live RAM' : 'Anlık RAM'}</span>
            <strong className="mono">{formatBytes(snapshot?.liveTotalRamBytes ?? 0)}</strong>
          </div>
          <div className="usage-live-item">
            <Cpu size={13} />
            <span className="usage-live-label">{isEn ? 'Live CPU' : 'Anlık CPU'}</span>
            <strong className="mono">{(snapshot?.liveTotalCpuPct ?? 0).toFixed(1)}%</strong>
          </div>
          <div className="usage-live-item">
            <Gauge size={13} />
            <span className="usage-live-label">{isEn ? 'Live GPU' : 'Anlık GPU'}</span>
            <strong className="mono">{(snapshot?.liveTotalGpuPct ?? 0).toFixed(1)}%</strong>
          </div>
          <div className="usage-live-item">
            <Activity size={13} />
            <span className="usage-live-label">{isEn ? 'Open apps' : 'Açık uygulama'}</span>
            <strong className="mono">{runningNowCount}</strong>
          </div>
        </div>
      </section>

      {/* 3. Period-Based Usage Section (Period Filter Governs Cards, Distribution Chart & Table) */}
      <section className="usage-period-section">
        <div className="usage-period-bar">
          <div className="usage-period-heading">
            <Clock size={14} />
            <span>{isEn ? 'Usage Summary' : 'Kullanım Özeti'}</span>
            <span className="usage-period-tag">{rangeLabel}</span>
          </div>
          <div className="segmented" role="group" aria-label={isEn ? 'Time period' : 'Zaman aralığı'}>
            <button type="button" className={range === 'today' ? 'active' : ''} onClick={() => setRange('today')}>
              {t('usageRangeToday')}
            </button>
            <button type="button" className={range === '7d' ? 'active' : ''} onClick={() => setRange('7d')}>
              {t('usageRange7d')}
            </button>
            <button type="button" className={range === 'all' ? 'active' : ''} onClick={() => setRange('all')}>
              {t('usageRangeAll')}
            </button>
          </div>
        </div>

        {/* Period Cards + Usage Distribution Over Time (Zero Redundancy with App Table) */}
        <div className="usage-period-grid">
          <div className="usage-period-cards">
            <div className="usage-period-card primary">
              <div className="usage-period-card-label">{activePeriodHeading}</div>
              <div className="usage-period-card-val mono">
                {formatDuration(snapshot?.totalActiveSeconds ?? 0, lang)}
              </div>
              <div className="usage-period-card-sub">
                <strong>
                  {usedAppCount} {isEn ? 'applications used' : 'uygulama kullanıldı'}
                </strong>
                <span className="usage-period-definition">
                  {isEn
                    ? 'Measures foreground window focus time, excluding background open time.'
                    : 'Ön planda odaklanılan pencere süresini ölçer; arka planda açık kalma hariçtir.'}
                </span>
              </div>
            </div>

            <div className="usage-period-card">
              <div className="usage-period-card-label">
                {isEn ? 'Most used in period' : 'Dönemde en çok kullanılan'}
              </div>
              <div className="usage-period-card-val" style={{ fontSize: 18 }}>
                {topActiveApp ? topActiveApp.displayName : '—'}
              </div>
              <div className="usage-period-card-sub">
                {topActiveApp && topActiveApp.activeSeconds > 0 ? (
                  <span className="mono">
                    {formatDuration(topActiveApp.activeSeconds, lang)}{' '}
                    {isEn ? 'foreground' : 'ön plan'}
                    {topActiveApp.runningSeconds > topActiveApp.activeSeconds
                      ? ` · ${formatDuration(topActiveApp.runningSeconds, lang)} ${isEn ? 'open' : 'açık'}`
                      : ''}
                  </span>
                ) : (
                  <span>{isEn ? 'Collecting activity samples...' : 'Kullanım verisi toplanıyor...'}</span>
                )}
              </div>
            </div>
          </div>

          {/* Time Distribution Bar Chart (Hourly for Today, Daily for 7d/All) */}
          <div className="panel usage-dist-panel">
            <div className="usage-dist-head">
              <div>
                <h3>{chartTitle}</h3>
                <span className="usage-dist-sub">
                  {isEn
                    ? 'Foreground focus distribution across time'
                    : 'Zaman dilimlerine göre ön plan kullanım dağılımı'}
                </span>
              </div>
              {peakPoint && (
                <button
                  type="button"
                  className={`usage-dist-peak mono ${activePoint?.key === peakPoint.key ? 'active' : ''}`}
                  onClick={() => setSelectedPointKey(peakPoint.key)}
                  title={isEn ? 'Jump to peak slot' : 'Zirve zaman dilimine git'}
                >
                  {isEn ? 'Peak:' : 'Zirve:'} {formatTimelineTooltipLabel(peakPoint)} ·{' '}
                  {formatDuration(peakPoint.activeSeconds, lang)}
                </button>
              )}
            </div>

            {timeline.length > 0 ? (
              <>
                <div
                  className={`usage-dist-chart ${range === 'today' ? 'hourly' : 'daily'}`}
                  role="listbox"
                  aria-label={chartTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      stepSelectedPoint(-1);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      stepSelectedPoint(1);
                    } else if (e.key === 'Home' && timeline.length > 0) {
                      e.preventDefault();
                      setSelectedPointKey(timeline[0].key);
                    } else if (e.key === 'End' && timeline.length > 0) {
                      e.preventDefault();
                      setSelectedPointKey(timeline[timeline.length - 1].key);
                    }
                  }}
                >
                  {timeline.map((pt, idx) => {
                    const pct =
                      pt.activeSeconds > 0
                        ? Math.max(8, Math.round((pt.activeSeconds / maxTimelineActive) * 100))
                        : 0;
                    const tick = formatTimelineTick(pt, idx, timeline.length);
                    const isSelected = activePoint?.key === pt.key;
                    const tip = `${formatTimelineDetailLabel(pt)} · ${formatDuration(pt.activeSeconds, lang)} ${
                      isEn ? 'foreground' : 'ön plan'
                    }`;
                    return (
                      <button
                        key={pt.key}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`usage-dist-col ${pt.isCurrent ? 'current' : ''} ${
                          pt.activeSeconds > 0 ? 'has-val' : ''
                        } ${isSelected ? 'selected' : ''}`}
                        title={tip}
                        onClick={() => setSelectedPointKey(pt.key)}
                      >
                        <div className="usage-dist-bar-wrap">
                          <div
                            className="usage-dist-bar"
                            style={{ height: pt.activeSeconds > 0 ? `${pct}%` : '2px' }}
                          />
                        </div>
                        <span className="usage-dist-tick mono">{tick}</span>
                      </button>
                    );
                  })}
                </div>

                {activePoint && (
                  <div className="usage-dist-inspector" aria-live="polite">
                    <div className="usage-dist-inspector-nav">
                      <button
                        type="button"
                        className="usage-dist-nav-btn"
                        disabled={activePointIndex <= 0}
                        onClick={() => stepSelectedPoint(-1)}
                        aria-label={isEn ? 'Previous time slot' : 'Önceki zaman dilimi'}
                        title={isEn ? 'Previous' : 'Önceki'}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="usage-dist-nav-btn"
                        disabled={activePointIndex >= timeline.length - 1}
                        onClick={() => stepSelectedPoint(1)}
                        aria-label={isEn ? 'Next time slot' : 'Sonraki zaman dilimi'}
                        title={isEn ? 'Next' : 'Sonraki'}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <div className="usage-dist-inspector-meta">
                      <strong className="mono">{formatTimelineDetailLabel(activePoint)}</strong>
                      {activePoint.isCurrent && (
                        <span className="usage-dist-pill">{isEn ? 'Now' : 'Şu an'}</span>
                      )}
                      {peakPoint && peakPoint.key === activePoint.key && (
                        <span className="usage-dist-pill">{isEn ? 'Peak' : 'Zirve'}</span>
                      )}
                    </div>
                    <div className="usage-dist-inspector-val mono">
                      {activePoint.activeSeconds > 0 ? (
                        <>
                          <span>{formatDuration(activePoint.activeSeconds, lang)}</span>
                          {timelineTotalSeconds > 0 && (
                            <span className="usage-dist-share">
                              · {Math.round((activePoint.activeSeconds / timelineTotalSeconds) * 100)}%
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="usage-dist-share">
                          {isEn ? '0m · No foreground activity' : '0 dk · Ön plan kaydı yok'}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="usage-dist-empty">
                {isEn
                  ? 'Activity distribution will appear as Kapsül records foreground usage.'
                  : 'Kapsül ön plan kullanımını kaydettikçe dağılım grafiği burada oluşur.'}
              </div>
            )}

            {!timelineHasData && timeline.length > 0 && (
              <div className="usage-dist-footnote">
                {isEn
                  ? 'No foreground activity recorded yet in this window.'
                  : 'Bu aralıkta henüz ön plan kullanım kaydı oluşmadı.'}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. App Comparison Table with Clear Resource Sort Tabs & Highlighted Column */}
      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="usage-table-toolbar">
          <div className="segmented" role="tablist" aria-label={isEn ? 'Sort by resource' : 'Kaynağa göre sırala'}>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'active'}
              className={sortBy === 'active' ? 'active' : ''}
              onClick={() => setSortBy('active')}
            >
              <Clock size={12} />
              <span>{isEn ? 'Active Time' : 'Aktif Süre'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'ram'}
              className={sortBy === 'ram' ? 'active' : ''}
              onClick={() => setSortBy('ram')}
            >
              <MemoryStick size={12} />
              <span>RAM</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'cpu'}
              className={sortBy === 'cpu' ? 'active' : ''}
              onClick={() => setSortBy('cpu')}
            >
              <Cpu size={12} />
              <span>CPU</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'gpu'}
              className={sortBy === 'gpu' ? 'active' : ''}
              onClick={() => setSortBy('gpu')}
            >
              <Gauge size={12} />
              <span>GPU</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'storage'}
              className={sortBy === 'storage' ? 'active' : ''}
              onClick={() => setSortBy('storage')}
            >
              <HardDrive size={12} />
              <span>{isEn ? 'Disk space occupied' : 'Kapladığı disk alanı'}</span>
            </button>
          </div>

          <div className="apps-search-wrap">
            <Search size={13} className="apps-search-ico" />
            <input
              className="text-input apps-search-input"
              style={{ width: 210 }}
              placeholder={isEn ? 'Search apps...' : 'Uygulama ara...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state" style={{ margin: 16 }}>
            <Activity size={24} />
            <div>{t('usageEmptyMsg')}</div>
          </div>
        ) : (
          <div className="usage-table">
            <div className="usage-table-head">
              <div>{t('colApp')}</div>
              <button
                type="button"
                className={`usage-th-btn ${sortBy === 'active' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('active')}
              >
                <span>{isEn ? 'Foreground Active' : 'Ön Plan Aktif'}</span>
                {sortBy === 'active' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'ram' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('ram')}
              >
                <span>RAM</span>
                {sortBy === 'ram' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'cpu' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('cpu')}
              >
                <span>CPU</span>
                {sortBy === 'cpu' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'gpu' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('gpu')}
              >
                <span>GPU</span>
                {sortBy === 'gpu' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'storage' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('storage')}
              >
                <span>{isEn ? 'Disk space occupied' : 'Kapladığı disk alanı'}</span>
                {sortBy === 'storage' && <ArrowDown size={11} />}
              </button>
            </div>

            {filtered.map((item) => {
              const iconSrc = icons[item.key];
              const ramVal = getRamValue(item);
              const cpuVal = getCpuValue(item);
              const gpuVal = getGpuValue(item);
              const barPct =
                item.activeSeconds > 0
                  ? Math.max(4, Math.round((item.activeSeconds / maxActiveInTable) * 100))
                  : 0;

              return (
                <div key={item.key} className="usage-table-row">
                  <div className="usage-app-cell">
                    <div className="app-row-icon" style={{ width: 32, height: 32, borderRadius: 8 }}>
                      {iconSrc ? (
                        <img src={iconSrc} alt={item.displayName} style={{ width: 20, height: 20 }} />
                      ) : (
                        <span style={{ fontSize: 11 }}>{getInitials(item.displayName)}</span>
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong className="usage-app-name" title={item.displayName}>
                          {item.displayName}
                        </strong>
                        {item.isRunningNow && (
                          <span
                            className="usage-live-pill"
                            title={isEn ? 'Running right now' : 'Şu an çalışıyor'}
                          >
                            {isEn ? 'Open' : 'Açık'}
                          </span>
                        )}
                      </div>
                      <div className="usage-app-cat">
                        {catText[item.category]?.shortLabel ?? item.category}
                      </div>
                    </div>
                  </div>

                  {/* Foreground Active Cell */}
                  <div className={`usage-cell usage-active-cell ${sortBy === 'active' ? 'col-sorted' : ''}`}>
                    <div className="usage-active-top">
                      <strong className="mono">{formatDuration(item.activeSeconds, lang)}</strong>
                      {item.runningSeconds > item.activeSeconds && (
                        <span className="usage-open-sub mono" title={isEn ? 'Total time open (including background)' : 'Toplam açık kalma süresi (arka plan dahil)'}>
                          / {formatDuration(item.runningSeconds, lang)} {isEn ? 'open' : 'açık'}
                        </span>
                      )}
                    </div>
                    <div className="meter-track" style={{ height: 4 }}>
                      <div className="meter-fill" style={{ width: `${barPct}%` }} />
                    </div>
                  </div>

                  {/* RAM Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'ram' ? 'col-sorted' : ''}`}>
                    <span>{ramVal > 0 ? formatBytes(ramVal) : '—'}</span>
                    {item.isRunningNow && item.liveRamBytes > 0 && (
                      <span className="usage-cell-tag">{isEn ? 'live' : 'anlık'}</span>
                    )}
                  </div>

                  {/* CPU Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'cpu' ? 'col-sorted' : ''}`}>
                    <span>{cpuVal > 0 ? `${cpuVal.toFixed(1)}%` : '0.0%'}</span>
                  </div>

                  {/* GPU Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'gpu' ? 'col-sorted' : ''}`}>
                    <span>{gpuVal > 0 ? `${gpuVal.toFixed(1)}%` : '—'}</span>
                  </div>

                  {/* Disk Space Occupied Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'storage' ? 'col-sorted' : ''}`}>
                    <span>{item.storageBytes > 0 ? formatBytes(item.storageBytes) : '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmReset}
        title={isEn ? 'Reset Usage Statistics' : 'Kullanım İstatistiklerini Sıfırla'}
        description={
          isEn
            ? 'All tracked app usage durations and historical averages will be cleared.'
            : 'Kaydedilen tüm uygulama kullanım süreleri ve geçmiş ortalamalar temizlenecek.'
        }
        variant="danger"
        confirmLabel={t('usageResetBtn')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<RotateCcw size={13} />}
        onConfirm={() => void handleReset()}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
