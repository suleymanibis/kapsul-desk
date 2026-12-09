import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  HardDrive,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AppLanguage, PcHealthSummary } from '@shared/types';
import { formatBytes, formatRelativeTime } from '../utils/format';

export interface PcHealthSummaryCardProps {
  summary: PcHealthSummary | null;
  loading: boolean;
  lang: AppLanguage;
  onRefresh: () => void;
  onOpenApps: (filterHeavyUnused?: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
}

function summarizeNames(names: string[], maxVisible = 2): string {
  if (names.length === 0) return '';
  const shown = names.slice(0, maxVisible).join(', ');
  const extra = names.length - maxVisible;
  return extra > 0 ? `${shown} +${extra}` : shown;
}

export function PcHealthSummaryCard({
  summary,
  loading,
  lang,
  onRefresh,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
}: PcHealthSummaryCardProps) {
  const isEn = lang === 'en';

  const statusMeta = (() => {
    if (!summary) {
      return {
        label: isEn ? 'Ready to Check' : 'Kontrole Hazır',
        color: 'var(--ink-secondary)',
        bg: 'var(--bg-inset)',
        border: 'var(--border-hairline)',
        icon: <ShieldCheck size={15} />,
      };
    }
    if (summary.status === 'warning') {
      return {
        label: isEn ? 'Cleanup Suggested' : 'Temizlik Önerilir',
        color: 'var(--status-danger-ink)',
        bg: 'var(--status-danger-dim)',
        border: 'var(--status-danger-border)',
        icon: <AlertTriangle size={15} />,
      };
    }
    if (summary.status === 'attention') {
      return {
        label: isEn ? 'Worth Reviewing' : 'İncelenebilir',
        color: 'var(--status-warn-ink)',
        bg: 'var(--status-warn-dim)',
        border: 'var(--status-warn-border)',
        icon: <AlertCircle size={15} />,
      };
    }
    return {
      label: isEn ? 'System Healthy' : 'Sistem Sağlıklı',
      color: 'var(--status-safe-ink)',
      bg: 'var(--status-safe-dim)',
      border: 'var(--status-safe-border)',
      icon: <ShieldCheck size={15} />,
    };
  })();

  const unusedCount = summary?.unusedHeavyApps.length ?? 0;
  const unusedTotalBytes = summary?.unusedHeavyTotalBytes ?? 0;
  const unusedTopNames = summarizeNames(
    (summary?.unusedHeavyApps ?? []).map((item) => item.name),
    2,
  );

  const highImpactApps = summary?.highImpactStartupApps ?? [];
  const highImpactCount = highImpactApps.length;
  const highImpactNames = summarizeNames(
    highImpactApps.map((item) => item.name),
    2,
  );

  const pendingBytes = summary?.pendingJunkBytes ?? 0;
  const pendingFiles = summary?.pendingJunkFiles ?? 0;
  const lastCleanedText = summary?.lastJunkCleanedAt
    ? formatRelativeTime(summary.lastJunkCleanedAt, lang)
    : '';

  const computedRel = summary?.computedAt ? formatRelativeTime(summary.computedAt, lang) : '';

  return (
    <section
      className="pc-health-card"
      aria-label={isEn ? 'PC Health Summary' : 'Sistem Sağlığı Özeti'}
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-hairline)',
        borderRadius: 'var(--radius-md)',
        padding: '15px 16px',
        boxShadow: 'var(--shadow-card)',
        marginBottom: 18,
      }}
    >
      {/* Header Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 13,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 'var(--radius-sm)',
              background: statusMeta.bg,
              border: `1px solid ${statusMeta.border}`,
              color: statusMeta.color,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {statusMeta.icon}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-display)',
                  fontSize: 14.5,
                  fontWeight: 700,
                  color: 'var(--ink-primary)',
                }}
              >
                {isEn ? 'PC Health Summary' : 'Sistem Sağlığı Özeti'}
              </h3>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: statusMeta.bg,
                  border: `1px solid ${statusMeta.border}`,
                  color: statusMeta.color,
                }}
              >
                {statusMeta.label}
              </span>
            </div>
            {computedRel && (
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 1 }}>
                {isEn ? `Updated ${computedRel}` : `Güncellendi: ${computedRel}`}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={13} className={loading ? 'spin' : undefined} />
          {loading
            ? isEn
              ? 'Scanning...'
              : 'Taranıyor...'
            : isEn
              ? 'Refresh'
              : 'Yenile'}
        </button>
      </div>

      {/* 3-Tile Responsive Grid */}
      {loading && !summary ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              style={{
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-hairline)',
                padding: '13px 14px',
                minHeight: 110,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                opacity: 0.65,
              }}
            >
              <div
                style={{
                  width: '62%',
                  height: 11,
                  borderRadius: 6,
                  background: 'var(--border-hairline)',
                }}
              />
              <div
                style={{
                  width: '44%',
                  height: 18,
                  borderRadius: 6,
                  background: 'var(--border-strong)',
                }}
              />
              <div
                style={{
                  width: '80%',
                  height: 10,
                  borderRadius: 6,
                  background: 'var(--border-hairline)',
                }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          {/* Tile 1: Unused Large Apps */}
          <div
            className="pc-health-tile"
            style={{
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-inset)',
              border: `1px solid ${
                unusedCount > 0 ? 'var(--status-warn-border)' : 'var(--border-hairline)'
              }`,
              padding: '13px 14px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--ink-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <HardDrive
                    size={14}
                    color={unusedCount > 0 ? 'var(--status-warn)' : 'var(--status-safe)'}
                  />
                  {isEn ? 'Unused Large Apps' : 'Kullanılmayan Büyük Uygulamalar'}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 4,
                }}
              >
                <strong
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 19,
                    fontWeight: 700,
                    color: unusedCount > 0 ? 'var(--ink-primary)' : 'var(--status-safe-ink)',
                  }}
                >
                  {unusedCount > 0
                    ? isEn
                      ? `${unusedCount} apps`
                      : `${unusedCount} uygulama`
                    : isEn
                      ? 'All clear'
                      : 'Temiz'}
                </strong>
                {unusedCount > 0 && unusedTotalBytes > 0 && (
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--status-warn-ink)',
                    }}
                  >
                    {formatBytes(unusedTotalBytes)}
                  </span>
                )}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--ink-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={unusedTopNames || undefined}
              >
                {unusedCount > 0
                  ? unusedTopNames
                  : isEn
                    ? '60+ days idle · Over 500 MB'
                    : '60+ gün kullanılmayan · 500 MB üstü'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {isEn ? '60+ days · 500 MB+' : '60+ gün · 500 MB+'}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenApps(unusedCount > 0)}
              >
                {isEn ? 'Review' : 'İncele'}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 2: High-Impact Startup */}
          <div
            className="pc-health-tile"
            style={{
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-inset)',
              border: `1px solid ${
                highImpactCount >= 3 ? 'var(--status-warn-border)' : 'var(--border-hairline)'
              }`,
              padding: '13px 14px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--ink-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Rocket
                    size={14}
                    color={highImpactCount > 0 ? 'var(--accent-primary)' : 'var(--status-safe)'}
                  />
                  {isEn ? 'High-Impact Startup' : 'Yüksek Etkili Başlangıç'}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 4,
                }}
              >
                <strong
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 19,
                    fontWeight: 700,
                    color: highImpactCount > 0 ? 'var(--ink-primary)' : 'var(--status-safe-ink)',
                  }}
                >
                  {highImpactCount > 0
                    ? isEn
                      ? `${highImpactCount} active`
                      : `${highImpactCount} etkin`
                    : isEn
                      ? 'Fast boot'
                      : 'Hızlı açılış'}
                </strong>
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--ink-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={highImpactNames || undefined}
              >
                {highImpactCount > 0
                  ? highImpactNames
                  : isEn
                    ? 'No heavy startup apps enabled'
                    : 'Etkin ağır başlangıç uygulaması yok'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {isEn ? 'Windows boot impact' : 'Açılış yükü'}
              </span>
              <button type="button" className="btn btn-sm" onClick={onOpenStartup}>
                {isEn ? 'Manage' : 'Yönet'}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 3: Pending Temp Files */}
          <div
            className="pc-health-tile"
            style={{
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-inset)',
              border: `1px solid ${
                pendingBytes >= 500 * 1024 * 1024
                  ? 'var(--status-danger-border)'
                  : pendingBytes >= 100 * 1024 * 1024
                    ? 'var(--status-warn-border)'
                    : 'var(--border-hairline)'
              }`,
              padding: '13px 14px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--ink-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Trash2
                    size={14}
                    color={
                      pendingBytes >= 500 * 1024 * 1024
                        ? 'var(--status-danger)'
                        : pendingBytes > 0
                          ? 'var(--status-info)'
                          : 'var(--status-safe)'
                    }
                  />
                  {isEn ? 'Pending Temp Files' : 'Biriken Geçici Dosyalar'}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 4,
                }}
              >
                <strong
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 19,
                    fontWeight: 700,
                    color: pendingBytes > 0 ? 'var(--ink-primary)' : 'var(--status-safe-ink)',
                  }}
                >
                  {pendingBytes > 0
                    ? formatBytes(pendingBytes)
                    : isEn
                      ? 'Clean'
                      : 'Temiz'}
                </strong>
                {pendingFiles > 0 && (
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11.5,
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {isEn ? `${pendingFiles} files` : `${pendingFiles} dosya`}
                  </span>
                )}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--ink-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {lastCleanedText
                  ? isEn
                    ? `Last cleaned ${lastCleanedText}`
                    : `Son temizlik: ${lastCleanedText}`
                  : pendingBytes > 0
                    ? isEn
                      ? 'Ready to reclaim safely'
                      : 'Güvenle temizlenmeye hazır'
                    : isEn
                      ? 'No temporary clutter detected'
                      : 'Birikmiş geçici dosya bulunmadı'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {isEn ? 'Safe cache & temp' : 'Önbellek ve geçici'}
              </span>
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
