import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  FileStack,
  Folder,
  FolderOpen,
  FolderSearch,
  FolderTree,
  History,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  CustomFolderRule,
  FolderMode,
  FolderStats,
  HistoryTransaction,
  OrganizePlan,
  SystemTelemetry,
  UndoResult,
} from '@shared/types';
import { useI18n } from '../i18n';
import { formatBytes, formatRelativeTime } from '../utils/format';
import { SubfolderManagerPanel } from './SubfolderManagerPanel';

interface FolderOrganizerViewProps {
  telemetry: SystemTelemetry | null;
  history: HistoryTransaction[];
  onApplyComplete: (msg: string, isError?: boolean) => void;
  onUndo: (txId: string) => Promise<UndoResult | null>;
}

interface FolderOpSummary {
  kind: 'apply' | 'undo';
  successCount: number;
  failedCount: number;
  removedDirs?: number;
  errors: Array<{ path: string; message: string }>;
}

export function FolderOrganizerView({
  telemetry,
  history,
  onApplyComplete,
  onUndo,
}: FolderOrganizerViewProps) {
  const { lang, t } = useI18n();
  const [section, setSection] = useState<'files' | 'subfolders'>('files');
  const [refreshKey, setRefreshKey] = useState(0);
  const [folderPath, setFolderPath] = useState<string>('');
  const [mode, setMode] = useState<FolderMode>('smart-category');
  const [includeSubfolders, setIncludeSubfolders] = useState(false);
  const [groupRareExtensions, setGroupRareExtensions] = useState(true);
  const [prefixNumbers, setPrefixNumbers] = useState(false);
  const [customRules, setCustomRules] = useState<CustomFolderRule[]>([]);
  const [rawExtInputs, setRawExtInputs] = useState<Record<string, string>>({});
  const [stats, setStats] = useState<FolderStats | null>(null);
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastOpSummary, setLastOpSummary] = useState<FolderOpSummary | null>(null);
  const analyzeReqRef = useRef(0);

  const modes: Array<{ id: FolderMode; label: string }> = [
    { id: 'smart-category', label: t('modeSmartCat') },
    { id: 'by-extension', label: t('modeByExt') },
    { id: 'by-date', label: t('modeByDate') },
    { id: 'by-size', label: t('modeBySize') },
    { id: 'custom-rules', label: t('modeCustomRules') },
  ];

  useEffect(() => {
    window.kapsul.folder
      .getRules()
      .then((loaded) => {
        setCustomRules(loaded);
        setRawExtInputs(Object.fromEntries(loaded.map((r) => [r.id, r.extensions.join(', ')])));
      })
      .catch(() => {});
  }, []);

  const analyzeTarget = useCallback(
    async (target: string) => {
      if (!target) return;
      const reqId = ++analyzeReqRef.current;
      setLoading(true);
      try {
        const [s, p] = await Promise.all([
          window.kapsul.folder.stats(target, includeSubfolders),
          window.kapsul.folder.plan(target, {
            mode,
            includeSubfolders,
            groupRareExtensions,
            prefixNumbers,
            customRules,
          }),
        ]);
        if (reqId !== analyzeReqRef.current) return;
        setStats(s);
        setPlan(p);
      } catch (err) {
        if (reqId !== analyzeReqRef.current) return;
        onApplyComplete(
          err instanceof Error ? err.message : lang === 'en' ? 'Failed to analyze folder.' : 'Klasör analiz edilemedi.',
          true
        );
      } finally {
        if (reqId === analyzeReqRef.current) {
          setLoading(false);
        }
      }
    },
    [includeSubfolders, mode, groupRareExtensions, prefixNumbers, customRules, onApplyComplete, lang]
  );

  useEffect(() => {
    if (folderPath) {
      void analyzeTarget(folderPath);
    }
  }, [folderPath, analyzeTarget]);

  const handlePickFolder = async () => {
    const picked = await window.kapsul.folder.pick();
    if (picked) setFolderPath(picked);
  };

  const activeMoves = plan?.moves.filter((m) => m.enabled) ?? [];
  const folderHistory = history.filter((h) => h.kind === 'folder').slice(0, 6);

  const toggleMove = (id: string) => {
    if (!plan) return;
    setPlan({
      ...plan,
      moves: plan.moves.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)),
    });
  };

  const handleApply = async () => {
    if (!plan || activeMoves.length === 0) return;
    setConfirmOpen(false);
    setApplying(true);
    try {
      const folderName = folderPath.split(/[\\/]/).filter(Boolean).pop() || folderPath;
      const res = await window.kapsul.folder.apply({
        label: `${lang === 'en' ? 'Folder' : 'Klasör'} (${folderName}): ${plan.patternName}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      setLastOpSummary({
        kind: 'apply',
        successCount: res.movedCount,
        failedCount: res.failedCount,
        errors: res.errors,
      });
      await analyzeTarget(folderPath);
      onApplyComplete(
        res.failedCount > 0
          ? lang === 'en'
            ? `Categorized ${res.movedCount} files, skipped ${res.failedCount}.`
            : `${res.movedCount} dosya kategorilendi, ${res.failedCount} dosya atlandı.`
          : lang === 'en'
            ? `Organized ${res.movedCount} files into ${plan.buckets.length} subfolders.`
            : `${res.movedCount} dosya ${plan.buckets.length} alt klasöre kategorilendi.`
      );
    } catch (err) {
      onApplyComplete(
        err instanceof Error ? err.message : lang === 'en' ? 'Categorization failed.' : 'Klasör kategorileme başarısız.',
        true
      );
    } finally {
      setApplying(false);
    }
  };

  const handleAddRule = () => {
    const id = `rule-${Date.now()}`;
    const next: CustomFolderRule = {
      id,
      folderName: lang === 'en' ? 'New_Category' : 'Yeni_Kategori',
      extensions: ['pdf', 'txt'],
      enabled: true,
    };
    setCustomRules([...customRules, next]);
    setRawExtInputs((prev) => ({ ...prev, [id]: 'pdf, txt' }));
  };

  const handleSaveRules = async () => {
    const saved = await window.kapsul.folder.saveRules(customRules);
    setCustomRules(saved);
    setRawExtInputs(Object.fromEntries(saved.map((r) => [r.id, r.extensions.join(', ')])));
    onApplyComplete(lang === 'en' ? 'Custom folder rules saved.' : 'Özel klasör kuralları kaydedildi.');
  };

  const handleGoParent = () => {
    if (!folderPath) return;
    const cleaned = folderPath.replace(/[\\/]+$/, '');
    const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
    if (idx > 2) {
      setFolderPath(cleaned.slice(0, idx));
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('folderHeading')}</h1>
          <p>{t('folderDesc')}</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={handlePickFolder}>
            <FolderSearch size={14} />
            {t('pickFolderBtn')}
          </button>
          {folderPath && (
            <>
              <button className="btn" onClick={handleGoParent} title={t('upFolderBtn')}>
                <ArrowUp size={14} />
                {t('upFolderBtn')}
              </button>
              <button
                className="btn"
                onClick={() => window.kapsul.folder.openPath(folderPath)}
              >
                <FolderOpen size={14} />
                {t('openExplorerBtn')}
              </button>
            </>
          )}
          {section === 'files' && (
            <button
              className="btn btn-primary"
              disabled={!plan || activeMoves.length === 0 || applying}
              onClick={() => setConfirmOpen(true)}
            >
              <Play size={13} fill="currentColor" />
              {applying ? t('applying') : `${t('categorizeBtn')} (${activeMoves.length})`}
            </button>
          )}
        </div>
      </div>

      {lastOpSummary && (
        <div
          className="panel"
          style={{
            marginBottom: 14,
            borderColor:
              lastOpSummary.failedCount > 0 ? 'rgba(245, 158, 11, 0.45)' : 'rgba(34, 197, 94, 0.35)',
            background:
              lastOpSummary.failedCount > 0 ? 'rgba(245, 158, 11, 0.06)' : 'rgba(34, 197, 94, 0.05)',
          }}
        >
          <div className="panel-head" style={{ marginBottom: lastOpSummary.errors.length > 0 ? 8 : 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {lastOpSummary.failedCount > 0 ? (
                <AlertTriangle size={15} color="var(--accent-amber)" />
              ) : (
                <CheckCircle2 size={15} color="var(--status-safe)" />
              )}
              <h3 style={{ fontSize: 13 }}>
                {lastOpSummary.kind === 'apply'
                  ? lang === 'en'
                    ? `Organize Summary: ${lastOpSummary.successCount} moved, ${lastOpSummary.failedCount} skipped/failed`
                    : `Düzenleme Özeti: ${lastOpSummary.successCount} taşındı, ${lastOpSummary.failedCount} atlandı/başarısız`
                  : lang === 'en'
                    ? `Undo Summary: ${lastOpSummary.successCount} restored, ${lastOpSummary.failedCount} could not be restored${lastOpSummary.removedDirs ? ` (${lastOpSummary.removedDirs} empty folders removed)` : ''}`
                    : `Geri Alma Özeti: ${lastOpSummary.successCount} geri alındı, ${lastOpSummary.failedCount} geri alınamadı${lastOpSummary.removedDirs ? ` (${lastOpSummary.removedDirs} boş klasör kaldırıldı)` : ''}`}
              </h3>
            </div>
            <button className="btn btn-sm" onClick={() => setLastOpSummary(null)}>
              {lang === 'en' ? 'Dismiss' : 'Kapat'}
            </button>
          </div>
          {lastOpSummary.errors.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              {lastOpSummary.errors.map((err, idx) => {
                const fileName = err.path.split(/[\\/]/).pop() || err.path;
                return (
                  <div
                    key={`${err.path}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '4px 8px',
                      borderRadius: 6,
                      background: 'rgba(0,0,0,0.22)',
                    }}
                  >
                    <span className="mono" style={{ color: 'var(--ink-primary)' }} title={err.path}>
                      {fileName}
                    </span>
                    <span style={{ color: 'var(--status-danger)' }}>{err.message}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quick Folder Presets */}
      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 10 }}>
          <h3>{t('targetFolderHeading')}</h3>
          {folderPath && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--accent-amber-bright)' }}>
              {folderPath}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={handlePickFolder}>
            <FolderSearch size={13} />
            {t('pickFromPcBtn')}
          </button>
          {telemetry && (
            <>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.downloads)}
              >
                {t('quickDownloads')}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.documents)}
              >
                {t('quickDocuments')}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.pictures)}
              >
                {t('quickPictures')}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.desktop)}
              >
                {t('quickDesktop')}
              </button>
            </>
          )}
        </div>

        {stats && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span>
                <strong>{stats.totalFiles}</strong> {t('filesWord')} ·{' '}
                <strong>{stats.totalFolders}</strong> {t('subfoldersWord')}
              </span>
              <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                {formatBytes(stats.totalSizeBytes)}
              </span>
            </div>
            {stats.breakdown.length > 0 && (
              <>
                <div className="comp-bar">
                  {stats.breakdown.map((b) => (
                    <div
                      key={b.label}
                      title={`${b.label}: ${b.count} ${t('filesWord')} (${formatBytes(b.sizeBytes)})`}
                      style={{
                        width: `${Math.max(2, (b.count / Math.max(1, stats.totalFiles)) * 100)}%`,
                        background: b.color,
                      }}
                    />
                  ))}
                </div>
                <div className="comp-legend">
                  {stats.breakdown.map((b) => (
                    <span className="comp-legend-item" key={b.label}>
                      <span className="cat-dot" style={{ background: b.color }} />
                      <span>{b.label}</span>
                      <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                        {b.count}
                      </span>
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Section Switcher: Files vs Subfolders */}
      <div className="toolbar-row">
        <div className="segmented">
          <button
            className={section === 'files' ? 'active' : ''}
            onClick={() => setSection('files')}
          >
            <FileStack size={13} />
            {t('secFileCategorize')} ({stats?.totalFiles ?? 0})
          </button>
          <button
            className={section === 'subfolders' ? 'active' : ''}
            onClick={() => setSection('subfolders')}
          >
            <FolderTree size={13} />
            {t('secSubfolders')} ({stats?.totalFolders ?? 0})
          </button>
        </div>

        {section === 'files' && (
          <div className="segmented">
            {modes.map((m) => (
              <button
                key={m.id}
                className={mode === m.id ? 'active' : ''}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!folderPath ? (
        <div className="empty-state">
          <FolderSearch size={28} color="var(--accent-amber)" />
          <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
            {t('folderEmptyPickTitle')}
          </div>
          <div style={{ fontSize: 12.5 }}>{t('folderEmptyPickSub')}</div>
        </div>
      ) : section === 'subfolders' ? (
        <SubfolderManagerPanel
          folderPath={folderPath}
          refreshKey={refreshKey}
          onNavigateInto={(next) => setFolderPath(next)}
          onChanged={async (msg, isError) => {
            await analyzeTarget(folderPath);
            onApplyComplete(msg, isError);
          }}
        />
      ) : (
        <>
          <div className="options-bar">
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={includeSubfolders}
                onChange={(e) => setIncludeSubfolders(e.target.checked)}
              />
              {t('optScanSubfolders')}
            </label>
            {mode === 'by-extension' && (
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={groupRareExtensions}
                  onChange={(e) => setGroupRareExtensions(e.target.checked)}
                />
                {t('optGroupRare')}
              </label>
            )}
            {(mode === 'smart-category' || mode === 'by-size') && (
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={prefixNumbers}
                  onChange={(e) => setPrefixNumbers(e.target.checked)}
                />
                {t('optAddPrefix')}
              </label>
            )}
          </div>

          {mode === 'custom-rules' && (
            <div className="panel">
              <div className="panel-head">
                <h3>{t('customRulesHeading')}</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-sm" onClick={handleAddRule}>
                    <Plus size={13} />
                    {t('addRuleBtn')}
                  </button>
                  <button className="btn btn-sm btn-primary" onClick={handleSaveRules}>
                    <Save size={13} />
                    {t('saveRulesBtn')}
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {customRules.map((rule) => (
                  <div className="rule-row" key={rule.id}>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      style={{ accentColor: 'var(--accent-amber)' }}
                      onChange={(e) =>
                        setCustomRules(
                          customRules.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                          )
                        )
                      }
                    />
                    <input
                      className="text-input"
                      value={rule.folderName}
                      placeholder={t('colTargetFolder')}
                      onChange={(e) =>
                        setCustomRules(
                          customRules.map((r) =>
                            r.id === rule.id ? { ...r, folderName: e.target.value } : r
                          )
                        )
                      }
                    />
                    <input
                      className="text-input mono"
                      value={rawExtInputs[rule.id] ?? rule.extensions.join(', ')}
                      placeholder="psd, fig, svg"
                      onChange={(e) => {
                        const raw = e.target.value;
                        setRawExtInputs((prev) => ({ ...prev, [rule.id]: raw }));
                        const parsed = raw
                          .split(',')
                          .map((x) => x.trim().toLowerCase().replace(/^\./, ''))
                          .filter(Boolean);
                        setCustomRules((prev) =>
                          prev.map((r) => (r.id === rule.id ? { ...r, extensions: parsed } : r))
                        );
                      }}
                    />
                    <button
                      className="icon-btn"
                      onClick={() => {
                        setCustomRules((prev) => prev.filter((r) => r.id !== rule.id));
                        setRawExtInputs((prev) => {
                          const next = { ...prev };
                          delete next[rule.id];
                          return next;
                        });
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="empty-state">{t('folderScanning')}</div>
          ) : plan && plan.moves.length > 0 ? (
            <>
              <div className="blueprint-frame">
                <div className="blueprint-topbar">
                  <div className="blueprint-label">
                    <Folder size={14} />
                    <span>
                      {t('folderBucketsHeading')} ({plan.buckets.length})
                    </span>
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                    {activeMoves.length} {t('filesWord')} {t('toMoveWord')}
                  </span>
                </div>
                <div className="blueprint-zones">
                  {plan.buckets.map((bucket) => (
                    <div className="blueprint-zone" key={bucket.name}>
                      <div className="blueprint-zone-head">
                        <div className="blueprint-zone-name">
                          <Folder size={14} color="var(--accent-amber)" />
                          <span>{bucket.name}</span>
                        </div>
                        <span className="nav-badge">{bucket.count}</span>
                      </div>
                      <div className="blueprint-zone-items">
                        {bucket.items.slice(0, 4).map((name, idx) => (
                          <div className="blueprint-file-chip" key={`${name}-${idx}`} title={name}>
                            {name}
                          </div>
                        ))}
                        {bucket.items.length > 4 && (
                          <div className="blueprint-file-chip" style={{ color: 'var(--ink-muted)' }}>
                            +{bucket.items.length - 4} {t('moreItems')}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h3>
                    {t('fileMoveDetailsHeading')} ({activeMoves.length} / {plan.moves.length})
                  </h3>
                </div>
                <div className="plan-table-wrap">
                  <table className="plan-table">
                    <thead>
                      <tr>
                        <th style={{ width: 34 }} />
                        <th>{t('colFile')}</th>
                        <th>{t('colTargetCat')}</th>
                        <th>{t('colRule')}</th>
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
                          <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                            <span>{m.fileName}</span>
                            {m.collisionRename && (
                              <span
                                className="risk-pill review mono"
                                style={{ marginLeft: 8, fontSize: 10.5 }}
                                title={
                                  lang === 'en'
                                    ? 'Same-name file exists in target folder; will be safely renamed without overwriting.'
                                    : 'Hedef klasörde aynı adlı dosya var; üstüne yazılmadan yeniden adlandırılacak.'
                                }
                              >
                                → {m.collisionRename}
                              </span>
                            )}
                          </td>
                          <td className="mono" style={{ color: 'var(--accent-amber-bright)' }}>
                            {m.bucket}/
                          </td>
                          <td>{m.reason}</td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {formatBytes(m.sizeBytes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <div>{t('noNewFilesMsg')}</div>
            </div>
          )}
        </>
      )}

      {folderHistory.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <History size={16} color="var(--ink-secondary)" />
              <h3>{t('folderHistoryHeading')}</h3>
            </div>
          </div>
          <div className="history-list">
            {folderHistory.map((tx) => (
              <div className="history-row" key={tx.id}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{tx.label}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {tx.rootPath} · {tx.moves.length} {t('itemsWord')} ·{' '}
                    {formatRelativeTime(tx.createdAt, lang)}
                  </div>
                </div>
                {tx.undone ? (
                  <span className="nav-badge">{t('undoneBadge')}</span>
                ) : (
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      const undoRes = await onUndo(tx.id);
                      if (undoRes) {
                        setLastOpSummary({
                          kind: 'undo',
                          successCount: undoRes.restoredCount,
                          failedCount: undoRes.failedCount,
                          removedDirs: undoRes.removedDirs,
                          errors: undoRes.errors,
                        });
                      }
                      if (folderPath) await analyzeTarget(folderPath);
                      setRefreshKey((k) => k + 1);
                    }}
                  >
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
            <h3>{t('modalFolderTitle')}</h3>
            <p>
              {lang === 'en' ? (
                <>
                  <strong>{activeMoves.length}</strong> files in{' '}
                  <span className="mono">{folderPath}</span> will be moved into{' '}
                  <strong>{plan?.buckets.length}</strong> subfolders. Fully reversible with Undo.
                </>
              ) : (
                <>
                  <strong>{activeMoves.length}</strong> dosya{' '}
                  <span className="mono">{folderPath}</span> içinde{' '}
                  <strong>{plan?.buckets.length}</strong> alt klasöre taşınacak. İşlem tamamen geri alınabilir.
                </>
              )}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmOpen(false)}>
                {t('cancelBtn')}
              </button>
              <button className="btn btn-primary" onClick={handleApply}>
                {t('modalFolderConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
