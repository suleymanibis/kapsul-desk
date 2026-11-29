import { useEffect, useState } from 'react';
import {
  ArrowUp,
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
} from '@shared/types';
import { formatBytes, formatRelativeTime } from '../utils/format';
import { SubfolderManagerPanel } from './SubfolderManagerPanel';

interface FolderOrganizerViewProps {
  telemetry: SystemTelemetry | null;
  history: HistoryTransaction[];
  onApplyComplete: (msg: string, isError?: boolean) => void;
  onUndo: (txId: string) => Promise<void>;
}

const MODES: Array<{ id: FolderMode; label: string; desc: string }> = [
  { id: 'smart-category', label: 'Akıllı Kategori', desc: 'Belgeler, Görseller, Kod, Arşivler...' },
  { id: 'by-extension', label: 'Uzantıya Göre', desc: 'PDF, PNG, ZIP, MP4 klasörleri' },
  { id: 'by-date', label: 'Tarihe Göre', desc: 'Yıl-Ay kronolojik gruplama' },
  { id: 'by-size', label: 'Boyuta Göre', desc: 'Büyük, Orta, Standart, Küçük' },
  { id: 'custom-rules', label: 'Özel Kurallar', desc: 'Kendi uzantı kuralların' },
];

export function FolderOrganizerView({
  telemetry,
  history,
  onApplyComplete,
  onUndo,
}: FolderOrganizerViewProps) {
  const [section, setSection] = useState<'files' | 'subfolders'>('files');
  const [refreshKey, setRefreshKey] = useState(0);
  const [folderPath, setFolderPath] = useState<string>('');
  const [mode, setMode] = useState<FolderMode>('smart-category');
  const [includeSubfolders, setIncludeSubfolders] = useState(false);
  const [groupRareExtensions, setGroupRareExtensions] = useState(true);
  const [prefixNumbers, setPrefixNumbers] = useState(false);
  const [customRules, setCustomRules] = useState<CustomFolderRule[]>([]);
  const [stats, setStats] = useState<FolderStats | null>(null);
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    window.kapsul.folder.getRules().then(setCustomRules).catch(() => {});
  }, []);

  const analyzeTarget = async (target: string) => {
    if (!target) return;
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
      setStats(s);
      setPlan(p);
    } catch (err) {
      onApplyComplete(err instanceof Error ? err.message : 'Klasör analiz edilemedi.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (folderPath) {
      void analyzeTarget(folderPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath, mode, includeSubfolders, groupRareExtensions, prefixNumbers, customRules]);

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
        label: `Klasör (${folderName}): ${plan.patternName}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      await analyzeTarget(folderPath);
      onApplyComplete(
        res.failedCount > 0
          ? `${res.movedCount} dosya kategorilendi, ${res.failedCount} dosya atlandı.`
          : `${res.movedCount} dosya ${plan.buckets.length} alt klasöre kategorilendi.`
      );
    } catch (err) {
      onApplyComplete(err instanceof Error ? err.message : 'Klasör kategorileme başarısız.', true);
    } finally {
      setApplying(false);
    }
  };

  const handleAddRule = () => {
    const next: CustomFolderRule = {
      id: `rule-${Date.now()}`,
      folderName: 'Yeni_Kategori',
      extensions: ['pdf', 'txt'],
      enabled: true,
    };
    setCustomRules([...customRules, next]);
  };

  const handleSaveRules = async () => {
    const saved = await window.kapsul.folder.saveRules(customRules);
    setCustomRules(saved);
    onApplyComplete('Özel klasör kuralları kaydedildi.');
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
          <h1>Klasör Kategorileyici &amp; Alt Klasör Düzeni</h1>
          <p>
            Herhangi bir klasörün hem dosyalarını kategorilere ayır hem de içindeki alt klasörleri yeniden adlandır, başka klasöre taşı veya otomatik grupla.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={handlePickFolder}>
            <FolderSearch size={14} />
            Klasör Seç...
          </button>
          {folderPath && (
            <>
              <button className="btn" onClick={handleGoParent} title="Üst klasöre çık">
                <ArrowUp size={14} />
                Üst Klasör
              </button>
              <button
                className="btn"
                onClick={() => window.kapsul.folder.openPath(folderPath)}
              >
                <FolderOpen size={14} />
                Gezginde Aç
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
              {applying ? 'Uygulanıyor...' : `Kategorilendir (${activeMoves.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Quick Folder Presets */}
      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 10 }}>
          <h3>Hedef Klasör</h3>
          {folderPath && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--accent-amber-bright)' }}>
              {folderPath}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={handlePickFolder}>
            <FolderSearch size={13} />
            Bilgisayardan Klasör Seç
          </button>
          {telemetry && (
            <>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.downloads)}
              >
                İndirilenler
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.documents)}
              >
                Belgeler
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.pictures)}
              >
                Resimler
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setFolderPath(telemetry.quickPaths.desktop)}
              >
                Masaüstü
              </button>
            </>
          )}
        </div>

        {stats && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span>
                <strong>{stats.totalFiles}</strong> dosya · <strong>{stats.totalFolders}</strong> alt klasör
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
                      title={`${b.label}: ${b.count} dosya (${formatBytes(b.sizeBytes)})`}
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
            Dosya Kategorileme ({stats?.totalFiles ?? 0})
          </button>
          <button
            className={section === 'subfolders' ? 'active' : ''}
            onClick={() => setSection('subfolders')}
          >
            <FolderTree size={13} />
            Alt Klasör Yönetimi &amp; Düzenleme ({stats?.totalFolders ?? 0})
          </button>
        </div>

        {section === 'files' && (
          <div className="segmented">
            {MODES.map((m) => (
              <button
                key={m.id}
                className={mode === m.id ? 'active' : ''}
                onClick={() => setMode(m.id)}
                title={m.desc}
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
            Kategorilendirmek veya alt klasörlerini düzenlemek istediğin klasörü seç
          </div>
          <div style={{ fontSize: 12.5 }}>
            Yukarıdan İndirilenler gibi hızlı bir klasör seçebilir veya bilgisayardan herhangi bir klasör gösterebilirsin.
          </div>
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
          Alt klasörlerdeki dosyaları da tara
        </label>
        {mode === 'by-extension' && (
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={groupRareExtensions}
              onChange={(e) => setGroupRareExtensions(e.target.checked)}
            />
            Tekil uzantıları &quot;Diger_Uzantilar&quot; altında birleştir
          </label>
        )}
        {(mode === 'smart-category' || mode === 'by-size') && (
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={prefixNumbers}
              onChange={(e) => setPrefixNumbers(e.target.checked)}
            />
            Sıra numarası ekle (01_, 02_)
          </label>
        )}
      </div>

      {/* Custom Rules Editor */}
      {mode === 'custom-rules' && (
        <div className="panel">
          <div className="panel-head">
            <h3>Özel Uzantı Kuralları</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={handleAddRule}>
                <Plus size={13} />
                Kural Ekle
              </button>
              <button className="btn btn-sm btn-primary" onClick={handleSaveRules}>
                <Save size={13} />
                Kuralları Kaydet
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
                      customRules.map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r))
                    )
                  }
                />
                <input
                  className="text-input"
                  value={rule.folderName}
                  placeholder="Hedef klasör adı"
                  onChange={(e) =>
                    setCustomRules(
                      customRules.map((r) => (r.id === rule.id ? { ...r, folderName: e.target.value } : r))
                    )
                  }
                />
                <input
                  className="text-input mono"
                  value={rule.extensions.join(', ')}
                  placeholder="Uzantılar (virgülle: psd, fig, svg)"
                  onChange={(e) =>
                    setCustomRules(
                      customRules.map((r) =>
                        r.id === rule.id
                          ? {
                              ...r,
                              extensions: e.target.value
                                .split(',')
                                .map((x) => x.trim().toLowerCase().replace(/^\./, ''))
                                .filter(Boolean),
                            }
                          : r
                      )
                    )
                  }
                />
                <button
                  className="icon-btn"
                  title="Kuralı sil"
                  onClick={() => setCustomRules(customRules.filter((r) => r.id !== rule.id))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Klasör içeriği taranıyor...</div>
      ) : plan && plan.moves.length > 0 ? (
        <>
          <div className="blueprint-frame">
            <div className="blueprint-topbar">
              <div className="blueprint-label">
                <Folder size={14} />
                <span>OLUŞTURULACAK KATEGORİ KLASÖRLERİ ({plan.buckets.length})</span>
              </div>
              <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                {activeMoves.length} dosya taşınacak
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
                    {bucket.items.slice(0, 4).map((name) => (
                      <div className="blueprint-file-chip" key={name} title={name}>
                        {name}
                      </div>
                    ))}
                    {bucket.items.length > 4 && (
                      <div className="blueprint-file-chip" style={{ color: 'var(--ink-muted)' }}>
                        +{bucket.items.length - 4} dosya daha
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Dosya Taşıma Detayı ({activeMoves.length} / {plan.moves.length})</h3>
            </div>
            <div className="plan-table-wrap">
              <table className="plan-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>Dosya</th>
                    <th>Hedef Kategori</th>
                    <th>Kural</th>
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
          <div>Bu klasörde seçilen mod ile taşınacak yeni dosya bulunamadı.</div>
        </div>
      )}
        </>
      )}

      {folderHistory.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <History size={16} color="var(--ink-secondary)" />
              <h3>Klasör İşlem Geçmişi (Geri Alınabilir)</h3>
            </div>
          </div>
          <div className="history-list">
            {folderHistory.map((tx) => (
              <div className="history-row" key={tx.id}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{tx.label}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {tx.rootPath} · {tx.moves.length} dosya · {formatRelativeTime(tx.createdAt)}
                  </div>
                </div>
                {tx.undone ? (
                  <span className="nav-badge">Geri Alındı</span>
                ) : (
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      await onUndo(tx.id);
                      if (folderPath) await analyzeTarget(folderPath);
                      setRefreshKey((k) => k + 1);
                    }}
                  >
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
            <h3>Klasörü Kategorilendir</h3>
            <p>
              <strong>{activeMoves.length}</strong> dosya{' '}
              <span className="mono">{folderPath}</span> içinde{' '}
              <strong>{plan?.buckets.length}</strong> alt klasöre taşınacak. İşlem tamamen geri alınabilir.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmOpen(false)}>
                Vazgeç
              </button>
              <button className="btn btn-primary" onClick={handleApply}>
                Evet, Kategorilendir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
