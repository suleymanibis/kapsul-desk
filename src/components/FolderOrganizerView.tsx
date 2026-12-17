import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  Radar,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  AppSettings,
  CustomFolderRule,
  FolderAutoWatchMode,
  FolderAutoWatchStatus,
  FolderMode,
  FolderStats,
  HistoryTransaction,
  OrganizePlan,
  SystemTelemetry,
  UndoResult,
} from '@shared/types';
import { useI18n } from '../i18n';
import { formatBytes, formatRelativeTime, normalizeTurkishSearch } from '../utils/format';
import { SubfolderManagerPanel } from './SubfolderManagerPanel';
import { ConfirmModal } from './ConfirmModal';

type FolderWorkspaceTab = 'files' | 'subfolders' | 'autowatch' | 'history';

interface FolderUiCopy {
  tabAutoWatch: string;
  tabHistory: string;
  analyzeFailed: string;
  folderPrefix: string;
  categorizedWithSkipped: (moved: number, failed: number) => string;
  organizedSubfolders: (moved: number, buckets: number) => string;
  categorizeFailed: string;
  newCategoryDefault: string;
  rulesSaved: string;
  applySummary: (ok: number, fail: number) => string;
  undoSummary: (ok: number, fail: number, removedDirs?: number) => string;
  dismiss: string;
  removeFolder: string;
  watchCurrentFolder: string;
  maxFoldersWatched: (max: number) => string;
  addFolderCount: (cur: number, max: number) => string;
  extensionsPlaceholder: string;
  namePatternPlaceholder: string;
  minAgeDaysPlaceholder: string;
  minSizeMbPlaceholder: string;
  collisionRenameTitle: string;
  confirmMoveDesc: (count: number, path: string, buckets: number) => ReactNode;
  watchedFoldersLabel: string;
  watchedFoldersDesc: string;
  watchModeLabel: string;
  watchModeDesc: string;
  watchPrefixLabel: string;
  watchPrefixDesc: string;
  filterFilesPlaceholder: string;
  allBuckets: string;
  clearFilter: string;
  historyEmptyTitle: string;
  historyEmptySub: string;
  organizeModeLabel: string;
}

