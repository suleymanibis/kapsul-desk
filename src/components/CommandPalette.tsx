import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  FolderPlus,
  FolderTree,
  Grid2x2,
  Info,
  Layers,
  LayoutGrid,
  MonitorCog,
  Moon,
  Pencil,
  Pin,
  Plus,
  Rocket,
  RotateCcw,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage, InstalledApp, NamedDesktopGroupProfile, NamedZoneProfile } from '@shared/types';
import type { ActiveTab } from './TitleBar';
import { CATEGORY_I18N, getLocaleTag } from '../i18n';
import { getInitials, normalizeTurkishSearch } from '../utils/format';

export type CommandPaletteQuickAction =
  | 'organize-downloads'
  | 'clean-temp'
  | 'open-startup'
  | 'toggle-theme'
  | 'check-winget'
  | 'new-desktop-group';

export interface CommandPaletteProps {
  open: boolean;
  initialEditFrequent?: boolean;
  lang: AppLanguage;
  apps: InstalledApp[];
  frequentApps: InstalledApp[];
  isCustomFrequent: boolean;
  icons: Record<string, string>;
  profiles: NamedZoneProfile[];
  groupProfiles?: NamedDesktopGroupProfile[];
  resolvedTheme: 'dark' | 'light';
  onClose: () => void;
  onLaunchApp: (app: InstalledApp) => void;
  onSavePinnedApps: (ids: string[] | null) => void;
  onApplyProfile: (profileId: string) => void;
  onApplyGroupProfile?: (profileId: string) => void;
  onNavigate: (tab: ActiveTab) => void;
  onQuickAction: (action: CommandPaletteQuickAction) => void;
}

type PaletteGroupId = 'frequent' | 'actions' | 'profiles' | 'apps';

interface PaletteEntry {
  id: string;
  group: PaletteGroupId;
  label: string;
  meta?: string;
  icon: ReactNode;
  keywords: string;
  isFavorite?: boolean;
  appId?: string;
  onSelect: () => void;
}

interface CommandPaletteUi {
  themeLight: string;
  themeDark: string;
  qaOrganizeDownloads: string;
  qaCleanTemp: string;
  qaNewDesktopGroup: string;
  qaCheckWinget: string;
  qaOpenStartup: string;
  qaToggleTheme: string;
  navHome: string;
  navDesktop: string;
  navFolder: string;
  navApps: string;
  navCleaner: string;
  navStartup: string;
  navUsage: string;
  navSettings: string;
  navAbout: string;
  groupProfileMeta: (count: number) => string;
  zoneProfileMeta: (count: number) => string;
  frequentApps: string;
  quickActions: string;
  desktopProfiles: string;
  gameBadge: string;
  sectionApps: string;
  sectionCommands: string;
  sectionProfiles: string;
  paletteAria: string;
  resetAutoTitle: string;
  autoBtn: string;
  doneBtn: string;
  searchPlaceholder: string;
  clearSearch: string;
  noPinnedYet: string;
  moveUp: string;
  moveUpAria: (name: string) => string;
  moveDown: string;
  moveDownAria: (name: string) => string;
  remove: string;
  removeAria: (name: string) => string;
  addAppPlaceholder: string;
  noResults: string;
  editBtn: string;
  pinHint: string;
  unpin: string;
  pinToFrequent: string;
  footerMove: string;
  footerOpen: string;
}

