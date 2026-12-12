import { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  History,
  LayoutDashboard,
  Play,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type {
  AntiScrambleStatus,
  AppSettings,
  AutoWatchStatus,
  DesktopAnalyzeResult,
  DesktopPatternId,
  HistoryTransaction,
  LiveDesktopState,
  OrganizePlan,
  OrganizePlanOptions,
} from '@shared/types';
import { DESKTOP_PATTERNS } from '@shared/categories';
import { DESKTOP_PATTERN_I18N, useI18n } from '../i18n';
import { formatBytes, formatRelativeTime } from '../utils/format';
import { DesktopZonesStudio } from './DesktopZonesStudio';
import { DesktopGroupsStudio } from './DesktopGroupsStudio';
import { FoldersLivePreview } from './LiveDesktopPreview';
import { ConfirmModal } from './ConfirmModal';

interface DesktopViewProps {
  desktopData: DesktopAnalyzeResult | null;
  history: HistoryTransaction[];
  settings: AppSettings;
  watchStatus: AutoWatchStatus | null;
  antiScrambleStatus: AntiScrambleStatus | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRestoreIconsNow: () => Promise<void>;
  onApplyComplete: (msg: string, isError?: boolean) => void;
  onUndo: (txId: string) => Promise<unknown>;
}

export function DesktopView({
  desktopData,
  history,
  settings,
  watchStatus,
  antiScrambleStatus,
  loading,
  onRefresh,
  onUpdateSettings,
  onRestoreIconsNow,
  onApplyComplete,
  onUndo,
}: DesktopViewProps) {
  const { lang, t } = useI18n();
  const isEn = lang !== 'tr';
  const patText = DESKTOP_PATTERN_I18N[lang];
  const [subMode, setSubMode] = useState<'groups' | 'zones' | 'folders'>('groups');
  const [liveDesktop, setLiveDesktop] = useState<LiveDesktopState | null>(null);
  const [liveWallpaperUrl, setLiveWallpaperUrl] = useState<string | null>(null);
  const [patternId, setPatternId] = useState<DesktopPatternId>('smart-categories');
  const [options, setOptions] = useState<OrganizePlanOptions>({
    keepShortcutsLoose: false,
    includeExistingFolders: false,
    prefixNumbers: true,
  });
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);
  const [showMovePlan, setShowMovePlan] = useState(false);
  const [showFolderHistory, setShowFolderHistory] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Load active Windows wallpaper immediately (fast nativeImage path) and watch for live changes
  useEffect(() => {
    let cancelled = false;
    window.kapsul.groups
      .getWallpaper?.(true)
      .then((url) => {
        if (!cancelled && url) setLiveWallpaperUrl(url);
      })
      .catch(() => {});
    const unsub = window.kapsul.groups.onWallpaperChanged?.((url) => {
      if (!cancelled) setLiveWallpaperUrl(url);
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  // Fetch live desktop wallpaper & icon snapshot once for Groups & Folders previews
  useEffect(() => {
    let cancelled = false;
    window.kapsul.zones
      .readState()
      .then((st) => {
        if (!cancelled) setLiveDesktop(st);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktopData]);

  useEffect(() => {
    if (!desktopData) return;
    let cancelled = false;
    window.kapsul.desktop
      .plan({
        items: desktopData.items,
        rootPath: desktopData.desktopPath,
        patternId,
        options,
      })
      .then((next) => {
        if (!cancelled) {
          setPlan(next);
          setSelectedBucket(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktopData, patternId, options]);

  const activeMoves = useMemo(() => plan?.moves.filter((m) => m.enabled) ?? [], [plan]);
  const visiblePlanMoves = useMemo(() => {
    if (!plan) return [];
    if (!selectedBucket) return plan.moves;
    return plan.moves.filter((m) => m.bucket === selectedBucket);
  }, [plan, selectedBucket]);

  const activeBucketCount = useMemo(() => {
    const set = new Set<string>();
    for (const m of activeMoves) set.add(m.bucket);
    return set.size;
  }, [activeMoves]);

  const activeTotalSizeBytes = useMemo(
    () => activeMoves.reduce((sum, m) => sum + m.sizeBytes, 0),
    [activeMoves]
  );

  const desktopHistory = history.filter((h) => h.kind === 'desktop').slice(0, 6);
  const selectedPatternMeta = DESKTOP_PATTERNS.find((p) => p.id === patternId) ?? DESKTOP_PATTERNS[0];
  const selectedPatLabel = patText[selectedPatternMeta.id].name;

  const toggleMove = (moveId: string) => {
    if (!plan) return;
    setPlan({
      ...plan,
      moves: plan.moves.map((m) => (m.id === moveId ? { ...m, enabled: !m.enabled } : m)),
    });
  };

  const handleApply = async () => {
    if (!plan || activeMoves.length === 0) return;
    setConfirmOpen(false);
    setApplying(true);
    try {
      const res = await window.kapsul.desktop.apply({
        label: `${isEn ? 'Desktop' : 'Masaüstü'}: ${selectedPatLabel}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      await onRefresh();
      if (res.failedCount > 0) {
        onApplyComplete(
          isEn
            ? `Moved ${res.movedCount} items, skipped ${res.failedCount}.`
            : `${res.movedCount} öğe taşındı, ${res.failedCount} öğe atlandı.`,
          true
        );
      } else {
        onApplyComplete(
          isEn
            ? `Organized ${res.movedCount} desktop items using "${selectedPatLabel}".`
            : `${res.movedCount} öğe "${selectedPatLabel}" düzenine göre masaüstünde gruplandı.`
        );
      }
    } catch (err) {
      onApplyComplete(
        err instanceof Error ? err.message : isEn ? 'Organization failed.' : 'Düzenleme başarısız oldu.',
        true
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('desktopHeading')}</h1>
          <p>
            {subMode === 'groups'
              ? t('desktopDescGroups')
              : subMode === 'zones'
                ? t('desktopDescZones')
                : t('desktopDescFolders')}
          </p>
        </div>
        <div className="page-actions" data-tour="desktop-modes">
          <div className="segmented">
            <button
              type="button"
              className={subMode === 'groups' ? 'active' : ''}
              onClick={() => setSubMode('groups')}
            >
              <AppWindow size={13} />
              {t('modeGroups')}
            </button>
            <button
              type="button"
              className={subMode === 'zones' ? 'active' : ''}
              onClick={() => setSubMode('zones')}
            >
              <LayoutDashboard size={13} />
              {t('modeZones')}
            </button>
            <button
              type="button"
              className={subMode === 'folders' ? 'active' : ''}
              onClick={() => setSubMode('folders')}
            >
              <Folder size={13} />
              {t('modeFolders')}
            </button>
          </div>
        </div>
      </div>

      {subMode === 'groups' ? (
        <DesktopGroupsStudio
          settings={settings}
          liveDesktop={liveDesktop}
          wallpaperUrl={liveWallpaperUrl || liveDesktop?.wallpaperPreviewDataUrl || null}
          onUpdateSettings={onUpdateSettings}
          onToast={onApplyComplete}
        />
      ) : subMode === 'zones' ? (
        <DesktopZonesStudio
          settings={settings}
          wallpaperUrl={liveWallpaperUrl || liveDesktop?.wallpaperPreviewDataUrl || null}
          watchStatus={watchStatus}
          antiScrambleStatus={antiScrambleStatus}
          onUpdateSettings={onUpdateSettings}
          onRestoreIconsNow={onRestoreIconsNow}
          onToast={onApplyComplete}
        />
      ) : (
        <div className="desk-mode-stack">
          {/* Compact 1-Row Pattern Selector + Actions */}
          <div className="desk-template-bar">
            <div className="desk-template-pills">
              {DESKTOP_PATTERNS.map((pat) => {
                const pt = patText[pat.id];
                return (
                  <button
                    key={pat.id}
                    type="button"
                    className={`desk-template-pill ${patternId === pat.id ? 'active' : ''}`}
                    onClick={() => setPatternId(pat.id)}
                    title={pt.description}
                  >
                    <span className="cat-dot" style={{ background: pat.accent, width: 7, height: 7 }} />
                    <span>{pt.name}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {desktopData && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => window.kapsul.folder.openPath(desktopData.desktopPath)}
                  title={t('openDesktopBtn')}
                >
                  <FolderOpen size={12} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={onRefresh}
                disabled={loading}
                title={t('refreshBtn')}
              >
                <RefreshCw size={12} className={loading ? 'spin' : ''} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={applying || activeMoves.length === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Play size={11} fill="currentColor" />
                <span>{applying ? t('applying') : isEn ? 'Apply' : 'Uygula'}</span>
                {activeMoves.length > 0 && <span className="btn-count">{activeMoves.length}</span>}
              </button>
            </div>
          </div>

          {/* 2-Column Live Folder Desktop Preview + Options Inspector */}
          <div className="desk-studio-grid">
            <FoldersLivePreview
              desktopData={desktopData}
              activeMoves={activeMoves}
              wallpaperDataUrl={liveWallpaperUrl || liveDesktop?.wallpaperPreviewDataUrl}
              selectedBucket={selectedBucket}
              onSelectBucket={(b) => {
                setSelectedBucket(b);
                if (b) setShowMovePlan(true);
              }}
            />

            <div className="desk-inspector-card">
              <div className="desk-inspector-body">
                <div className="desk-folder-summary">
                  <div className="desk-folder-metric">
                    <span>{isEn ? 'Target Folders' : 'Hedef Klasör'}</span>
                    <strong className="mono">{activeBucketCount}</strong>
                  </div>
                  <div className="desk-folder-metric">
                    <span>{isEn ? 'Items to Move' : 'Taşınacak Öğe'}</span>
                    <strong className="mono">{activeMoves.length}</strong>
                  </div>
                  <div className="desk-folder-metric">
                    <span>{t('totalWord')}</span>
                    <strong className="mono">{formatBytes(activeTotalSizeBytes)}</strong>
                  </div>
                </div>

                <div className="desk-guard-block" style={{ gap: 9 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                    {isEn ? 'Organization Options' : 'Düzenleme Seçenekleri'}
                  </span>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={options.keepShortcutsLoose}
                      onChange={(e) =>
                        setOptions({ ...options, keepShortcutsLoose: e.target.checked })
                      }
                    />
                    {t('optKeepShortcuts')}
                  </label>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={options.includeExistingFolders}
                      onChange={(e) =>
                        setOptions({ ...options, includeExistingFolders: e.target.checked })
                      }
                    />
                    {t('optIncludeFolders')}
                  </label>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={options.prefixNumbers}
                      onChange={(e) => setOptions({ ...options, prefixNumbers: e.target.checked })}
                    />
                    {t('optPrefixNumbers')}
                  </label>
                </div>

                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                  {isEn
                    ? 'Click any folder in the live preview to inspect its files. Every move is 100% reversible.'
                    : 'İçeriğini incelemek için önizlemedeki klasörlere tıkla. Tüm taşımalar tek tıkla geri alınabilir.'}
                </p>
              </div>
            </div>
          </div>

          {/* Collapsible Move Plan & History */}
          <div className="desk-collapsible-row">
            {plan && plan.moves.length > 0 && (
              <div className="desk-drawer-card">
                <button
                  type="button"
                  className="desk-drawer-trigger"
                  onClick={() => setShowMovePlan((v) => !v)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {showMovePlan ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span>{t('movePlanTitle')}</span>
                    <span className="nav-badge">
                      {activeMoves.length} / {plan.moves.length}
                    </span>
                    {selectedBucket && (
                      <span className="nav-badge mono">{selectedBucket}</span>
                    )}
                  </span>
                  {selectedBucket && (
                    <span
                      style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedBucket(null);
                      }}
                    >
                      {isEn ? 'Show all' : 'Tümünü göster'}
                    </span>
                  )}
                </button>

                {showMovePlan && (
                  <div className="plan-table-wrap" style={{ marginTop: 10 }}>
                    <table className="plan-table">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }} />
                          <th>{t('colItem')}</th>
                          <th>{t('colTargetFolder')}</th>
                          <th>{t('colReason')}</th>
                          <th style={{ textAlign: 'right' }}>{t('colSize')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visiblePlanMoves.map((m) => (
                          <tr key={m.id}>
                            <td>
                              <input
                                type="checkbox"
                                checked={m.enabled}
                                onChange={() => toggleMove(m.id)}
                                style={{ accentColor: 'var(--ink-primary)' }}
                              />
                            </td>
                            <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{m.fileName}</td>
                            <td className="mono" style={{ color: 'var(--ink-primary)' }}>
                              {m.bucket}/
                            </td>
                            <td>{m.reason}</td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {m.isDirectory ? t('folderWord') : formatBytes(m.sizeBytes)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {desktopHistory.length > 0 && (
              <div className="desk-drawer-card">
                <button
                  type="button"
                  className="desk-drawer-trigger"
                  onClick={() => setShowFolderHistory((v) => !v)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {showFolderHistory ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <History size={14} />
                    <span>{t('desktopHistoryTitle')}</span>
                    <span className="nav-badge">{desktopHistory.length}</span>
                  </span>
                </button>

                {showFolderHistory && (
                  <div className="history-list" style={{ marginTop: 10 }}>
                    {desktopHistory.map((tx) => (
                      <div className="history-row" key={tx.id}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{tx.label}</div>
                          <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                            {tx.moves.length} {t('itemsWord')} · {formatRelativeTime(tx.createdAt, lang)}
                          </div>
                        </div>
                        {tx.undone ? (
                          <span className="nav-badge">{t('undoneBadge')}</span>
                        ) : (
                          <button type="button" className="btn btn-sm" onClick={() => onUndo(tx.id)}>
                            <RotateCcw size={12} />
                            {t('undoBtn')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <ConfirmModal
            open={confirmOpen}
            title={t('modalDesktopTitle')}
            description={
              isEn ? (
                <>
                  <strong>{activeMoves.length}</strong> items in{' '}
                  <span className="mono">{plan?.rootPath}</span> will be organized into{' '}
                  <strong>{selectedPatLabel}</strong> folders. No files are deleted and you can Undo in one click.
                </>
              ) : (
                <>
                  <strong>{activeMoves.length}</strong> öğe{' '}
                  <span className="mono">{plan?.rootPath}</span> içinde{' '}
                  <strong>{selectedPatLabel}</strong> düzenine göre klasörlenecek.
                  Hiçbir dosya silinmez ve işlem tek tıkla geri alınabilir.
                </>
              )
            }
            confirmLabel={t('confirmApplyBtn')}
            cancelLabel={t('cancelBtn')}
            variant="primary"
            busy={applying}
            onConfirm={() => void handleApply()}
            onCancel={() => setConfirmOpen(false)}
          />
        </div>
      )}
    </div>
  );
}