const UI: Record<AppLanguage, FolderUiCopy> = {
  tr: {
    tabAutoWatch: 'Oto-Gözcü',
    tabHistory: 'Geçmiş',
    analyzeFailed: 'Klasör analiz edilemedi.',
    folderPrefix: 'Klasör',
    categorizedWithSkipped: (moved, failed) =>
      `${moved} dosya kategorilendi, ${failed} dosya atlandı.`,
    organizedSubfolders: (moved, buckets) =>
      `${moved} dosya ${buckets} alt klasöre kategorilendi.`,
    categorizeFailed: 'Klasör kategorileme başarısız.',
    newCategoryDefault: 'Yeni_Kategori',
    rulesSaved: 'Özel klasör kuralları kaydedildi.',
    applySummary: (ok, fail) =>
      `Düzenleme Özeti: ${ok} taşındı, ${fail} atlandı/başarısız`,
    undoSummary: (ok, fail, removedDirs) =>
      `Geri Alma Özeti: ${ok} geri alındı, ${fail} geri alınamadı${removedDirs ? ` (${removedDirs} boş klasör kaldırıldı)` : ''}`,
    dismiss: 'Kapat',
    removeFolder: 'Klasörü kaldır',
    watchCurrentFolder: 'Bu Klasörü İzle',
    maxFoldersWatched: (max) => `Aynı anda en fazla ${max} klasör izlenebilir.`,
    addFolderCount: (cur, max) => `Klasör Ekle (${cur}/${max})`,
    extensionsPlaceholder: 'Uzantılar: pdf, docx, zip',
    namePatternPlaceholder: 'Ad kalıbı: Fatura*, *Screenshot*',
    minAgeDaysPlaceholder: 'Min. yaş (gün)',
    minSizeMbPlaceholder: 'Min. boyut (MB)',
    collisionRenameTitle:
      'Hedef klasörde aynı adlı dosya var; üstüne yazılmadan yeniden adlandırılacak.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        <strong>{count}</strong> dosya <span className="mono">{path}</span> içinde{' '}
        <strong>{buckets}</strong> alt klasöre taşınacak. İşlem tamamen geri alınabilir.
      </>
    ),
    watchedFoldersLabel: 'İzlenen klasörler',
    watchedFoldersDesc: 'Yeni gelen dosyalar otomatik olarak bu klasörlerde düzenlenir.',
    watchModeLabel: 'Düzenleme yöntemi',
    watchModeDesc: 'İzlenen klasörlere düşen dosyaların nasıl sınıflandırılacağını seç.',
    watchPrefixLabel: 'Numaralı klasör öneki (01_)',
    watchPrefixDesc: 'Oluşturulan kategori klasörlerini sıralı numarayla adlandırır.',
    filterFilesPlaceholder: 'Dosya veya hedef filtrele...',
    allBuckets: 'Tümü',
    clearFilter: 'Filtreyi temizle',
    historyEmptyTitle: 'Henüz klasör geçmişi yok',
    historyEmptySub: 'Bir klasörü düzenlediğinde tüm işlemler burada listelenir ve tek tıkla geri alınabilir.',
    organizeModeLabel: 'Düzenleme modu',
  },
  en: {
    tabAutoWatch: 'Auto-Watch',
    tabHistory: 'History',
    analyzeFailed: 'Failed to analyze folder.',
    folderPrefix: 'Folder',
    categorizedWithSkipped: (moved, failed) =>
      `Categorized ${moved} files, skipped ${failed}.`,
    organizedSubfolders: (moved, buckets) =>
      `Organized ${moved} files into ${buckets} subfolders.`,
    categorizeFailed: 'Categorization failed.',
    newCategoryDefault: 'New_Category',
    rulesSaved: 'Custom folder rules saved.',
    applySummary: (ok, fail) =>
      `Organize Summary: ${ok} moved, ${fail} skipped/failed`,
    undoSummary: (ok, fail, removedDirs) =>
      `Undo Summary: ${ok} restored, ${fail} could not be restored${removedDirs ? ` (${removedDirs} empty folders removed)` : ''}`,
    dismiss: 'Dismiss',
    removeFolder: 'Remove folder',
    watchCurrentFolder: 'Watch Current',
    maxFoldersWatched: (max) =>
      `Maximum ${max} folders can be watched simultaneously.`,
    addFolderCount: (cur, max) => `Add Folder (${cur}/${max})`,
    extensionsPlaceholder: 'Extensions: pdf, docx, zip',
    namePatternPlaceholder: 'Name pattern: Invoice*, *Screenshot*',
    minAgeDaysPlaceholder: 'Min age (days)',
    minSizeMbPlaceholder: 'Min size (MB)',
    collisionRenameTitle:
      'Same-name file exists in target folder; will be safely renamed without overwriting.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        <strong>{count}</strong> files in <span className="mono">{path}</span> will be moved into{' '}
        <strong>{buckets}</strong> subfolders. Fully reversible with Undo.
      </>
    ),
    watchedFoldersLabel: 'Watched folders',
    watchedFoldersDesc: 'Incoming files are automatically organized inside these folders.',
    watchModeLabel: 'Sorting method',
    watchModeDesc: 'Choose how new files in watched folders are categorized.',
    watchPrefixLabel: 'Numbered folder prefix (01_)',
    watchPrefixDesc: 'Adds sequential numeric prefixes to created category folders.',
    filterFilesPlaceholder: 'Filter files or target...',
    allBuckets: 'All',
    clearFilter: 'Clear filter',
    historyEmptyTitle: 'No folder history yet',
    historyEmptySub: 'Once you organize a folder, every batch appears here with one-click Undo.',
    organizeModeLabel: 'Organize mode',
  },
  de: {
    tabAutoWatch: 'Auto-Wächter',
    tabHistory: 'Verlauf',
    analyzeFailed: 'Ordner konnte nicht analysiert werden.',
    folderPrefix: 'Ordner',
    categorizedWithSkipped: (moved, failed) =>
      `${moved} Dateien kategorisiert, ${failed} übersprungen.`,
    organizedSubfolders: (moved, buckets) =>
      `${moved} Dateien in ${buckets} Unterordner sortiert.`,
    categorizeFailed: 'Kategorisierung fehlgeschlagen.',
    newCategoryDefault: 'Neue_Kategorie',
    rulesSaved: 'Benutzerdefinierte Ordnerregeln gespeichert.',
    applySummary: (ok, fail) =>
      `Sortierübersicht: ${ok} verschoben, ${fail} übersprungen/fehlgeschlagen`,
    undoSummary: (ok, fail, removedDirs) =>
      `Rückgängig-Übersicht: ${ok} wiederhergestellt, ${fail} nicht wiederhergestellt${removedDirs ? ` (${removedDirs} leere Ordner entfernt)` : ''}`,
    dismiss: 'Schließen',
    removeFolder: 'Ordner entfernen',
    watchCurrentFolder: 'Aktuellen überwachen',
    maxFoldersWatched: (max) =>
      `Es können höchstens ${max} Ordner gleichzeitig überwacht werden.`,
    addFolderCount: (cur, max) => `Ordner hinzufügen (${cur}/${max})`,
    extensionsPlaceholder: 'Endungen: pdf, docx, zip',
    namePatternPlaceholder: 'Namensmuster: Rechnung*, *Screenshot*',
    minAgeDaysPlaceholder: 'Mindestalter (Tage)',
    minSizeMbPlaceholder: 'Mindestgröße (MB)',
    collisionRenameTitle:
      'Im Zielordner existiert bereits eine gleichnamige Datei; sie wird sicher ohne Überschreiben umbenannt.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        <strong>{count}</strong> Dateien in <span className="mono">{path}</span> werden in{' '}
        <strong>{buckets}</strong> Unterordner verschoben. Vollständig rückgängig machbar.
      </>
    ),
    watchedFoldersLabel: 'Überwachte Ordner',
    watchedFoldersDesc: 'Neue Dateien werden in diesen Ordnern automatisch sortiert.',
    watchModeLabel: 'Sortiermethode',
    watchModeDesc: 'Lege fest, wie neue Dateien in überwachten Ordnern eingeordnet werden.',
    watchPrefixLabel: 'Nummeriertes Präfix (01_)',
    watchPrefixDesc: 'Fügt erstellten Kategorieordnern fortlaufende Nummern hinzu.',
    filterFilesPlaceholder: 'Dateien oder Ziel filtern...',
    allBuckets: 'Alle',
    clearFilter: 'Filter leeren',
    historyEmptyTitle: 'Noch kein Ordnerverlauf',
    historyEmptySub: 'Nach dem Sortieren erscheinen alle Vorgänge hier mit Ein-Klick-Rückgängig.',
    organizeModeLabel: 'Sortiermodus',
  },
  es: {
    tabAutoWatch: 'Auto-Monitor',
    tabHistory: 'Historial',
    analyzeFailed: 'No se pudo analizar la carpeta.',
    folderPrefix: 'Carpeta',
    categorizedWithSkipped: (moved, failed) =>
      `Se categorizaron ${moved} archivos y se omitieron ${failed}.`,
    organizedSubfolders: (moved, buckets) =>
      `Se organizaron ${moved} archivos en ${buckets} subcarpetas.`,
    categorizeFailed: 'Error al categorizar la carpeta.',
    newCategoryDefault: 'Nueva_Categoria',
    rulesSaved: 'Reglas de carpeta personalizadas guardadas.',
    applySummary: (ok, fail) =>
      `Resumen de organización: ${ok} movidos, ${fail} omitidos/con error`,
    undoSummary: (ok, fail, removedDirs) =>
      `Resumen al deshacer: ${ok} restaurados, ${fail} no se pudieron restaurar${removedDirs ? ` (${removedDirs} carpetas vacías eliminadas)` : ''}`,
    dismiss: 'Cerrar',
    removeFolder: 'Quitar carpeta',
    watchCurrentFolder: 'Supervisar actual',
    maxFoldersWatched: (max) =>
      `Se pueden supervisar como máximo ${max} carpetas a la vez.`,
    addFolderCount: (cur, max) => `Añadir carpeta (${cur}/${max})`,
    extensionsPlaceholder: 'Extensiones: pdf, docx, zip',
    namePatternPlaceholder: 'Patrón de nombre: Factura*, *Captura*',
    minAgeDaysPlaceholder: 'Antigüedad mín. (días)',
    minSizeMbPlaceholder: 'Tamaño mín. (MB)',
    collisionRenameTitle:
      'Ya existe un archivo con el mismo nombre en la carpeta de destino; se renombrará de forma segura sin sobrescribirlo.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        Se moverán <strong>{count}</strong> archivos en <span className="mono">{path}</span> a{' '}
        <strong>{buckets}</strong> subcarpetas. Totalmente reversible con Deshacer.
      </>
    ),
    watchedFoldersLabel: 'Carpetas supervisadas',
    watchedFoldersDesc: 'Los archivos nuevos se organizan automáticamente en estas carpetas.',
    watchModeLabel: 'Método de clasificación',
    watchModeDesc: 'Elige cómo clasificar los nuevos archivos detectados.',
    watchPrefixLabel: 'Prefijo numérico (01_)',
    watchPrefixDesc: 'Añade numeración secuencial a las carpetas de categoría creadas.',
    filterFilesPlaceholder: 'Filtrar archivos o destino...',
    allBuckets: 'Todos',
    clearFilter: 'Limpiar filtro',
    historyEmptyTitle: 'Aún no hay historial',
    historyEmptySub: 'Al organizar una carpeta, cada operación aparece aquí con Deshacer en un clic.',
    organizeModeLabel: 'Modo de organización',
  },
  fr: {
    tabAutoWatch: 'Veille auto',
    tabHistory: 'Historique',
    analyzeFailed: 'Impossible d’analyser le dossier.',
    folderPrefix: 'Dossier',
    categorizedWithSkipped: (moved, failed) =>
      `${moved} fichiers classés, ${failed} ignorés.`,
    organizedSubfolders: (moved, buckets) =>
      `${moved} fichiers rangés dans ${buckets} sous-dossiers.`,
    categorizeFailed: 'Échec du classement du dossier.',
    newCategoryDefault: 'Nouvelle_Categorie',
    rulesSaved: 'Règles de dossier personnalisées enregistrées.',
    applySummary: (ok, fail) =>
      `Résumé du rangement : ${ok} déplacés, ${fail} ignorés/en échec`,
    undoSummary: (ok, fail, removedDirs) =>
      `Résumé de l’annulation : ${ok} restaurés, ${fail} non restaurés${removedDirs ? ` (${removedDirs} dossiers vides supprimés)` : ''}`,
    dismiss: 'Fermer',
    removeFolder: 'Retirer le dossier',
    watchCurrentFolder: 'Surveiller ce dossier',
    maxFoldersWatched: (max) =>
      `Vous pouvez surveiller jusqu’à ${max} dossiers simultanément.`,
    addFolderCount: (cur, max) => `Ajouter un dossier (${cur}/${max})`,
    extensionsPlaceholder: 'Extensions : pdf, docx, zip',
    namePatternPlaceholder: 'Modèle de nom : Facture*, *Capture*',
    minAgeDaysPlaceholder: 'Âge min. (jours)',
    minSizeMbPlaceholder: 'Taille min. (Mo)',
    collisionRenameTitle:
      'Un fichier portant le même nom existe déjà dans le dossier cible ; il sera renommé sans écrasement.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        <strong>{count}</strong> fichiers dans <span className="mono">{path}</span> seront déplacés
        vers <strong>{buckets}</strong> sous-dossiers. Entièrement réversible via Annuler.
      </>
    ),
    watchedFoldersLabel: 'Dossiers surveillés',
    watchedFoldersDesc: 'Les nouveaux fichiers sont rangés automatiquement dans ces dossiers.',
    watchModeLabel: 'Méthode de classement',
    watchModeDesc: 'Choisissez comment trier les fichiers détectés.',
    watchPrefixLabel: 'Préfixe numéroté (01_)',
    watchPrefixDesc: 'Ajoute un numéro séquentiel aux dossiers de catégories créés.',
    filterFilesPlaceholder: 'Filtrer fichiers ou cible...',
    allBuckets: 'Tous',
    clearFilter: 'Effacer le filtre',
    historyEmptyTitle: 'Aucun historique de dossier',
    historyEmptySub: 'Chaque rangement effectué apparaît ici avec une annulation en un clic.',
    organizeModeLabel: 'Mode de rangement',
  },
  pt: {
    tabAutoWatch: 'Monitor auto',
    tabHistory: 'Histórico',
    analyzeFailed: 'Não foi possível analisar a pasta.',
    folderPrefix: 'Pasta',
    categorizedWithSkipped: (moved, failed) =>
      `${moved} arquivos categorizados, ${failed} ignorados.`,
    organizedSubfolders: (moved, buckets) =>
      `${moved} arquivos organizados em ${buckets} subpastas.`,
    categorizeFailed: 'Falha ao categorizar a pasta.',
    newCategoryDefault: 'Nova_Categoria',
    rulesSaved: 'Regras personalizadas de pasta salvas.',
    applySummary: (ok, fail) =>
      `Resumo da organização: ${ok} movidos, ${fail} ignorados/com erro`,
    undoSummary: (ok, fail, removedDirs) =>
      `Resumo ao desfazer: ${ok} restaurados, ${fail} não restaurados${removedDirs ? ` (${removedDirs} pastas vazias removidas)` : ''}`,
    dismiss: 'Fechar',
    removeFolder: 'Remover pasta',
    watchCurrentFolder: 'Monitorar atual',
    maxFoldersWatched: (max) =>
      `No máximo ${max} pastas podem ser monitoradas ao mesmo tempo.`,
    addFolderCount: (cur, max) => `Adicionar pasta (${cur}/${max})`,
    extensionsPlaceholder: 'Extensões: pdf, docx, zip',
    namePatternPlaceholder: 'Padrão de nome: Fatura*, *Captura*',
    minAgeDaysPlaceholder: 'Idade mín. (dias)',
    minSizeMbPlaceholder: 'Tamanho mín. (MB)',
    collisionRenameTitle:
      'Já existe um arquivo com o mesmo nome na pasta de destino; ele será renomeado com segurança sem sobrescrever.',
    confirmMoveDesc: (count, path, buckets) => (
      <>
        <strong>{count}</strong> arquivos em <span className="mono">{path}</span> serão movidos
        para <strong>{buckets}</strong> subpastas. Totalmente reversível com Desfazer.
      </>
    ),
    watchedFoldersLabel: 'Pastas monitoradas',
    watchedFoldersDesc: 'Novos arquivos são organizados automaticamente nestas pastas.',
    watchModeLabel: 'Método de classificação',
    watchModeDesc: 'Escolha como os novos arquivos serão categorizados.',
    watchPrefixLabel: 'Prefixo numerado (01_)',
    watchPrefixDesc: 'Adiciona numeração sequencial às pastas de categoria criadas.',
    filterFilesPlaceholder: 'Filtrar arquivos ou destino...',
    allBuckets: 'Todos',
    clearFilter: 'Limpar filtro',
    historyEmptyTitle: 'Sem histórico de pastas ainda',
    historyEmptySub: 'Ao organizar uma pasta, cada operação aparece aqui com Desfazer em um clique.',
    organizeModeLabel: 'Modo de organização',
  },
};

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle-switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-switch-thumb" />
    </button>
  );
}

