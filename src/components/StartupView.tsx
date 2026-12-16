import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  FolderOpen,
  Info,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage, InstalledApp, StartupAppEntry, StartupScope } from '@shared/types';
import { getLocaleTag, useI18n } from '../i18n';
import { getInitials, normalizeTurkishSearch } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface StartupUI {
  loadError: string;
  genericError: string;
  toggleToast: (name: string, enabled: boolean) => string;
  deletedToast: (name: string) => string;
  addedToast: (name: string) => string;
  impactUnknown: string;
  impactUnknownTitle: string;
  estSuffix: string;
  impactEstTitle: string;
  entries: string;
  activeLower: string;
  disabledLower: string;
  activeHighImpactTitle: string;
  activeHighImpactLabel: string;
  taskManagerSyncTip: string;
  filterActive: string;
  scopeFilterAria: string;
  allScopes: string;
  scopeUser: string;
  scopeSystem: string;
  sortAria: string;
  sortStatus: string;
  sortImpact: string;
  sortName: string;
  searchPlaceholder: string;
  colApp: string;
  colImpact: string;
  colStatus: string;
  runAtStartup: string;
  adminBadge: string;
  unknownPublisher: string;
  statusEnabled: string;
  statusDisabled: string;
  moreActionsAria: string;
  viewDetails: string;
  openFileLocation: string;
  deleteEntry: string;
  userScopeLabel: string;
  systemScopeLabel: string;
  fullFilePath: string;
  copied: string;
  copy: string;
  commandArgs: string;
  none: string;
  entrySource: string;
  close: string;
  deleteConfirmDesc: (name: string) => string;
}

