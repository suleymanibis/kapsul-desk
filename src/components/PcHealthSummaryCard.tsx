import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  HardDrive,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PcHealthSummary } from '@shared/types';
import { useI18n } from '../i18n';
import { formatBytes, formatRelativeTime } from '../utils/format';

interface PcHealthSummaryCardProps {
  summary: PcHealthSummary | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenApps: (filterUnusedHeavy: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
}

export function PcHealthSummaryCard({
  summary,
  loading,
  onRefresh,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
}: PcHealthSummaryCardProps) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const [expanded, setExpanded] = useState(false);

  const status = summary?.status ?? 'good';
  const unusedCount = summary?.unusedHeavyApps.length ?? 0;
  const unusedTotalBytes = summary?.unusedHeavyTotalBytes ?? 0;
  const highImpactCount = summary?.highImpactStartupApps.length ?? 0;
  const pendingBytes = summary?.pendingJunkBytes ?? 0;
  const pendingFiles = summary?.pendingJunkFiles ?? 0;

  const hasSuggestions =
    status !== 'good' || unusedCount > 0 || highImpactCount > 0 || pendingBytes > 0;

  const statusBadgeText = hasSuggestions
    ? isEn
      ? 'Suggestions to free up space'
      : 'Alan açmak için öneriler'
    : isEn
      ? 'System healthy'
      : 'Sistem sağlıklı';

  const reviewablePart =
    unusedTotalBytes > 0
      ? isEn
        ? `${formatBytes(unusedTotalBytes)} reviewable`
        : `${formatBytes(unusedTotalBytes)} incelenebilir`
      : isEn
        ? 'No large idle apps'
        : 'Büyük bekleyen uygulama yok';

  const startupPart =
    highImpactCount === 0
      ? isEn
        ? 'Startup normal'
        : 'Başlangıç normal'
      : highImpactCount === 1
        ? isEn
          ? '1 heavy startup app'
          : '1 ağır başlangıç uygulaması'
        : isEn
          ? `${highImpactCount} heavy startup apps`
          : `${highImpactCount} ağır başlangıç uygulaması`;

  const tempPart =
    pendingBytes > 0
      ? isEn
        ? `${formatBytes(pendingBytes)} temporary files`
        : `${formatBytes(pendingBytes)} geçici dosya`
      : isEn
        ? 'Temporary files clean'
        : 'Geçici dosyalar temiz';

  const unusedTopNames = (summary?.unusedHeavyApps ?? [])
    .slice(0, 3)
    .map((a) => a.name)
    .join(', ');

  const highImpactNames = (summary?.highImpactStartupApps ?? [])
    .slice(0, 3)
    .map((a) => a.name)
    .join(', ');

  const lastCleanedText = summary?.lastJunkCleanedAt
    ? formatRelativeTime(summary.lastJunkCleanedAt, lang)
    : null;

