import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  Search,
  Sparkles,
  TextCursorInput,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  BulkRenameCaseMode,
  BulkRenameOptions,
  BulkRenamePreviewItem,
  OrganizePlan,
  SubfolderCategoryGroup,
  SubfolderEntry,
} from '@shared/types';
import { SUBFOLDER_GROUP_I18N, useI18n } from '../i18n';
import { formatBytes, normalizeTurkishSearch } from '../utils/format';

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

type ToolDrawer = 'none' | 'create' | 'move' | 'bulk-rename' | 'auto-group';

interface SubfolderUi {
  readSubfoldersFailed: string;
  renameFailed: string;
  renamedOne: (oldName: string, newName: string) => string;
  createdSubfolder: (name: string) => string;
  enterTargetFolderName: string;
  invalidFolderName: string;
  noDestinationSelected: string;
  movedPartial: (moved: number, failed: number) => string;
  movedSuccess: (moved: number) => string;
  renamedBatchPartial: (renamed: number, failed: number) => string;
  renamedBatchSuccess: (renamed: number) => string;
  autoGroupLabel: string;
  groupedPartial: (moved: number, failed: number) => string;
  groupedSuccess: (moved: number, buckets: number) => string;
  newGroupPlaceholder: string;
  prefixPlaceholder: string;
  genericError: string;
}