const UI: Record<AppLanguage, CommandPaletteUi> = {
  tr: {
    themeLight: 'Açık',
    themeDark: 'Koyu',
    qaOrganizeDownloads: "İndirilenler'i Düzenle",
    qaCleanTemp: 'Geçici Dosyaları Temizle',
    qaNewDesktopGroup: 'Yeni Masaüstü Grubu Ekle',
    qaCheckWinget: 'Uygulama Güncellemelerini Tara',
    qaOpenStartup: 'Başlangıç Uygulamalarını Aç',
    qaToggleTheme: 'Tema Değiştir',
    navHome: 'Ana Menü',
    navDesktop: 'Masaüstü Düzenleyici',
    navFolder: 'Klasör Düzenleyici',
    navApps: 'Uygulamalar ve Oyunlar',
    navCleaner: 'Temizlik ve Disk',
    navStartup: 'Başlangıç',
    navUsage: 'Sistem Sağlığı',
    navSettings: 'Ayarlar',
    navAbout: 'Hakkında',
    groupProfileMeta: (count) => `Grup · ${count} kutu`,
    zoneProfileMeta: (count) => `Bölge · ${count}`,
    frequentApps: 'Sık Kullanılanlar',
    quickActions: 'Hızlı Eylemler',
    desktopProfiles: 'Masaüstü Profilleri',
    gameBadge: 'Oyun',
    sectionApps: 'Uygulamalar',
    sectionCommands: 'Komutlar',
    sectionProfiles: 'Profiller',
    paletteAria: 'Komut Paleti',
    resetAutoTitle: 'Otomatik sıraya dön',
    autoBtn: 'Otomatik',
    doneBtn: 'Bitti',
    searchPlaceholder: 'Uygulama, komut veya profil ara...',
    clearSearch: 'Temizle',
    noPinnedYet: 'Henüz uygulama eklenmedi. Aşağıdan seç.',
    moveUp: 'Yukarı',
    moveUpAria: (name) => `${name} yukarı taşı`,
    moveDown: 'Aşağı',
    moveDownAria: (name) => `${name} aşağı taşı`,
    remove: 'Çıkar',
    removeAria: (name) => `${name} çıkar`,
    addAppPlaceholder: 'Eklemek istediğin uygulamayı ara...',
    noResults: 'Eşleşen sonuç bulunamadı.',
    editBtn: 'Düzenle',
    pinHint: 'Sık kullanılanları sabitlemek için Düzenle’ye tıkla.',
    unpin: 'Sabitlemeyi kaldır',
    pinToFrequent: 'Sık kullanılanlara sabitle',
    footerMove: 'Gezin',
    footerOpen: 'Aç',
  },
  en: {
    themeLight: 'Light',
    themeDark: 'Dark',
    qaOrganizeDownloads: 'Organize Downloads',
    qaCleanTemp: 'Clean Temp Files',
    qaNewDesktopGroup: 'Add Desktop Group',
    qaCheckWinget: 'Check App Updates',
    qaOpenStartup: 'Open Startup Apps',
    qaToggleTheme: 'Switch Theme',
    navHome: 'Main Menu',
    navDesktop: 'Desktop Organizer',
    navFolder: 'Folder Organizer',
    navApps: 'Apps & Games',
    navCleaner: 'Cleaner & Disk',
    navStartup: 'Startup Manager',
    navUsage: 'System Health',
    navSettings: 'Settings',
    navAbout: 'About Kapsül',
    groupProfileMeta: (count) => `Groups · ${count}`,
    zoneProfileMeta: (count) => `Zones · ${count}`,
    frequentApps: 'Frequent Apps',
    quickActions: 'Quick Actions',
    desktopProfiles: 'Desktop Profiles',
    gameBadge: 'Game',
    sectionApps: 'Apps & Games',
    sectionCommands: 'Commands',
    sectionProfiles: 'Profiles',
    paletteAria: 'Command Palette',
    resetAutoTitle: 'Reset to automatic order',
    autoBtn: 'Auto',
    doneBtn: 'Done',
    searchPlaceholder: 'Type an app, command, or profile...',
    clearSearch: 'Clear search',
    noPinnedYet: 'No apps pinned yet. Select apps below.',
    moveUp: 'Move up',
    moveUpAria: (name) => `Move ${name} up`,
    moveDown: 'Move down',
    moveDownAria: (name) => `Move ${name} down`,
    remove: 'Remove',
    removeAria: (name) => `Remove ${name}`,
    addAppPlaceholder: 'Add an installed app...',
    noResults: 'No matching results.',
    editBtn: 'Edit',
    pinHint: 'Click Edit to pin your frequent apps.',
    unpin: 'Unpin',
    pinToFrequent: 'Pin to frequent',
    footerMove: 'Move',
    footerOpen: 'Open',
  },
  de: {
    themeLight: 'Hell',
    themeDark: 'Dunkel',
    qaOrganizeDownloads: 'Downloads aufräumen',
    qaCleanTemp: 'Temporäre Dateien bereinigen',
    qaNewDesktopGroup: 'Neue Desktop-Gruppe erstellen',
    qaCheckWinget: 'Nach App-Updates suchen',
    qaOpenStartup: 'Autostart-Apps öffnen',
    qaToggleTheme: 'Design wechseln',
    navHome: 'Hauptmenü',
    navDesktop: 'Desktop-Organizer',
    navFolder: 'Ordner-Organizer',
    navApps: 'Apps & Spiele',
    navCleaner: 'Bereinigung & Speicher',
    navStartup: 'Autostart-Manager',
    navUsage: 'Systemzustand',
    navSettings: 'Einstellungen',
    navAbout: 'Über Kapsül',
    groupProfileMeta: (count) => `Gruppen · ${count}`,
    zoneProfileMeta: (count) => `Zonen · ${count}`,
    frequentApps: 'Häufig genutzt',
    quickActions: 'Schnellaktionen',
    desktopProfiles: 'Desktop-Profile',
    gameBadge: 'Spiel',
    sectionApps: 'Apps & Spiele',
    sectionCommands: 'Befehle',
    sectionProfiles: 'Profile',
    paletteAria: 'Befehlspalette',
    resetAutoTitle: 'Automatische Reihenfolge wiederherstellen',
    autoBtn: 'Auto',
    doneBtn: 'Fertig',
    searchPlaceholder: 'App, Befehl oder Profil eingeben...',
    clearSearch: 'Suche löschen',
    noPinnedYet: 'Noch keine Apps angeheftet. Wähle unten Apps aus.',
    moveUp: 'Nach oben',
    moveUpAria: (name) => `${name} nach oben verschieben`,
    moveDown: 'Nach unten',
    moveDownAria: (name) => `${name} nach unten verschieben`,
    remove: 'Entfernen',
    removeAria: (name) => `${name} entfernen`,
    addAppPlaceholder: 'Installierte App hinzufügen...',
    noResults: 'Keine passenden Ergebnisse.',
    editBtn: 'Bearbeiten',
    pinHint: 'Klicke auf Bearbeiten, um häufige Apps anzuheften.',
    unpin: 'Lösen',
    pinToFrequent: 'An häufige Apps anheften',
    footerMove: 'Navigieren',
    footerOpen: 'Öffnen',
  },
  es: {
    themeLight: 'Claro',
    themeDark: 'Oscuro',
    qaOrganizeDownloads: 'Organizar Descargas',
    qaCleanTemp: 'Limpiar archivos temporales',
    qaNewDesktopGroup: 'Añadir grupo de escritorio',
    qaCheckWinget: 'Buscar actualizaciones de apps',
    qaOpenStartup: 'Abrir aplicaciones de inicio',
    qaToggleTheme: 'Cambiar tema',
    navHome: 'Menú principal',
    navDesktop: 'Organizador del escritorio',
    navFolder: 'Organizador de carpetas',
    navApps: 'Aplicaciones y Juegos',
    navCleaner: 'Limpieza y disco',
    navStartup: 'Gestor de inicio',
    navUsage: 'Salud del sistema',
    navSettings: 'Ajustes',
    navAbout: 'Acerca de Kapsül',
    groupProfileMeta: (count) => `Grupos · ${count}`,
    zoneProfileMeta: (count) => `Zonas · ${count}`,
    frequentApps: 'Aplicaciones frecuentes',
    quickActions: 'Acciones rápidas',
    desktopProfiles: 'Perfiles de escritorio',
    gameBadge: 'Juego',
    sectionApps: 'Aplicaciones y Juegos',
    sectionCommands: 'Comandos',
    sectionProfiles: 'Perfiles',
    paletteAria: 'Paleta de comandos',
    resetAutoTitle: 'Restablecer orden automático',
    autoBtn: 'Auto',
    doneBtn: 'Listo',
    searchPlaceholder: 'Escribe una aplicación, comando o perfil...',
    clearSearch: 'Limpiar búsqueda',
    noPinnedYet: 'Aún no hay apps fijadas. Selecciónalas abajo.',
    moveUp: 'Subir',
    moveUpAria: (name) => `Subir ${name}`,
    moveDown: 'Bajar',
    moveDownAria: (name) => `Bajar ${name}`,
    remove: 'Quitar',
    removeAria: (name) => `Quitar ${name}`,
    addAppPlaceholder: 'Añadir una aplicación instalada...',
    noResults: 'No se encontraron resultados.',
    editBtn: 'Editar',
    pinHint: 'Haz clic en Editar para fijar tus aplicaciones frecuentes.',
    unpin: 'Desfijar',
    pinToFrequent: 'Fijar en frecuentes',
    footerMove: 'Mover',
    footerOpen: 'Abrir',
  },
  fr: {
    themeLight: 'Clair',
    themeDark: 'Sombre',
    qaOrganizeDownloads: 'Organiser les Téléchargements',
    qaCleanTemp: 'Nettoyer les fichiers temporaires',
    qaNewDesktopGroup: 'Ajouter un groupe de Bureau',
    qaCheckWinget: 'Vérifier les mises à jour d’apps',
    qaOpenStartup: 'Ouvrir les apps au démarrage',
    qaToggleTheme: 'Changer de thème',
    navHome: 'Menu principal',
    navDesktop: 'Organiseur de Bureau',
    navFolder: 'Organiseur de dossiers',
    navApps: 'Applications et jeux',
    navCleaner: 'Nettoyage et disque',
    navStartup: 'Gestionnaire de démarrage',
    navUsage: 'Santé système',
    navSettings: 'Paramètres',
    navAbout: 'À propos de Kapsül',
    groupProfileMeta: (count) => `Groupes · ${count}`,
    zoneProfileMeta: (count) => `Zones · ${count}`,
    frequentApps: 'Applications fréquentes',
    quickActions: 'Actions rapides',
    desktopProfiles: 'Profils de Bureau',
    gameBadge: 'Jeu',
    sectionApps: 'Applications et jeux',
    sectionCommands: 'Commandes',
    sectionProfiles: 'Profils',
    paletteAria: 'Palette de commandes',
    resetAutoTitle: 'Rétablir l’ordre automatique',
    autoBtn: 'Auto',
    doneBtn: 'Terminé',
    searchPlaceholder: 'Tapez une application, une commande ou un profil...',
    clearSearch: 'Effacer la recherche',
    noPinnedYet: 'Aucune application épinglée. Sélectionnez-en ci-dessous.',
    moveUp: 'Monter',
    moveUpAria: (name) => `Monter ${name}`,
    moveDown: 'Descendre',
    moveDownAria: (name) => `Descendre ${name}`,
    remove: 'Retirer',
    removeAria: (name) => `Retirer ${name}`,
    addAppPlaceholder: 'Ajouter une application installée...',
    noResults: 'Aucun résultat correspondant.',
    editBtn: 'Modifier',
    pinHint: 'Cliquez sur Modifier pour épingler vos applications fréquentes.',
    unpin: 'Détacher',
    pinToFrequent: 'Épingler aux fréquentes',
    footerMove: 'Naviguer',
    footerOpen: 'Ouvrir',
  },
  pt: {
    themeLight: 'Claro',
    themeDark: 'Escuro',
    qaOrganizeDownloads: 'Organizar Downloads',
    qaCleanTemp: 'Limpar arquivos temporários',
    qaNewDesktopGroup: 'Adicionar grupo na Área de Trabalho',
    qaCheckWinget: 'Verificar atualizações de apps',
    qaOpenStartup: 'Abrir aplicativos de inicialização',
    qaToggleTheme: 'Alternar tema',
    navHome: 'Menu Principal',
    navDesktop: 'Organizador da Área de Trabalho',
    navFolder: 'Organizador de Pastas',
    navApps: 'Aplicativos e Jogos',
    navCleaner: 'Limpeza e Disco',
    navStartup: 'Gerenciador de Inicialização',
    navUsage: 'Saúde do Sistema',
    navSettings: 'Configurações',
    navAbout: 'Sobre o Kapsül',
    groupProfileMeta: (count) => `Grupos · ${count}`,
    zoneProfileMeta: (count) => `Zonas · ${count}`,
    frequentApps: 'Aplicativos frequentes',
    quickActions: 'Ações rápidas',
    desktopProfiles: 'Perfis da Área de Trabalho',
    gameBadge: 'Jogo',
    sectionApps: 'Aplicativos e Jogos',
    sectionCommands: 'Comandos',
    sectionProfiles: 'Perfis',
    paletteAria: 'Paleta de comandos',
    resetAutoTitle: 'Restaurar ordem automática',
    autoBtn: 'Auto',
    doneBtn: 'Concluir',
    searchPlaceholder: 'Digite um aplicativo, comando ou perfil...',
    clearSearch: 'Limpar busca',
    noPinnedYet: 'Nenhum aplicativo fixado ainda. Selecione abaixo.',
    moveUp: 'Mover para cima',
    moveUpAria: (name) => `Mover ${name} para cima`,
    moveDown: 'Mover para baixo',
    moveDownAria: (name) => `Mover ${name} para baixo`,
    remove: 'Remover',
    removeAria: (name) => `Remover ${name}`,
    addAppPlaceholder: 'Adicionar um aplicativo instalado...',
    noResults: 'Nenhum resultado encontrado.',
    editBtn: 'Editar',
    pinHint: 'Clique em Editar para fixar seus aplicativos frequentes.',
    unpin: 'Desafixar',
    pinToFrequent: 'Fixar nos frequentes',
    footerMove: 'Mover',
    footerOpen: 'Abrir',
  },
};

