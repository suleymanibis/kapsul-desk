import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Cpu, HardDrive, MemoryStick, RefreshCw, RotateCcw } from 'lucide-react';
import type { PcHealthSummary, UsageRange, UsageSnapshot } from '@shared/types';
import { CATEGORY_MAP } from '@shared/categories';
import { CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes, formatDuration, getInitials } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { PcHealthSummaryCard } from './PcHealthSummaryCard';

interface UsageViewProps {
  healthSummary: PcHealthSummary | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  onOpenApps: (filterHeavyUnused?: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type SortKey = 'active' | 'ram' | 'cpu' | 'gpu' | 'storage';

export function UsageView({
  healthSummary,
  healthLoading,
  onRefreshHealth,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
  onToast,
}: UsageViewProps) {
  const { lang, t } = useI18n();
  const catText = CATEGORY_I18N[lang];

  const [range, setRange] = useState<UsageRange>('today');
  const [onlyRunning, setOnlyRunning] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('active');
  const [snapshot, setSnapshot] = useState<UsageSnapshot | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const reqIdRef = useRef(0);
  const iconsRef = useRef<Record<string, string>>({});
  iconsRef.current = icons;

  const loadSnapshot = useCallback(async (r: UsageRange) => {
    const reqId = ++reqIdRef.current;
    try {
      const snap = await window.kapsul.usage.snapshot(r);
      if (reqId !== reqIdRef.current) return;
      setSnapshot(snap);
      const req = snap.items
        .filter((i) => i.iconPath && !iconsRef.current[i.key])
        .slice(0, 40)
        .map((i) => ({ id: i.key, iconPath: i.iconPath }));
      if (req.length > 0) {
        const iconMap = await window.kapsul.apps.getIcons(req);
        if (reqId !== reqIdRef.current) return;
        setIcons((prev) => ({ ...prev, ...iconMap }));
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadSnapshot(range).finally(() => setLoading(false));
    const timer = setInterval(() => {
      void loadSnapshot(range);
    }, 8000);
    return () => clearInterval(timer);
  }, [range, loadSnapshot]);

  const handleSampleNow = async () => {
    setLoading(true);
    try {
      await window.kapsul.usage.sampleNow();
      await loadSnapshot(range);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setConfirmResetOpen(false);
    await window.kapsul.usage.reset();
    await loadSnapshot(range);
    onToast(lang === 'en' ? 'Usage telemetry reset.' : 'Kullanım verileri sıfırlandı.');
  };

  const sortedItems = useMemo(() => {
    const base = (snapshot?.items ?? []).filter((i) => (!onlyRunning ? true : i.isRunningNow));
    return [...base].sort((a, b) => {
      switch (sortBy) {
        case 'ram':
          return b.avgRamBytes - a.avgRamBytes;
        case 'cpu':
          return b.avgCpuPct - a.avgCpuPct;
        case 'gpu':
          return b.avgGpuPct - a.avgGpuPct;
        case 'storage':
          return b.storageBytes - a.storageBytes;
        case 'active':
        default:
          if (b.activeSeconds !== a.activeSeconds) return b.activeSeconds - a.activeSeconds;
          if (b.runningSeconds !== a.runningSeconds) return b.runningSeconds - a.runningSeconds;
          return b.avgRamBytes - a.avgRamBytes;
      }
    });
  }, [snapshot, onlyRunning, sortBy]);

  const topFive = useMemo(() => {
    const base = [...(snapshot?.items ?? [])].sort((a, b) => {
      const scoreA = a.activeSeconds > 0 ? a.activeSeconds : a.runningSeconds;
      const scoreB = b.activeSeconds > 0 ? b.activeSeconds : b.runningSeconds;
      return scoreB - scoreA;
    });
    return base.slice(0, 5);
  }, [snapshot]);

  const maxBarScore = Math.max(
    1,
    ...topFive.map((i) => (i.activeSeconds > 0 ? i.activeSeconds : i.runningSeconds))
  );

  const topApp = topFive[0];

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('usageHeading')}</h1>
          <p>{t('usageDesc')}</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-soft" onClick={handleSampleNow} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('usageRefreshBtn')}
          </button>
          <button className="btn" onClick={() => setConfirmResetOpen(true)}>
            <RotateCcw size={14} />
            {t('usageResetBtn')}
          </button>
        </div>
      </div>

      <PcHealthSummaryCard
        summary={healthSummary}
        loading={healthLoading}
        lang={lang}
        onRefresh={onRefreshHealth}
        onOpenApps={onOpenApps}
        onOpenStartup={onOpenStartup}
        onOpenCleaner={onOpenCleaner}
      />

      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiUsageActiveTime')}</span>
          <span className="kpi-value" style={{ color: 'var(--accent-amber-bright)' }}>
            {formatDuration(snapshot?.totalActiveSeconds ?? 0, lang)}
          </span>
          <span className="kpi-sub">
            {snapshot ? `${snapshot.items.length} ${t('itemsWord')}` : '—'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiUsageTopApp')}</span>
          <span
            className="kpi-value"
            style={{ fontSize: 18, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            title={topApp?.displayName}
          >
            {topApp?.displayName || '—'}
          </span>
          <span className="kpi-sub">
            {topApp
              ? formatDuration(
                  topApp.activeSeconds > 0 ? topApp.activeSeconds : topApp.runningSeconds,
                  lang
                )
              : '—'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiUsageLiveRam')}</span>
          <span className="kpi-value" style={{ color: 'var(--status-info)' }}>
            {formatBytes(snapshot?.liveTotalRamBytes ?? 0)}
          </span>
          <span className="kpi-sub">
            {(snapshot?.items.filter((i) => i.isRunningNow).length ?? 0)} {t('usageOpenLabel')}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiUsageLiveCpuGpu')}</span>
          <span className="kpi-value" style={{ fontSize: 20 }}>
            {snapshot ? `${snapshot.liveTotalCpuPct}% / ${snapshot.liveTotalGpuPct}%` : '—'}
          </span>
          <span className="kpi-sub">CPU / GPU</span>
        </div>
      </div>

      <div className="toolbar-row">
        <div className="segmented">
          <button className={range === 'today' ? 'active' : ''} onClick={() => setRange('today')}>
            {t('usageRangeToday')}
          </button>
          <button className={range === '7d' ? 'active' : ''} onClick={() => setRange('7d')}>
            {t('usageRange7d')}
          </button>
          <button className={range === 'all' ? 'active' : ''} onClick={() => setRange('all')}>
            {t('usageRangeAll')}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={onlyRunning}
              onChange={(e) => setOnlyRunning(e.target.checked)}
            />
            {t('usageOnlyRunning')}
          </label>

          <div className="segmented">
            <button className={sortBy === 'active' ? 'active' : ''} onClick={() => setSortBy('active')}>
              <Activity size={12} /> {t('colActiveTime')}
            </button>
            <button className={sortBy === 'ram' ? 'active' : ''} onClick={() => setSortBy('ram')}>
              <MemoryStick size={12} /> RAM
            </button>
            <button className={sortBy === 'cpu' ? 'active' : ''} onClick={() => setSortBy('cpu')}>
              <Cpu size={12} /> CPU
            </button>
            <button className={sortBy === 'gpu' ? 'active' : ''} onClick={() => setSortBy('gpu')}>
              GPU
            </button>
            <button className={sortBy === 'storage' ? 'active' : ''} onClick={() => setSortBy('storage')}>
              <HardDrive size={12} /> {t('colStorage')}
            </button>
          </div>
        </div>
      </div>

      {/* Top 5 Usage Bar Chart */}
      {topFive.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h3>{t('usageTopChartTitle')}</h3>
          </div>
          <div className="usage-bars">
            {topFive.map((item) => {
              const score = item.activeSeconds > 0 ? item.activeSeconds : item.runningSeconds;
              const pct = Math.max(4, Math.round((score / maxBarScore) * 100));
              const accent = CATEGORY_MAP[item.category]?.accent || '#f59e0b';
              return (
                <div className="usage-bar-row" key={item.key}>
                  <div className="usage-bar-name">
                    <span className="cat-dot" style={{ background: accent }} />
                    <span>{item.displayName}</span>
                  </div>
                  <div className="meter-track" style={{ height: 8, flex: 1 }}>
                    <div className="meter-fill" style={{ width: `${pct}%`, background: accent }} />
                  </div>
                  <span className="mono" style={{ width: 92, textAlign: 'right', fontSize: 12 }}>
                    {formatDuration(score, lang)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clean Visual App Activity List */}
      {sortedItems.length === 0 ? (
        <div className="empty-state">
          <Activity size={26} color="var(--accent-amber)" />
          <div>{t('usageEmptyMsg')}</div>
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="usage-feed-head">
            <span>{t('colApp')}</span>
            <span>{t('colActiveTime')}</span>
            <span>{lang === 'en' ? 'Resources' : 'Kaynak Kullanımı'}</span>
            <span style={{ textAlign: 'right' }}>{t('colStorage')}</span>
          </div>
          <div className="usage-feed" style={{ maxHeight: 460, overflowY: 'auto' }}>
            {sortedItems.map((item) => {
              const catMeta = CATEGORY_MAP[item.category];
              const accent = catMeta?.accent || 'var(--accent-primary)';
              const durationScore = item.activeSeconds > 0 ? item.activeSeconds : item.runningSeconds;
              const pct = Math.max(4, Math.round((durationScore / maxBarScore) * 100));
              const cpuRounded = Math.round(item.avgCpuPct);
              const gpuRounded = Math.round(item.avgGpuPct);
              const ramTooltip = `${t('usagePeakLabel')}: ${formatBytes(item.peakRamBytes)}`;
              const timeTooltip = `${t('usageOpenLabel')}: ${formatDuration(item.runningSeconds, lang)}`;

              return (
                <div className="usage-feed-row" key={item.key}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div
                      className="app-icon-box"
                      style={{ width: 34, height: 34, fontSize: 11.5, borderRadius: 10 }}
                    >
                      {icons[item.key] ? (
                        <img src={icons[item.key]} alt="" style={{ width: 22, height: 22 }} />
                      ) : (
                        getInitials(item.displayName)
                      )}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span
                          style={{
                            color: 'var(--ink-primary)',
                            fontWeight: 600,
                            fontSize: 13.5,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={item.displayName}
                        >
                          {item.displayName}
                        </span>
                        {item.isForegroundNow ? (
                          <span className="risk-pill safe">{t('usageFocusBadge')}</span>
                        ) : item.isRunningNow ? (
                          <span
                            className="app-badge"
                            style={{
                              color: 'var(--status-safe-ink)',
                              borderColor: 'var(--status-safe-border)',
                              background: 'var(--status-safe-dim)',
                              borderRadius: 999,
                            }}
                          >
                            {t('usageLiveBadge')}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        {catText[item.category]?.shortLabel || item.category}
                      </div>
                    </div>
                  </div>

                  <div className="usage-time-cell" title={timeTooltip}>
                    <span
                      className="mono"
                      style={{ color: 'var(--ink-primary)', fontWeight: 600, fontSize: 12.5 }}
                    >
                      {formatDuration(durationScore, lang)}
                    </span>
                    <div className="meter-track" style={{ height: 5 }}>
                      <div className="meter-fill" style={{ width: `${pct}%`, background: accent }} />
                    </div>
                  </div>

                  <div className="usage-metrics-cell">
                    <span className="usage-metric-chip" title={ramTooltip}>
                      RAM <strong>{formatBytes(item.avgRamBytes)}</strong>
                    </span>
                    <span
                      className={`usage-metric-chip ${item.avgCpuPct > 25 ? 'hot' : ''}`}
                      title={
                        item.isRunningNow
                          ? `CPU ${item.liveCpuPct.toFixed(1)}%`
                          : undefined
                      }
                    >
                      CPU <strong>{cpuRounded}%</strong>
                    </span>
                    {item.avgGpuPct >= 1 && (
                      <span
                        className="usage-metric-chip gpu"
                        title={
                          item.isRunningNow
                            ? `GPU ${item.liveGpuPct.toFixed(1)}%`
                            : undefined
                        }
                      >
                        GPU <strong>{gpuRounded}%</strong>
                      </span>
                    )}
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <span
                      className="mono"
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: item.storageBytes > 0 ? 'var(--ink-secondary)' : 'var(--ink-muted)',
                      }}
                    >
                      {item.storageBytes > 0 ? formatBytes(item.storageBytes) : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmResetOpen}
        title={t('usageResetBtn')}
        description={
          lang === 'en'
            ? 'All recorded app usage durations and RAM/CPU/GPU averages will be cleared permanently.'
            : 'Kaydedilmiş tüm uygulama kullanım süreleri ile RAM/CPU/GPU ortalamaları kalıcı olarak sıfırlanacak.'
        }
        confirmLabel={t('usageResetBtn')}
        cancelLabel={t('cancelBtn')}
        variant="danger"
        confirmIcon={<RotateCcw size={13} />}
        onConfirm={() => void handleReset()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
