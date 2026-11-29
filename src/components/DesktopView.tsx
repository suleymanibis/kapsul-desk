import { useEffect, useState } from 'react';
import {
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
  DesktopAnalyzeResult,
  DesktopPatternId,
  HistoryTransaction,
  OrganizePlan,
  OrganizePlanOptions,
} from '@shared/types';
import { DESKTOP_PATTERNS } from '@shared/categories';
import { formatBytes, formatRelativeTime } from '../utils/format';
import { DesktopZonesStudio } from './DesktopZonesStudio';

interface DesktopViewProps {
  desktopData: DesktopAnalyzeResult | null;
  history: HistoryTransaction[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onApplyComplete: (msg: string, isError?: boolean) => void;
  onUndo: (txId: string) => Promise<void>;
}

export function DesktopView({
  desktopData,
  history,
  loading,
  onRefresh,
  onApplyComplete,
  onUndo,
}: DesktopViewProps) {
  const [subMode, setSubMode] = useState<'zones' | 'folders'>('zones');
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
    window.kapsul.desktop
      .plan({
        items: desktopData.items,
        rootPath: desktopData.desktopPath,
        patternId,
        options,
      })
      .then(setPlan)
      .catch(() => {});
  }, [desktopData, patternId, options]);

  const activeMoves = plan?.moves.filter((m) => m.enabled) ?? [];
  const desktopHistory = history.filter((h) => h.kind === 'desktop').slice(0, 6);
  const selectedPatternMeta = DESKTOP_PATTERNS.find((p) => p.id === patternId) ?? DESKTOP_PATTERNS[0];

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
        label: `Masaüstü: ${selectedPatternMeta.name}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      await onRefresh();
      if (res.failedCount > 0) {
        onApplyComplete(
          `${res.movedCount} öğe taşındı, ${res.failedCount} öğe atlandı.`,
          true
        );
      } else {
        onApplyComplete(
          `${res.movedCount} öğe "${selectedPatternMeta.name}" düzenine göre masaüstünde gruplandı.`
        );
      }
    } catch (err) {
      onApplyComplete(err instanceof Error ? err.message : 'Düzenleme başarısız oldu.', true);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>Masaüstü Düzenleyici</h1>
          <p>
            {subMode === 'zones'
              ? 'Dosyaları klasöre saklamadan masaüstünde etiketli görsel bölgeler oluştur ve tüm ikonları başlıklarına göre hizala.'
              : 'Masaüstündeki dağınık dosyaları ve kısayolları hazır patternlere göre temiz klasörler altında topla.'}
          </p>
        </div>
        <div className="page-actions">
          <div className="segmented">
            <button
              className={subMode === 'zones' ? 'active' : ''}
              onClick={() => setSubMode('zones')}
            >
              <LayoutDashboard size={13} />
              Görsel Bölgeler (İkon Yerleşimi)
            </button>
            <button
              className={subMode === 'folders' ? 'active' : ''}
              onClick={() => setSubMode('folders')}
            >
              <Folder size={13} />
              Klasörleme ile Düzenle
            </button>
          </div>
          {subMode === 'folders' && desktopData && (
            <button
              className="btn"
              onClick={() => window.kapsul.folder.openPath(desktopData.desktopPath)}
            >
              <FolderOpen size={14} />
              Masaüstünü Aç
            </button>
          )}
          {subMode === 'folders' && (
            <>
              <button className="btn" onClick={onRefresh} disabled={loading}>
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
                Yenile
              </button>
              <button
                className="btn btn-primary"
                disabled={applying || activeMoves.length === 0}
                onClick={() => setConfirmOpen(true)}
              >
                <Play size={13} fill="currentColor" />
                {applying ? 'Uygulanıyor...' : `Düzeni Uygula (${activeMoves.length})`}
              </button>
            </>
          )}
        </div>
      </div>

      {subMode === 'zones' ? (
        <DesktopZonesStudio onToast={onApplyComplete} />
      ) : (
        <>

      <div className="patterns-grid">
        {DESKTOP_PATTERNS.map((pat) => (
          <button
            key={pat.id}
            className={`pattern-card ${patternId === pat.id ? 'selected' : ''}`}
            onClick={() => setPatternId(pat.id)}
          >
            <div className="pattern-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span className="cat-dot" style={{ background: pat.accent }} />
                <span className="pattern-name">{pat.name}</span>
              </div>
              {pat.recommended && <span className="pattern-tag">Önerilen</span>}
            </div>
            <div className="pattern-desc">{pat.description}</div>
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
        ))}
      </div>

      <div className="options-bar">
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={options.keepShortcutsLoose}
            onChange={(e) => setOptions({ ...options, keepShortcutsLoose: e.target.checked })}
          />
          Uygulama kısayollarını (.lnk / .url) masaüstünde bırak
        </label>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={options.includeExistingFolders}
            onChange={(e) => setOptions({ ...options, includeExistingFolders: e.target.checked })}
          />
          Mevcut klasörleri de kategoriye taşı
        </label>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={options.prefixNumbers}
            onChange={(e) => setOptions({ ...options, prefixNumbers: e.target.checked })}
          />
          Klasör başına sıra numarası ekle (01_, 02_)
        </label>
      </div>

      {/* Differentiation Anchor: Interactive Virtual Desktop Blueprint */}
      <div className="blueprint-frame">
        <div className="blueprint-topbar">
          <div className="blueprint-label">
            <Sparkles size={14} />
            <span>CANLI MASAÜSTÜ ŞEMA ÖNİZLEMESİ — {selectedPatternMeta.name}</span>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
            {desktopData?.desktopPath || 'Desktop'} · {activeMoves.length} taşınacak ·{' '}
            {plan?.skipped.length ?? 0} korunacak
          </span>
        </div>

        {!plan || plan.buckets.length === 0 ? (
          <div className="empty-state" style={{ padding: '26px 16px' }}>
            <CheckCircle2 size={22} color="var(--status-safe)" />
            <div>
              Seçili pattern ve ayarlarla masaüstünde taşınacak dağınık öğe bulunmuyor.
            </div>
          </div>
        ) : (
          <div className="blueprint-zones">
            {plan.buckets.map((bucket) => (
              <div className="blueprint-zone" key={bucket.name}>
                <div className="blueprint-zone-head">
                  <div className="blueprint-zone-name" title={bucket.name}>
                    <Folder size={14} color={selectedPatternMeta.accent} />
                    <span>{bucket.name}</span>
                  </div>
                  <span className="nav-badge">{bucket.count}</span>
                </div>
                <div className="blueprint-zone-items">
                  {bucket.items.slice(0, 5).map((name) => (
                    <div className="blueprint-file-chip" key={name} title={name}>
                      {name}
                    </div>
                  ))}
                  {bucket.items.length > 5 && (
                    <div className="blueprint-file-chip" style={{ color: 'var(--ink-muted)' }}>
                      +{bucket.items.length - 5} öğe daha...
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
              <h3>Taşıma Planı ({activeMoves.length} / {plan.moves.length} seçili)</h3>
            </div>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              Toplam {formatBytes(plan.totalSizeBytes)}
            </span>
          </div>
          <div className="plan-table-wrap">
            <table className="plan-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }} />
                  <th>Öğe</th>
                  <th>Hedef Klasör</th>
                  <th>Neden</th>
                  <th style={{ textAlign: 'right' }}>Boyut</th>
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
                      {m.isDirectory ? 'Klasör' : formatBytes(m.sizeBytes)}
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
              <h3>Masaüstü İşlem Geçmişi (Geri Alınabilir)</h3>
            </div>
          </div>
          <div className="history-list">
            {desktopHistory.map((tx) => (
              <div className="history-row" key={tx.id}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{tx.label}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {tx.moves.length} öğe · {formatRelativeTime(tx.createdAt)}
                  </div>
                </div>
                {tx.undone ? (
                  <span className="nav-badge">Geri Alındı</span>
                ) : (
                  <button className="btn btn-sm" onClick={() => onUndo(tx.id)}>
                    <RotateCcw size={12} />
                    Geri Al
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
            <h3>Masaüstü Düzenini Uygula</h3>
            <p>
              <strong>{activeMoves.length}</strong> öğe{' '}
              <span className="mono">{plan?.rootPath}</span> içinde{' '}
              <strong>{selectedPatternMeta.name}</strong> patternine göre klasörlenecek.
              Hiçbir dosya silinmez ve işlem tek tıkla geri alınabilir.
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
        </>
      )}
    </div>
  );
}