function normalizeTurkish(value: string): string {
  return normalizeTurkishSearch(value)
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function matchScore(queryNorm: string, label: string, keywords: string): number {
  const labelNorm = normalizeTurkish(label);
  if (labelNorm === queryNorm) return 100;
  if (labelNorm.startsWith(queryNorm)) return 80;
  if (labelNorm.includes(queryNorm)) return 60;
  const kwNorm = normalizeTurkish(keywords);
  if (kwNorm.includes(queryNorm)) return 40;
  const tokens = queryNorm.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const combined = `${labelNorm} ${kwNorm}`;
    if (tokens.every((token) => combined.includes(token))) return 35;
  }
  return 0;
}

export function CommandPalette({
  open,
  initialEditFrequent = false,
  lang,
  apps,
  frequentApps,
  isCustomFrequent,
  icons,
  profiles,
  groupProfiles = [],
  resolvedTheme,
  onClose,
  onLaunchApp,
  onSavePinnedApps,
  onApplyProfile,
  onApplyGroupProfile,
  onNavigate,
  onQuickAction,
}: CommandPaletteProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [editFrequent, setEditFrequent] = useState(false);
  const [addAppQuery, setAddAppQuery] = useState('');

  const ui = UI[lang];

  const frequentIds = useMemo(() => frequentApps.map((a) => a.id), [frequentApps]);
  const frequentIdSet = useMemo(() => new Set(frequentIds), [frequentIds]);

  const handleTogglePinApp = (appId: string) => {
    const current = [...frequentIds];
    const idx = current.indexOf(appId);
    if (idx >= 0) current.splice(idx, 1);
    else current.unshift(appId);
    onSavePinnedApps(current.slice(0, 12));
  };

  const handleMoveFrequent = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= frequentIds.length) return;
    const next = [...frequentIds];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onSavePinnedApps(next);
  };

  const handleRemoveFrequent = (appId: string) => {
    onSavePinnedApps(frequentIds.filter((id) => id !== appId));
  };

  const handleAddFrequent = (appId: string) => {
    if (frequentIdSet.has(appId)) return;
    onSavePinnedApps([...frequentIds, appId].slice(0, 12));
    setAddAppQuery('');
  };

  const renderAppIcon = (app: InstalledApp) => {
    const iconSrc = icons[app.id] || app.iconDataUrl;
    if (iconSrc) {
      return <img src={iconSrc} alt="" width={18} height={18} className="palette-app-img" />;
    }
    return <span className="palette-app-initials">{getInitials(app.name)}</span>;
  };

  const addableApps = useMemo(() => {
    if (!editFrequent) return [];
    const q = normalizeTurkish(addAppQuery.trim());
    return apps
      .filter((a) => !frequentIdSet.has(a.id))
      .filter((a) => {
        if (!q) return true;
        return normalizeTurkish(a.name).includes(q) || normalizeTurkish(a.publisher).includes(q);
      })
      .sort((a, b) => {
        const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
        if (favDiff !== 0) return favDiff;
        return a.name.localeCompare(b.name, getLocaleTag(lang));
      })
      .slice(0, 18);
  }, [addAppQuery, apps, editFrequent, frequentIdSet, lang]);

  const actionEntries = useMemo<PaletteEntry[]>(() => {
    const nextThemeMeta = resolvedTheme === 'dark' ? ui.themeLight : ui.themeDark;

    const quickItems: PaletteEntry[] = [
      {
        id: 'qa:organize-downloads',
        group: 'actions',
        label: ui.qaOrganizeDownloads,
        icon: <FolderTree size={14} />,
        keywords: 'organize downloads indirilenler duzenle klasor folder sort',
        onSelect: () => onQuickAction('organize-downloads'),
      },
      {
        id: 'qa:clean-temp',
        group: 'actions',
        label: ui.qaCleanTemp,
        icon: <Trash2 size={14} />,
        keywords: 'clean temp files gecici dosyalar temizle junk cache cop',
        onSelect: () => onQuickAction('clean-temp'),
      },
      {
        id: 'qa:new-desktop-group',
        group: 'actions',
        label: ui.qaNewDesktopGroup,
        icon: <FolderPlus size={14} />,
        keywords: 'add new desktop group yeni masaustu grubu ekle fence kutu',
        onSelect: () => onQuickAction('new-desktop-group'),
      },
      {
        id: 'qa:check-winget',
        group: 'actions',
        label: ui.qaCheckWinget,
        icon: <ArrowUpCircle size={14} />,
        keywords: 'check app updates winget uygulama guncellemeleri tara yukselt',
        onSelect: () => onQuickAction('check-winget'),
      },
      {
        id: 'qa:open-startup',
        group: 'actions',
        label: ui.qaOpenStartup,
        icon: <Rocket size={14} />,
        keywords: 'open startup apps baslangic uygulamalari boot acilis',
        onSelect: () => onQuickAction('open-startup'),
      },
      {
        id: 'qa:toggle-theme',
        group: 'actions',
        label: ui.qaToggleTheme,
        meta: nextThemeMeta,
        icon: resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        keywords: 'toggle theme tema degistir dark light koyu acik gorunum',
        onSelect: () => onQuickAction('toggle-theme'),
      },
    ];

    const navItems: PaletteEntry[] = [
      {
        id: 'nav:home',
        group: 'actions',
        label: ui.navHome,
        icon: <Grid2x2 size={14} />,
        keywords: 'home main menu ana menu baslangic ekran hub',
        onSelect: () => onNavigate('home'),
      },
      {
        id: 'nav:desktop',
        group: 'actions',
        label: ui.navDesktop,
        icon: <MonitorCog size={14} />,
        keywords: 'desktop masaustu duzenleyici zones bolgeler groups',
        onSelect: () => onNavigate('desktop'),
      },
      {
        id: 'nav:folder',
        group: 'actions',
        label: ui.navFolder,
        icon: <FolderTree size={14} />,
        keywords: 'folder organizer categorizer klasor duzenleyici kategorileyici kurallar rules',
        onSelect: () => onNavigate('folder'),
      },
      {
        id: 'nav:apps',
        group: 'actions',
        label: ui.navApps,
        icon: <LayoutGrid size={14} />,
        keywords: 'apps catalog uygulamalar oyunlar games kaldir uninstall',
        onSelect: () => onNavigate('apps'),
      },
      {
        id: 'nav:cleaner',
        group: 'actions',
        label: ui.navCleaner,
        icon: <Trash2 size={14} />,
        keywords: 'cleaner disk analyzer temizleyici kopya duplicate node_modules',
        onSelect: () => onNavigate('cleaner'),
      },
      {
        id: 'nav:startup',
        group: 'actions',
        label: ui.navStartup,
        icon: <Rocket size={14} />,
        keywords: 'startup manager baslangic yoneticisi acilis boot',
        onSelect: () => onNavigate('startup'),
      },
      {
        id: 'nav:usage',
        group: 'actions',
        label: ui.navUsage,
        icon: <Activity size={14} />,
        keywords: 'system health sistem sagligi usage telemetry kullanim ram cpu gpu',
        onSelect: () => onNavigate('usage'),
      },
      {
        id: 'nav:settings',
        group: 'actions',
        label: ui.navSettings,
        icon: <Settings size={14} />,
        keywords: 'settings ayarlar dil language theme yedek backup',
        onSelect: () => onNavigate('settings'),
      },
      {
        id: 'nav:about',
        group: 'actions',
        label: ui.navAbout,
        icon: <Info size={14} />,
        keywords: 'about hakkinda surum version bilgi',
        onSelect: () => onNavigate('about'),
      },
    ];

    return [...quickItems, ...navItems];
  }, [ui, onNavigate, onQuickAction, resolvedTheme]);

  const profileEntries = useMemo<PaletteEntry[]>(() => {
    const groupItems: PaletteEntry[] = groupProfiles.map((profile) => {
      const count = profile.groups.length;
      return {
        id: `group-profile:${profile.id}`,
        group: 'profiles',
        label: profile.name,
        meta: ui.groupProfileMeta(count),
        icon: <LayoutGrid size={14} />,
        keywords: `${profile.name} grup group kapsul profile profil masaustu desktop fences`,
        onSelect: () => onApplyGroupProfile?.(profile.id),
      };
    });

    const zoneItems: PaletteEntry[] = profiles.map((profile) => ({
      id: `profile:${profile.id}`,
      group: 'profiles',
      label: profile.name,
      meta: ui.zoneProfileMeta(profile.zones.length),
      icon: <Layers size={14} />,
      keywords: `${profile.name} ${profile.patternId} profile profil bolge zone masaustu desktop`,
      onSelect: () => onApplyProfile(profile.id),
    }));

    return [...groupItems, ...zoneItems];
  }, [groupProfiles, ui, onApplyGroupProfile, onApplyProfile, profiles]);

  const groupedResults = useMemo(() => {
    const trimmed = query.trim();
    const queryNorm = normalizeTurkish(trimmed);

    if (!queryNorm) {
      const frequentEntries: PaletteEntry[] = frequentApps.slice(0, 6).map((app) => ({
        id: `freq:${app.id}`,
        group: 'frequent',
        label: app.name,
        meta: CATEGORY_I18N[lang][app.category]?.shortLabel || undefined,
        isFavorite: app.isFavorite,
        appId: app.id,
        icon: renderAppIcon(app),
        keywords: `${app.name} ${app.publisher}`,
        onSelect: () => onLaunchApp(app),
      }));

      const sections: Array<{ id: PaletteGroupId; title: string; items: PaletteEntry[] }> = [];
      sections.push({
        id: 'frequent',
        title: ui.frequentApps,
        items: frequentEntries,
      });
      sections.push({
        id: 'actions',
        title: ui.quickActions,
        items: actionEntries.slice(0, 6),
      });
      if (profileEntries.length > 0) {
        sections.push({
          id: 'profiles',
          title: ui.desktopProfiles,
          items: profileEntries.slice(0, 6),
        });
      }
      return sections;
    }

    const matchedActions = actionEntries
      .map((entry) => ({ entry, score: matchScore(queryNorm, entry.label, entry.keywords) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.entry);

    const matchedProfiles = profileEntries
      .map((entry) => ({ entry, score: matchScore(queryNorm, entry.label, entry.keywords) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.entry);

    const locale = getLocaleTag(lang);
    const matchedApps = apps
      .map((app) => {
        const catMeta = CATEGORY_I18N[lang][app.category];
        const kw = `${app.publisher} ${catMeta?.label ?? ''} ${catMeta?.shortLabel ?? ''} ${
          app.isGame ? 'game oyun spiel juego jeu jogo' : ''
        }`;
        const score =
          matchScore(queryNorm, app.name, kw) +
          (frequentIdSet.has(app.id) ? 10 : 0) +
          (app.isFavorite ? 5 : 0);
        return { app, catMeta, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.app.name.localeCompare(b.app.name, locale))
      .slice(0, 20)
      .map<PaletteEntry>(({ app, catMeta }) => ({
        id: `app:${app.id}`,
        group: 'apps',
        label: app.name,
        meta: app.isGame ? ui.gameBadge : catMeta?.shortLabel,
        isFavorite: app.isFavorite,
        appId: app.id,
        icon: renderAppIcon(app),
        keywords: '',
        onSelect: () => onLaunchApp(app),
      }));

    const sections: Array<{ id: PaletteGroupId; title: string; items: PaletteEntry[] }> = [];
    if (matchedApps.length > 0) {
      sections.push({
        id: 'apps',
        title: ui.sectionApps,
        items: matchedApps,
      });
    }
    if (matchedActions.length > 0) {
      sections.push({
        id: 'actions',
        title: ui.sectionCommands,
        items: matchedActions,
      });
    }
    if (matchedProfiles.length > 0) {
      sections.push({
        id: 'profiles',
        title: ui.sectionProfiles,
        items: matchedProfiles,
      });
    }
    return sections;
  }, [actionEntries, apps, frequentApps, frequentIdSet, icons, ui, lang, onLaunchApp, profileEntries, query]);

  const flatItems = useMemo(
    () => (editFrequent ? [] : groupedResults.flatMap((section) => section.items)),
    [editFrequent, groupedResults]
  );

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setAddAppQuery('');
    setActiveIndex(0);
    setEditFrequent(initialEditFrequent);

    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) prev.focus();
    };
  }, [open, initialEditFrequent]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      if (editFrequent) addInputRef.current?.focus();
      else inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, editFrequent]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (flatItems.length === 0) return 0;
      return prev >= flatItems.length ? 0 : prev;
    });
  }, [flatItems.length]);

  useEffect(() => {
    if (!open || editFrequent) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, editFrequent, open, flatItems.length]);

  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.onSelect();
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (editFrequent) {
          setEditFrequent(false);
          requestAnimationFrame(() => inputRef.current?.focus());
        } else {
          onClose();
        }
        return;
      }

      if (editFrequent || flatItems.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveIndex(flatItems.length - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeEntry(flatItems[activeIndex]);
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [open, editFrequent, flatItems, activeIndex, onClose]);

  if (!open) return null;

  const activeEntry = flatItems[activeIndex];
  let runningIndex = 0;

  return createPortal(
    <div className="palette-backdrop" onClick={onClose}>
      <div
        className="palette-box"
        role="dialog"
        aria-modal="true"
        aria-label={ui.paletteAria}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Input Header */}
        <div className="palette-input-row">
          {editFrequent ? (
            <>
              <Pin size={15} color="var(--ink-primary)" style={{ flexShrink: 0 }} />
              <span className="palette-edit-title">
                {ui.frequentApps}
                <span className="mono" style={{ opacity: 0.55, marginLeft: 6, fontSize: 11.5 }}>
                  {frequentApps.length}/12
                </span>
              </span>
              {isCustomFrequent && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onSavePinnedApps(null)}
                  title={ui.resetAutoTitle}
                >
                  <RotateCcw size={11} />
                  {ui.autoBtn}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setEditFrequent(false);
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
              >
                <Check size={12} />
                {ui.doneBtn}
              </button>
            </>
          ) : (
            <>
              <Search size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
              <input
                ref={inputRef}
                autoFocus
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={activeEntry ? `${listId}-${activeIndex}` : undefined}
                aria-autocomplete="list"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder={ui.searchPlaceholder}
              />
              {query && (
                <button
                  type="button"
                  className="palette-clear-btn"
                  onClick={() => {
                    setQuery('');
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                  aria-label={ui.clearSearch}
                >
                  <X size={12} />
                </button>
              )}
              <kbd className="palette-kbd">ESC</kbd>
            </>
          )}
        </div>

        {/* Body */}
        {editFrequent ? (
          <div className="palette-edit-body">
            {frequentApps.length === 0 ? (
              <div className="palette-empty-box">{ui.noPinnedYet}</div>
            ) : (
              <div className="palette-edit-list">
                {frequentApps.map((app, idx) => (
                  <div key={app.id} className="palette-edit-row">
                    <span className="palette-icon-box">{renderAppIcon(app)}</span>
                    <span className="palette-edit-name">{app.name}</span>
                    <div className="palette-edit-controls">
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        disabled={idx === 0}
                        onClick={() => handleMoveFrequent(idx, -1)}
                        title={ui.moveUp}
                        aria-label={ui.moveUpAria(app.name)}
                      >
                        <ChevronUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        disabled={idx === frequentApps.length - 1}
                        onClick={() => handleMoveFrequent(idx, 1)}
                        title={ui.moveDown}
                        aria-label={ui.moveDownAria(app.name)}
                      >
                        <ChevronDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        onClick={() => handleRemoveFrequent(app.id)}
                        title={ui.remove}
                        aria-label={ui.removeAria(app.name)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="palette-add-section">
              <div className="apps-search-wrap" style={{ width: '100%' }}>
                <Search size={13} className="apps-search-ico" />
                <input
                  ref={addInputRef}
                  type="text"
                  className="text-input apps-search-input"
                  style={{ width: '100%' }}
                  value={addAppQuery}
                  onChange={(e) => setAddAppQuery(e.target.value)}
                  placeholder={ui.addAppPlaceholder}
                />
              </div>

              <div className="palette-add-grid">
                {addableApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    className="palette-add-btn"
                    disabled={frequentApps.length >= 12}
                    onClick={() => handleAddFrequent(app.id)}
                  >
                    {renderAppIcon(app)}
                    <span className="palette-add-name">{app.name}</span>
                    <Plus size={12} style={{ opacity: 0.65, flexShrink: 0 }} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div id={listId} role="listbox" className="palette-list">
            {groupedResults.length === 0 ? (
              <div className="palette-empty-box">{ui.noResults}</div>
            ) : (
              groupedResults.map((section) => (
                <div key={section.id} className="palette-section">
                  <div className="palette-group-label">
                    <span>{section.title}</span>
                    {section.id === 'frequent' && (
                      <button
                        type="button"
                        className="palette-inline-edit-btn"
                        onClick={() => {
                          setEditFrequent(true);
                          requestAnimationFrame(() => addInputRef.current?.focus());
                        }}
                      >
                        <Pencil size={10} />
                        {ui.editBtn}
                      </button>
                    )}
                  </div>

                  {section.id === 'frequent' && section.items.length === 0 ? (
                    <div className="palette-section-hint">{ui.pinHint}</div>
                  ) : (
                    section.items.map((item) => {
                      const idx = runningIndex++;
                      const isActive = idx === activeIndex;
                      const isPinned = item.appId ? frequentIdSet.has(item.appId) : false;
                      return (
                        <div
                          key={item.id}
                          className={`palette-row ${isActive ? 'active' : ''}`}
                          onMouseEnter={() => setActiveIndex(idx)}
                        >
                          <button
                            ref={(el) => {
                              itemRefs.current[idx] = el;
                            }}
                            id={`${listId}-${idx}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            className="palette-row-btn"
                            onClick={() => executeEntry(item)}
                          >
                            <span className="palette-icon-box">{item.icon}</span>
                            <span className="palette-row-label">{item.label}</span>
                            {item.isFavorite && (
                              <Star
                                size={11}
                                fill="var(--status-warn)"
                                color="var(--status-warn)"
                                style={{ flexShrink: 0 }}
                              />
                            )}
                            {item.meta && <span className="palette-row-meta">{item.meta}</span>}
                            {isActive && <CornerDownLeft size={12} className="palette-enter-ico" />}
                          </button>

                          {item.appId && (
                            <button
                              type="button"
                              className={`palette-pin-btn ${isPinned ? 'pinned' : ''}`}
                              title={isPinned ? ui.unpin : ui.pinToFrequent}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTogglePinApp(item.appId!);
                              }}
                            >
                              <Pin size={12} fill={isPinned ? 'currentColor' : 'none'} />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Quiet Single-Line Footer */}
        <div className="palette-footer">
          <div className="palette-footer-keys">
            <span>
              <kbd className="palette-kbd">↑↓</kbd> {ui.footerMove}
            </span>
            <span>
              <kbd className="palette-kbd">↵</kbd> {ui.footerOpen}
            </span>
          </div>
          <span className="mono" style={{ fontSize: 10.5 }}>
            {editFrequent
              ? `${frequentApps.length}/12`
              : `${flatItems.length}`}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