const UI: Record<AppLanguage, SubfolderUi> = {
  tr: {
    readSubfoldersFailed: 'Alt klasörler okunamadı.',
    renameFailed: 'Yeniden adlandırma başarısız.',
    renamedOne: (oldName, newName) => `"${oldName}" klasörü "${newName}" olarak yeniden adlandırıldı.`,
    createdSubfolder: (name) => `"${name}" alt klasörü oluşturuldu.`,
    enterTargetFolderName: 'Yeni hedef klasör adını gir.',
    invalidFolderName: 'Geçersiz klasör adı. Özel yol karakterleri kullanılamaz.',
    noDestinationSelected: 'Hedef klasör seçilmedi.',
    movedPartial: (moved, failed) => `${moved} klasör taşındı, ${failed} klasörde hata oluştu.`,
    movedSuccess: (moved) => `${moved} alt klasör hedef klasöre taşındı.`,
    renamedBatchPartial: (renamed, failed) => `${renamed} klasör yeniden adlandırıldı, ${failed} başarısız.`,
    renamedBatchSuccess: (renamed) => `${renamed} alt klasör yeniden adlandırıldı.`,
    autoGroupLabel: 'Alt Klasör Gruplama',
    groupedPartial: (moved, failed) => `${moved} alt klasör gruplandı, ${failed} başarısız.`,
    groupedSuccess: (moved, buckets) => `${moved} alt klasör ${buckets} kategori grubuna taşındı.`,
    newGroupPlaceholder: '01_Projeler / Arsiv_2026',
    prefixPlaceholder: 'Proje_',
    genericError: 'Hata',
  },
  en: {
    readSubfoldersFailed: 'Failed to read subfolders.',
    renameFailed: 'Rename failed.',
    renamedOne: (oldName, newName) => `Renamed "${oldName}" to "${newName}".`,
    createdSubfolder: (name) => `Created subfolder "${name}".`,
    enterTargetFolderName: 'Enter a target folder name.',
    invalidFolderName: 'Invalid folder name. Special path characters are not allowed.',
    noDestinationSelected: 'No destination selected.',
    movedPartial: (moved, failed) => `Moved ${moved} folders, ${failed} failed.`,
    movedSuccess: (moved) => `Moved ${moved} subfolders into destination.`,
    renamedBatchPartial: (renamed, failed) => `Renamed ${renamed} folders, ${failed} failed.`,
    renamedBatchSuccess: (renamed) => `Renamed ${renamed} subfolders.`,
    autoGroupLabel: 'Subfolder Auto-Group',
    groupedPartial: (moved, failed) => `Grouped ${moved} subfolders, ${failed} failed.`,
    groupedSuccess: (moved, buckets) => `Grouped ${moved} subfolders into ${buckets} categories.`,
    newGroupPlaceholder: '01_Projects / Archive_2026',
    prefixPlaceholder: 'Project_',
    genericError: 'Error',
  },
  de: {
    readSubfoldersFailed: 'Unterordner konnten nicht gelesen werden.',
    renameFailed: 'Umbenennen fehlgeschlagen.',
    renamedOne: (oldName, newName) => `„${oldName}“ in „${newName}“ umbenannt.`,
    createdSubfolder: (name) => `Unterordner „${name}“ erstellt.`,
    enterTargetFolderName: 'Zielordnernamen eingeben.',
    invalidFolderName: 'Ungültiger Ordnername. Sonderzeichen für Pfade sind nicht zulässig.',
    noDestinationSelected: 'Kein Ziel ausgewählt.',
    movedPartial: (moved, failed) => `${moved} Ordner verschoben, ${failed} fehlgeschlagen.`,
    movedSuccess: (moved) => `${moved} Unterordner ins Ziel verschoben.`,
    renamedBatchPartial: (renamed, failed) => `${renamed} Ordner umbenannt, ${failed} fehlgeschlagen.`,
    renamedBatchSuccess: (renamed) => `${renamed} Unterordner umbenannt.`,
    autoGroupLabel: 'Unterordner-Gruppierung',
    groupedPartial: (moved, failed) => `${moved} Unterordner gruppiert, ${failed} fehlgeschlagen.`,
    groupedSuccess: (moved, buckets) => `${moved} Unterordner in ${buckets} Kategorien gruppiert.`,
    newGroupPlaceholder: '01_Projekte / Archiv_2026',
    prefixPlaceholder: 'Projekt_',
    genericError: 'Fehler',
  },
  es: {
    readSubfoldersFailed: 'No se pudieron leer las subcarpetas.',
    renameFailed: 'Error al renombrar.',
    renamedOne: (oldName, newName) => `"${oldName}" renombrada a "${newName}".`,
    createdSubfolder: (name) => `Subcarpeta "${name}" creada.`,
    enterTargetFolderName: 'Ingresa un nombre para la carpeta de destino.',
    invalidFolderName: 'Nombre de carpeta no válido. No se permiten caracteres especiales de ruta.',
    noDestinationSelected: 'No se seleccionó ningún destino.',
    movedPartial: (moved, failed) => `Se movieron ${moved} carpetas, ${failed} con error.`,
    movedSuccess: (moved) => `Se movieron ${moved} subcarpetas al destino.`,
    renamedBatchPartial: (renamed, failed) => `Se renombraron ${renamed} carpetas, ${failed} con error.`,
    renamedBatchSuccess: (renamed) => `Se renombraron ${renamed} subcarpetas.`,
    autoGroupLabel: 'Agrupación de subcarpetas',
    groupedPartial: (moved, failed) => `Se agruparon ${moved} subcarpetas, ${failed} con error.`,
    groupedSuccess: (moved, buckets) => `Se agruparon ${moved} subcarpetas en ${buckets} categorías.`,
    newGroupPlaceholder: '01_Proyectos / Archivo_2026',
    prefixPlaceholder: 'Proyecto_',
    genericError: 'Error',
  },
  fr: {
    readSubfoldersFailed: 'Impossible de lire les sous-dossiers.',
    renameFailed: 'Échec du renommage.',
    renamedOne: (oldName, newName) => `« ${oldName} » renommé en « ${newName} ».`,
    createdSubfolder: (name) => `Sous-dossier « ${name} » créé.`,
    enterTargetFolderName: 'Saisissez un nom de dossier cible.',
    invalidFolderName: 'Nom de dossier invalide. Les caractères spéciaux de chemin ne sont pas autorisés.',
    noDestinationSelected: 'Aucune destination sélectionnée.',
    movedPartial: (moved, failed) => `${moved} dossiers déplacés, ${failed} en échec.`,
    movedSuccess: (moved) => `${moved} sous-dossiers déplacés vers la destination.`,
    renamedBatchPartial: (renamed, failed) => `${renamed} dossiers renommés, ${failed} en échec.`,
    renamedBatchSuccess: (renamed) => `${renamed} sous-dossiers renommés.`,
    autoGroupLabel: 'Regroupement automatique',
    groupedPartial: (moved, failed) => `${moved} sous-dossiers regroupés, ${failed} en échec.`,
    groupedSuccess: (moved, buckets) => `${moved} sous-dossiers regroupés en ${buckets} catégories.`,
    newGroupPlaceholder: '01_Projets / Archives_2026',
    prefixPlaceholder: 'Projet_',
    genericError: 'Erreur',
  },
  pt: {
    readSubfoldersFailed: 'Não foi possível ler as subpastas.',
    renameFailed: 'Falha ao renomear.',
    renamedOne: (oldName, newName) => `"${oldName}" renomeada para "${newName}".`,
    createdSubfolder: (name) => `Subpasta "${name}" criada.`,
    enterTargetFolderName: 'Digite o nome da pasta de destino.',
    invalidFolderName: 'Nome de pasta inválido. Caracteres especiais de caminho não são permitidos.',
    noDestinationSelected: 'Nenhum destino selecionado.',
    movedPartial: (moved, failed) => `${moved} pastas movidas, ${failed} com falha.`,
    movedSuccess: (moved) => `${moved} subpastas movidas para o destino.`,
    renamedBatchPartial: (renamed, failed) => `${renamed} pastas renomeadas, ${failed} com falha.`,
    renamedBatchSuccess: (renamed) => `${renamed} subpastas renomeadas.`,
    autoGroupLabel: 'Agrupamento de subpastas',
    groupedPartial: (moved, failed) => `${moved} subpastas agrupadas, ${failed} com falha.`,
    groupedSuccess: (moved, buckets) => `${moved} subpastas agrupadas em ${buckets} categorias.`,
    newGroupPlaceholder: '01_Projetos / Arquivo_2026',
    prefixPlaceholder: 'Projeto_',
    genericError: 'Erro',
  },
};

