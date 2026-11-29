import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { JunkCategoryId, JunkCleanResult, JunkScanResult } from '@shared/types';
import { JUNK_CATEGORY_I18N, useI18n } from '../i18n';
import { formatBytes } from '../utils/format';

interface CleanerViewProps {
  scanResult: JunkScanResult | null;
  defaultMode: 'trash' | 'permanent';
  loading: boolean;
  onScan: () => Promise<void>;
  onCleaned: (res: JunkCleanResult) => void;
  onError: (msg: string) => void;
}

export function CleanerView({
  scanResult,
  defaultMode,
  loading,
  onScan,
  onCleaned,
  onError,
}: CleanerViewProps) {
  const { lang, t } = useI18n();
  const catText = JUNK_CATEGORY_I18N[lang];

  const [selectedIds, setSelectedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<JunkCategoryId>>(new Set());
  const [mode, setMode] = useState<'trash' | 'permanent'>(defaultMode);
  const [cleaning, setCleaning] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<JunkCleanResult | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    if (!scanResult) return;
    const defaults = new Set<JunkCategoryId>();
    for (const c of scanResult.categories) {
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
  const selectedCategories = categories.filter((c) => selectedIds.has(c.id));
  const selectedSizeBytes = selectedCategories.reduce((sum, c) => sum + c.totalSizeBytes, 0);
  const selectedFileCount = selectedCategories.reduce((sum, c) => sum + c.fileCount, 0);

  const handleClean = async () => {
    if (selectedIds.size === 0) return;
    setConfirmOpen(false);
    setCleaning(true);
    try {
      const res = await window.kapsul.junk.clean({
        categoryIds: Array.from(selectedIds),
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
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('cleanerHeading')}</h1>
          <p>{t('cleanerDesc')}</p>
        </div>
        <div className="page-actions">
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
            {cleaning
              ? t('cleaningBtn')
              : `${t('cleanSelectedBtn')} (${formatBytes(selectedSizeBytes)})`}
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiReclaimable')}</span>
          <span className="kpi-value" style={{ color: 'var(--accent-amber-bright)' }}>
            {scanResult ? formatBytes(scanResult.totalReclaimableBytes) : '—'}
          </span>
          <span className="kpi-sub">
            {scanResult ? `${scanResult.totalFiles} ${t('junkFoundSuffix')}` : t('scanPending')}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiSelectedClean')}</span>
          <span className="kpi-value">{formatBytes(selectedSizeBytes)}</span>
          <span className="kpi-sub">
            {selectedFileCount} {t('itemsSelectedSuffix')}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldCheck size={16} color="var(--status-safe)" />
          <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{t('safetyBanner')}</span>
        </div>
        <div className="segmented">
          <button
            className={mode === 'trash' ? 'active' : ''}
            onClick={() => setMode('trash')}
          >
            {t('modeTrashBtn')}
          </button>
          <button
            className={mode === 'permanent' ? 'active' : ''}
            onClick={() => setMode('permanent')}
          >
            {t('modePermBtn')}
          </button>
        </div>
      </div>

      {!scanResult && !loading ? (
        <div className="empty-state">
          <Sparkles size={28} color="var(--accent-amber)" />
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
        <div className="junk-list">
          {categories.map((cat) => {
            const isSelected = selectedIds.has(cat.id);
            const isExpanded = expandedIds.has(cat.id);
            const hasFiles = cat.fileCount > 0;
            const localized = catText[cat.id];
            return (
              <div key={cat.id} className={`junk-card ${isSelected ? 'selected' : ''}`}>
                <div className="junk-card-main">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={!hasFiles}
                    onChange={() => toggleSelect(cat.id)}
                    style={{ accentColor: 'var(--accent-amber)', width: 16, height: 16 }}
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
                    </div>
                    <div className="junk-desc">{localized.description}</div>
                  </div>
                  <div className="junk-metrics">
                    <div className="junk-size">{formatBytes(cat.totalSizeBytes)}</div>
                    <div className="junk-count">
                      {cat.fileCount} {t('itemsWord')}
                    </div>
                  </div>
                </div>

                {isExpanded && cat.sampleFiles.length > 0 && (
                  <div className="junk-samples">
                    <div
                      className="mono"
                      style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 4 }}
                    >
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
          })}
        </div>
      )}

      {confirmOpen && (
        <div className="modal-backdrop" onClick={() => setConfirmOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
              <AlertTriangle
                size={19}
                color={mode === 'permanent' ? 'var(--status-danger)' : 'var(--accent-amber)'}
              />
              <h3 style={{ margin: 0 }}>
                {mode === 'permanent' ? t('modalPermTitle') : t('modalCleanTitle')}
              </h3>
            </div>
            <p>
              {lang === 'en' ? (
                <>
                  <strong>{selectedFileCount}</strong> items ({formatBytes(selectedSizeBytes)}) across{' '}
                  <strong>{selectedCategories.length}</strong> selected categories will be{' '}
                  {mode === 'permanent'
                    ? 'permanently deleted. This cannot be undone.'
                    : 'moved to the Windows Recycle Bin.'}
                </>
              ) : (
                <>
                  Seçili <strong>{selectedCategories.length}</strong> kategorideki toplam{' '}
                  <strong>{selectedFileCount}</strong> öğe (<strong>{formatBytes(selectedSizeBytes)}</strong>){' '}
                  {mode === 'permanent'
                    ? 'kalıcı olarak silinecek. Bu işlem geri alınamaz.'
                    : 'Geri Dönüşüm Kutusuna taşınacak.'}
                </>
              )}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmOpen(false)}>
                {t('cancelBtn')}
              </button>
              <button
                className={mode === 'permanent' ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={handleClean}
              >
                {mode === 'permanent' ? t('modalPermConfirm') : t('modalCleanConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
