import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  Sparkles,
  TextCursorInput,
  X,
} from 'lucide-react';
import type {
  BulkRenameCaseMode,
  BulkRenameOptions,
  BulkRenamePreviewItem,
  OrganizePlan,
  SubfolderCategoryGroup,
  SubfolderEntry,
} from '@shared/types';
import { formatBytes } from '../utils/format';

interface SubfolderManagerPanelProps {
  folderPath: string;
  refreshKey: number;
  onNavigateInto: (nextFolder: string) => void;
  onChanged: (msg: string, isError?: boolean) => Promise<void> | void;
}

const GROUP_COLORS: Record<SubfolderCategoryGroup, string> = {
  Projeler_ve_Kod: '#38bdf8',
  Medya_ve_Tasarim: '#e879f9',
  Belgeler: '#facc15',
  Oyun_ve_Uygulama: '#f43f5e',
  Arsiv_ve_Yedek: '#fb923c',
  Bos_Klasorler: '#717684',
  Diger: '#a3a8b8',
};

type ToolDrawer = 'none' | 'move' | 'bulk-rename' | 'auto-group';

export function SubfolderManagerPanel({
  folderPath,
  refreshKey,
  onNavigateInto,
  onChanged,
}: SubfolderManagerPanelProps) {
  const [subfolders, setSubfolders] = useState<SubfolderEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState('');

  // Inline single rename
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // New folder creation
  const [newFolderName, setNewFolderName] = useState('');

  // Tool drawer mode
  const [drawer, setDrawer] = useState<ToolDrawer>('none');

  // Move into target folder state
  const [moveTargetMode, setMoveTargetMode] = useState<'sibling' | 'new' | 'browse'>('sibling');
  const [siblingTarget, setSiblingTarget] = useState('');
  const [newGroupTarget, setNewGroupTarget] = useState('');
  const [browseTarget, setBrowseTarget] = useState('');

  // Bulk rename state
  const [renameOpts, setRenameOpts] = useState<BulkRenameOptions>({
    prefix: '',
    suffix: '',
    findText: '',
    replaceText: '',
    caseMode: 'keep',
    addNumbering: false,
  });
  const [renamePreview, setRenamePreview] = useState<BulkRenamePreviewItem[]>([]);

  // Auto-group subfolders state
  const [autoPrefix, setAutoPrefix] = useState(true);
  const [autoPlan, setAutoPlan] = useState<OrganizePlan | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSubfolders = useCallback(async () => {
    if (!folderPath) return;
    setLoading(true);
    try {
      const list = await window.kapsul.subfolder.list(folderPath);
      setSubfolders(list);
      setSelectedPaths(new Set());
      setEditingPath(null);
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Alt klasörler okunamadı.', true);
    } finally {
      setLoading(false);
    }
  }, [folderPath, onChanged]);

  useEffect(() => {
    void loadSubfolders();
  }, [loadSubfolders, refreshKey]);

  const filteredSubfolders = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return subfolders;
    return subfolders.filter(
      (s) => s.name.toLowerCase().includes(q) || s.dominantGroup.toLowerCase().includes(q)
    );
  }, [subfolders, filterText]);

  const targetFoldersForBulk = useMemo(() => {
    if (selectedPaths.size > 0) {
      return subfolders.filter((s) => selectedPaths.has(s.fullPath));
    }
    return filteredSubfolders;
  }, [subfolders, filteredSubfolders, selectedPaths]);

  // Live bulk rename preview
  useEffect(() => {
    if (drawer !== 'bulk-rename' || targetFoldersForBulk.length === 0) {
      setRenamePreview([]);
      return;
    }
    window.kapsul.subfolder
      .previewBulkRename(
        targetFoldersForBulk.map((f) => ({ fullPath: f.fullPath, name: f.name })),
        renameOpts
      )
      .then(setRenamePreview)
      .catch(() => {});
  }, [drawer, targetFoldersForBulk, renameOpts]);

  // Live auto-group plan
  useEffect(() => {
    if (drawer !== 'auto-group' || !folderPath || subfolders.length === 0) {
      setAutoPlan(null);
      return;
    }
    window.kapsul.subfolder
      .autoGroupPlan(folderPath, subfolders, autoPrefix)
      .then(setAutoPlan)
      .catch(() => {});
  }, [drawer, folderPath, subfolders, autoPrefix]);

  const siblingCandidates = useMemo(
    () => subfolders.filter((s) => !selectedPaths.has(s.fullPath)),
    [subfolders, selectedPaths]
  );

  useEffect(() => {
    if (siblingCandidates.length > 0 && !siblingCandidates.some((s) => s.fullPath === siblingTarget)) {
      setSiblingTarget(siblingCandidates[0].fullPath);
    }
  }, [siblingCandidates, siblingTarget]);

  const toggleSelect = (p: string) => {
    const next = new Set(selectedPaths);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setSelectedPaths(next);
  };

  const toggleSelectAll = () => {
    if (selectedPaths.size === filteredSubfolders.length && filteredSubfolders.length > 0) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(filteredSubfolders.map((s) => s.fullPath)));
    }
  };

  const startInlineRename = (item: SubfolderEntry) => {
    setEditingPath(item.fullPath);
    setEditingName(item.name);
  };

  const commitInlineRename = async (item: SubfolderEntry) => {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === item.name) {
      setEditingPath(null);
      return;
    }
    setBusy(true);
    try {
      const res = await window.kapsul.subfolder.renameBatch({
        parentDir: folderPath,
        items: [{ fullPath: item.fullPath, newName: trimmed }],
      });
      if (res.failedCount > 0) {
        await onChanged(res.errors[0]?.message || 'Yeniden adlandırma başarısız.', true);
      } else {
        await loadSubfolders();
        await onChanged(`"${item.name}" klasörü "${trimmed}" olarak yeniden adlandırıldı.`);
      }
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Hata oluştu.', true);
    } finally {
      setBusy(false);
      setEditingPath(null);
    }
  };

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await window.kapsul.subfolder.create(folderPath, trimmed);
      setNewFolderName('');
      await loadSubfolders();
      await onChanged(`"${trimmed}" alt klasörü oluşturuldu.`);
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Klasör oluşturulamadı.', true);
    } finally {
      setBusy(false);
    }
  };

  const handlePickBrowseDest = async () => {
    const picked = await window.kapsul.folder.pick();
    if (picked) {
      setBrowseTarget(picked);
      setMoveTargetMode('browse');
    }
  };

  const handleMoveSelected = async () => {
    const sources = Array.from(selectedPaths);
    if (sources.length === 0) return;

    let destinationDir = '';
    if (moveTargetMode === 'sibling') {
      destinationDir = siblingTarget;
    } else if (moveTargetMode === 'new') {
      const clean = newGroupTarget.trim();
      if (!clean) {
        await onChanged('Yeni hedef klasör adını gir.', true);
        return;
      }
      destinationDir = `${folderPath}\\${clean}`;
    } else {
      destinationDir = browseTarget;
    }

    if (!destinationDir) {
      await onChanged('Hedef klasör seçilmedi.', true);
      return;
    }

    setBusy(true);
    try {
      const res = await window.kapsul.subfolder.move({
        parentDir: folderPath,
        sourcePaths: sources,
        destinationDir,
      });
      setNewGroupTarget('');
      setDrawer('none');
      await loadSubfolders();
      if (res.failedCount > 0) {
        await onChanged(
          `${res.movedCount} klasör taşındı, ${res.failedCount} klasörde hata oluştu.`,
          true
        );
      } else {
        await onChanged(`${res.movedCount} alt klasör hedef klasöre taşındı (Geri alınabilir).`);
      }
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Taşıma başarısız oldu.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyBulkRename = async () => {
    const changedItems = renamePreview.filter((i) => i.changed && !i.conflict);
    if (changedItems.length === 0) return;
    setBusy(true);
    try {
      const res = await window.kapsul.subfolder.renameBatch({
        parentDir: folderPath,
        items: changedItems.map((i) => ({ fullPath: i.fullPath, newName: i.newName })),
      });
      setDrawer('none');
      await loadSubfolders();
      if (res.failedCount > 0) {
        await onChanged(
          `${res.renamedCount} klasör yeniden adlandırıldı, ${res.failedCount} başarısız.`,
          true
        );
      } else {
        await onChanged(`${res.renamedCount} alt klasör yeniden adlandırıldı (Geri alınabilir).`);
      }
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Toplu yeniden adlandırma hatası.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyAutoGroup = async () => {
    if (!autoPlan) return;
    const enabledMoves = autoPlan.moves.filter((m) => m.enabled);
    if (enabledMoves.length === 0) return;
    setBusy(true);
    try {
      const folderName = folderPath.split(/[\\/]/).filter(Boolean).pop() || folderPath;
      const res = await window.kapsul.folder.apply({
        label: `Alt Klasör Gruplama (${folderName})`,
        rootPath: autoPlan.rootPath,
        moves: autoPlan.moves,
      });
      setDrawer('none');
      await loadSubfolders();
      await onChanged(
        `${res.movedCount} alt klasör ${autoPlan.buckets.length} kategori grubuna taşındı (Geri alınabilir).`
      );
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : 'Gruplama başarısız oldu.', true);
    } finally {
      setBusy(false);
    }
  };

  const changedRenameCount = renamePreview.filter((i) => i.changed && !i.conflict).length;
  const renameConflicts = renamePreview.filter((i) => i.conflict).length;

  return (
    <div>
      {/* Action Bar: Create New + Tools */}
      <div className="options-bar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            className="text-input"
            style={{ width: 200 }}
            placeholder="Yeni alt klasör adı..."
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateFolder();
            }}
          />
          <button
            className="btn btn-sm"
            disabled={!newFolderName.trim() || busy}
            onClick={handleCreateFolder}
          >
            <FolderPlus size={13} />
            Oluştur
          </button>
        </div>

        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          <button
            className={`btn btn-sm ${drawer === 'move' ? 'btn-primary' : ''}`}
            disabled={selectedPaths.size === 0}
            onClick={() => setDrawer(drawer === 'move' ? 'none' : 'move')}
          >
            <FolderInput size={13} />
            Başka Klasöre Taşı ({selectedPaths.size})
          </button>
          <button
            className={`btn btn-sm ${drawer === 'bulk-rename' ? 'btn-primary' : ''}`}
            disabled={subfolders.length === 0}
            onClick={() => setDrawer(drawer === 'bulk-rename' ? 'none' : 'bulk-rename')}
          >
            <TextCursorInput size={13} />
            Toplu İsim Değiştir
          </button>
          <button
            className={`btn btn-sm ${drawer === 'auto-group' ? 'btn-primary' : ''}`}
            disabled={subfolders.length === 0}
            onClick={() => setDrawer(drawer === 'auto-group' ? 'none' : 'auto-group')}
          >
            <Sparkles size={13} />
            Klasörleri Akıllı Grupla
          </button>
        </div>
      </div>

      {/* Drawer 1: Move Selected Subfolders into Another Folder */}
      {drawer === 'move' && selectedPaths.size > 0 && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <h3>Seçili {selectedPaths.size} Alt Klasörü Taşı</h3>
            <button className="icon-btn" onClick={() => setDrawer('none')}>
              <X size={14} />
            </button>
          </div>
          <div className="segmented" style={{ marginBottom: 12 }}>
            <button
              className={moveTargetMode === 'sibling' ? 'active' : ''}
              onClick={() => setMoveTargetMode('sibling')}
            >
              Mevcut Alt Klasör İçine
            </button>
            <button
              className={moveTargetMode === 'new' ? 'active' : ''}
              onClick={() => setMoveTargetMode('new')}
            >
              Yeni Grup Klasörü Oluştur &amp; At
            </button>
            <button
              className={moveTargetMode === 'browse' ? 'active' : ''}
              onClick={() => setMoveTargetMode('browse')}
            >
              Bilgisayardan Başka Klasör Seç
            </button>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {moveTargetMode === 'sibling' && (
              <select
                className="text-input"
                style={{ minWidth: 260 }}
                value={siblingTarget}
                onChange={(e) => setSiblingTarget(e.target.value)}
              >
                {siblingCandidates.length === 0 ? (
                  <option value="">Hedef olabilecek başka alt klasör yok</option>
                ) : (
                  siblingCandidates.map((s) => (
                    <option key={s.fullPath} value={s.fullPath}>
                      {s.name} ({s.fileCount} dosya)
                    </option>
                  ))
                )}
              </select>
            )}

            {moveTargetMode === 'new' && (
              <input
                className="text-input"
                style={{ minWidth: 280 }}
                placeholder="Örn: 01_Projeler veya Arsiv_2026"
                value={newGroupTarget}
                onChange={(e) => setNewGroupTarget(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleMoveSelected();
                }}
              />
            )}

            {moveTargetMode === 'browse' && (
              <>
                <button className="btn btn-sm" onClick={handlePickBrowseDest}>
                  <FolderOpen size={13} />
                  Hedef Klasör Seç...
                </button>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {browseTarget || 'Henüz seçilmedi'}
                </span>
              </>
            )}

            <button
              className="btn btn-sm btn-primary"
              disabled={busy}
              onClick={handleMoveSelected}
            >
              <Play size={12} fill="currentColor" />
              Taşı ({selectedPaths.size})
            </button>
          </div>
        </div>
      )}

      {/* Drawer 2: Bulk Rename */}
      {drawer === 'bulk-rename' && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <h3>
              Toplu İsim Değiştirme ({targetFoldersForBulk.length} klasör
              {selectedPaths.size > 0 ? ' seçili' : ''})
            </h3>
            <button className="icon-btn" onClick={() => setDrawer('none')}>
              <X size={14} />
            </button>
          </div>

          <div className="bulk-rename-grid">
            <label className="field-label">
              <span>Ön Ek (Prefix)</span>
              <input
                className="text-input"
                placeholder="Örn: Proje_"
                value={renameOpts.prefix}
                onChange={(e) => setRenameOpts({ ...renameOpts, prefix: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>Son Ek (Suffix)</span>
              <input
                className="text-input"
                placeholder="Örn: _2026"
                value={renameOpts.suffix}
                onChange={(e) => setRenameOpts({ ...renameOpts, suffix: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>Bul</span>
              <input
                className="text-input"
                placeholder="Değişecek metin"
                value={renameOpts.findText}
                onChange={(e) => setRenameOpts({ ...renameOpts, findText: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>Değiştir</span>
              <input
                className="text-input"
                placeholder="Yeni metin"
                value={renameOpts.replaceText}
                onChange={(e) => setRenameOpts({ ...renameOpts, replaceText: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>Yazım Düzeni</span>
              <select
                className="text-input"
                value={renameOpts.caseMode}
                onChange={(e) =>
                  setRenameOpts({ ...renameOpts, caseMode: e.target.value as BulkRenameCaseMode })
                }
              >
                <option value="keep">Olduğu Gibi</option>
                <option value="title">Başlık Düzeni</option>
                <option value="lower">küçük harf</option>
                <option value="upper">BÜYÜK HARF</option>
                <option value="slug">temiz_slug (ascii)</option>
              </select>
            </label>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <label className="toggle-label" style={{ height: 30 }}>
                <input
                  type="checkbox"
                  checked={renameOpts.addNumbering}
                  onChange={(e) =>
                    setRenameOpts({ ...renameOpts, addNumbering: e.target.checked })
                  }
                />
                Sıra no ekle (01_, 02_)
              </label>
            </div>
          </div>

          {renamePreview.length > 0 && (
            <div className="plan-table-wrap" style={{ maxHeight: 210, marginTop: 12 }}>
              <table className="plan-table">
                <thead>
                  <tr>
                    <th>Eski Ad</th>
                    <th style={{ width: 28 }} />
                    <th>Yeni Ad</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {renamePreview.map((row) => (
                    <tr key={row.fullPath}>
                      <td>{row.oldName}</td>
                      <td>
                        <ArrowRight size={12} />
                      </td>
                      <td
                        className="mono"
                        style={{
                          color: row.conflict
                            ? 'var(--status-danger)'
                            : row.changed
                              ? 'var(--accent-amber-bright)'
                              : 'var(--ink-muted)',
                        }}
                      >
                        {row.newName}
                      </td>
                      <td>
                        {row.conflict ? (
                          <span style={{ color: 'var(--status-danger)' }}>İsim çakışması</span>
                        ) : row.changed ? (
                          'Değişecek'
                        ) : (
                          'Aynı'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              {changedRenameCount} klasör değişecek
              {renameConflicts > 0 ? ` · ${renameConflicts} çakışma atlanacak` : ''}
            </span>
            <button
              className="btn btn-sm btn-primary"
              disabled={changedRenameCount === 0 || busy}
              onClick={handleApplyBulkRename}
            >
              <Play size={12} fill="currentColor" />
              Toplu Adlandırmayı Uygula ({changedRenameCount})
            </button>
          </div>
        </div>
      )}

      {/* Drawer 3: Auto-Group Subfolders */}
      {drawer === 'auto-group' && autoPlan && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <h3>Alt Klasörleri İçeriğine Göre Grupla ({autoPlan.moves.filter((m) => m.enabled).length})</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={autoPrefix}
                  onChange={(e) => setAutoPrefix(e.target.checked)}
                />
                Sıra no ekle (01_)
              </label>
              <button className="icon-btn" onClick={() => setDrawer('none')}>
                <X size={14} />
              </button>
            </div>
          </div>

          {autoPlan.moves.length === 0 ? (
            <div style={{ color: 'var(--ink-secondary)', fontSize: 12.5 }}>
              Gruplanacak yeni alt klasör bulunmuyor.
            </div>
          ) : (
            <>
              <div className="plan-table-wrap" style={{ maxHeight: 230 }}>
                <table className="plan-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }} />
                      <th>Alt Klasör</th>
                      <th>Hedef Kategori Klasörü</th>
                      <th>Analiz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {autoPlan.moves.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={m.enabled}
                            style={{ accentColor: 'var(--accent-amber)' }}
                            onChange={() =>
                              setAutoPlan({
                                ...autoPlan,
                                moves: autoPlan.moves.map((x) =>
                                  x.id === m.id ? { ...x, enabled: !x.enabled } : x
                                ),
                              })
                            }
                          />
                        </td>
                        <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{m.fileName}</td>
                        <td className="mono" style={{ color: 'var(--accent-amber-bright)' }}>
                          {m.bucket}/
                        </td>
                        <td>{m.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={busy || autoPlan.moves.filter((m) => m.enabled).length === 0}
                  onClick={handleApplyAutoGroup}
                >
                  <Play size={12} fill="currentColor" />
                  Alt Klasörleri Grupla ({autoPlan.moves.filter((m) => m.enabled).length})
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Subfolder Table */}
      <div className="panel">
        <div className="panel-head">
          <h3>Alt Klasörler ({subfolders.length})</h3>
          <input
            className="text-input"
            style={{ width: 220 }}
            placeholder="Alt klasör filtrele..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
        </div>

        {loading ? (
          <div className="empty-state" style={{ padding: 24 }}>
            Alt klasörler analiz ediliyor...
          </div>
        ) : filteredSubfolders.length === 0 ? (
          <div className="empty-state" style={{ padding: 24 }}>
            Bu klasörün içinde düzenlenecek alt klasör bulunmuyor.
          </div>
        ) : (
          <div className="plan-table-wrap" style={{ maxHeight: 380 }}>
            <table className="plan-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={
                        filteredSubfolders.length > 0 &&
                        selectedPaths.size === filteredSubfolders.length
                      }
                      onChange={toggleSelectAll}
                      style={{ accentColor: 'var(--accent-amber)' }}
                    />
                  </th>
                  <th>Klasör Adı</th>
                  <th>Algılanan Tür</th>
                  <th>İçerik</th>
                  <th style={{ textAlign: 'right' }}>Boyut</th>
                  <th style={{ textAlign: 'right', width: 155 }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubfolders.map((sub) => {
                  const isEditing = editingPath === sub.fullPath;
                  const dotColor = GROUP_COLORS[sub.dominantGroup];
                  return (
                    <tr key={sub.fullPath}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedPaths.has(sub.fullPath)}
                          onChange={() => toggleSelect(sub.fullPath)}
                          style={{ accentColor: 'var(--accent-amber)' }}
                        />
                      </td>
                      <td>
                        {isEditing ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <input
                              className="text-input"
                              style={{ height: 26, width: 220 }}
                              value={editingName}
                              autoFocus
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitInlineRename(sub);
                                if (e.key === 'Escape') setEditingPath(null);
                              }}
                            />
                            <button
                              className="icon-btn"
                              title="Kaydet"
                              onClick={() => void commitInlineRename(sub)}
                            >
                              <Check size={14} color="var(--status-safe)" />
                            </button>
                            <button
                              className="icon-btn"
                              title="İptal"
                              onClick={() => setEditingPath(null)}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Folder size={14} color="var(--accent-amber)" />
                            <span style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                              {sub.name}
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className="cat-dot" style={{ background: dotColor }} />
                          <span className="mono" style={{ fontSize: 11 }}>
                            {sub.dominantGroup}
                          </span>
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5 }}>
                        {sub.fileCount} dosya · {sub.subfolderCount} klasör
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {formatBytes(sub.totalSizeBytes)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 3 }}>
                          <button
                            className="icon-btn"
                            title="İsim Değiştir"
                            onClick={() => startInlineRename(sub)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title="Başka Klasöre Taşı"
                            onClick={() => {
                              setSelectedPaths(new Set([sub.fullPath]));
                              setDrawer('move');
                            }}
                          >
                            <FolderInput size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title="Bu Klasörün İçine Gir"
                            onClick={() => onNavigateInto(sub.fullPath)}
                          >
                            <ArrowRight size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title="Windows Gezginde Aç"
                            onClick={() => window.kapsul.folder.openPath(sub.fullPath)}
                          >
                            <FolderOpen size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
