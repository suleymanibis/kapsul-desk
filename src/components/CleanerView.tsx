import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FolderOpen,
  Gamepad2,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  DiskAnalysisResult,
  JunkCategoryId,
  JunkCleanProgress,
  JunkCleanResult,
  JunkScanResult,
  StaleNodeModulesScanResult,
  SystemTelemetry,
} from '@shared/types';
import { JUNK_CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface CleanerViewProps {
  scanResult: JunkScanResult | null;
  defaultMode: 'trash' | 'permanent';
  loading: boolean;
  telemetry: SystemTelemetry | null;
  onScan: () => Promise<void>;
  onCleaned: (res: JunkCleanResult) => void;
  onError: (msg: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type CleanerTab = 'system' | 'disk' | 'dev-gamer';

export function CleanerView({
  scanResult,
  defaultMode,
  loading,
  telemetry,
  onScan,
  onCleaned,
  onError,
  onToast,
}: CleanerViewProps) {
  const { lang, t } = useI18n();
  const catText = JUNK_CATEGORY_I18N[lang];

  const [activeSubTab, setActiveSubTab] = useState<CleanerTab>('system');
  const [selectedIds, setSelectedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [mode, setMode] = useState<'trash' | 'permanent'>(defaultMode);
  const [cleaning, setCleaning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<JunkCleanProgress | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<JunkCleanResult | null>(null);

  // Duplicate & Large File Analyzer State
  const [diskRoots, setDiskRoots] = useState<string[]>([]);
  const [minDupMb, setMinDupMb] = useState<number>(1);
  const [minLargeMb, setMinLargeMb] = useState<number>(50);
  const [diskLoading, setDiskLoading] = useState(false);
  const [diskResult, setDiskResult] = useState<DiskAnalysisResult | null>(null);
  const [selectedDiskFiles, setSelectedDiskFiles] = useState<Set<string>>(new Set());
  const [diskCleaning, setDiskCleaning] = useState(false);

  // Stale node_modules Hunter State
  const [nmRootPath, setNmRootPath] = useState<string>('');
  const [nmMinDays, setNmMinDays] = useState<number>(30);
  const [nmLoading, setNmLoading] = useState(false);
  const [nmResult, setNmResult] = useState<StaleNodeModulesScanResult | null>(null);
  const [selectedNmPaths, setSelectedNmPaths] = useState<Set<string>>(new Set());
  const [nmCleaning, setNmCleaning] = useState(false);
  const [nmConfirmOpen, setNmConfirmOpen] = useState(false);

  // Initialize default disk roots to Downloads + Documents once telemetry loads
  useEffect(() => {
    if (!telemetry?.quickPaths || diskRoots.length > 0) return;
    const initial = [telemetry.quickPaths.downloads, telemetry.quickPaths.documents].filter(Boolean);
    if (initial.length > 0) setDiskRoots(initial);
  }, [telemetry, diskRoots.length]);

  useEffect(() => {
    const unsub = window.kapsul.junk.onProgress((p) => {
      setProgress(p);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    if (!scanResult) return;
    const defaults = new Set<JunkCategoryId>();
    for (const c of scanResult.categories) {
      // Dev & gamer specialist packs are strictly opt-in (defaultSelected: false)
      if (c.defaultSelected && c.fileCount > 0) {
        defaults.add(c.id);
      }
    }
    setSelectedIds(defaults);
  }, [scanResult]);

  const toggleSelect = (id: JunkCategoryId) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleExpand = (id: JunkCategoryId) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  const categories = scanResult?.categories ?? [];
  const standardCategories = useMemo(
    () => categories.filter((c) => !c.group || c.group === 'standard'),
    [categories]
  );
  const specialistCategories = useMemo(
    () => categories.filter((c) => c.group === 'developer' || c.group === 'gamer'),
    [categories]
  );

  const visibleJunkCategories = activeSubTab === 'dev-gamer' ? specialistCategories : standardCategories;
  const activeSelectedCategories = visibleJunkCategories.filter((c) => selectedIds.has(c.id));
  const selectedSizeBytes = activeSelectedCategories.reduce((sum, c) => sum + c.totalSizeBytes, 0);
  const selectedFileCount = activeSelectedCategories.reduce((sum, c) => sum + c.fileCount, 0);

  const specialistTotalBytes = specialistCategories.reduce((sum, c) => sum + c.totalSizeBytes, 0);

  const handleClean = async () => {
    const targetIds = activeSelectedCategories.map((c) => c.id);
    if (targetIds.length === 0) return;
    setConfirmOpen(false);
    setCleaning(true);
    setCancelling(false);
    setProgress({
      activeCategoryId: targetIds[0],
      processedFiles: 0,
      totalFiles: selectedFileCount,
      percent: 0,
      cleanedFiles: 0,
      skippedFiles: 0,
      freedBytes: 0,
      currentFile: '',
      elapsedMs: 0,
      rateFilesPerSec: 0,
    });
    try {
      const res = await window.kapsul.junk.clean({
        categoryIds: targetIds,
        mode,
      });
      setLastResult(res);
      onCleaned(res);
      await onScan();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : lang === 'en' ? 'Cleanup failed.' : 'Temizlik sırasında hata oluştu.'
      );
    } finally {
      setCleaning(false);
      setCancelling(false);
      setProgress(null);
    }
  };

  const handleCancelClean = async () => {
    setCancelling(true);
    await window.kapsul.junk.cancel();
  };

  // Duplicate & Large Files handlers
  const toggleDiskRoot = (dir: string) => {
    setDiskRoots((prev) =>
      prev.includes(dir) ? prev.filter((p) => p !== dir) : [...prev, dir]
    );
  };

  const handleAddCustomDiskRoot = async () => {
    const picked = await window.kapsul.folder.pick();
    if (!picked) return;
    setDiskRoots((prev) => (prev.includes(picked) ? prev : [...prev, picked]));
  };

  const handleAnalyzeDisk = async () => {
    if (diskRoots.length === 0) {
      onToast(
        lang === 'en' ? 'Select at least one folder to scan.' : 'Taramak için en az bir klasör seç.',
        true
      );
      return;
    }
    setDiskLoading(true);
    setSelectedDiskFiles(new Set());
    try {
      const res = await window.kapsul.disk.analyze({
        roots: diskRoots,
        minDuplicateBytes: Math.round(minDupMb * 1024 * 1024),
        minLargeFileBytes: Math.round(minLargeMb * 1024 * 1024),
      });
      setDiskResult(res);
      // Auto-select non-original copies so user can review & clean in 1 click (original stays protected)
      const autoCopies = new Set<string>();
      for (const grp of res.duplicateGroups) {
        for (const f of grp.files) {
          if (!f.isOriginal) autoCopies.add(f.path);
        }
      }
      setSelectedDiskFiles(autoCopies);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Disk analysis failed.');
    } finally {
      setDiskLoading(false);
    }
  };

  const handleTrashSelectedDiskFiles = async () => {
    if (selectedDiskFiles.size === 0) return;
    setDiskCleaning(true);
    try {
      const res = await window.kapsul.disk.trashFiles(Array.from(selectedDiskFiles));
      onToast(
        lang === 'en'
          ? `Moved ${res.cleanedCount} file(s) (${formatBytes(res.freedBytes)}) to Recycle Bin.`
          : `${res.cleanedCount} dosya (${formatBytes(res.freedBytes)}) Geri Dönüşüm Kutusuna taşındı.`,
        res.cleanedCount === 0 && res.failedCount > 0
      );
      await handleAnalyzeDisk();
    } finally {
      setDiskCleaning(false);
    }
  };

  const selectedDiskBytes = useMemo(() => {
    if (!diskResult || selectedDiskFiles.size === 0) return 0;
    const sizeLookup = new Map<string, number>();
    for (const grp of diskResult.duplicateGroups) {
      for (const f of grp.files) sizeLookup.set(f.path, f.sizeBytes);
    }
    for (const lf of diskResult.largeFiles) sizeLookup.set(lf.path, lf.sizeBytes);
    let total = 0;
    for (const p of selectedDiskFiles) total += sizeLookup.get(p) ?? 0;
    return total;
  }, [diskResult, selectedDiskFiles]);

  // Stale node_modules handlers
  const handlePickNmFolder = async () => {
    const picked = await window.kapsul.folder.pick();
    if (picked) {
      setNmRootPath(picked);
      setNmResult(null);
      setSelectedNmPaths(new Set());
    }
  };

  const handleScanNodeModules = async () => {
    if (!nmRootPath) {
      onToast(
        lang === 'en' ? 'Pick a projects folder first.' : 'Önce bir proje klasörü seç.',
        true
      );
      return;
    }
    setNmLoading(true);
    try {
      const res = await window.kapsul.disk.scanNodeModules({
        rootPath: nmRootPath,
        minDays: nmMinDays,
      });
      setNmResult(res);
      setSelectedNmPaths(new Set(res.entries.map((e) => e.path)));
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : lang === 'en'
            ? 'node_modules scan failed.'
            : 'node_modules taraması başarısız.'
      );
    } finally {
      setNmLoading(false);
    }
  };

  const handleCleanNodeModules = async () => {
    if (selectedNmPaths.size === 0) return;
    setNmConfirmOpen(false);
    setNmCleaning(true);
    try {
      const res = await window.kapsul.disk.cleanNodeModules({
        paths: Array.from(selectedNmPaths),
        mode,
      });
      onToast(
        lang === 'en'
          ? `Cleaned ${res.cleanedCount} node_modules folder(s) (${formatBytes(res.freedBytes)} freed).`
          : `${res.cleanedCount} eski node_modules klasörü temizlendi (${formatBytes(res.freedBytes)} alan açıldı).`,
        res.cleanedCount === 0 && res.failedCount > 0
      );
      await handleScanNodeModules();
    } finally {
      setNmCleaning(false);
    }
  };

  const selectedNmBytes = useMemo(() => {
    if (!nmResult) return 0;
    return nmResult.entries
      .filter((e) => selectedNmPaths.has(e.path))
      .reduce((sum, e) => sum + e.sizeBytes, 0);
  }, [nmResult, selectedNmPaths]);

  const renderCategoryCard = (cat: JunkScanResult['categories'][number]) => {
    const isSelected = selectedIds.has(cat.id);
    const isExpanded = expandedIds.has(cat.id);
    const hasFiles = cat.fileCount > 0;
    const localized = catText[cat.id] ?? { title: cat.title, description: cat.description };

    return (
      <div key={cat.id} className={`junk-card ${isSelected ? 'selected' : ''}`}>
        <div className="junk-card-main">
          <input
            type="checkbox"
            checked={isSelected}
            disabled={!hasFiles}
            onChange={() => toggleSelect(cat.id)}
            style={{ accentColor: 'var(--accent-primary)', width: 16, height: 16 }}
          />
          <button
            className="icon-btn"
            onClick={() => toggleExpand(cat.id)}
            disabled={cat.sampleFiles.length === 0}
          >
            {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          <div className="junk-info">
            <div className="junk-title-row">
              <span className="junk-title">{localized.title}</span>
              <span className={`risk-pill ${cat.risk}`}>
                {cat.risk === 'safe' ? t('riskSafe') : t('riskReview')}
              </span>
              {cat.group === 'developer' && (
                <span className="risk-pill info">
                  <Code2 size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                  DEV
                </span>
              )}
              {cat.group === 'gamer' && (
                <span className="risk-pill info">
                  <Gamepad2 size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                  GAMER
                </span>
              )}
            </div>
            <div className="junk-desc">{localized.description}</div>

            {cat.breakdown && cat.breakdown.length > 0 && (
              <div className="breakdown-chips">
                {cat.breakdown.map((b) => (
                  <span key={b.label} className="breakdown-chip">
                    <strong style={{ color: 'var(--ink-primary)' }}>{b.label}</strong>
                    <span>{formatBytes(b.sizeBytes)}</span>
                  </span>
                ))}
              </div>
            )}

            {cat.accessNote && (
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--status-warn-ink)', marginTop: 4 }}>
                {lang === 'en'
                  ? 'Some system files may require administrator privileges.'
                  : cat.accessNote}
              </div>
            )}
          </div>
          <div className="junk-metrics">
            <div className="junk-size">{formatBytes(cat.totalSizeBytes)}</div>
            <div className="junk-count">
              {cat.fileCount.toLocaleString()} {t('itemsWord')}
            </div>
          </div>
        </div>

        {isExpanded && cat.sampleFiles.length > 0 && (
          <div className="junk-samples">
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 4 }}>
              {t('largestSamplesHeading')} ({cat.sampleFiles.length} / {cat.fileCount})
            </div>
            {cat.sampleFiles.map((file, idx) => (
              <div className="junk-sample-row" key={`${file.path}-${idx}`}>
                <span className="junk-sample-path" title={file.path}>
                  {file.path}
                </span>
                <span className="mono" style={{ flexShrink: 0 }}>
                  {file.isDirectory ? t('emptyFolderBadge') : formatBytes(file.sizeBytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('cleanerHeading')}</h1>
          <p>{t('cleanerDesc')}</p>
        </div>
        <div className="page-actions">
          {activeSubTab !== 'disk' ? (
            <>
              <button className="btn" onClick={onScan} disabled={loading || cleaning}>
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
                {loading ? t('scanning') : t('rescan')}
              </button>
              <button
                className={mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={cleaning || loading || selectedFileCount === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Trash2 size={14} />
                <span>{cleaning ? t('cleaningBtn') : t('cleanSelectedBtn')}</span>
                {!cleaning && selectedSizeBytes > 0 && (
                  <span className="btn-count">{formatBytes(selectedSizeBytes)}</span>
                )}
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-soft" onClick={() => void handleAnalyzeDisk()} disabled={diskLoading || diskCleaning}>
                <RefreshCw size={14} className={diskLoading ? 'spin' : ''} />
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
              <button
                className="btn btn-primary"
                disabled={diskLoading || diskCleaning || selectedDiskFiles.size === 0}
                onClick={() => void handleTrashSelectedDiskFiles()}
              >
                <Trash2 size={14} />
                <span>{t('diskTrashSelectedBtn')}</span>
                {selectedDiskBytes > 0 && (
                  <span className="btn-count">{formatBytes(selectedDiskBytes)}</span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Cleaner Mode Sub-Tabs */}
      <div className="cleaner-subtabs">
        <button
          className={`cleaner-subtab ${activeSubTab === 'system' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('system')}
        >
          <Sparkles size={15} />
          <span>{t('cleanerTabSystem')}</span>
          {scanResult && (
            <span className="nav-badge">
              {formatBytes(standardCategories.reduce((s, c) => s + c.totalSizeBytes, 0))}
            </span>
          )}
        </button>

        <button
          className={`cleaner-subtab ${activeSubTab === 'disk' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('disk')}
        >
          <Copy size={15} />
          <span>{t('cleanerTabDisk')}</span>
          {diskResult && diskResult.totalWastedBytes > 0 && (
            <span className="nav-badge">{formatBytes(diskResult.totalWastedBytes)}</span>
          )}
        </button>

        <button
          className={`cleaner-subtab ${activeSubTab === 'dev-gamer' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('dev-gamer')}
        >
          <Code2 size={15} />
          <span>{t('cleanerTabDevGamer')}</span>
          {specialistTotalBytes > 0 && (
            <span className="nav-badge">{formatBytes(specialistTotalBytes)}</span>
          )}
        </button>
      </div>

      {/* Live Cleanup Progress Deck */}
      {cleaning && progress && (
        <div className="panel" style={{ borderColor: 'var(--accent-primary-border)' }}>
          <div className="panel-head" style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <RefreshCw size={15} className="spin" color="var(--accent-primary)" />
              <h3>
                {t('cleanProgressTitle')} — {progress.percent}%
              </h3>
              <span className="nav-badge">{catText[progress.activeCategoryId]?.title}</span>
            </div>
            <button className="btn btn-sm btn-danger" disabled={cancelling} onClick={handleCancelClean}>
              <Square size={11} fill="currentColor" />
              {cancelling ? t('cancellingCleanBtn') : t('cancelCleanBtn')}
            </button>
          </div>

          <div className="meter-track" style={{ height: 10, marginBottom: 10 }}>
            <div
              className="meter-fill"
              style={{
                width: `${Math.max(2, progress.percent)}%`,
                transition: 'width 0.15s linear',
              }}
            />
          </div>

          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              fontSize: 11.5,
              color: 'var(--ink-secondary)',
            }}
          >
            <span>
              {progress.processedFiles.toLocaleString()} / {progress.totalFiles.toLocaleString()}{' '}
              {t('cleanProcessedLabel')} ·{' '}
              <strong style={{ color: 'var(--status-safe)' }}>
                {formatBytes(progress.freedBytes)} {t('cleanFreedSoFar')}
              </strong>
            </span>
            <span>
              {progress.rateFilesPerSec.toLocaleString()} {t('cleanSpeedUnit')} ·{' '}
              {(progress.elapsedMs / 1000).toFixed(1)}s
            </span>
          </div>

          {progress.currentFile && (
            <div
              className="mono"
              style={{
                marginTop: 6,
                fontSize: 11,
                color: 'var(--ink-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {progress.currentFile}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 1: SYSTEM CLEANER ==================== */}
      {activeSubTab === 'system' && (
        <>
          <div className="kpi-strip">
            <div className="kpi-card">
              <span className="kpi-label">{t('kpiReclaimable')}</span>
              <span className="kpi-value" style={{ color: 'var(--accent-primary)' }}>
                {scanResult
                  ? formatBytes(standardCategories.reduce((s, c) => s + c.totalSizeBytes, 0))
                  : '—'}
              </span>
              <span className="kpi-sub">
                {scanResult
                  ? `${standardCategories.reduce((s, c) => s + c.fileCount, 0).toLocaleString()} ${t('junkFoundSuffix')}`
                  : t('scanPending')}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t('kpiSelectedClean')}</span>
              <span className="kpi-value">{formatBytes(selectedSizeBytes)}</span>
              <span className="kpi-sub">
                {selectedFileCount.toLocaleString()} {t('itemsSelectedSuffix')}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t('kpiSafetyMode')}</span>
              <span
                className="kpi-value"
                style={{
                  fontSize: 17,
                  color: mode === 'trash' ? 'var(--status-safe)' : 'var(--status-danger)',
                }}
              >
                {mode === 'trash' ? t('modeTrashShort') : t('modePermShort')}
              </span>
              <span className="kpi-sub">
                {mode === 'trash' ? t('modeTrashSub') : t('modePermSub')}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t('kpiLastClean')}</span>
              <span className="kpi-value" style={{ color: 'var(--status-safe)' }}>
                {lastResult ? formatBytes(lastResult.freedBytes) : '0 B'}
              </span>
              <span className="kpi-sub">
                {lastResult
                  ? lang === 'en'
                    ? `${lastResult.cleanedFiles} cleaned · ${lastResult.skippedFiles} locked skipped`
                    : `${lastResult.cleanedFiles} silindi · ${lastResult.skippedFiles} kilitli atlandı`
                  : t('noCleanYet')}
              </span>
            </div>
          </div>

          <div className="options-bar" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={16} color="var(--status-safe)" />
                <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('safetyBanner')}</span>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', paddingLeft: 24 }}>
                {t('cleanFastTip')}
              </span>
            </div>
            <div className="segmented">
              <button
                className={mode === 'trash' ? 'active' : ''}
                disabled={cleaning}
                onClick={() => setMode('trash')}
              >
                {t('modeTrashBtn')}
              </button>
              <button
                className={mode === 'permanent' ? 'active' : ''}
                disabled={cleaning}
                onClick={() => setMode('permanent')}
              >
                {t('modePermBtn')}
              </button>
            </div>
          </div>

          {!scanResult && !loading ? (
            <div className="empty-state">
              <Sparkles size={28} color="var(--accent-primary)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('cleanerReadyTitle')}</div>
              <button className="btn btn-primary" onClick={onScan}>
                {t('startScanBtn')}
              </button>
            </div>
          ) : loading && !scanResult ? (
            <div className="empty-state">
              <RefreshCw size={24} className="spin" />
              <div>{t('cleanerScanningMsg')}</div>
            </div>
          ) : (
            <div className="junk-list">{standardCategories.map(renderCategoryCard)}</div>
          )}
        </>
      )}

      {/* ==================== TAB 2: DUPLICATES & LARGE FILES ==================== */}
      {activeSubTab === 'disk' && (
        <>
          <div className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <HardDrive size={16} color="var(--accent-primary)" />
                <h3>{t('diskScopeHeading')}</h3>
              </div>
              <span className="risk-pill info">{t('diskAlgoBadge')}</span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {telemetry &&
                (
                  [
                    { label: t('quickDownloads'), path: telemetry.quickPaths.downloads },
                    { label: t('quickDocuments'), path: telemetry.quickPaths.documents },
                    { label: t('quickPictures'), path: telemetry.quickPaths.pictures },
                    { label: t('quickDesktop'), path: telemetry.quickPaths.desktop },
                  ] as const
                ).map((preset) => {
                  const active = diskRoots.includes(preset.path);
                  return (
                    <button
                      key={preset.path}
                      className={`cat-pill ${active ? 'active' : ''}`}
                      onClick={() => toggleDiskRoot(preset.path)}
                    >
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              <button className="btn btn-sm" onClick={() => void handleAddCustomDiskRoot()}>
                <FolderOpen size={13} />
                {t('pickFolderBtn')}
              </button>
            </div>

            {diskRoots.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                {diskRoots.map((r) => (
                  <span key={r} className="breakdown-chip">
                    <span className="mono">{r}</span>
                    <button
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ink-muted)',
                        padding: 0,
                        marginLeft: 2,
                      }}
                      onClick={() => toggleDiskRoot(r)}
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('diskMinDupLabel')}:</span>
                  <div className="segmented">
                    {[0.1, 1, 10].map((mb) => (
                      <button
                        key={mb}
                        className={minDupMb === mb ? 'active' : ''}
                        onClick={() => setMinDupMb(mb)}
                      >
                        {mb < 1 ? '100 KB' : `${mb} MB`}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('diskMinLargeLabel')}:</span>
                  <div className="segmented">
                    {[25, 50, 100, 250].map((mb) => (
                      <button
                        key={mb}
                        className={minLargeMb === mb ? 'active' : ''}
                        onClick={() => setMinLargeMb(mb)}
                      >
                        {mb} MB
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                className="btn btn-primary"
                disabled={diskLoading || diskRoots.length === 0}
                onClick={() => void handleAnalyzeDisk()}
              >
                <RefreshCw size={14} className={diskLoading ? 'spin' : ''} />
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
            </div>
          </div>

          {diskResult ? (
            <>
              <div className="kpi-strip">
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiWastedSpace')}</span>
                  <span className="kpi-value" style={{ color: 'var(--accent-primary)' }}>
                    {formatBytes(diskResult.totalWastedBytes)}
                  </span>
                  <span className="kpi-sub">
                    {diskResult.duplicateGroups.length} {t('kpiDuplicateGroups').toLowerCase()}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiLargeFiles')}</span>
                  <span className="kpi-value" style={{ color: 'var(--status-info)' }}>
                    {diskResult.largeFiles.length}
                  </span>
                  <span className="kpi-sub">{formatBytes(diskResult.totalLargeBytes)}</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiStageFilter')}</span>
                  <span className="kpi-value" style={{ fontSize: 19 }}>
                    {diskResult.totalScannedFiles.toLocaleString()} &rarr; {diskResult.stage2Candidates}
                  </span>
                  <span className="kpi-sub">
                    {diskResult.durationMs} ms · S1: {diskResult.stage1Candidates}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">{t('kpiSelectedClean')}</span>
                  <span className="kpi-value" style={{ color: 'var(--status-safe)' }}>
                    {formatBytes(selectedDiskBytes)}
                  </span>
                  <span className="kpi-sub">
                    {selectedDiskFiles.size} {t('itemsSelectedSuffix')}
                  </span>
                </div>
              </div>

              {/* Duplicate Groups */}
              <div className="panel">
                <div className="panel-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Copy size={16} color="var(--accent-primary)" />
                    <h3>{t('diskDupHeading')}</h3>
                    <span className="nav-badge">{diskResult.duplicateGroups.length}</span>
                  </div>
                  {diskResult.duplicateGroups.length > 0 && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          const next = new Set<string>(selectedDiskFiles);
                          for (const g of diskResult.duplicateGroups) {
                            for (const f of g.files) {
                              if (!f.isOriginal) next.add(f.path);
                            }
                          }
                          setSelectedDiskFiles(next);
                        }}
                      >
                        {t('diskSelectCopiesBtn')}
                      </button>
                      <button className="btn btn-sm" onClick={() => setSelectedDiskFiles(new Set())}>
                        {t('diskClearSelBtn')}
                      </button>
                    </div>
                  )}
                </div>

                {diskResult.duplicateGroups.length === 0 ? (
                  <div className="empty-state" style={{ padding: '24px 16px' }}>
                    <div>{t('diskNoDuplicates')}</div>
                  </div>
                ) : (
                  diskResult.duplicateGroups.slice(0, 60).map((grp) => (
                    <div key={grp.hash + grp.files[0]?.path} className="dup-group-card">
                      <div className="dup-group-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <strong style={{ fontSize: 13, color: 'var(--ink-primary)' }}>
                            {grp.files[0]?.name}
                          </strong>
                          <span className="nav-badge">{grp.files.length}x</span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                            SHA-256: {grp.hash.slice(0, 12)}
                          </span>
                        </div>
                        <span className="mono" style={{ fontWeight: 700, color: 'var(--accent-primary-hover)' }}>
                          +{formatBytes(grp.wastedBytes)}
                        </span>
                      </div>
                      {grp.files.map((f) => {
                        const checked = selectedDiskFiles.has(f.path);
                        return (
                          <div
                            key={f.path}
                            className={`dup-file-row ${f.isOriginal ? 'original' : ''}`}
                          >
                            <label style={{ display: 'flex', alignItems: 'center', gap: 9, flex: 1, minWidth: 0, cursor: f.isOriginal ? 'default' : 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={f.isOriginal}
                                style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                onChange={(e) => {
                                  setSelectedDiskFiles((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(f.path);
                                    else next.delete(f.path);
                                    return next;
                                  });
                                }}
                              />
                              <span
                                className="mono"
                                style={{
                                  fontSize: 11.5,
                                  color: 'var(--ink-primary)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={f.path}
                              >
                                {f.path}
                              </span>
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                              <span className={`risk-pill ${f.isOriginal ? 'safe' : 'review'}`}>
                                {f.isOriginal ? t('diskOriginalBadge') : t('diskCopyBadge')}
                              </span>
                              <span className="mono" style={{ fontSize: 11.5 }}>
                                {formatBytes(f.sizeBytes)}
                              </span>
                              <button
                                className="icon-btn"
                                title={t('openFolderTitle')}
                                onClick={() => void window.kapsul.apps.openFolder(f.path)}
                              >
                                <FolderOpen size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>

              {/* Large Files Table */}
              <div className="panel">
                <div className="panel-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <HardDrive size={16} color="var(--status-info)" />
                    <h3>{t('diskLargeHeading')}</h3>
                    <span className="nav-badge">{diskResult.largeFiles.length}</span>
                  </div>
                </div>

                {diskResult.largeFiles.length === 0 ? (
                  <div className="empty-state" style={{ padding: '24px 16px' }}>
                    <div>{t('diskNoLargeFiles')}</div>
                  </div>
                ) : (
                  <div className="plan-table-wrap">
                    <table className="plan-table">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }} />
                          <th>{t('colFile')}</th>
                          <th>{t('colSize')}</th>
                          <th style={{ textAlign: 'right' }}>{t('colActions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diskResult.largeFiles.map((lf) => {
                          const checked = selectedDiskFiles.has(lf.path);
                          return (
                            <tr key={lf.path}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                  onChange={(e) => {
                                    setSelectedDiskFiles((prev) => {
                                      const next = new Set(prev);
                                      if (e.target.checked) next.add(lf.path);
                                      else next.delete(lf.path);
                                      return next;
                                    });
                                  }}
                                />
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{lf.name}</div>
                                <div
                                  className="mono"
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--ink-muted)',
                                    maxWidth: 520,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={lf.path}
                                >
                                  {lf.path}
                                </div>
                              </td>
                              <td className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                                {formatBytes(lf.sizeBytes)}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  className="icon-btn"
                                  title={t('openFolderTitle')}
                                  onClick={() => void window.kapsul.apps.openFolder(lf.path)}
                                >
                                  <FolderOpen size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Copy size={28} color="var(--accent-primary)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('diskEmptyTitle')}</div>
              <div style={{ fontSize: 12.5 }}>{t('diskEmptySub')}</div>
              <button className="btn btn-primary" onClick={() => void handleAnalyzeDisk()} disabled={diskLoading}>
                {diskLoading ? t('diskScanningBtn') : t('diskScanBtn')}
              </button>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB 3: DEVELOPER & GAMER PACKS ==================== */}
      {activeSubTab === 'dev-gamer' && (
        <>
          <div className="options-bar" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="var(--status-info)" />
              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('devGamerNotice')}</span>
            </div>
            <div className="segmented">
              <button
                className={mode === 'trash' ? 'active' : ''}
                disabled={cleaning || nmCleaning}
                onClick={() => setMode('trash')}
              >
                {t('modeTrashShort')}
              </button>
              <button
                className={mode === 'permanent' ? 'active' : ''}
                disabled={cleaning || nmCleaning}
                onClick={() => setMode('permanent')}
              >
                {t('modePermShort')}
              </button>
            </div>
          </div>

          <div className="junk-list" style={{ marginBottom: 18 }}>
            {specialistCategories.map(renderCategoryCard)}
          </div>

          {/* Stale node_modules Hunter */}
          <div className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Code2 size={17} color="var(--accent-primary)" />
                <h3>{t('nmHeading')}</h3>
              </div>
              {nmResult && nmResult.entries.length > 0 && (
                <button
                  className={mode === 'permanent' ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-primary'}
                  disabled={nmCleaning || selectedNmPaths.size === 0}
                  onClick={() => setNmConfirmOpen(true)}
                >
                  <Trash2 size={13} />
                  <span>{t('nmCleanSelectedBtn')}</span>
                  <span className="btn-count">{formatBytes(selectedNmBytes)}</span>
                </button>
              )}
            </div>

            <p style={{ margin: '0 0 14px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {t('nmDesc')}
            </p>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-sm" onClick={() => void handlePickNmFolder()}>
                  <FolderOpen size={13} />
                  {t('nmPickFolderBtn')}
                </button>
                {nmRootPath && (
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    {nmRootPath}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{t('nmMinAgeLabel')}:</span>
                <div className="segmented">
                  {[14, 30, 60, 90].map((d) => (
                    <button
                      key={d}
                      className={nmMinDays === d ? 'active' : ''}
                      onClick={() => setNmMinDays(d)}
                    >
                      {d} {t('nmDaysSuffix')}
                    </button>
                  ))}
                </div>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={!nmRootPath || nmLoading}
                  onClick={() => void handleScanNodeModules()}
                >
                  <RefreshCw size={13} className={nmLoading ? 'spin' : ''} />
                  {nmLoading ? t('nmScanningBtn') : t('nmScanBtn')}
                </button>
              </div>
            </div>

            {nmResult && (
              nmResult.entries.length === 0 ? (
                <div className="empty-state" style={{ padding: '22px 16px' }}>
                  <div>{t('nmEmptyMsg')}</div>
                </div>
              ) : (
                <div className="plan-table-wrap">
                  <table className="plan-table">
                    <thead>
                      <tr>
                        <th style={{ width: 34 }} />
                        <th>{t('colFolderName')}</th>
                        <th>{t('nmMinAgeLabel')}</th>
                        <th>{t('colSize')}</th>
                        <th style={{ textAlign: 'right' }}>{t('colActions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nmResult.entries.map((entry) => {
                        const checked = selectedNmPaths.has(entry.path);
                        return (
                          <tr key={entry.path}>
                            <td>
                              <input
                                type="checkbox"
                                checked={checked}
                                style={{ accentColor: 'var(--accent-primary)', width: 15, height: 15 }}
                                onChange={(e) => {
                                  setSelectedNmPaths((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(entry.path);
                                    else next.delete(entry.path);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                                {entry.projectName}
                              </div>
                              <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                                {entry.path}
                              </div>
                            </td>
                            <td className="mono">
                              {entry.daysUntouched} {t('nmDaysAgoSuffix')}
                            </td>
                            <td className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                              {formatBytes(entry.sizeBytes)}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                className="icon-btn"
                                title={t('openFolderTitle')}
                                onClick={() => void window.kapsul.apps.openFolder(entry.projectPath)}
                              >
                                <FolderOpen size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        </>
      )}

      <ConfirmModal
        open={confirmOpen}
        title={mode === 'permanent' ? t('modalPermTitle') : t('modalCleanTitle')}
        description={
          lang === 'en' ? (
            <>
              <strong>{selectedFileCount.toLocaleString()}</strong> items (
              <strong>{formatBytes(selectedSizeBytes)}</strong>) across{' '}
              <strong>{activeSelectedCategories.length}</strong> selected categories will be{' '}
              {mode === 'permanent'
                ? 'permanently deleted. This cannot be undone.'
                : 'moved to the Windows Recycle Bin.'}
            </>
          ) : (
            <>
              Seçili <strong>{activeSelectedCategories.length}</strong> kategorideki toplam{' '}
              <strong>{selectedFileCount.toLocaleString()}</strong> öğe, toplam{' '}
              <strong>{formatBytes(selectedSizeBytes)}</strong>{' '}
              {mode === 'permanent'
                ? 'kalıcı olarak silinecek. Bu işlem geri alınamaz.'
                : 'Geri Dönüşüm Kutusuna taşınacak.'}
            </>
          )
        }
        variant={mode === 'permanent' ? 'danger' : 'primary'}
        confirmLabel={mode === 'permanent' ? t('modalPermConfirm') : t('modalCleanConfirm')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void handleClean()}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmModal
        open={nmConfirmOpen}
        title={mode === 'permanent' ? t('modalPermTitle') : t('nmHeading')}
        description={
          lang === 'en' ? (
            <>
              <strong>{selectedNmPaths.size}</strong> stale <code>node_modules</code> folder(s) (
              <strong>{formatBytes(selectedNmBytes)}</strong>) will be{' '}
              {mode === 'permanent'
                ? 'permanently deleted. This cannot be undone.'
                : 'moved to the Windows Recycle Bin.'}
            </>
          ) : (
            <>
              Seçili <strong>{selectedNmPaths.size}</strong> eski <code>node_modules</code> klasörü (
              <strong>{formatBytes(selectedNmBytes)}</strong>){' '}
              {mode === 'permanent'
                ? 'kalıcı olarak silinecek. Bu işlem geri alınamaz.'
                : 'Geri Dönüşüm Kutusuna taşınacak.'}
            </>
          )
        }
        variant={mode === 'permanent' ? 'danger' : 'primary'}
        confirmLabel={mode === 'permanent' ? t('modalPermConfirm') : t('nmCleanSelectedBtn')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => void handleCleanNodeModules()}
        onCancel={() => setNmConfirmOpen(false)}
      />
    </div>
  );
}
