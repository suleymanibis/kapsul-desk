import { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  CheckCircle2,
  Folder,
  FolderOpen,
  History,
  LayoutDashboard,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  AntiScrambleStatus,
  AppSettings,
  AutoWatchStatus,
  DesktopAnalyzeResult,
  DesktopPatternId,
  HistoryTransaction,
  OrganizePlan,
  OrganizePlanOptions,
} from '@shared/types';
import { DESKTOP_PATTERNS } from '@shared/categories';
import { DESKTOP_PATTERN_I18N, useI18n } from '../i18n';
import { formatBytes, formatRelativeTime } from '../utils/format';
import { DesktopZonesStudio } from './DesktopZonesStudio';
import { DesktopGroupsStudio } from './DesktopGroupsStudio';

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
  const patText = DESKTOP_PATTERN_I18N[lang];
  const [subMode, setSubMode] = useState<'groups' | 'zones' | 'folders'>('groups');
  const [patternId, setPatternId] = useState<DesktopPatternId>('smart-categories');
  const [options, setOptions] = useState<OrganizePlanOptions>({
    keepShortcutsLoose: false,
    includeExistingFolders: false,
    prefixNumbers: true,
  });
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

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
        if (!cancelled) setPlan(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [desktopData, patternId, options]);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen]);

  const activeMoves = useMemo(() => plan?.moves.filter((m) => m.enabled) ?? [], [plan]);
  const activeBuckets = useMemo(() => {
    const map = new Map<string, { name: string; count: number; items: string[] }>();
    for (const m of activeMoves) {
      const entry = map.get(m.bucket) ?? { name: m.bucket, count: 0, items: [] };
      entry.count += 1;
      entry.items.push(m.fileName);
      map.set(m.bucket, entry);
    }
    return Array.from(map.values());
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
        label: `${lang === 'en' ? 'Desktop' : 'Masaüstü'}: ${selectedPatLabel}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      await onRefresh();
      if (res.failedCount > 0) {
        onApplyComplete(
          lang === 'en'
            ? `Moved ${res.movedCount} items, skipped ${res.failedCount}.`
            : `${res.movedCount} öğe taşındı, ${res.failedCount} öğe atlandı.`,
          true
        );
      } else {
        onApplyComplete(
          lang === 'en'
            ? `Organized ${res.movedCount} desktop items using "${selectedPatLabel}".`
            : `${res.movedCount} öğe "${selectedPatLabel}" düzenine göre masaüstünde gruplandı.`
        );
      }
    } catch (err) {
      onApplyComplete(
        err instanceof Error ? err.message : lang === 'en' ? 'Organization failed.' : 'Düzenleme başarısız oldu.',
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
        <div className="page-actions">
          <div className="segmented">
            <button
              className={subMode === 'groups' ? 'active' : ''}
              onClick={() => setSubMode('groups')}
            >
              <AppWindow size={13} />
              {t('modeGroups')}
            </button>
            <button
              className={subMode === 'zones' ? 'active' : ''}
              onClick={() => setSubMode('zones')}
            >
              <LayoutDashboard size={13} />
              {t('modeZones')}
            </button>
            <button
              className={subMode === 'folders' ? 'active' : ''}
              onClick={() => setSubMode('folders')}
            >
              <Folder size={13} />
              {t('modeFolders')}
            </button>
          </div>
          {subMode === 'folders' && desktopData && (
            <button
              className="btn"
              onClick={() => window.kapsul.folder.openPath(desktopData.desktopPath)}
            >
              <FolderOpen size={14} />
              {t('openDesktopBtn')}
            </button>
          )}
          {subMode === 'folders' && (
            <>
              <button className="btn" onClick={onRefresh} disabled={loading}>
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
                {t('refreshBtn')}
              </button>
              <button
                className="btn btn-primary"
                disabled={applying || activeMoves.length === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Play size={13} fill="currentColor" />
                {applying ? t('applying') : `${t('applyLayoutBtn')} (${activeMoves.length})`}
              </button>
            </>
          )}
        </div>
      </div>

      {subMode === 'groups' ? (
        <DesktopGroupsStudio
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onToast={onApplyComplete}
        />
      ) : subMode === 'zones' ? (
        <DesktopZonesStudio
          settings={settings}
          watchStatus={watchStatus}
          antiScrambleStatus={antiScrambleStatus}
          onUpdateSettings={onUpdateSettings}
          onRestoreIconsNow={onRestoreIconsNow}
          onToast={onApplyComplete}
        />
      ) : (
        <>
          <div className="patterns-grid">
            {DESKTOP_PATTERNS.map((pat) => {
              const txt = patText[pat.id];
              return (
                <button
                  key={pat.id}
                  className={`pattern-card ${patternId === pat.id ? 'selected' : ''}`}
                  onClick={() => setPatternId(pat.id)}
                >
                  <div className="pattern-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span className="cat-dot" style={{ background: pat.accent }} />
                      <span className="pattern-name">{txt.name}</span>
                    </div>
                    {pat.recommended && <span className="pattern-tag">{t('recommendedBadge')}</span>}
                  </div>
                  <div className="pattern-desc">{txt.description}</div>
                  <div className="pattern-buckets">
                    {pat.buckets.slice(0, 4).map((b) => (
                      <span className="bucket-chip" key={b}>
                        {b}
                      </span>
                    ))}
                    {pat.buckets.length > 4 && (
                      <span className="bucket-chip">+{pat.buckets.length - 4}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="options-bar">
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={options.keepShortcutsLoose}
                onChange={(e) => setOptions({ ...options, keepShortcutsLoose: e.target.checked })}
              />
              {t('optKeepShortcuts')}
            </label>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={options.includeExistingFolders}
                onChange={(e) => setOptions({ ...options, includeExistingFolders: e.target.checked })}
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

          <div className="blueprint-frame">
            <div className="blueprint-topbar">
              <div className="blueprint-label">
                <Sparkles size={14} />
                <span>
                  {t('blueprintTitle')} — {selectedPatLabel}
                </span>
              </div>
              <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                {desktopData?.desktopPath || 'Desktop'} · {activeMoves.length} {t('toMoveWord')} ·{' '}
                {plan?.skipped.length ?? 0} {t('toKeepWord')}
              </span>
            </div>

            {!plan || activeBuckets.length === 0 ? (
              <div className="empty-state" style={{ padding: '26px 16px' }}>
                <CheckCircle2 size={22} color="var(--status-safe)" />
                <div>{t('desktopCleanMsg')}</div>
              </div>
            ) : (
              <div className="blueprint-zones">
                {activeBuckets.map((bucket) => (
                  <div className="blueprint-zone" key={bucket.name}>
                    <div className="blueprint-zone-head">
                      <div className="blueprint-zone-name" title={bucket.name}>
                        <Folder size={14} color={selectedPatternMeta.accent} />
                        <span>{bucket.name}</span>
                      </div>
                      <span className="nav-badge">{bucket.count}</span>
                    </div>
                    <div className="blueprint-zone-items">
                      {bucket.items.slice(0, 5).map((name, idx) => (
                        <div className="blueprint-file-chip" key={`${name}-${idx}`} title={name}>
                          {name}
                        </div>
                      ))}
                      {bucket.items.length > 5 && (
                        <div className="blueprint-file-chip" style={{ color: 'var(--ink-muted)' }}>
                          +{bucket.items.length - 5} {t('moreItems')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {plan && plan.moves.length > 0 && (
            <div className="panel">
              <div className="panel-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Layers size={16} color="var(--accent-amber)" />
                  <h3>
                    {t('movePlanTitle')} ({activeMoves.length} / {plan.moves.length} {t('selectedWord')})
                  </h3>
                </div>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  {t('totalWord')} {formatBytes(activeTotalSizeBytes)}
                </span>
              </div>
              <div className="plan-table-wrap">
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
                    {plan.moves.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={m.enabled}
                            onChange={() => toggleMove(m.id)}
                            style={{ accentColor: 'var(--accent-amber)' }}
                          />
                        </td>
                        <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{m.fileName}</td>
                        <td className="mono" style={{ color: 'var(--accent-amber-bright)' }}>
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
            </div>
          )}

          {desktopHistory.length > 0 && (
            <div className="panel">
              <div className="panel-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <History size={16} color="var(--ink-secondary)" />
                  <h3>{t('desktopHistoryTitle')}</h3>
                </div>
              </div>
              <div className="history-list">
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
                      <button className="btn btn-sm" onClick={() => onUndo(tx.id)}>
                        <RotateCcw size={12} />
                        {t('undoBtn')}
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
                <h3>{t('modalDesktopTitle')}</h3>
                <p>
                  {lang === 'en' ? (
                    <>
                      <strong>{activeMoves.length}</strong> items in{' '}
                      <span className="mono">{plan?.rootPath}</span> will be organized into{' '}
                      <strong>{selectedPatLabel}</strong> folders. No files are deleted and you can Undo in one click.
                    </>
                  ) : (
                    <>
                      <strong>{activeMoves.length}</strong> öğe{' '}
                      <span className="mono">{plan?.rootPath}</span> içinde{' '}
                      <strong>{selectedPatLabel}</strong> patternine göre klasörlenecek.
                      Hiçbir dosya silinmez ve işlem tek tıkla geri alınabilir.
                    </>
                  )}
                </p>
                <div className="modal-actions">
                  <button className="btn" onClick={() => setConfirmOpen(false)}>
                    {t('cancelBtn')}
                  </button>
                  <button className="btn btn-primary" onClick={handleApply}>
                    {t('confirmApplyBtn')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
