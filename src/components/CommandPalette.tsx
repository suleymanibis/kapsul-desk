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
  Sparkles,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage, InstalledApp, NamedZoneProfile } from '@shared/types';
import type { ActiveTab } from './TitleBar';
import { CATEGORY_I18N } from '../i18n';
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
  resolvedTheme: 'dark' | 'light';
  onClose: () => void;
  onLaunchApp: (app: InstalledApp) => void;
  onSavePinnedApps: (ids: string[] | null) => void;
  onApplyProfile: (profileId: string) => void;
  onNavigate: (tab: ActiveTab) => void;
  onQuickAction: (action: CommandPaletteQuickAction) => void;
}

type PaletteGroupId = 'frequent' | 'actions' | 'profiles' | 'apps';

interface PaletteEntry {
  id: string;
  group: PaletteGroupId;
  label: string;
  subtitle?: string;
  badge?: string;
  icon: ReactNode;
  keywords: string;
  isFavorite?: boolean;
  appId?: string;
  onSelect: () => void;
}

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
  resolvedTheme,
  onClose,
  onLaunchApp,
  onSavePinnedApps,
  onApplyProfile,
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

  const isEn = lang === 'en';

  const frequentIds = useMemo(() => frequentApps.map((a) => a.id), [frequentApps]);
  const frequentIdSet = useMemo(() => new Set(frequentIds), [frequentIds]);

  const handleTogglePinApp = (appId: string) => {
    const current = [...frequentIds];
    const idx = current.indexOf(appId);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.unshift(appId);
    }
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
      return (
        <img
          src={iconSrc}
          alt=""
          width={20}
          height={20}
          style={{ width: 20, height: 20, borderRadius: 5, objectFit: 'contain' }}
        />
      );
    }
    return (
      <span
        style={{
          width: 20,
          height: 20,
          borderRadius: 5,
          background: 'var(--accent-primary-dim)',
          color: 'var(--accent-primary)',
          fontSize: 9.5,
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {getInitials(app.name)}
      </span>
    );
  };

  const addableApps = useMemo(() => {
    if (!editFrequent) return [];
    const q = normalizeTurkish(addAppQuery.trim());
    return apps
      .filter((a) => !frequentIdSet.has(a.id))
      .filter((a) => {
        if (!q) return true;
        return (
          normalizeTurkish(a.name).includes(q) ||
          normalizeTurkish(a.publisher).includes(q)
        );
      })
      .sort((a, b) => {
        const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
        if (favDiff !== 0) return favDiff;
        return a.name.localeCompare(b.name, lang === 'en' ? 'en-US' : 'tr-TR');
      })
      .slice(0, 18);
  }, [addAppQuery, apps, editFrequent, frequentIdSet, lang]);

  // Build quick actions + direct tab navigation entries
  const actionEntries = useMemo<PaletteEntry[]>(() => {
    const nextThemeLabel =
      resolvedTheme === 'dark'
        ? isEn
          ? 'Switch to Light Mode'
          : 'Açık Temaya Geç'
        : isEn
          ? 'Switch to Dark Mode'
          : 'Koyu Temaya Geç';

    const quickItems: PaletteEntry[] = [
      {
        id: 'qa:organize-downloads',
        group: 'actions',
        label: isEn ? 'Organize Downloads' : "İndirilenler'i Düzenle",
        subtitle: isEn ? 'Sort Downloads folder automatically' : 'İndirilenler klasörünü otomatik sınıflandır',
        icon: <FolderTree size={16} color="var(--accent-primary)" />,
        keywords: 'organize downloads indirilenler duzenle klasor folder sort',
        onSelect: () => onQuickAction('organize-downloads'),
      },
      {
        id: 'qa:clean-temp',
        group: 'actions',
        label: isEn ? 'Clean Temp Files' : 'Geçici Dosyaları Temizle',
        subtitle: isEn ? 'Scan and reclaim temporary system files' : 'Geçici sistem dosyalarını tara ve temizle',
        icon: <Trash2 size={16} color="var(--status-warn)" />,
        keywords: 'clean temp files gecici dosyalar temizle junk cache cop',
        onSelect: () => onQuickAction('clean-temp'),
      },
      {
        id: 'qa:open-startup',
        group: 'actions',
        label: isEn ? 'Open Startup Apps' : 'Başlangıç Uygulamalarını Aç',
        subtitle: isEn ? 'Control apps launching with Windows' : 'Windows açılışında çalışan uygulamaları yönet',
        icon: <Rocket size={16} color="var(--accent-secondary)" />,
        keywords: 'open startup apps baslangic uygulamalari boot acilis',
        onSelect: () => onQuickAction('open-startup'),
      },
      {
        id: 'qa:new-desktop-group',
        group: 'actions',
        label: isEn ? 'Add Desktop Group' : 'Yeni Masaüstü Grubu Ekle',
        subtitle: isEn ? 'Create a floating desktop group box' : 'Yeni yüzer masaüstü grup kutusu oluştur',
        icon: <FolderPlus size={16} color="var(--status-safe)" />,
        keywords: 'add new desktop group yeni masaustu grubu ekle fence kutu',
        onSelect: () => onQuickAction('new-desktop-group'),
      },
      {
        id: 'qa:toggle-theme',
        group: 'actions',
        label: isEn ? 'Toggle Theme' : 'Tema Değiştir',
        subtitle: nextThemeLabel,
        icon:
          resolvedTheme === 'dark' ? (
            <Sun size={16} color="var(--status-warn)" />
          ) : (
            <Moon size={16} color="var(--accent-primary)" />
          ),
        keywords: 'toggle theme tema degistir dark light koyu acik gorunum',
        onSelect: () => onQuickAction('toggle-theme'),
      },
      {
        id: 'qa:check-winget',
        group: 'actions',
        label: isEn ? 'Check App Updates' : 'Uygulama Güncellemelerini Tara',
        subtitle: isEn ? 'Check installed packages via WinGet' : 'WinGet ile yüklü paket güncellemelerini denetle',
        icon: <ArrowUpCircle size={16} color="var(--status-info)" />,
        keywords: 'check app updates winget uygulama guncellemeleri tara yukselt',
        onSelect: () => onQuickAction('check-winget'),
      },
    ];

    const navItems: PaletteEntry[] = [
      {
        id: 'nav:home',
        group: 'actions',
        label: isEn ? 'Go to Main Menu' : 'Ana Menü',
        subtitle: isEn ? 'Return to square tile command deck' : 'Kare sembollü ana menüye dön',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Grid2x2 size={15} color="var(--ink-secondary)" />,
        keywords: 'home main menu ana menu baslangic ekran hub',
        onSelect: () => onNavigate('home'),
      },
      {
        id: 'nav:desktop',
        group: 'actions',
        label: isEn ? 'Go to Desktop Organizer' : 'Masaüstü Düzenleyici',
        subtitle: isEn ? 'Visual zones and floating groups' : 'Görsel bölgeler ve yüzer gruplar',
        badge: isEn ? 'View' : 'Sekme',
        icon: <MonitorCog size={15} color="var(--ink-secondary)" />,
        keywords: 'desktop masaustu duzenleyici zones bolgeler groups',
        onSelect: () => onNavigate('desktop'),
      },
      {
        id: 'nav:folder',
        group: 'actions',
        label: isEn ? 'Go to Folder Categorizer' : 'Klasör Kategorileyici',
        subtitle: isEn ? 'Smart rules and bulk subfolder tools' : 'Akıllı kurallar ve alt klasör araçları',
        badge: isEn ? 'View' : 'Sekme',
        icon: <FolderTree size={15} color="var(--ink-secondary)" />,
        keywords: 'folder categorizer klasor kategorileyici kurallar rules',
        onSelect: () => onNavigate('folder'),
      },
      {
        id: 'nav:apps',
        group: 'actions',
        label: isEn ? 'Go to App Catalog' : 'Uygulama Kataloğu',
        subtitle: isEn ? 'Browse, launch, update, and uninstall apps' : 'Uygulamaları görüntüle, başlat ve yönet',
        badge: isEn ? 'View' : 'Sekme',
        icon: <LayoutGrid size={15} color="var(--ink-secondary)" />,
        keywords: 'apps catalog uygulamalar oyunlar games kaldir uninstall',
        onSelect: () => onNavigate('apps'),
      },
      {
        id: 'nav:cleaner',
        group: 'actions',
        label: isEn ? 'Go to Cleaner & Disk Analyzer' : 'Temizleyici ve Disk Analizi',
        subtitle: isEn ? 'Temp files, duplicates, and dev caches' : 'Geçici dosyalar, kopyalar ve önbellekler',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Trash2 size={15} color="var(--ink-secondary)" />,
        keywords: 'cleaner disk analyzer temizleyici kopya duplicate node_modules',
        onSelect: () => onNavigate('cleaner'),
      },
      {
        id: 'nav:startup',
        group: 'actions',
        label: isEn ? 'Go to Startup Manager' : 'Başlangıç Yöneticisi',
        subtitle: isEn ? 'Inspect boot entries and impact' : 'Açılış kayıtlarını ve etkilerini incele',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Rocket size={15} color="var(--ink-secondary)" />,
        keywords: 'startup manager baslangic yoneticisi acilis boot',
        onSelect: () => onNavigate('startup'),
      },
      {
        id: 'nav:usage',
        group: 'actions',
        label: isEn ? 'Go to System Health' : 'Sistem Sağlığı',
        subtitle: isEn ? 'PC health summary, app usage, RAM, CPU, and GPU' : 'PC sağlık özeti, uygulama kullanımı, RAM, CPU ve GPU',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Activity size={15} color="var(--ink-secondary)" />,
        keywords: 'system health sistem sagligi usage telemetry kullanim ram cpu gpu istatistik',
        onSelect: () => onNavigate('usage'),
      },
      {
        id: 'nav:settings',
        group: 'actions',
        label: isEn ? 'Go to Settings' : 'Ayarlar',
        subtitle: isEn ? 'Language, theme, auto-watch, and backup' : 'Dil, tema, otomatik izleme ve yedekleme',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Settings size={15} color="var(--ink-secondary)" />,
        keywords: 'settings ayarlar dil language theme yedek backup',
        onSelect: () => onNavigate('settings'),
      },
      {
        id: 'nav:about',
        group: 'actions',
        label: isEn ? 'Go to About Kapsül' : 'Kapsül Hakkında',
        subtitle: isEn ? 'Version, updates, and runtime details' : 'Sürüm, güncellemeler ve sistem bilgisi',
        badge: isEn ? 'View' : 'Sekme',
        icon: <Info size={15} color="var(--ink-secondary)" />,
        keywords: 'about hakkinda surum version bilgi',
        onSelect: () => onNavigate('about'),
      },
    ];

    return [...quickItems, ...navItems];
  }, [isEn, onNavigate, onQuickAction, resolvedTheme]);

  // Build desktop profile entries
  const profileEntries = useMemo<PaletteEntry[]>(() => {
    return profiles.map((profile) => ({
      id: `profile:${profile.id}`,
      group: 'profiles',
      label: isEn ? `Switch to ${profile.name} Profile` : `${profile.name} Profiline Geç`,
      subtitle: isEn
        ? `${profile.zones.length} desktop zones`
        : `${profile.zones.length} masaüstü bölgesi`,
      badge: isEn ? 'Profile' : 'Profil',
      icon: <Layers size={15} color="var(--accent-secondary)" />,
      keywords: `${profile.name} ${profile.patternId} profile profil masaustu desktop`,
      onSelect: () => onApplyProfile(profile.id),
    }));
  }, [isEn, onApplyProfile, profiles]);

  // Filter & rank across all sections
  const groupedResults = useMemo(() => {
    const trimmed = query.trim();
    const queryNorm = normalizeTurkish(trimmed);

    if (!queryNorm) {
      const frequentEntries: PaletteEntry[] = frequentApps.slice(0, 8).map((app) => {
        const catMeta = CATEGORY_I18N[lang][app.category];
        return {
          id: `freq:${app.id}`,
          group: 'frequent',
          label: app.name,
          subtitle: catMeta?.shortLabel || app.category,
          badge: app.isGame ? (isEn ? 'Game' : 'Oyun') : undefined,
          isFavorite: app.isFavorite,
          appId: app.id,
          icon: renderAppIcon(app),
          keywords: `${app.name} ${app.publisher}`,
          onSelect: () => onLaunchApp(app),
        };
      });

      const topActions = actionEntries.slice(0, 6);
      const topProfiles = profileEntries.slice(0, 5);

      const sections: Array<{ id: PaletteGroupId; title: string; items: PaletteEntry[] }> = [];
      sections.push({
        id: 'frequent',
        title: isEn ? 'Frequent Apps' : 'Sık Kullanılan Uygulamalar',
        items: frequentEntries,
      });
      if (topActions.length > 0) {
        sections.push({
          id: 'actions',
          title: isEn ? 'Quick Actions' : 'Hızlı Eylemler',
          items: topActions,
        });
      }
      if (topProfiles.length > 0) {
        sections.push({
          id: 'profiles',
          title: isEn ? 'Desktop Profiles' : 'Masaüstü Profilleri',
          items: topProfiles,
        });
      }
      return sections;
    }

    // Filtered query across all sections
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

    const matchedApps = apps
      .map((app) => {
        const catMeta = CATEGORY_I18N[lang][app.category];
        const kw = `${app.publisher} ${catMeta?.label ?? ''} ${catMeta?.shortLabel ?? ''} ${
          app.isGame ? 'game oyun' : ''
        }`;
        const score =
          matchScore(queryNorm, app.name, kw) +
          (frequentIdSet.has(app.id) ? 10 : 0) +
          (app.isFavorite ? 5 : 0);
        return { app, catMeta, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.app.name.localeCompare(b.app.name))
      .slice(0, 24)
      .map<PaletteEntry>(({ app, catMeta }) => ({
        id: `app:${app.id}`,
        group: 'apps',
        label: app.name,
        subtitle: catMeta?.shortLabel || app.category,
        badge: app.isGame ? (isEn ? 'Game' : 'Oyun') : undefined,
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
        title: isEn ? 'Apps & Games' : 'Uygulamalar ve Oyunlar',
        items: matchedApps,
      });
    }
    if (matchedActions.length > 0) {
      sections.push({
        id: 'actions',
        title: isEn ? 'Quick Actions' : 'Hızlı Eylemler',
        items: matchedActions,
      });
    }
    if (matchedProfiles.length > 0) {
      sections.push({
        id: 'profiles',
        title: isEn ? 'Desktop Profiles' : 'Masaüstü Profilleri',
        items: matchedProfiles,
      });
    }
    return sections;
  }, [actionEntries, apps, frequentApps, frequentIdSet, icons, isEn, lang, onLaunchApp, profileEntries, query]);

  const flatItems = useMemo(
    () => (editFrequent ? [] : groupedResults.flatMap((section) => section.items)),
    [editFrequent, groupedResults],
  );

  // Reset state, focus input immediately on mount/open, restore previous focus on close
  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setAddAppQuery('');
    setActiveIndex(0);
    setEditFrequent(initialEditFrequent);

    if (initialEditFrequent) {
      addInputRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }

    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open, initialEditFrequent]);

  // Clamp activeIndex when filtered list shrinks
  useEffect(() => {
    setActiveIndex((prev) => {
      if (flatItems.length === 0) return 0;
      return prev >= flatItems.length ? 0 : prev;
    });
  }, [flatItems.length]);

  // Keep active item visible inside scrollable list
  useEffect(() => {
    if (!open || editFrequent) return;
    const node = itemRefs.current[activeIndex];
    if (node) {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, editFrequent, open, flatItems.length]);

  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.onSelect();
  };

  // Global keyboard handler while palette is open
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
    <div
      className="palette-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'var(--backdrop-bg)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '9vh 18px 24px',
      }}
    >
      <div
        className="palette-box"
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Command Palette' : 'Komut Paleti'}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 640,
          borderRadius: 'var(--radius-lg)',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-modal)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top Row */}
        <div
          className="palette-input-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-hairline)',
            background: 'var(--bg-surface)',
          }}
        >
          {editFrequent ? (
            <>
              <Pin size={16} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 15,
                    fontWeight: 700,
                    color: 'var(--ink-primary)',
                  }}
                >
                  {isEn ? 'Edit Frequent Apps' : 'Sık Kullanılanları Düzenle'}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  {isEn
                    ? 'Reorder, remove, or add apps shown at the top of Command Palette and Main Menu.'
                    : 'Komut paleti ve Ana Menü üstünde görünen uygulamaları sırala, çıkar veya ekle.'}
                </div>
              </div>
              {isCustomFrequent && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onSavePinnedApps(null)}
                  title={isEn ? 'Switch back to automatic usage ranking' : 'Otomatik kullanım sırasına dön'}
                >
                  <RotateCcw size={12} />
                  {isEn ? 'Auto' : 'Otomatik'}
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
                {isEn ? 'Done' : 'Bitti'}
              </button>
            </>
          ) : (
            <>
              <Search size={17} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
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
                placeholder={
                  isEn
                    ? 'Search frequent apps, commands, or profiles...'
                    : 'Sık kullanılan uygulama, komut veya profil ara...'
                }
                style={{
                  flex: 1,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--ink-primary)',
                  fontSize: 14.5,
                  fontFamily: 'var(--font-sans)',
                }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                  aria-label={isEn ? 'Clear search' : 'Aramayı temizle'}
                  style={{
                    border: 'none',
                    background: 'var(--hover-tint)',
                    color: 'var(--ink-secondary)',
                    width: 24,
                    height: 24,
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <X size={13} />
                </button>
              )}
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10.5,
                  color: 'var(--ink-muted)',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 999,
                  padding: '2px 8px',
                  flexShrink: 0,
                }}
              >
                ESC
              </kbd>
            </>
          )}
        </div>

        {/* Body: Either Inline Frequent Apps Editor OR Searchable Results List */}
        {editFrequent ? (
          <div
            style={{
              maxHeight: 'min(58vh, 460px)',
              overflowY: 'auto',
              padding: '12px 14px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                    color: 'var(--ink-muted)',
                  }}
                >
                  {isEn ? 'Current List' : 'Mevcut Liste'} · {frequentApps.length}/12
                </span>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {isCustomFrequent
                    ? isEn
                      ? 'Custom order'
                      : 'Özel sıra'
                    : isEn
                      ? 'Automatic by usage'
                      : 'Kullanıma göre otomatik'}
                </span>
              </div>

              {frequentApps.length === 0 ? (
                <div
                  style={{
                    padding: '16px 12px',
                    borderRadius: 12,
                    border: '1px dashed var(--border-strong)',
                    textAlign: 'center',
                    fontSize: 12.5,
                    color: 'var(--ink-muted)',
                  }}
                >
                  {isEn
                    ? 'No apps pinned yet. Pick apps below to add them.'
                    : 'Henüz uygulama eklenmedi. Aşağıdan ekleyebilirsin.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {frequentApps.map((app, idx) => (
                    <div
                      key={app.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '7px 10px',
                        borderRadius: 12,
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <span
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          background: 'var(--bg-inset)',
                          border: '1px solid var(--border-hairline)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {renderAppIcon(app)}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            color: 'var(--ink-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {app.name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {CATEGORY_I18N[lang][app.category]?.shortLabel || app.category}
                        </div>
                      </div>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 26, height: 26 }}
                          disabled={idx === 0}
                          title={isEn ? 'Move up' : 'Yukarı taşı'}
                          onClick={() => handleMoveFrequent(idx, -1)}
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 26, height: 26 }}
                          disabled={idx === frequentApps.length - 1}
                          title={isEn ? 'Move down' : 'Aşağı taşı'}
                          onClick={() => handleMoveFrequent(idx, 1)}
                        >
                          <ChevronDown size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 26, height: 26, color: 'var(--status-danger-ink)' }}
                          title={isEn ? 'Remove' : 'Listeden çıkar'}
                          onClick={() => handleRemoveFrequent(app.id)}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add App Picker */}
            <div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  color: 'var(--ink-muted)',
                  marginBottom: 8,
                }}
              >
                {isEn ? 'Add Application' : 'Uygulama Ekle'}
              </div>

              <div style={{ position: 'relative', marginBottom: 8 }}>
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--ink-muted)',
                  }}
                />
                <input
                  ref={addInputRef}
                  type="text"
                  className="text-input"
                  style={{ width: '100%', paddingLeft: 32, borderRadius: 999 }}
                  value={addAppQuery}
                  onChange={(e) => setAddAppQuery(e.target.value)}
                  placeholder={isEn ? 'Filter installed apps to pin...' : 'Eklemek istediğin uygulamayı ara...'}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {addableApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    disabled={frequentApps.length >= 12}
                    onClick={() => handleAddFrequent(app.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 10px',
                      borderRadius: 11,
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--bg-inset)',
                      color: 'var(--ink-primary)',
                      textAlign: 'left',
                      cursor: frequentApps.length >= 12 ? 'not-allowed' : 'pointer',
                      opacity: frequentApps.length >= 12 ? 0.5 : 1,
                    }}
                  >
                    {renderAppIcon(app)}
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 12.5,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {app.name}
                    </span>
                    <Plus size={13} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div
            id={listId}
            role="listbox"
            className="palette-list"
            style={{
              maxHeight: 'min(54vh, 430px)',
              overflowY: 'auto',
              padding: '8px',
            }}
          >
            {groupedResults.length === 0 ? (
              <div
                style={{
                  padding: '34px 16px',
                  textAlign: 'center',
                  color: 'var(--ink-muted)',
                  fontSize: 13,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Sparkles size={20} color="var(--ink-muted)" />
                <span>
                  {isEn
                    ? 'No matching command, profile, or app found.'
                    : 'Eşleşen komut, profil veya uygulama bulunamadı.'}
                </span>
              </div>
            ) : (
              groupedResults.map((section) => (
                <div key={section.id} style={{ marginBottom: 8 }}>
                  <div
                    className="palette-group-label"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 10.5,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.07em',
                      color: 'var(--ink-muted)',
                      padding: '6px 10px 4px',
                    }}
                  >
                    <span>{section.title}</span>
                    {section.id === 'frequent' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditFrequent(true);
                          requestAnimationFrame(() => addInputRef.current?.focus());
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 9px',
                          borderRadius: 999,
                          border: '1px solid var(--accent-primary-border)',
                          background: 'var(--accent-primary-dim)',
                          color: 'var(--accent-primary-hover)',
                          fontSize: 10.5,
                          fontWeight: 600,
                          textTransform: 'none',
                          letterSpacing: 0,
                          cursor: 'pointer',
                        }}
                      >
                        <Pencil size={10} />
                        {isEn ? 'Edit' : 'Düzenle'}
                      </button>
                    )}
                  </div>

                  {section.id === 'frequent' && section.items.length === 0 ? (
                    <div
                      style={{
                        padding: '10px 12px',
                        fontSize: 12,
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {isEn
                        ? 'Click Edit to pin your frequent apps here.'
                        : 'Sık kullandığın uygulamaları sabitlemek için Düzenle butonuna tıkla.'}
                    </div>
                  ) : (
                    section.items.map((item) => {
                      const idx = runningIndex++;
                      const isActive = idx === activeIndex;
                      const isPinned = item.appId ? frequentIdSet.has(item.appId) : false;
                      return (
                        <div
                          key={item.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            borderRadius: 11,
                            border: isActive
                              ? '1px solid var(--accent-primary-border)'
                              : '1px solid transparent',
                            background: isActive ? 'var(--accent-primary-dim)' : 'transparent',
                            paddingRight: item.appId ? 6 : 0,
                            transition: 'background 0.1s ease, border-color 0.1s ease',
                          }}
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
                            className={`palette-item${isActive ? ' active' : ''}`}
                            onClick={() => executeEntry(item)}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 11,
                              padding: '9px 11px',
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--ink-primary)',
                              textAlign: 'left',
                              cursor: 'pointer',
                            }}
                          >
                            <span
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 8,
                                background: 'var(--bg-inset)',
                                border: '1px solid var(--border-hairline)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {item.icon}
                            </span>

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 13.5,
                                  fontWeight: 600,
                                  color: 'var(--ink-primary)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {item.label}
                                </span>
                                {item.isFavorite && (
                                  <Star
                                    size={12}
                                    fill="var(--status-warn)"
                                    color="var(--status-warn)"
                                    style={{ flexShrink: 0 }}
                                  />
                                )}
                              </div>
                              {item.subtitle && (
                                <div
                                  style={{
                                    fontSize: 11.5,
                                    color: 'var(--ink-secondary)',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {item.subtitle}
                                </div>
                              )}
                            </div>

                            {item.badge && (
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  color: 'var(--ink-secondary)',
                                  background: 'var(--bg-inset)',
                                  border: '1px solid var(--border-hairline)',
                                  borderRadius: 999,
                                  padding: '2px 8px',
                                  flexShrink: 0,
                                }}
                              >
                                {item.badge}
                              </span>
                            )}

                            {isActive && (
                              <CornerDownLeft
                                size={13}
                                color="var(--accent-primary)"
                                style={{ flexShrink: 0 }}
                              />
                            )}
                          </button>

                          {item.appId && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{
                                width: 26,
                                height: 26,
                                flexShrink: 0,
                                color: isPinned ? 'var(--accent-primary)' : 'var(--ink-muted)',
                              }}
                              title={
                                isPinned
                                  ? isEn
                                    ? 'Remove from frequent apps'
                                    : 'Sık kullanılanlardan çıkar'
                                  : isEn
                                    ? 'Pin to frequent apps'
                                    : 'Sık kullanılanlara sabitle'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTogglePinApp(item.appId!);
                              }}
                            >
                              <Pin size={13} fill={isPinned ? 'currentColor' : 'none'} />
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

        {/* Footer Hints */}
        <div
          className="palette-footer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '9px 14px',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-inset)',
            fontSize: 11,
            color: 'var(--ink-muted)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                ↑↓
              </kbd>
              {isEn ? 'Navigate' : 'Gezin'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Enter
              </kbd>
              {isEn ? 'Run' : 'Çalıştır'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <kbd
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Esc
              </kbd>
              {editFrequent ? (isEn ? 'Back' : 'Geri') : isEn ? 'Close' : 'Kapat'}
            </span>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5 }}>
            {editFrequent
              ? `${frequentApps.length} / 12`
              : `${flatItems.length} ${isEn ? 'results' : 'sonuç'}`}
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