export function SubfolderManagerPanel({
  folderPath,
  refreshKey,
  onNavigateInto,
  onChanged,
}: SubfolderManagerPanelProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const groupText = SUBFOLDER_GROUP_I18N[lang];
  const onChangedRef = useRef(onChanged);
  const langRef = useRef(lang);
  onChangedRef.current = onChanged;
  langRef.current = lang;
  const loadReqRef = useRef(0);

  const [subfolders, setSubfolders] = useState<SubfolderEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState('');

  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [drawer, setDrawer] = useState<ToolDrawer>('none');

  const [moveTargetMode, setMoveTargetMode] = useState<'sibling' | 'new' | 'browse'>('sibling');
  const [siblingTarget, setSiblingTarget] = useState('');
  const [newGroupTarget, setNewGroupTarget] = useState('');
  const [browseTarget, setBrowseTarget] = useState('');

  const [renameOpts, setRenameOpts] = useState<BulkRenameOptions>({
    prefix: '',
    suffix: '',
    findText: '',
    replaceText: '',
    caseMode: 'keep',
    addNumbering: false,
  });
  const [renamePreview, setRenamePreview] = useState<BulkRenamePreviewItem[]>([]);

  const [autoPrefix, setAutoPrefix] = useState(true);
  const [autoPlan, setAutoPlan] = useState<OrganizePlan | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSubfolders = useCallback(async () => {
    if (!folderPath) return;
    const reqId = ++loadReqRef.current;
    setLoading(true);
    try {
      const list = await window.kapsul.subfolder.list(folderPath);
      if (reqId !== loadReqRef.current) return;
      setSubfolders(list);
      setSelectedPaths(new Set());
      setEditingPath(null);
    } catch (err) {
      if (reqId !== loadReqRef.current) return;
      await onChangedRef.current(
        err instanceof Error
          ? err.message
          : UI[langRef.current].readSubfoldersFailed,
        true
      );
    } finally {
      if (reqId === loadReqRef.current) {
        setLoading(false);
      }
    }
  }, [folderPath]);

  useEffect(() => {
    void loadSubfolders();
  }, [loadSubfolders, refreshKey]);

  const filteredSubfolders = useMemo(() => {
    const q = normalizeTurkishSearch(filterText.trim());
    if (!q) return subfolders;
    return subfolders.filter(
      (s) =>
        normalizeTurkishSearch(s.name).includes(q) ||
        normalizeTurkishSearch(groupText[s.dominantGroup]).includes(q)
    );
  }, [subfolders, filterText, groupText]);

  const targetFoldersForBulk = useMemo(() => {
    if (selectedPaths.size > 0) {
      return subfolders.filter((s) => selectedPaths.has(s.fullPath));
    }
    return filteredSubfolders;
  }, [subfolders, filteredSubfolders, selectedPaths]);

  useEffect(() => {
    if (drawer !== 'bulk-rename' || targetFoldersForBulk.length === 0) {
      setRenamePreview([]);
      return;
    }
    let cancelled = false;
    window.kapsul.subfolder
      .previewBulkRename(
        targetFoldersForBulk.map((f) => ({ fullPath: f.fullPath, name: f.name })),
        renameOpts,
        subfolders.map((s) => s.name)
      )
      .then((res) => {
        if (!cancelled) setRenamePreview(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [drawer, targetFoldersForBulk, renameOpts, subfolders]);

  useEffect(() => {
    if (drawer !== 'auto-group' || !folderPath || subfolders.length === 0) {
      setAutoPlan(null);
      return;
    }
    let cancelled = false;
    window.kapsul.subfolder
      .autoGroupPlan(folderPath, subfolders, autoPrefix)
      .then((res) => {
        if (!cancelled) setAutoPlan(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [drawer, folderPath, subfolders, autoPrefix]);

  const siblingCandidates = useMemo(
    () => subfolders.filter((s) => !selectedPaths.has(s.fullPath)),
    [subfolders, selectedPaths]
  );

  useEffect(() => {
    if (siblingCandidates.length === 0) {
      if (siblingTarget !== '') setSiblingTarget('');
      return;
    }
    if (!siblingCandidates.some((s) => s.fullPath === siblingTarget)) {
      setSiblingTarget(siblingCandidates[0].fullPath);
    }
  }, [siblingCandidates, siblingTarget]);

  const toggleSelect = (p: string) => {
    const next = new Set(selectedPaths);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setSelectedPaths(next);
  };

  const allFilteredSelected =
    filteredSubfolders.length > 0 &&
    filteredSubfolders.every((s) => selectedPaths.has(s.fullPath));

  const toggleSelectAll = () => {
    const next = new Set(selectedPaths);
    if (allFilteredSelected) {
      for (const s of filteredSubfolders) next.delete(s.fullPath);
    } else {
      for (const s of filteredSubfolders) next.add(s.fullPath);
    }
    setSelectedPaths(next);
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
        await onChanged(res.errors[0]?.message || ui.renameFailed, true);
      } else {
        await loadSubfolders();
        await onChanged(ui.renamedOne(item.name, trimmed));
      }
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : ui.genericError, true);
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
      setDrawer('none');
      await loadSubfolders();
      await onChanged(ui.createdSubfolder(trimmed));
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : ui.genericError, true);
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
        await onChanged(ui.enterTargetFolderName, true);
        return;
      }
      if (clean === '.' || clean === '..' || /[<>:"/\\|?*\x00-\x1f]/.test(clean)) {
        await onChanged(ui.invalidFolderName, true);
        return;
      }
      const baseDir = folderPath.replace(/[\\/]+$/, '');
      destinationDir = `${baseDir}\\${clean}`;
    } else {
      destinationDir = browseTarget;
    }

    if (!destinationDir) {
      await onChanged(ui.noDestinationSelected, true);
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
      await onChanged(
        res.failedCount > 0
          ? ui.movedPartial(res.movedCount, res.failedCount)
          : ui.movedSuccess(res.movedCount),
        res.failedCount > 0
      );
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : ui.genericError, true);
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
      await onChanged(
        res.failedCount > 0
          ? ui.renamedBatchPartial(res.renamedCount, res.failedCount)
          : ui.renamedBatchSuccess(res.renamedCount),
        res.failedCount > 0
      );
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : ui.genericError, true);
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
        label: `${ui.autoGroupLabel} · ${folderName}`,
        rootPath: autoPlan.rootPath,
        moves: autoPlan.moves,
      });
      const activeBucketCount = new Set(enabledMoves.map((m) => m.bucket)).size;
      setDrawer('none');
      await loadSubfolders();
      await onChanged(
        res.failedCount > 0
          ? ui.groupedPartial(res.movedCount, res.failedCount)
          : ui.groupedSuccess(res.movedCount, activeBucketCount),
        res.failedCount > 0
      );
    } catch (err) {
      await onChanged(err instanceof Error ? err.message : ui.genericError, true);
    } finally {
      setBusy(false);
    }
  };

  const changedRenameCount = renamePreview.filter((i) => i.changed && !i.conflict).length;
  const renameConflicts = renamePreview.filter((i) => i.conflict).length;

  return (
    <div className="folder-tab-stack">
      <div className="folder-controls-card subfolder-toolbar">
        <div className="settings-search-box folder-table-search">
          <Search size={13} className="settings-search-icon" />
          <input
            type="text"
            className="settings-search-input"
            placeholder={t('filterSubfoldersPlaceholder')}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          {filterText && (
            <button
              type="button"
              className="settings-search-clear"
              onClick={() => setFilterText('')}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          <button
            className={`btn btn-sm ${drawer === 'create' ? 'btn-primary' : ''}`}
            onClick={() => setDrawer(drawer === 'create' ? 'none' : 'create')}
          >
            <FolderPlus size={13} />
            {t('createBtn')}
          </button>
          <button
            className={`btn btn-sm ${drawer === 'move' ? 'btn-primary' : ''}`}
            disabled={selectedPaths.size === 0}
            onClick={() => setDrawer(drawer === 'move' ? 'none' : 'move')}
          >
            <FolderInput size={13} />
            {t('moveToOtherBtn')}
            {selectedPaths.size > 0 && <span className="btn-count">{selectedPaths.size}</span>}
          </button>
          <button
            className={`btn btn-sm ${drawer === 'bulk-rename' ? 'btn-primary' : ''}`}
            disabled={subfolders.length === 0}
            onClick={() => setDrawer(drawer === 'bulk-rename' ? 'none' : 'bulk-rename')}
          >
            <TextCursorInput size={13} />
            {t('bulkRenameBtn')}
          </button>
          <button
            className={`btn btn-sm ${drawer === 'auto-group' ? 'btn-primary' : ''}`}
            disabled={subfolders.length === 0}
            onClick={() => setDrawer(drawer === 'auto-group' ? 'none' : 'auto-group')}
          >
            <Sparkles size={13} />
            {t('autoGroupSubBtn')}
          </button>
        </div>
      </div>

      {drawer === 'create' && (
        <div className="panel" style={{ borderColor: 'var(--border-strong)' }}>
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderPlus size={15} color="var(--ink-secondary)" />
              <h3>{t('newSubfolderPlaceholder')}</h3>
            </div>
            <button className="icon-btn" onClick={() => setDrawer('none')}>
              <X size={14} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="text-input"
              style={{ flex: '1 1 240px', maxWidth: 360 }}
              autoFocus
              placeholder={t('newSubfolderPlaceholder')}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateFolder();
                if (e.key === 'Escape') setDrawer('none');
              }}
            />
            <button
              className="btn btn-sm btn-primary"
              disabled={!newFolderName.trim() || busy}
              onClick={handleCreateFolder}
            >
              <FolderPlus size={13} />
              {t('createBtn')}
            </button>
          </div>
        </div>
      )}

      {drawer === 'move' && selectedPaths.size > 0 && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3>{t('moveSelectedTitle')}</h3>
              <span className="nav-badge">{selectedPaths.size}</span>
            </div>
            <button className="icon-btn" onClick={() => setDrawer('none')}>
              <X size={14} />
            </button>
          </div>
          <div className="segmented" style={{ marginBottom: 12 }}>
            <button
              className={moveTargetMode === 'sibling' ? 'active' : ''}
              onClick={() => setMoveTargetMode('sibling')}
            >
              {t('moveSiblingTab')}
            </button>
            <button
              className={moveTargetMode === 'new' ? 'active' : ''}
              onClick={() => setMoveTargetMode('new')}
            >
              {t('moveNewGroupTab')}
            </button>
            <button
              className={moveTargetMode === 'browse' ? 'active' : ''}
              onClick={() => setMoveTargetMode('browse')}
            >
              {t('moveBrowseTab')}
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
                  <option value="">—</option>
                ) : (
                  siblingCandidates.map((s) => (
                    <option key={s.fullPath} value={s.fullPath}>
                      {s.name} · {s.fileCount} {t('filesWord')}
                    </option>
                  ))
                )}
              </select>
            )}

            {moveTargetMode === 'new' && (
              <input
                className="text-input"
                style={{ minWidth: 280 }}
                placeholder={ui.newGroupPlaceholder}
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
                  {t('pickFolderBtn')}
                </button>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {browseTarget || '—'}
                </span>
              </>
            )}

            <button className="btn btn-sm btn-primary" disabled={busy} onClick={handleMoveSelected}>
              <Play size={12} fill="currentColor" />
              {t('moveBtn')}
              <span className="btn-count">{selectedPaths.size}</span>
            </button>
          </div>
        </div>
      )}

      {drawer === 'bulk-rename' && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3>{t('bulkRenameTitle')}</h3>
              <span className="nav-badge">{targetFoldersForBulk.length}</span>
            </div>
            <button className="icon-btn" onClick={() => setDrawer('none')}>
              <X size={14} />
            </button>
          </div>

          <div className="bulk-rename-grid">
            <label className="field-label">
              <span>{t('prefixLabel')}</span>
              <input
                className="text-input"
                placeholder={ui.prefixPlaceholder}
                value={renameOpts.prefix}
                onChange={(e) => setRenameOpts({ ...renameOpts, prefix: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t('suffixLabel')}</span>
              <input
                className="text-input"
                placeholder="_2026"
                value={renameOpts.suffix}
                onChange={(e) => setRenameOpts({ ...renameOpts, suffix: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t('findLabel')}</span>
              <input
                className="text-input"
                value={renameOpts.findText}
                onChange={(e) => setRenameOpts({ ...renameOpts, findText: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t('replaceLabel')}</span>
              <input
                className="text-input"
                value={renameOpts.replaceText}
                onChange={(e) => setRenameOpts({ ...renameOpts, replaceText: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t('caseLabel')}</span>
              <select
                className="text-input"
                value={renameOpts.caseMode}
                onChange={(e) =>
                  setRenameOpts({ ...renameOpts, caseMode: e.target.value as BulkRenameCaseMode })
                }
              >
                <option value="keep">{t('caseKeep')}</option>
                <option value="title">{t('caseTitle')}</option>
                <option value="lower">{t('caseLower')}</option>
                <option value="upper">{t('caseUpper')}</option>
                <option value="slug">{t('caseSlug')}</option>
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
                {t('addNumLabel')}
              </label>
            </div>
          </div>

          {renamePreview.length > 0 && (
            <div className="plan-table-wrap" style={{ maxHeight: 210, marginTop: 12 }}>
              <table className="plan-table">
                <thead>
                  <tr>
                    <th>{t('colOldName')}</th>
                    <th style={{ width: 28 }} />
                    <th>{t('colNewName')}</th>
                    <th>{t('colStatus')}</th>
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
                          <span style={{ color: 'var(--status-danger)' }}>{t('statusConflict')}</span>
                        ) : row.changed ? (
                          t('statusWillChange')
                        ) : (
                          t('statusSame')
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
              {changedRenameCount} {t('statusWillChange')}
              {renameConflicts > 0 ? ` · ${renameConflicts} ${t('statusConflict')}` : ''}
            </span>
            <button
              className="btn btn-sm btn-primary"
              disabled={changedRenameCount === 0 || busy}
              onClick={handleApplyBulkRename}
            >
              <Play size={12} fill="currentColor" />
              {t('applyBulkRenameBtn')}
              <span className="btn-count">{changedRenameCount}</span>
            </button>
          </div>
        </div>
      )}

      {drawer === 'auto-group' && autoPlan && (
        <div className="panel" style={{ borderColor: 'var(--accent-amber-border)' }}>
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3>{t('autoGroupHeading')}</h3>
              <span className="nav-badge">{autoPlan.moves.filter((m) => m.enabled).length}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={autoPrefix}
                  onChange={(e) => setAutoPrefix(e.target.checked)}
                />
                {t('addNumLabel')}
              </label>
              <button className="icon-btn" onClick={() => setDrawer('none')}>
                <X size={14} />
              </button>
            </div>
          </div>

          {autoPlan.moves.length === 0 ? (
            <div style={{ color: 'var(--ink-secondary)', fontSize: 12.5 }}>
              {t('noSubfoldersToGroup')}
            </div>
          ) : (
            <>
              <div className="plan-table-wrap" style={{ maxHeight: 230 }}>
                <table className="plan-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }} />
                      <th>{t('colSubfolder')}</th>
                      <th>{t('colTargetCat')}</th>
                      <th>{t('colAnalysis')}</th>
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
                  {t('groupSubfoldersBtn')}
                  <span className="btn-count">{autoPlan.moves.filter((m) => m.enabled).length}</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h3>{t('subfoldersHeading')}</h3>
            <span className="nav-badge mono">
              {filterText.trim() ? `${filteredSubfolders.length} / ${subfolders.length}` : subfolders.length}
            </span>
          </div>
          {selectedPaths.size > 0 && (
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              {selectedPaths.size} / {subfolders.length}
            </span>
          )}
        </div>

        {loading ? (
          <div className="empty-state" style={{ padding: 24 }}>
            {t('analyzingSubfolders')}
          </div>
        ) : filteredSubfolders.length === 0 ? (
          <div className="empty-state" style={{ padding: 24 }}>
            {t('noSubfoldersMsg')}
          </div>
        ) : (
          <div className="plan-table-wrap" style={{ maxHeight: 380 }}>
            <table className="plan-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      style={{ accentColor: 'var(--accent-amber)' }}
                    />
                  </th>
                  <th>{t('colFolderName')}</th>
                  <th>{t('colDetectedType')}</th>
                  <th>{t('colContent')}</th>
                  <th style={{ textAlign: 'right' }}>{t('colSize')}</th>
                  <th style={{ textAlign: 'right', width: 155 }}>{t('colActions')}</th>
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
                            <button className="icon-btn" onClick={() => void commitInlineRename(sub)}>
                              <Check size={14} color="var(--status-safe)" />
                            </button>
                            <button className="icon-btn" onClick={() => setEditingPath(null)}>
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
                            {groupText[sub.dominantGroup]}
                          </span>
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5 }}>
                        {sub.fileCount} {t('filesWord')} · {sub.subfolderCount} {t('folderWord').toLowerCase()}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {formatBytes(sub.totalSizeBytes)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 3 }}>
                          <button
                            className="icon-btn"
                            title={t('actRename')}
                            onClick={() => startInlineRename(sub)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title={t('actMove')}
                            onClick={() => {
                              setSelectedPaths(new Set([sub.fullPath]));
                              setDrawer('move');
                            }}
                          >
                            <FolderInput size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title={t('actEnter')}
                            onClick={() => onNavigateInto(sub.fullPath)}
                          >
                            <ArrowRight size={13} />
                          </button>
                          <button
                            className="icon-btn"
                            title={t('actExplorer')}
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