interface FolderOrganizerViewProps {
  telemetry: SystemTelemetry | null;
  history: HistoryTransaction[];
  settings: AppSettings;
  folderWatchStatus: FolderAutoWatchStatus | null;
  initialFolderPath?: string | null;
  refreshNonce?: number;
  onConsumeInitialFolder?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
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
  settings,
  folderWatchStatus,
  initialFolderPath,
  refreshNonce = 0,
  onConsumeInitialFolder,
  onUpdateSettings,
  onApplyComplete,
  onUndo,
}: FolderOrganizerViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [section, setSection] = useState<FolderWorkspaceTab>('files');
  const [refreshKey, setRefreshKey] = useState(0);
  const [folderPath, setFolderPath] = useState<string>('');
  const [mode, setMode] = useState<FolderMode>('smart-category');
  const [includeSubfolders, setIncludeSubfolders] = useState(false);
  const [groupRareExtensions, setGroupRareExtensions] = useState(true);
  const [prefixNumbers, setPrefixNumbers] = useState(false);
  const [customRules, setCustomRules] = useState<CustomFolderRule[]>([]);
  const [debouncedCustomRules, setDebouncedCustomRules] = useState<CustomFolderRule[]>([]);
  const [rawExtInputs, setRawExtInputs] = useState<Record<string, string>>({});
  const [stats, setStats] = useState<FolderStats | null>(null);
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [fileFilter, setFileFilter] = useState('');
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastOpSummary, setLastOpSummary] = useState<FolderOpSummary | null>(null);
  const statsReqRef = useRef(0);
  const planReqRef = useRef(0);
  const rulesLoadedRef = useRef(false);

  useEffect(() => {
    if (refreshNonce > 0) {
      setRefreshKey((k) => k + 1);
    }
  }, [refreshNonce]);

  useEffect(() => {
    if (initialFolderPath) {
      setFolderPath(initialFolderPath);
      setSection('files');
      onConsumeInitialFolder?.();
    }
  }, [initialFolderPath, onConsumeInitialFolder]);

  useEffect(() => {
    setSelectedBucket(null);
    setFileFilter('');
  }, [folderPath, mode]);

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
        rulesLoadedRef.current = true;
        setCustomRules(loaded);
        setDebouncedCustomRules(loaded);
        setRawExtInputs(Object.fromEntries(loaded.map((r) => [r.id, r.extensions.join(', ')])));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!rulesLoadedRef.current) return;
    const timer = setTimeout(() => {
      setDebouncedCustomRules(customRules);
    }, 250);
    return () => clearTimeout(timer);
  }, [customRules]);

  const loadFolderStats = useCallback(
    async (target: string) => {
      if (!target) return;
      const reqId = ++statsReqRef.current;
      try {
        const s = await window.kapsul.folder.stats(target, includeSubfolders);
        if (reqId !== statsReqRef.current) return;
        setStats(s);
      } catch (err) {
        if (reqId !== statsReqRef.current) return;
        onApplyComplete(
          err instanceof Error ? err.message : UI[lang].analyzeFailed,
          true
        );
      }
    },
    [includeSubfolders, onApplyComplete, lang]
  );

  const effectiveRules = mode === 'custom-rules' ? debouncedCustomRules : undefined;

  const loadFolderPlan = useCallback(
    async (target: string) => {
      if (!target) return;
      const reqId = ++planReqRef.current;
      setLoading(true);
      try {
        const p = await window.kapsul.folder.plan(target, {
          mode,
          includeSubfolders,
          groupRareExtensions,
          prefixNumbers,
          customRules: effectiveRules,
        });
        if (reqId !== planReqRef.current) return;
        setPlan(p);
      } catch (err) {
        if (reqId !== planReqRef.current) return;
        onApplyComplete(
          err instanceof Error ? err.message : UI[lang].analyzeFailed,
          true
        );
      } finally {
        if (reqId === planReqRef.current) {
          setLoading(false);
        }
      }
    },
    [includeSubfolders, mode, groupRareExtensions, prefixNumbers, effectiveRules, onApplyComplete, lang]
  );

  const analyzeTarget = useCallback(
    async (target: string) => {
      if (!target) return;
      await Promise.all([loadFolderStats(target), loadFolderPlan(target)]);
    },
    [loadFolderStats, loadFolderPlan]
  );

  useEffect(() => {
    if (folderPath) {
      void loadFolderStats(folderPath);
    }
  }, [folderPath, loadFolderStats]);

  useEffect(() => {
    if (folderPath) {
      void loadFolderPlan(folderPath);
    }
  }, [folderPath, loadFolderPlan]);

  const handlePickFolder = async () => {
    const picked = await window.kapsul.folder.pick();
    if (picked) {
      setFolderPath(picked);
      if (section === 'autowatch' || section === 'history') {
        setSection('files');
      }
    }
  };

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

  const filteredMoves = useMemo(() => {
    if (!plan) return [];
    const q = normalizeTurkishSearch(fileFilter.trim());
    return plan.moves.filter((m) => {
      if (selectedBucket && m.bucket !== selectedBucket) return false;
      if (!q) return true;
      return (
        normalizeTurkishSearch(m.fileName).includes(q) ||
        normalizeTurkishSearch(m.bucket).includes(q) ||
        normalizeTurkishSearch(m.reason).includes(q)
      );
    });
  }, [plan, fileFilter, selectedBucket]);

  const allFilteredEnabled =
    filteredMoves.length > 0 && filteredMoves.every((m) => m.enabled);

  const toggleAllFilteredMoves = () => {
    if (!plan || filteredMoves.length === 0) return;
    const filteredIds = new Set(filteredMoves.map((m) => m.id));
    const nextEnabled = !allFilteredEnabled;
    setPlan({
      ...plan,
      moves: plan.moves.map((m) => (filteredIds.has(m.id) ? { ...m, enabled: nextEnabled } : m)),
    });
  };

  const folderHistory = history.filter((h) => h.kind === 'folder').slice(0, 12);

  const canGoParent = useMemo(() => {
    if (!folderPath) return false;
    const cleaned = folderPath.replace(/[\\/]+$/, '');
    return Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/')) > 2;
  }, [folderPath]);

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
        label: `${ui.folderPrefix} (${folderName}): ${plan.patternName}`,
        rootPath: plan.rootPath,
        moves: plan.moves,
      });
      setLastOpSummary({
        kind: 'apply',
        successCount: res.movedCount,
        failedCount: res.failedCount,
        errors: res.errors,
      });
      const appliedBucketCount = activeBuckets.length;
      await analyzeTarget(folderPath);
      onApplyComplete(
        res.failedCount > 0
          ? ui.categorizedWithSkipped(res.movedCount, res.failedCount)
          : ui.organizedSubfolders(res.movedCount, appliedBucketCount)
      );
    } catch (err) {
      onApplyComplete(
        err instanceof Error ? err.message : ui.categorizeFailed,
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
      folderName: ui.newCategoryDefault,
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
    onApplyComplete(ui.rulesSaved);
  };

  const handleGoParent = () => {
    if (!folderPath) return;
    const cleaned = folderPath.replace(/[\\/]+$/, '');
    const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
    if (idx > 2) {
      setFolderPath(cleaned.slice(0, idx));
    }
  };

  const quickPresets = useMemo(
    () =>
      telemetry
        ? [
            { id: 'downloads', label: t('quickDownloads'), path: telemetry.quickPaths.downloads },
            { id: 'documents', label: t('quickDocuments'), path: telemetry.quickPaths.documents },
            { id: 'pictures', label: t('quickPictures'), path: telemetry.quickPaths.pictures },
            { id: 'desktop', label: t('quickDesktop'), path: telemetry.quickPaths.desktop },
          ]
        : [],
    [telemetry, t]
  );

  const maxFolders = folderWatchStatus?.maxFolders ?? 2;
  const watchedDirs =
    folderWatchStatus?.watchedDirs && folderWatchStatus.watchedDirs.length > 0
      ? folderWatchStatus.watchedDirs
      : settings.autoWatchFolderPaths && settings.autoWatchFolderPaths.length > 0
        ? settings.autoWatchFolderPaths
        : [folderWatchStatus?.watchedDir || telemetry?.quickPaths.downloads || 'Downloads'].filter(
            Boolean
          );
  const isAtMaxWatched = watchedDirs.length >= maxFolders;
  const currentAlreadyWatched = Boolean(
    folderPath && watchedDirs.some((d) => d.toLowerCase() === folderPath.toLowerCase())
  );

  return (
    <div className="folder-shell">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('folderHeading')}</h1>
          <p>{t('folderDesc')}</p>
        </div>
        <div className="page-actions">
          {section === 'files' && folderPath ? (
            <button
              className="btn btn-primary"
              disabled={!plan || activeMoves.length === 0 || applying}
              onClick={() => setConfirmOpen(true)}
            >
              <Play size={13} fill="currentColor" />
              {applying ? t('applying') : `${t('categorizeBtn')} (${activeMoves.length})`}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={handlePickFolder}>
              <FolderSearch size={14} />
              {t('pickFolderBtn')}
            </button>
          )}
        </div>
      </div>

      {lastOpSummary && (
        <div
          className={`folder-summary-banner ${lastOpSummary.failedCount > 0 ? 'warn' : 'safe'}`}
        >
          <div className="folder-summary-banner-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {lastOpSummary.failedCount > 0 ? (
                <AlertTriangle size={15} color="var(--status-warn)" />
              ) : (
                <CheckCircle2 size={15} color="var(--status-safe)" />
              )}
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                {lastOpSummary.kind === 'apply'
                  ? ui.applySummary(lastOpSummary.successCount, lastOpSummary.failedCount)
                  : ui.undoSummary(
                      lastOpSummary.successCount,
                      lastOpSummary.failedCount,
                      lastOpSummary.removedDirs
                    )}
              </span>
            </div>
            <button className="icon-btn" title={ui.dismiss} onClick={() => setLastOpSummary(null)}>
              <X size={14} />
            </button>
          </div>
          {lastOpSummary.errors.length > 0 && (
            <div className="folder-summary-errors">
              {lastOpSummary.errors.map((err, idx) => {
                const fileName = err.path.split(/[\\/]/).pop() || err.path;
                return (
                  <div key={`${err.path}-${idx}`} className="folder-summary-error-row">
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

      {/* Compact Target Folder Strip */}
      <div className="folder-target-card">
        <div className="folder-target-top">
          <div className="folder-quick-pills">
            <button className="btn btn-sm" onClick={handlePickFolder}>
              <FolderSearch size={13} />
              {t('pickFromPcBtn')}
            </button>
            {quickPresets.map((preset) => {
              const isCurrent =
                folderPath.toLowerCase() === preset.path.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`folder-preset-pill ${isCurrent ? 'active' : ''}`}
                  onClick={() => {
                    setFolderPath(preset.path);
                    if (section === 'autowatch' || section === 'history') {
                      setSection('files');
                    }
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {folderPath && (
            <div className="folder-path-actions">
              <button
                className="btn btn-sm"
                onClick={handleGoParent}
                disabled={!canGoParent}
                title={t('upFolderBtn')}
              >
                <ArrowUp size={13} />
                {t('upFolderBtn')}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => window.kapsul.folder.openPath(folderPath)}
                title={t('openExplorerBtn')}
              >
                <FolderOpen size={13} />
                {t('openExplorerBtn')}
              </button>
            </div>
          )}
        </div>

        {folderPath && (
          <div className="folder-target-meta">
            <div className="folder-target-path-row">
              <div className="folder-path-display mono" title={folderPath}>
                <Folder size={13} color="var(--ink-secondary)" />
                <span>{folderPath}</span>
              </div>
              {stats && (
                <div className="folder-stats-inline mono">
                  <span>
                    <strong>{stats.totalFiles}</strong> {t('filesWord')}
                  </span>
                  <span className="folder-stats-sep">·</span>
                  <span>
                    <strong>{stats.totalFolders}</strong> {t('subfoldersWord')}
                  </span>
                  <span className="folder-stats-sep">·</span>
                  <span>{formatBytes(stats.totalSizeBytes)}</span>
                </div>
              )}
            </div>

            {stats && stats.breakdown.length > 0 && (
              <div className="folder-comp-wrap">
                <div className="comp-bar" style={{ marginTop: 0, height: 6 }}>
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
                <div className="comp-legend" style={{ marginTop: 6 }}>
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
              </div>
            )}
          </div>
        )}
      </div>

      {/* Focused Workspace Tabs */}
      <div className="folder-workspace-bar">
        <div className="segmented">
          <button
            className={section === 'files' ? 'active' : ''}
            onClick={() => setSection('files')}
          >
            <FileStack size={13} />
            {t('secFileCategorize')}
            {stats && <span className="seg-count">{stats.totalFiles}</span>}
          </button>
          <button
            className={section === 'subfolders' ? 'active' : ''}
            onClick={() => setSection('subfolders')}
          >
            <FolderTree size={13} />
            {t('secSubfolders')}
            {stats && <span className="seg-count">{stats.totalFolders}</span>}
          </button>
          <button
            className={section === 'autowatch' ? 'active' : ''}
            onClick={() => setSection('autowatch')}
          >
            <Radar size={13} />
            {ui.tabAutoWatch}
            <span
              className={`folder-tab-dot ${folderWatchStatus?.running ? 'on' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            className={section === 'history' ? 'active' : ''}
            onClick={() => setSection('history')}
          >
            <History size={13} />
            {ui.tabHistory}
            {folderHistory.length > 0 && (
              <span className="seg-count">{folderHistory.length}</span>
            )}
          </button>
        </div>
      </div>

      {/* TAB: AUTO-WATCH */}
      {section === 'autowatch' ? (
        <div className="folder-tab-stack">
          <div className="settings-card">
            <div className="settings-card-entry">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-icon">
                    <Radar
                      size={15}
                      color={folderWatchStatus?.running ? 'var(--status-safe)' : undefined}
                    />
                  </div>
                  <div className="settings-row-text">
                    <div className="settings-row-title">
                      {t('secFolderAutoWatch')}
                      <span
                        className={`risk-pill ${folderWatchStatus?.running ? 'safe' : 'neutral'}`}
                      >
                        {folderWatchStatus?.running ? t('onLabel') : t('offLabel')}
                      </span>
                    </div>
                    <div className="settings-row-desc">{t('secFolderAutoWatchDesc')}</div>
                  </div>
                </div>
                <div className="settings-row-control">
                  <ToggleSwitch
                    checked={settings.autoWatchFolder}
                    onChange={(next) => void onUpdateSettings({ autoWatchFolder: next })}
                    label={t('toggleFolderAutoWatch')}
                  />
                </div>
              </div>
            </div>

            <div className="settings-card-entry">
              <div className="settings-row settings-row-stack">
                <div className="settings-row-top">
                  <div className="settings-row-info">
                    <div className="settings-row-icon">
                      <FolderOpen size={15} />
                    </div>
                    <div className="settings-row-text">
                      <div className="settings-row-title">
                        {ui.watchedFoldersLabel}
                        <span className="settings-inline-pill mono">
                          {watchedDirs.length}/{maxFolders}
                        </span>
                      </div>
                      <div className="settings-row-desc">{ui.watchedFoldersDesc}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {!isAtMaxWatched && folderPath && !currentAlreadyWatched && (
                      <button
                        className="btn btn-sm"
                        onClick={() =>
                          void onUpdateSettings({
                            autoWatchFolderPaths: [...watchedDirs, folderPath],
                          })
                        }
                      >
                        <Plus size={12} />
                        {ui.watchCurrentFolder}
                      </button>
                    )}
                    <button
                      className="btn btn-sm"
                      disabled={isAtMaxWatched}
                      title={isAtMaxWatched ? ui.maxFoldersWatched(maxFolders) : undefined}
                      onClick={async () => {
                        const picked = await window.kapsul.folder.pick();
                        if (!picked) return;
                        if (watchedDirs.some((d) => d.toLowerCase() === picked.toLowerCase())) {
                          return;
                        }
                        await onUpdateSettings({
                          autoWatchFolderPaths: [...watchedDirs, picked].slice(0, maxFolders),
                        });
                      }}
                    >
                      <Plus size={12} />
                      {ui.addFolderCount(watchedDirs.length, maxFolders)}
                    </button>
                  </div>
                </div>

                <div className="settings-chip-list" style={{ paddingLeft: 42 }}>
                  {watchedDirs.map((dir) => (
                    <span key={dir} className="settings-path-chip mono" title={dir}>
                      <span className="settings-path-chip-text">{dir}</span>
                      {watchedDirs.length > 1 && (
                        <button
                          type="button"
                          className="settings-path-chip-remove"
                          title={ui.removeFolder}
                          onClick={() => {
                            const next = watchedDirs.filter(
                              (d) => d.toLowerCase() !== dir.toLowerCase()
                            );
                            void onUpdateSettings({ autoWatchFolderPaths: next });
                          }}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="settings-card-entry">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-icon">
                    <FileStack size={15} />
                  </div>
                  <div className="settings-row-text">
                    <div className="settings-row-title">{ui.watchModeLabel}</div>
                    <div className="settings-row-desc">{ui.watchModeDesc}</div>
                  </div>
                </div>
                <div className="settings-row-control">
                  <div className="segmented">
                    {(
                      [
                        { id: 'smart-category', label: t('modeSmartCat') },
                        { id: 'custom-rules', label: t('modeCustomRules') },
                        { id: 'by-extension', label: t('modeByExt') },
                      ] as Array<{ id: FolderAutoWatchMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        className={settings.autoWatchFolderMode === m.id ? 'active' : ''}
                        onClick={() => void onUpdateSettings({ autoWatchFolderMode: m.id })}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="settings-card-entry">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-icon">
                    <Folder size={15} />
                  </div>
                  <div className="settings-row-text">
                    <div className="settings-row-title">{ui.watchPrefixLabel}</div>
                    <div className="settings-row-desc">{ui.watchPrefixDesc}</div>
                  </div>
                </div>
                <div className="settings-row-control">
                  <ToggleSwitch
                    checked={settings.autoWatchFolderPrefixNumbers}
                    onChange={(next) =>
                      void onUpdateSettings({ autoWatchFolderPrefixNumbers: next })
                    }
                    label={ui.watchPrefixLabel}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="folder-safety-strip">
            <ShieldCheck size={14} color="var(--status-safe)" />
            <span>{t('folderWatchSafetyBadge')}</span>
          </div>

          {folderWatchStatus && folderWatchStatus.recentEvents.length > 0 && (
            <div className="panel">
              <div className="panel-head">
                <h3>{t('folderWatchRecentTitle')}</h3>
                <span className="nav-badge mono">{folderWatchStatus.recentEvents.length}</span>
              </div>
              <div className="history-list">
                {folderWatchStatus.recentEvents.slice(0, 8).map((ev) => (
                  <div className="history-row" key={ev.id} style={{ padding: '7px 10px' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 500 }}>{ev.fileName}</span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                      {ev.targetBucket}/ · {formatRelativeTime(ev.timestamp, lang)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : section === 'history' ? (
        /* TAB: HISTORY */
        folderHistory.length === 0 ? (
          <div className="empty-state">
            <History size={24} color="var(--ink-muted)" />
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
              {ui.historyEmptyTitle}
            </div>
            <div style={{ fontSize: 12.5 }}>{ui.historyEmptySub}</div>
          </div>
        ) : (
          <div className="panel">
            <div className="panel-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <History size={15} color="var(--ink-secondary)" />
                <h3>{t('folderHistoryHeading')}</h3>
                <span className="nav-badge mono">{folderHistory.length}</span>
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
        )
      ) : !folderPath ? (
        /* EMPTY FOLDER SELECTION */
        <div className="empty-state folder-pick-empty">
          <FolderSearch size={28} color="var(--ink-secondary)" />
          <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
            {t('folderEmptyPickTitle')}
          </div>
          <div style={{ fontSize: 12.5 }}>{t('folderEmptyPickSub')}</div>
          <button
            className="btn btn-sm btn-primary"
            style={{ marginTop: 8 }}
            onClick={handlePickFolder}
          >
            <FolderSearch size={13} />
            {t('pickFromPcBtn')}
          </button>
        </div>
      ) : section === 'subfolders' ? (
        /* TAB: SUBFOLDERS */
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
        /* TAB: FILES */
        <div className="folder-tab-stack">
          <div className="folder-controls-card">
            <div className="folder-controls-row">
              <span className="folder-controls-label">{ui.organizeModeLabel}</span>
              <div className="segmented" style={{ flexWrap: 'wrap' }}>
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
            </div>

            <div className="folder-options-strip">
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
          </div>

          {mode === 'custom-rules' && (
            <div className="panel">
              <div className="panel-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h3>{t('customRulesHeading')}</h3>
                  <span className="nav-badge mono">{customRules.length}</span>
                </div>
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {customRules.map((rule) => (
                  <div className="rich-rule-card" key={rule.id}>
                    <div className="rich-rule-top">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        style={{ accentColor: 'var(--accent-primary)' }}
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
                        placeholder={ui.extensionsPlaceholder}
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
                    <div className="rich-rule-extra">
                      <input
                        className="text-input mono"
                        value={rule.namePattern ?? ''}
                        placeholder={ui.namePatternPlaceholder}
                        onChange={(e) =>
                          setCustomRules(
                            customRules.map((r) =>
                              r.id === rule.id
                                ? { ...r, namePattern: e.target.value || undefined }
                                : r
                            )
                          )
                        }
                      />
                      <input
                        className="text-input mono"
                        type="number"
                        min={0}
                        value={rule.minAgeDays ?? ''}
                        placeholder={ui.minAgeDaysPlaceholder}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setCustomRules(
                            customRules.map((r) =>
                              r.id === rule.id
                                ? { ...r, minAgeDays: n > 0 ? Math.round(n) : undefined }
                                : r
                            )
                          );
                        }}
                      />
                      <input
                        className="text-input mono"
                        type="number"
                        min={0}
                        value={rule.minSizeMb ?? ''}
                        placeholder={ui.minSizeMbPlaceholder}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setCustomRules(
                            customRules.map((r) =>
                              r.id === rule.id
                                ? { ...r, minSizeMb: n > 0 ? n : undefined }
                                : r
                            )
                          );
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="empty-state">{t('folderScanning')}</div>
          ) : plan && plan.moves.length > 0 ? (
            <>
              {/* Clean Clickable Target Buckets Preview */}
              <div className="panel folder-buckets-panel">
                <div className="panel-head" style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Folder size={15} color="var(--ink-secondary)" />
                    <h3>{t('folderBucketsHeading')}</h3>
                    <span className="nav-badge mono">{activeBuckets.length}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    {activeMoves.length} {t('filesWord')} {t('toMoveWord')}
                  </span>
                </div>
                <div className="folder-bucket-grid">
                  {activeBuckets.map((bucket) => {
                    const isSelected = selectedBucket === bucket.name;
                    return (
                      <button
                        type="button"
                        key={bucket.name}
                        className={`folder-bucket-card ${isSelected ? 'active' : ''}`}
                        onClick={() =>
                          setSelectedBucket(isSelected ? null : bucket.name)
                        }
                      >
                        <div className="folder-bucket-card-head">
                          <div className="folder-bucket-name">
                            <Folder size={13} color="var(--ink-secondary)" />
                            <span>{bucket.name}</span>
                          </div>
                          <span className="nav-badge mono">{bucket.count}</span>
                        </div>
                        <div className="folder-bucket-preview">
                          {bucket.items.slice(0, 3).map((name, idx) => (
                            <span
                              className="folder-bucket-file"
                              key={`${name}-${idx}`}
                              title={name}
                            >
                              {name}
                            </span>
                          ))}
                          {bucket.items.length > 3 && (
                            <span className="folder-bucket-more">
                              +{bucket.items.length - 3} {t('moreItems')}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean Searchable Move Plan Table */}
              <div className="panel">
                <div className="panel-head" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h3>{t('fileMoveDetailsHeading')}</h3>
                    <span className="nav-badge mono">
                      {activeMoves.length} / {plan.moves.length}
                    </span>
                    {selectedBucket && (
                      <button
                        type="button"
                        className="folder-active-filter-chip"
                        onClick={() => setSelectedBucket(null)}
                        title={ui.clearFilter}
                      >
                        <Folder size={11} />
                        <span>{selectedBucket}</span>
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <div className="settings-search-box folder-table-search">
                    <Search size={13} className="settings-search-icon" />
                    <input
                      type="text"
                      className="settings-search-input"
                      placeholder={ui.filterFilesPlaceholder}
                      value={fileFilter}
                      onChange={(e) => setFileFilter(e.target.value)}
                    />
                    {fileFilter && (
                      <button
                        type="button"
                        className="settings-search-clear"
                        onClick={() => setFileFilter('')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="plan-table-wrap">
                  <table className="plan-table">
                    <thead>
                      <tr>
                        <th style={{ width: 34 }}>
                          <input
                            type="checkbox"
                            checked={allFilteredEnabled}
                            onChange={toggleAllFilteredMoves}
                            style={{ accentColor: 'var(--accent-primary)' }}
                          />
                        </th>
                        <th>{t('colFile')}</th>
                        <th>{t('colTargetCat')}</th>
                        <th>{t('colRule')}</th>
                        <th style={{ textAlign: 'right' }}>{t('colSize')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMoves.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={m.enabled}
                              onChange={() => toggleMove(m.id)}
                              style={{ accentColor: 'var(--accent-primary)' }}
                            />
                          </td>
                          <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                            <span>{m.fileName}</span>
                            {m.collisionRename && (
                              <span
                                className="risk-pill review mono"
                                style={{ marginLeft: 8, fontSize: 10.5 }}
                                title={ui.collisionRenameTitle}
                              >
                                → {m.collisionRename}
                              </span>
                            )}
                          </td>
                          <td className="mono" style={{ color: 'var(--ink-primary)' }}>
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
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        title={t('modalFolderTitle')}
        description={ui.confirmMoveDesc(activeMoves.length, folderPath, activeBuckets.length)}
        variant="primary"
        confirmLabel={t('modalFolderConfirm')}
        cancelLabel={t('cancelBtn')}
        busy={applying}
        onConfirm={() => void handleApply()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