const UI: Record<AppLanguage, StartupUI> = {
  tr: {
    loadError: 'Başlangıç uygulamaları yüklenemedi.',
    genericError: 'Hata',
    toggleToast: (name, enabled) =>
      `${name} başlangıçta ${enabled ? 'aktif edildi' : 'devre dışı bırakıldı'}.`,
    deletedToast: (name) => `"${name}" başlangıç kaydı silindi.`,
    addedToast: (name) => `"${name}" Windows başlangıcına eklendi.`,
    impactUnknown: 'Bilinmiyor',
    impactUnknownTitle: 'Bu kayıt için başlangıç etki verisi mevcut değil',
    estSuffix: ' (tahmini)',
    impactEstTitle: 'Uygulama türüne göre tahmini açılış etkisi',
    entries: 'kayıt',
    activeLower: 'aktif',
    disabledLower: 'devre dışı',
    activeHighImpactTitle: 'Yalnızca tahmini yüksek açılış etkisine sahip aktif kayıtları sayar',
    activeHighImpactLabel: 'aktif yüksek etki (tahmini)',
    taskManagerSyncTip:
      'Windows Görev Yöneticisi uyumlu — değişiklikler doğrudan Windows StartupApproved kayıtlarıyla senkronize olur.',
    filterActive: 'Aktif',
    scopeFilterAria: 'Kapsam filtresi',
    allScopes: 'Tümü',
    scopeUser: 'Kullanıcı',
    scopeSystem: 'Sistem',
    sortAria: 'Sıralama',
    sortStatus: 'Durum (önce aktifler)',
    sortImpact: 'Açılış etkisi',
    sortName: 'Ad (A–Z)',
    searchPlaceholder: 'Başlangıç kayıtlarında ara...',
    colApp: 'Uygulama',
    colImpact: 'Etki',
    colStatus: 'Durum',
    runAtStartup: 'Başlangıçta çalıştır',
    adminBadge: 'Yönetici',
    unknownPublisher: 'Bilinmeyen yayıncı',
    statusEnabled: 'Etkin',
    statusDisabled: 'Devre Dışı',
    moreActionsAria: 'Diğer işlemler',
    viewDetails: 'Detayları görüntüle',
    openFileLocation: 'Dosya konumunu aç',
    deleteEntry: 'Başlangıç kaydını sil',
    userScopeLabel: 'Kullanıcı kapsamı',
    systemScopeLabel: 'Sistem kapsamı',
    fullFilePath: 'Tam dosya yolu',
    copied: 'Kopyalandı',
    copy: 'Kopyala',
    commandArgs: 'Komut argümanları',
    none: 'Yok',
    entrySource: 'Kayıt kaynağı',
    close: 'Kapat',
    deleteConfirmDesc: (name) =>
      `"${name}" başlangıç kaydı silinsin mi? Uygulamanın kendisi bilgisayarda kurulu kalmaya devam eder.`,
  },
  en: {
    loadError: 'Failed to load startup apps.',
    genericError: 'Error',
    toggleToast: (name, enabled) => `${name} ${enabled ? 'enabled' : 'disabled'} at startup.`,
    deletedToast: (name) => `Deleted startup entry "${name}".`,
    addedToast: (name) => `Added "${name}" to Windows startup.`,
    impactUnknown: 'Unknown',
    impactUnknownTitle: 'Startup impact data is not available for this entry',
    estSuffix: ' (est.)',
    impactEstTitle: 'Estimated startup impact based on application type',
    entries: 'entries',
    activeLower: 'active',
    disabledLower: 'disabled',
    activeHighImpactTitle: 'Counts enabled startup entries with estimated high boot impact',
    activeHighImpactLabel: 'active high-impact (est.)',
    taskManagerSyncTip:
      'Windows Task Manager compatible — changes sync directly with Windows StartupApproved registry keys.',
    filterActive: 'Active',
    scopeFilterAria: 'Scope filter',
    allScopes: 'All scopes',
    scopeUser: 'User',
    scopeSystem: 'System',
    sortAria: 'Sort entries',
    sortStatus: 'Status (active first)',
    sortImpact: 'Impact',
    sortName: 'Name (A–Z)',
    searchPlaceholder: 'Search startup entries...',
    colApp: 'Application',
    colImpact: 'Impact',
    colStatus: 'Status',
    runAtStartup: 'Run at startup',
    adminBadge: 'Admin',
    unknownPublisher: 'Unknown publisher',
    statusEnabled: 'Enabled',
    statusDisabled: 'Disabled',
    moreActionsAria: 'More actions',
    viewDetails: 'View details',
    openFileLocation: 'Open file location',
    deleteEntry: 'Delete startup entry',
    userScopeLabel: 'User scope',
    systemScopeLabel: 'System scope',
    fullFilePath: 'Full file path',
    copied: 'Copied',
    copy: 'Copy',
    commandArgs: 'Command arguments',
    none: 'None',
    entrySource: 'Entry source',
    close: 'Close',
    deleteConfirmDesc: (name) =>
      `Delete the startup entry for "${name}"? The application itself will remain installed on your PC.`,
  },
  de: {
    loadError: 'Autostart-Apps konnten nicht geladen werden.',
    genericError: 'Fehler',
    toggleToast: (name, enabled) => `${name} im Autostart ${enabled ? 'aktiviert' : 'deaktiviert'}.`,
    deletedToast: (name) => `Autostart-Eintrag „${name}“ gelöscht.`,
    addedToast: (name) => `„${name}“ zum Windows-Autostart hinzugefügt.`,
    impactUnknown: 'Unbekannt',
    impactUnknownTitle: 'Für diesen Eintrag sind keine Daten zur Startauswirkung verfügbar',
    estSuffix: ' (gesch.)',
    impactEstTitle: 'Geschätzte Startauswirkung basierend auf dem Anwendungstyp',
    entries: 'Einträge',
    activeLower: 'aktiv',
    disabledLower: 'deaktiviert',
    activeHighImpactTitle: 'Zählt aktive Autostart-Einträge mit geschätzt hoher Startauswirkung',
    activeHighImpactLabel: 'aktiv mit hoher Auswirkung (gesch.)',
    taskManagerSyncTip:
      'Kompatibel mit dem Windows Task-Manager — Änderungen werden direkt mit den StartupApproved-Registrierungsschlüsseln synchronisiert.',
    filterActive: 'Aktiv',
    scopeFilterAria: 'Bereichsfilter',
    allScopes: 'Alle Bereiche',
    scopeUser: 'Benutzer',
    scopeSystem: 'System',
    sortAria: 'Einträge sortieren',
    sortStatus: 'Status (aktive zuerst)',
    sortImpact: 'Auswirkung',
    sortName: 'Name (A–Z)',
    searchPlaceholder: 'Autostart-Einträge durchsuchen...',
    colApp: 'Anwendung',
    colImpact: 'Auswirkung',
    colStatus: 'Status',
    runAtStartup: 'Beim Start ausführen',
    adminBadge: 'Admin',
    unknownPublisher: 'Unbekannter Herausgeber',
    statusEnabled: 'Aktiviert',
    statusDisabled: 'Deaktiviert',
    moreActionsAria: 'Weitere Aktionen',
    viewDetails: 'Details anzeigen',
    openFileLocation: 'Dateipfad öffnen',
    deleteEntry: 'Autostart-Eintrag löschen',
    userScopeLabel: 'Benutzerbereich',
    systemScopeLabel: 'Systembereich',
    fullFilePath: 'Vollständiger Dateipfad',
    copied: 'Kopiert',
    copy: 'Kopieren',
    commandArgs: 'Befehlsargumente',
    none: 'Keine',
    entrySource: 'Eintragsquelle',
    close: 'Schließen',
    deleteConfirmDesc: (name) =>
      `Autostart-Eintrag für „${name}“ löschen? Die Anwendung selbst bleibt auf Ihrem PC installiert.`,
  },
  es: {
    loadError: 'No se pudieron cargar las apps de inicio.',
    genericError: 'Error',
    toggleToast: (name, enabled) => `${name} ${enabled ? 'activado' : 'desactivado'} al inicio.`,
    deletedToast: (name) => `Entrada de inicio "${name}" eliminada.`,
    addedToast: (name) => `"${name}" añadido al inicio de Windows.`,
    impactUnknown: 'Desconocido',
    impactUnknownTitle: 'No hay datos de impacto al inicio disponibles para esta entrada',
    estSuffix: ' (est.)',
    impactEstTitle: 'Impacto estimado al inicio según el tipo de aplicación',
    entries: 'entradas',
    activeLower: 'activas',
    disabledLower: 'desactivadas',
    activeHighImpactTitle: 'Cuenta las entradas de inicio activas con impacto alto estimado',
    activeHighImpactLabel: 'activas de alto impacto (est.)',
    taskManagerSyncTip:
      'Compatible con el Administrador de tareas de Windows: los cambios se sincronizan directamente con las claves StartupApproved.',
    filterActive: 'Activas',
    scopeFilterAria: 'Filtro de ámbito',
    allScopes: 'Todos',
    scopeUser: 'Usuario',
    scopeSystem: 'Sistema',
    sortAria: 'Ordenar entradas',
    sortStatus: 'Estado (activas primero)',
    sortImpact: 'Impacto',
    sortName: 'Nombre (A–Z)',
    searchPlaceholder: 'Buscar entradas de inicio...',
    colApp: 'Aplicación',
    colImpact: 'Impacto',
    colStatus: 'Estado',
    runAtStartup: 'Ejecutar al inicio',
    adminBadge: 'Admin',
    unknownPublisher: 'Editor desconocido',
    statusEnabled: 'Activado',
    statusDisabled: 'Desactivado',
    moreActionsAria: 'Más acciones',
    viewDetails: 'Ver detalles',
    openFileLocation: 'Abrir ubicación del archivo',
    deleteEntry: 'Eliminar entrada de inicio',
    userScopeLabel: 'Ámbito de usuario',
    systemScopeLabel: 'Ámbito del sistema',
    fullFilePath: 'Ruta completa del archivo',
    copied: 'Copiado',
    copy: 'Copiar',
    commandArgs: 'Argumentos del comando',
    none: 'Ninguno',
    entrySource: 'Origen de la entrada',
    close: 'Cerrar',
    deleteConfirmDesc: (name) =>
      `¿Eliminar la entrada de inicio de "${name}"? La aplicación seguirá instalada en tu PC.`,
  },
  fr: {
    loadError: 'Impossible de charger les apps au démarrage.',
    genericError: 'Erreur',
    toggleToast: (name, enabled) => `${name} ${enabled ? 'activé' : 'désactivé'} au démarrage.`,
    deletedToast: (name) => `Entrée de démarrage « ${name} » supprimée.`,
    addedToast: (name) => `« ${name} » ajouté au démarrage de Windows.`,
    impactUnknown: 'Inconnu',
    impactUnknownTitle: 'Aucune donnée d’impact au démarrage disponible pour cette entrée',
    estSuffix: ' (est.)',
    impactEstTitle: 'Impact estimé au démarrage selon le type d’application',
    entries: 'entrées',
    activeLower: 'actives',
    disabledLower: 'désactivées',
    activeHighImpactTitle: 'Compte les entrées actives avec un impact estimé élevé au démarrage',
    activeHighImpactLabel: 'actives à fort impact (est.)',
    taskManagerSyncTip:
      'Compatible avec le Gestionnaire des tâches Windows — les modifications se synchronisent directement avec les clés StartupApproved.',
    filterActive: 'Actives',
    scopeFilterAria: 'Filtre de portée',
    allScopes: 'Toutes',
    scopeUser: 'Utilisateur',
    scopeSystem: 'Système',
    sortAria: 'Trier les entrées',
    sortStatus: 'Statut (actives d’abord)',
    sortImpact: 'Impact',
    sortName: 'Nom (A–Z)',
    searchPlaceholder: 'Rechercher des entrées...',
    colApp: 'Application',
    colImpact: 'Impact',
    colStatus: 'Statut',
    runAtStartup: 'Lancer au démarrage',
    adminBadge: 'Admin',
    unknownPublisher: 'Éditeur inconnu',
    statusEnabled: 'Activé',
    statusDisabled: 'Désactivé',
    moreActionsAria: 'Plus d’actions',
    viewDetails: 'Voir les détails',
    openFileLocation: 'Ouvrir l’emplacement du fichier',
    deleteEntry: 'Supprimer l’entrée de démarrage',
    userScopeLabel: 'Portée utilisateur',
    systemScopeLabel: 'Portée système',
    fullFilePath: 'Chemin complet du fichier',
    copied: 'Copié',
    copy: 'Copier',
    commandArgs: 'Arguments de commande',
    none: 'Aucun',
    entrySource: 'Source de l’entrée',
    close: 'Fermer',
    deleteConfirmDesc: (name) =>
      `Supprimer l’entrée de démarrage pour « ${name} » ? L’application restera installée sur votre PC.`,
  },
  pt: {
    loadError: 'Falha ao carregar os apps de inicialização.',
    genericError: 'Erro',
    toggleToast: (name, enabled) => `${name} ${enabled ? 'ativado' : 'desativado'} na inicialização.`,
    deletedToast: (name) => `Entrada de inicialização "${name}" excluída.`,
    addedToast: (name) => `"${name}" adicionado à inicialização do Windows.`,
    impactUnknown: 'Desconhecido',
    impactUnknownTitle: 'Dados de impacto na inicialização indisponíveis para esta entrada',
    estSuffix: ' (est.)',
    impactEstTitle: 'Impacto estimado na inicialização com base no tipo de aplicativo',
    entries: 'entradas',
    activeLower: 'ativos',
    disabledLower: 'desativados',
    activeHighImpactTitle: 'Conta entradas ativas com alto impacto estimado na inicialização',
    activeHighImpactLabel: 'ativos de alto impacto (est.)',
    taskManagerSyncTip:
      'Compatível com o Gerenciador de Tarefas do Windows — alterações sincronizam diretamente com as chaves StartupApproved.',
    filterActive: 'Ativos',
    scopeFilterAria: 'Filtro de escopo',
    allScopes: 'Todos',
    scopeUser: 'Usuário',
    scopeSystem: 'Sistema',
    sortAria: 'Ordenar entradas',
    sortStatus: 'Status (ativos primeiro)',
    sortImpact: 'Impacto',
    sortName: 'Nome (A–Z)',
    searchPlaceholder: 'Buscar entradas de inicialização...',
    colApp: 'Aplicativo',
    colImpact: 'Impacto',
    colStatus: 'Status',
    runAtStartup: 'Executar ao iniciar',
    adminBadge: 'Admin',
    unknownPublisher: 'Editor desconhecido',
    statusEnabled: 'Ativado',
    statusDisabled: 'Desativado',
    moreActionsAria: 'Mais ações',
    viewDetails: 'Ver detalhes',
    openFileLocation: 'Abrir local do arquivo',
    deleteEntry: 'Excluir entrada de inicialização',
    userScopeLabel: 'Escopo do usuário',
    systemScopeLabel: 'Escopo do sistema',
    fullFilePath: 'Caminho completo do arquivo',
    copied: 'Copiado',
    copy: 'Copiar',
    commandArgs: 'Argumentos de comando',
    none: 'Nenhum',
    entrySource: 'Origem da entrada',
    close: 'Fechar',
    deleteConfirmDesc: (name) =>
      `Excluir a entrada de inicialização de "${name}"? O aplicativo continuará instalado no seu PC.`,
  },
};

