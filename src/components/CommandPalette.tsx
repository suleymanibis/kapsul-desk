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

  const isEn = lang !== 'tr';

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
        return a.name.localeCompare(b.name, lang !== 'tr' ? 'en-US' : 'tr-TR');
      })
      .slice(0, 18);
  }, [addAppQuery, apps, editFrequent, frequentIdSet, lang]);

  const actionEntries = useMemo<PaletteEntry[]>(() => {
    const nextThemeMeta =
      resolvedTheme === 'dark'
        ? isEn
          ? 'Light'
          : 'Açık'
        : isEn
          ? 'Dark'
          : 'Koyu';

    const quickItems: PaletteEntry[] = [
      {
        id: 'qa:organize-downloads',
        group: 'actions',
        label: isEn ? 'Organize Downloads' : "İndirilenler'i Düzenle",
        icon: <FolderTree size={14} />,
        keywords: 'organize downloads indirilenler duzenle klasor folder sort',
        onSelect: () => onQuickAction('organize-downloads'),
      },
      {
        id: 'qa:clean-temp',
        group: 'actions',
        label: isEn ? 'Clean Temp Files' : 'Geçici Dosyaları Temizle',
        icon: <Trash2 size={14} />,
        keywords: 'clean temp files gecici dosyalar temizle junk cache cop',
        onSelect: () => onQuickAction('clean-temp'),
      },
      {
        id: 'qa:new-desktop-group',
        group: 'actions',
        label: isEn ? 'Add Desktop Group' : 'Yeni Masaüstü Grubu Ekle',
        icon: <FolderPlus size={14} />,
        keywords: 'add new desktop group yeni masaustu grubu ekle fence kutu',
        onSelect: () => onQuickAction('new-desktop-group'),
      },
      {
        id: 'qa:check-winget',
        group: 'actions',
        label: isEn ? 'Check App Updates' : 'Uygulama Güncellemelerini Tara',
        icon: <ArrowUpCircle size={14} />,
        keywords: 'check app updates winget uygulama guncellemeleri tara yukselt',
        onSelect: () => onQuickAction('check-winget'),
      },
      {
        id: 'qa:open-startup',
        group: 'actions',
        label: isEn ? 'Open Startup Apps' : 'Başlangıç Uygulamalarını Aç',
        icon: <Rocket size={14} />,
        keywords: 'open startup apps baslangic uygulamalari boot acilis',
        onSelect: () => onQuickAction('open-startup'),
      },
      {
        id: 'qa:toggle-theme',
        group: 'actions',
        label: isEn ? 'Switch Theme' : 'Tema Değiştir',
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
        label: isEn ? 'Main Menu' : 'Ana Menü',
        icon: <Grid2x2 size={14} />,
        keywords: 'home main menu ana menu baslangic ekran hub',
        onSelect: () => onNavigate('home'),
      },
      {
        id: 'nav:desktop',
        group: 'actions',
        label: isEn ? 'Desktop Organizer' : 'Masaüstü Düzenleyici',
        icon: <MonitorCog size={14} />,
        keywords: 'desktop masaustu duzenleyici zones bolgeler groups',
        onSelect: () => onNavigate('desktop'),
      },
      {
        id: 'nav:folder',
        group: 'actions',
        label: isEn ? 'Folder Organizer' : 'Klasör Düzenleyici',
        icon: <FolderTree size={14} />,
        keywords: 'folder organizer categorizer klasor duzenleyici kategorileyici kurallar rules',
        onSelect: () => onNavigate('folder'),
      },
      {
        id: 'nav:apps',
        group: 'actions',
        label: isEn ? 'Apps & Games' : 'Uygulamalar ve Oyunlar',
        icon: <LayoutGrid size={14} />,
        keywords: 'apps catalog uygulamalar oyunlar games kaldir uninstall',
        onSelect: () => onNavigate('apps'),
      },
      {
        id: 'nav:cleaner',
        group: 'actions',
        label: isEn ? 'Cleaner & Disk' : 'Temizlik ve Disk',
        icon: <Trash2 size={14} />,
        keywords: 'cleaner disk analyzer temizleyici kopya duplicate node_modules',
        onSelect: () => onNavigate('cleaner'),
      },
      {
        id: 'nav:startup',
        group: 'actions',
        label: isEn ? 'Startup Manager' : 'Başlangıç',
        icon: <Rocket size={14} />,
        keywords: 'startup manager baslangic yoneticisi acilis boot',
        onSelect: () => onNavigate('startup'),
      },
      {
        id: 'nav:usage',
        group: 'actions',
        label: isEn ? 'System Health' : 'Sistem Sağlığı',
        icon: <Activity size={14} />,
        keywords: 'system health sistem sagligi usage telemetry kullanim ram cpu gpu',
        onSelect: () => onNavigate('usage'),
      },
      {
        id: 'nav:settings',
        group: 'actions',
        label: isEn ? 'Settings' : 'Ayarlar',
        icon: <Settings size={14} />,
        keywords: 'settings ayarlar dil language theme yedek backup',
        onSelect: () => onNavigate('settings'),
      },
      {
        id: 'nav:about',
        group: 'actions',
        label: isEn ? 'About Kapsül' : 'Hakkında',
        icon: <Info size={14} />,
        keywords: 'about hakkinda surum version bilgi',
        onSelect: () => onNavigate('about'),
      },
    ];

    return [...quickItems, ...navItems];
  }, [isEn, onNavigate, onQuickAction, resolvedTheme]);

  const profileEntries = useMemo<PaletteEntry[]>(() => {
    const groupItems: PaletteEntry[] = groupProfiles.map((profile) => {
      const count = profile.groups.length;
      return {
        id: `group-profile:${profile.id}`,
        group: 'profiles',
        label: profile.name,
        meta: isEn ? `Groups · ${count}` : `Grup · ${count} kutu`,
        icon: <LayoutGrid size={14} />,
        keywords: `${profile.name} grup group kapsul profile profil masaustu desktop fences`,
        onSelect: () => onApplyGroupProfile?.(profile.id),
      };
    });

    const zoneItems: PaletteEntry[] = profiles.map((profile) => ({
      id: `profile:${profile.id}`,
      group: 'profiles',
      label: profile.name,
      meta: isEn ? `Zones · ${profile.zones.length}` : `Bölge · ${profile.zones.length}`,
      icon: <Layers size={14} />,
      keywords: `${profile.name} ${profile.patternId} profile profil bolge zone masaustu desktop`,
      onSelect: () => onApplyProfile(profile.id),
    }));

    return [...groupItems, ...zoneItems];
  }, [groupProfiles, isEn, onApplyGroupProfile, onApplyProfile, profiles]);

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
        title: isEn ? 'Frequent Apps' : 'Sık Kullanılanlar',
        items: frequentEntries,
      });
      sections.push({
        id: 'actions',
        title: isEn ? 'Quick Actions' : 'Hızlı Eylemler',
        items: actionEntries.slice(0, 6),
      });
      if (profileEntries.length > 0) {
        sections.push({
          id: 'profiles',
          title: isEn ? 'Desktop Profiles' : 'Masaüstü Profilleri',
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
      .slice(0, 20)
      .map<PaletteEntry>(({ app, catMeta }) => ({
        id: `app:${app.id}`,
        group: 'apps',
        label: app.name,
        meta: app.isGame ? (isEn ? 'Game' : 'Oyun') : catMeta?.shortLabel,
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
        title: isEn ? 'Apps & Games' : 'Uygulamalar',
        items: matchedApps,
      });
    }
    if (matchedActions.length > 0) {
      sections.push({
        id: 'actions',
        title: isEn ? 'Commands' : 'Komutlar',
        items: matchedActions,
      });
    }
    if (matchedProfiles.length > 0) {
      sections.push({
        id: 'profiles',
        title: isEn ? 'Profiles' : 'Profiller',
        items: matchedProfiles,
      });
    }
    return sections;
  }, [actionEntries, apps, frequentApps, frequentIdSet, icons, isEn, lang, onLaunchApp, profileEntries, query]);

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
        aria-label={isEn ? 'Command Palette' : 'Komut Paleti'}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Input Header */}
        <div className="palette-input-row">
          {editFrequent ? (
            <>
              <Pin size={15} color="var(--ink-primary)" style={{ flexShrink: 0 }} />
              <span className="palette-edit-title">
                {isEn ? 'Frequent Apps' : 'Sık Kullanılanlar'}
                <span className="mono" style={{ opacity: 0.55, marginLeft: 6, fontSize: 11.5 }}>
                  {frequentApps.length}/12
                </span>
              </span>
              {isCustomFrequent && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onSavePinnedApps(null)}
                  title={isEn ? 'Reset to automatic order' : 'Otomatik sıraya dön'}
                >
                  <RotateCcw size={11} />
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
                placeholder={
                  isEn
                    ? 'Type an app, command, or profile...'
                    : 'Uygulama, komut veya profil ara...'
                }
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
                  aria-label={isEn ? 'Clear search' : 'Temizle'}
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
              <div className="palette-empty-box">
                {isEn
                  ? 'No apps pinned yet. Select apps below.'
                  : 'Henüz uygulama eklenmedi. Aşağıdan seç.'}
              </div>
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
                        title={isEn ? 'Move up' : 'Yukarı'}
                        aria-label={isEn ? `Move ${app.name} up` : `${app.name} yukarı taşı`}
                      >
                        <ChevronUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        disabled={idx === frequentApps.length - 1}
                        onClick={() => handleMoveFrequent(idx, 1)}
                        title={isEn ? 'Move down' : 'Aşağı'}
                        aria-label={isEn ? `Move ${app.name} down` : `${app.name} aşağı taşı`}
                      >
                        <ChevronDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        onClick={() => handleRemoveFrequent(app.id)}
                        title={isEn ? 'Remove' : 'Çıkar'}
                        aria-label={isEn ? `Remove ${app.name}` : `${app.name} çıkar`}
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
                  placeholder={isEn ? 'Add an installed app...' : 'Eklemek istediğin uygulamayı ara...'}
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
              <div className="palette-empty-box">
                {isEn ? 'No matching results.' : 'Eşleşen sonuç bulunamadı.'}
              </div>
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
                        {isEn ? 'Edit' : 'Düzenle'}
                      </button>
                    )}
                  </div>

                  {section.id === 'frequent' && section.items.length === 0 ? (
                    <div className="palette-section-hint">
                      {isEn
                        ? 'Click Edit to pin your frequent apps.'
                        : 'Sık kullanılanları sabitlemek için Düzenle’ye tıkla.'}
                    </div>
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
                              title={
                                isPinned
                                  ? isEn
                                    ? 'Unpin'
                                    : 'Sabitlemeyi kaldır'
                                  : isEn
                                    ? 'Pin to frequent'
                                    : 'Sık kullanılanlara sabitle'
                              }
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
              <kbd className="palette-kbd">↑↓</kbd> {isEn ? 'Move' : 'Gezin'}
            </span>
            <span>
              <kbd className="palette-kbd">↵</kbd> {isEn ? 'Open' : 'Aç'}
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