  return (
    <section
      className={`pc-health-bar ${expanded ? 'expanded' : ''}`}
      aria-label={isEn ? 'PC Health Summary' : 'PC Sağlık Özeti'}
    >
      {/* Single Compact Summary Line — Click to Expand Details */}
      <div className="pc-health-bar-head">
        <button
          type="button"
          className="pc-health-bar-trigger"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className={`pc-health-pill ${hasSuggestions ? 'suggestions' : 'good'}`}>
            {hasSuggestions ? <Sparkles size={12} /> : <ShieldCheck size={12} />}
            <span>{statusBadgeText}</span>
          </span>

          <span className="pc-health-inline-summary">
            {loading && !summary ? (
              <span>{isEn ? 'Scanning system summary...' : 'Sistem özeti taranıyor...'}</span>
            ) : (
              <>
                <span className="pc-health-inline-item">{reviewablePart}</span>
                <span className="pc-health-inline-sep" aria-hidden="true">·</span>
                <span className="pc-health-inline-item">{startupPart}</span>
                <span className="pc-health-inline-sep" aria-hidden="true">·</span>
                <span className="pc-health-inline-item">{tempPart}</span>
              </>
            )}
          </span>

          <span className="pc-health-expand-hint">
            <span>{expanded ? (isEn ? 'Hide' : 'Gizle') : isEn ? 'Details' : 'Detaylar'}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        <button
          type="button"
          className="icon-btn pc-health-refresh-btn"
          onClick={onRefresh}
          disabled={loading}
          title={isEn ? 'Refresh summary' : 'Özeti yenile'}
          aria-label={isEn ? 'Refresh summary' : 'Özeti yenile'}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
        </button>
      </div>

      {/* Expandable 3-Tile Breakdown */}
      {expanded && (
        <div className="pc-health-details-grid">
          {/* Tile 1: Large Apps Not Opened Recently (neutral, non-judgmental) */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <HardDrive size={13} />
                <span>{isEn ? 'Infrequently Used Large Apps' : 'Seyrek Kullanılan Büyük Uygulamalar'}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {unusedCount > 0
                    ? isEn
                      ? `${unusedCount} apps`
                      : `${unusedCount} uygulama`
                    : isEn
                      ? 'None found'
                      : 'Bulunmadı'}
                </strong>
                {unusedCount > 0 && unusedTotalBytes > 0 && (
                  <span className="mono pc-health-tile-subval">{formatBytes(unusedTotalBytes)}</span>
                )}
              </div>
              <div className="pc-health-tile-desc" title={unusedTopNames || undefined}>
                {unusedCount > 0
                  ? unusedTopNames
                  : isEn
                    ? 'No apps over 500 MB idle for 60+ days'
                    : '60+ gündür açılmayan 500 MB üstü uygulama yok'}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{isEn ? '60+ days idle · 500 MB+' : '60+ gün · 500 MB+'}</span>
              <button type="button" className="btn btn-sm" onClick={() => onOpenApps(unusedCount > 0)}>
                {isEn ? 'Review' : 'İncele'}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 2: High-Impact Startup */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <Rocket size={13} />
                <span>{isEn ? 'Startup Impact' : 'Başlangıç Etkisi'}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {highImpactCount > 0
                    ? isEn
                      ? `${highImpactCount} heavy`
                      : `${highImpactCount} ağır`
                    : isEn
                      ? 'Normal'
                      : 'Normal'}
                </strong>
              </div>
              <div className="pc-health-tile-desc" title={highImpactNames || undefined}>
                {highImpactCount > 0
                  ? highImpactNames
                  : isEn
                    ? 'No high-impact startup apps enabled'
                    : 'Yüksek etkili başlangıç uygulaması etkin değil'}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{isEn ? 'Windows boot items' : 'Açılış öğeleri'}</span>
              <button type="button" className="btn btn-sm" onClick={onOpenStartup}>
                {isEn ? 'Manage' : 'Yönet'}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 3: Temporary Files */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <Trash2 size={13} />
                <span>{isEn ? 'Temporary Files' : 'Geçici Dosyalar'}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {pendingBytes > 0 ? formatBytes(pendingBytes) : isEn ? 'Clean' : 'Temiz'}
                </strong>
                {pendingFiles > 0 && (
                  <span className="mono pc-health-tile-subval">
                    {isEn ? `${pendingFiles} files` : `${pendingFiles} dosya`}
                  </span>
                )}
              </div>
              <div className="pc-health-tile-desc">
                {lastCleanedText
                  ? isEn
                    ? `Last cleaned ${lastCleanedText}`
                    : `Son temizlik: ${lastCleanedText}`
                  : pendingBytes > 0
                    ? isEn
                      ? 'Safe cache & temp files ready to clear'
                      : 'Güvenle temizlenebilir önbellek ve geçici dosyalar'
                    : isEn
                      ? 'No temporary clutter detected'
                      : 'Birikmiş geçici dosya bulunmadı'}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{isEn ? 'Safe cache & temp' : 'Önbellek ve geçici'}</span>
              <button type="button" className="btn btn-sm" onClick={onOpenCleaner}>
                {isEn ? 'Clean' : 'Temizle'}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