interface StartupViewProps {
  installedApps: InstalledApp[];
  onChanged?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type StatusFilter = 'all' | 'enabled' | 'disabled';
type ScopeFilter = 'all' | 'user' | 'system';
type SortMode = 'status' | 'impact' | 'name';

interface RowMenuState {
  entry: StartupAppEntry;
  top: number;
  left: number;
}

function isUserScope(scope: StartupScope): boolean {
  return scope === 'hkcu-run' || scope === 'user-folder';
}

function impactRank(impact: StartupAppEntry['impact']): number {
  switch (impact) {
    case 'high':
      return 0;
    case 'medium':
      return 1;
    case 'low':
      return 2;
    case 'unknown':
    default:
      return 3;
  }
}

function getSourceFallback(scope: StartupScope): string {
  switch (scope) {
    case 'hkcu-run':
      return 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'hklm-run':
      return 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'hklm-run32':
      return 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run';
    case 'user-folder':
      return '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
    case 'common-folder':
      return '%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
  }
}

export function StartupView({ installedApps, onChanged, onToast }: StartupViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [items, setItems] = useState<StartupAppEntry[]>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('status');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<StartupAppEntry | null>(null);
  const [detailEntry, setDetailEntry] = useState<StartupAppEntry | null>(null);
  const [rowMenu, setRowMenu] = useState<RowMenuState | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Add Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'installed' | 'file'>('installed');
  const [appSearch, setAppSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newArgs, setNewArgs] = useState('');
  const [adding, setAdding] = useState(false);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const loadStartup = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.kapsul.startup.list();
      setItems(list);
      const iconReq = list
        .filter((i) => i.iconPath)
        .map((i) => ({ id: i.id, iconPath: i.iconPath }));
      if (iconReq.length > 0) {
        const map = await window.kapsul.apps.getIcons(iconReq);
        setIcons(map);
      }
    } catch (err) {
      onToastRef.current(
        err instanceof Error ? err.message : ui.loadError,
        true
      );
    } finally {
      setLoading(false);
    }
  }, [ui]);

  useEffect(() => {
    void loadStartup();
  }, [loadStartup]);

  useEffect(() => {
    if (!addOpen && !detailEntry && !rowMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rowMenu) setRowMenu(null);
        else if (detailEntry) setDetailEntry(null);
        else if (addOpen && !adding) setAddOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addOpen, adding, detailEntry, rowMenu]);

  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [rowMenu]);

  const copyValue = async (field: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggle = async (entry: StartupAppEntry) => {
    if (!entry.canToggle) {
      onToast(t('startupAdminNote'), true);
      return;
    }
    const nextEnabled = !entry.enabled;
    setBusyId(entry.id);
    try {
      const res = await window.kapsul.startup.toggle(
        { name: entry.name, scope: entry.scope },
        nextEnabled
      );
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) => (i.id === entry.id ? { ...i, enabled: nextEnabled } : i))
        );
        setDetailEntry((cur) => (cur && cur.id === entry.id ? { ...cur, enabled: nextEnabled } : cur));
        onChanged?.();
        onToast(ui.toggleToast(entry.name, nextEnabled));
      } else {
        onToast(res.error || ui.genericError, true);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (entry: StartupAppEntry) => {
    setBusyId(entry.id);
    try {
      const res = await window.kapsul.startup.remove({
        name: entry.name,
        scope: entry.scope,
        command: entry.command,
      });
      if (res.ok) {
        setItems((prev) => prev.filter((i) => i.id !== entry.id));
        setDetailEntry((cur) => (cur && cur.id === entry.id ? null : cur));
        onChanged?.();
        onToast(ui.deletedToast(entry.name));
      } else {
        onToast(res.error || ui.genericError, true);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePickFile = async () => {
    const picked = await window.kapsul.startup.pickExe();
    if (!picked) return;
    setNewPath(picked);
    if (!newName.trim()) {
      const base = picked.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
      setNewName(base);
    }
  };

  const handleSubmitAdd = async () => {
    const addedName = newName.trim();
    const addedPath = newPath.trim();
    if (!addedName || !addedPath) return;
    setAdding(true);
    try {
      const res = await window.kapsul.startup.add({
        name: addedName,
        targetPath: addedPath,
        args: newArgs.trim() || undefined,
      });
      if (res.ok) {
        setAddOpen(false);
        setNewName('');
        setNewPath('');
        setNewArgs('');
        await loadStartup();
        onChanged?.();
        onToast(ui.addedToast(addedName));
      } else {
        onToast(res.error || ui.genericError, true);
      }
    } finally {
      setAdding(false);
    }
  };

  const addableInstalledApps = useMemo(() => {
    const q = normalizeTurkishSearch(appSearch.trim());
    return installedApps
      .filter(
        (a) =>
          (a.launchType === 'exe' || a.launchType === 'lnk') &&
          a.launchTarget &&
          /\.(exe|lnk|bat|cmd)$/i.test(a.launchTarget)
      )
      .filter(
        (a) =>
          !q ||
          normalizeTurkishSearch(a.name).includes(q) ||
          normalizeTurkishSearch(a.publisher).includes(q)
      )
      .slice(0, 40);
  }, [installedApps, appSearch]);

  const filteredAndSorted = useMemo(() => {
    const q = normalizeTurkishSearch(query.trim());
    const list = items.filter((item) => {
      if (statusFilter === 'enabled' && !item.enabled) return false;
      if (statusFilter === 'disabled' && item.enabled) return false;
      if (scopeFilter === 'user' && !isUserScope(item.scope)) return false;
      if (scopeFilter === 'system' && isUserScope(item.scope)) return false;
      if (!q) return true;
      return (
        normalizeTurkishSearch(item.name).includes(q) ||
        normalizeTurkishSearch(item.publisher).includes(q) ||
        normalizeTurkishSearch(item.targetPath).includes(q)
      );
    });

    const locale = getLocaleTag(lang);
    return [...list].sort((a, b) => {
      if (sortMode === 'status') {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return a.name.localeCompare(b.name, locale);
      }
      if (sortMode === 'impact') {
        const diff = impactRank(a.impact) - impactRank(b.impact);
        if (diff !== 0) return diff;
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return a.name.localeCompare(b.name, locale);
      }
      return a.name.localeCompare(b.name, locale);
    });
  }, [items, statusFilter, scopeFilter, sortMode, query, lang]);

  const enabledCount = items.filter((i) => i.enabled).length;
  const disabledCount = items.length - enabledCount;
  const activeHighImpactCount = items.filter((i) => i.enabled && i.impact === 'high').length;
  const userScopeCount = items.filter((i) => isUserScope(i.scope)).length;
  const systemScopeCount = items.length - userScopeCount;

  const impactMeta = (item: StartupAppEntry) => {
    if (item.impact === 'unknown') {
      return {
        cls: 'neutral',
        label: ui.impactUnknown,
        title: ui.impactUnknownTitle,
      };
    }
    const estSuffix = ui.estSuffix;
    if (item.impact === 'high') {
      return {
        cls: 'danger',
        label: `${t('startupImpactHigh')}${estSuffix}`,
        title: ui.impactEstTitle,
      };
    }
    if (item.impact === 'medium') {
      return {
        cls: 'review',
        label: `${t('startupImpactMedium')}${estSuffix}`,
        title: ui.impactEstTitle,
      };
    }
    return {
      cls: 'safe',
      label: `${t('startupImpactLow')}${estSuffix}`,
      title: ui.impactEstTitle,
    };
  };

  const openRowMenu = (e: React.MouseEvent, entry: StartupAppEntry) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const menuW = 210;
    const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW));
    const top = Math.min(window.innerHeight - 150, rect.bottom + 6);
    setRowMenu({ entry, top, left });
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('startupHeading')}</h1>
          <p>{t('startupDesc')}</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={loadStartup} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('refreshBtn')}
          </button>
          <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
            <Plus size={14} />
            {t('addStartupBtn')}
          </button>
        </div>
      </div>

      {/* Single-line compact summary replacing 4 bulky KPI cards */}
      <div className="compact-summary-strip">
        <div className="compact-summary-metrics">
          <span>
            <strong className="mono">{items.length}</strong>{' '}
            {ui.entries}
          </span>
          <span className="summary-dot" aria-hidden="true">·</span>
          <span>
            <strong className="mono" style={{ color: 'var(--status-safe)' }}>
              {enabledCount}
            </strong>{' '}
            {ui.activeLower}
          </span>
          <span className="summary-dot" aria-hidden="true">·</span>
          <span>
            <strong className="mono">{disabledCount}</strong>{' '}
            {ui.disabledLower}
          </span>
          <span className="summary-dot" aria-hidden="true">·</span>
          <span title={ui.activeHighImpactTitle}>
            <strong
              className="mono"
              style={{ color: activeHighImpactCount > 0 ? 'var(--status-warn-ink)' : 'var(--ink-primary)' }}
            >
              {activeHighImpactCount}
            </strong>{' '}
            {ui.activeHighImpactLabel}
          </span>
        </div>
        <span className="compact-summary-info" title={ui.taskManagerSyncTip}>
          <Info size={13} />
        </span>
      </div>

      {/* Filter, Scope, Sort & Search Toolbar */}
      <div className="toolbar-row" style={{ gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented">
            <button
              className={statusFilter === 'all' ? 'active' : ''}
              onClick={() => setStatusFilter('all')}
            >
              {t('startupFilterAll')}
              <span className="seg-count">{items.length}</span>
            </button>
            <button
              className={statusFilter === 'enabled' ? 'active' : ''}
              onClick={() => setStatusFilter('enabled')}
            >
              {ui.filterActive}
              <span className="seg-count">{enabledCount}</span>
            </button>
            <button
              className={statusFilter === 'disabled' ? 'active' : ''}
              onClick={() => setStatusFilter('disabled')}
            >
              {t('startupFilterDisabled')}
              <span className="seg-count">{disabledCount}</span>
            </button>
          </div>

          <div className="segmented" aria-label={ui.scopeFilterAria}>
            <button
              className={scopeFilter === 'all' ? 'active' : ''}
              onClick={() => setScopeFilter('all')}
            >
              {ui.allScopes}
            </button>
            <button
              className={scopeFilter === 'user' ? 'active' : ''}
              onClick={() => setScopeFilter('user')}
            >
              {ui.scopeUser}
              <span className="seg-count">{userScopeCount}</span>
            </button>
            <button
              className={scopeFilter === 'system' ? 'active' : ''}
              onClick={() => setScopeFilter('system')}
            >
              {ui.scopeSystem}
              <span className="seg-count">{systemScopeCount}</span>
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="text-input"
            style={{ width: 175 }}
            aria-label={ui.sortAria}
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="status">{ui.sortStatus}</option>
            <option value="impact">{ui.sortImpact}</option>
            <option value="name">{ui.sortName}</option>
          </select>

          <input
            className="text-input"
            style={{ width: 220 }}
            placeholder={ui.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="empty-state">
          <RefreshCw size={22} className="spin" />
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="empty-state">{t('startupEmptyMsg')}</div>
      ) : (
        <div className="startup-table-card">
          <div className="startup-list-head">
            <span>{ui.colApp}</span>
            <span>{ui.colImpact}</span>
            <span>{ui.colStatus}</span>
            <span style={{ textAlign: 'right' }}>{ui.runAtStartup}</span>
            <span />
          </div>

          {filteredAndSorted.map((item) => {
            const imp = impactMeta(item);
            return (
              <div
                key={item.id}
                className="startup-list-row"
                role="button"
                tabIndex={0}
                onClick={() => setDetailEntry(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailEntry(item);
                  }
                }}
              >
                <div className="startup-app-cell">
                  <div className="app-icon-box" style={{ width: 34, height: 34, flexShrink: 0 }}>
                    {icons[item.id] ? (
                      <img src={icons[item.id]} alt="" />
                    ) : (
                      getInitials(item.name)
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="startup-app-name" title={item.name}>
                      <span>{item.name}</span>
                      {!item.canToggle && (
                        <span className="app-badge" title={t('startupAdminNote')}>
                          <ShieldAlert size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                          {ui.adminBadge}
                        </span>
                      )}
                    </div>
                    <div className="startup-app-pub" title={item.publisher || item.targetPath}>
                      {item.publisher || ui.unknownPublisher}
                    </div>
                  </div>
                </div>

                <div>
                  <span className={`risk-pill ${imp.cls}`} title={imp.title}>
                    {imp.label}
                  </span>
                </div>

                <div>
                  <span className={`startup-status-label ${item.enabled ? 'active' : 'disabled'}`}>
                    <span className="startup-status-dot" aria-hidden="true" />
                    {item.enabled ? ui.statusEnabled : ui.statusDisabled}
                  </span>
                </div>

                <div
                  className="startup-toggle-cell"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    aria-label={`${ui.runAtStartup}: ${item.name}`}
                    className={`toggle-switch ${item.enabled ? 'on' : 'off'}`}
                    disabled={busyId === item.id || !item.canToggle}
                    title={!item.canToggle ? t('startupAdminNote') : ui.runAtStartup}
                    onClick={() => void handleToggle(item)}
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>

                <div
                  style={{ display: 'flex', justifyContent: 'flex-end' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={ui.moreActionsAria}
                    onClick={(e) => openRowMenu(e, item)}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Portal Three-Dot Row Actions Menu */}
      {rowMenu &&
        createPortal(
          <div
            className="app-row-popover"
            style={{ top: rowMenu.top, left: rowMenu.left, width: 210 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                const target = rowMenu.entry;
                setRowMenu(null);
                setDetailEntry(target);
              }}
            >
              <Info size={13} />
              <span>{ui.viewDetails}</span>
            </button>
            {rowMenu.entry.targetPath && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.entry.targetPath;
                  setRowMenu(null);
                  void window.kapsul.apps.openFolder(p);
                }}
              >
                <FolderOpen size={13} />
                <span>{ui.openFileLocation}</span>
              </button>
            )}
            {rowMenu.entry.canDelete && (
              <button
                type="button"
                className="danger"
                onClick={() => {
                  const target = rowMenu.entry;
                  setRowMenu(null);
                  setConfirmDeleteItem(target);
                }}
              >
                <Trash2 size={13} />
                <span>{ui.deleteEntry}</span>
              </button>
            )}
          </div>,
          document.body
        )}

      {/* Entry Details Modal */}
      {detailEntry &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setDetailEntry(null)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={detailEntry.name}
              style={{ maxWidth: 560 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="app-icon-box" style={{ width: 38, height: 38, flexShrink: 0 }}>
                    {icons[detailEntry.id] ? (
                      <img src={icons[detailEntry.id]} alt="" />
                    ) : (
                      getInitials(detailEntry.name)
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ margin: 0, fontSize: 15.5 }}>{detailEntry.name}</h3>
                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {detailEntry.publisher || ui.unknownPublisher} ·{' '}
                      {isUserScope(detailEntry.scope) ? ui.userScopeLabel : ui.systemScopeLabel}
                    </div>
                  </div>
                </div>
                <button type="button" className="icon-btn" onClick={() => setDetailEntry(null)}>
                  <X size={15} />
                </button>
              </div>

              <div className="startup-detail-fields">
                <div className="startup-detail-field">
                  <div className="startup-detail-label">
                    <span>{ui.fullFilePath}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!detailEntry.targetPath}
                      onClick={() => void copyValue('path', detailEntry.targetPath)}
                    >
                      {copiedField === 'path' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedField === 'path' ? ui.copied : ui.copy}</span>
                    </button>
                  </div>
                  <div className="startup-detail-value mono">
                    {detailEntry.targetPath || '—'}
                  </div>
                </div>

                <div className="startup-detail-field">
                  <div className="startup-detail-label">
                    <span>{ui.commandArgs}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!detailEntry.args && !detailEntry.command}
                      onClick={() => void copyValue('args', detailEntry.args || detailEntry.command)}
                    >
                      {copiedField === 'args' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedField === 'args' ? ui.copied : ui.copy}</span>
                    </button>
                  </div>
                  <div className="startup-detail-value mono">
                    {detailEntry.args || ui.none}
                  </div>
                </div>

                <div className="startup-detail-field">
                  <div className="startup-detail-label">
                    <span>{ui.entrySource}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        void copyValue('source', detailEntry.sourceDetail || getSourceFallback(detailEntry.scope))
                      }
                    >
                      {copiedField === 'source' ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedField === 'source' ? ui.copied : ui.copy}</span>
                    </button>
                  </div>
                  <div className="startup-detail-value mono">
                    {detailEntry.sourceDetail || getSourceFallback(detailEntry.scope)}
                  </div>
                </div>
              </div>

              <div className="modal-actions" style={{ justifyContent: 'space-between', marginTop: 16 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  {detailEntry.targetPath && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void window.kapsul.apps.openFolder(detailEntry.targetPath)}
                    >
                      <FolderOpen size={13} />
                      {ui.openFileLocation}
                    </button>
                  )}
                  {detailEntry.canDelete && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setConfirmDeleteItem(detailEntry)}
                    >
                      <Trash2 size={13} />
                      {ui.deleteEntry}
                    </button>
                  )}
                </div>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setDetailEntry(null)}>
                  {ui.close}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Add Startup App Modal */}
      {addOpen &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={t('startupAddModalTitle')}
              style={{ maxWidth: 540 }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3>{t('startupAddModalTitle')}</h3>

              <div className="segmented" style={{ marginBottom: 14 }}>
                <button
                  className={addTab === 'installed' ? 'active' : ''}
                  onClick={() => setAddTab('installed')}
                >
                  {t('startupPickInstalledTab')}
                </button>
                <button
                  className={addTab === 'file' ? 'active' : ''}
                  onClick={() => setAddTab('file')}
                >
                  {t('startupPickFileTab')}
                </button>
              </div>

              {addTab === 'installed' ? (
                <div>
                  <div style={{ position: 'relative', marginBottom: 8 }}>
                    <Search
                      size={13}
                      style={{
                        position: 'absolute',
                        left: 9,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--ink-muted)',
                      }}
                    />
                    <input
                      className="text-input"
                      style={{ width: '100%', paddingLeft: 28 }}
                      placeholder={t('searchPlaceholder')}
                      value={appSearch}
                      onChange={(e) => setAppSearch(e.target.value)}
                    />
                  </div>
                  <div className="plan-table-wrap" style={{ maxHeight: 240, marginBottom: 12 }}>
                    <table className="plan-table">
                      <tbody>
                        {addableInstalledApps.map((a) => (
                          <tr
                            key={a.id}
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              setNewName(a.name);
                              setNewPath(a.launchTarget);
                              setAddTab('file');
                            }}
                          >
                            <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{a.name}</td>
                            <td style={{ fontSize: 11.5 }}>{a.publisher}</td>
                            <td style={{ textAlign: 'right' }}>
                              <span className="nav-badge">+</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                  <label className="field-label">
                    <span>{t('startupNameLabel')}</span>
                    <input
                      className="text-input"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Discord / VS Code"
                    />
                  </label>

                  <label className="field-label">
                    <span>{t('startupPathLabel')}</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="text-input mono"
                        style={{ flex: 1 }}
                        value={newPath}
                        onChange={(e) => setNewPath(e.target.value)}
                        placeholder="C:\Path\To\App.exe"
                      />
                      <button className="btn btn-sm" onClick={handlePickFile}>
                        {t('startupBrowseBtn')}
                      </button>
                    </div>
                  </label>

                  <label className="field-label">
                    <span>{t('startupArgsLabel')}</span>
                    <input
                      className="text-input mono"
                      value={newArgs}
                      onChange={(e) => setNewArgs(e.target.value)}
                      placeholder="--minimized"
                    />
                  </label>
                </div>
              )}

              <div className="modal-actions">
                <button className="btn" onClick={() => setAddOpen(false)}>
                  {t('cancelBtn')}
                </button>
                {addTab === 'file' && (
                  <button
                    className="btn btn-primary"
                    disabled={!newName.trim() || !newPath.trim() || adding}
                    onClick={handleSubmitAdd}
                  >
                    {t('addStartupBtn')}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmModal
        open={Boolean(confirmDeleteItem)}
        title={ui.deleteEntry}
        description={
          confirmDeleteItem ? ui.deleteConfirmDesc(confirmDeleteItem.name) : undefined
        }
        confirmLabel={ui.deleteEntry}
        cancelLabel={t('cancelBtn')}
        variant="danger"
        busy={Boolean(confirmDeleteItem && busyId === confirmDeleteItem.id)}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => {
          if (!confirmDeleteItem) return;
          const target = confirmDeleteItem;
          setConfirmDeleteItem(null);
          void handleDelete(target);
        }}
        onCancel={() => setConfirmDeleteItem(null)}
      />
    </div>
  );
}
