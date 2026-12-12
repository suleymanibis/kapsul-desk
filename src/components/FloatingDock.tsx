import type { ReactNode } from 'react';
import {
  Activity,
  FolderTree,
  Grid2x2,
  Info,
  LayoutGrid,
  MonitorCog,
  Rocket,
  Settings,
  Trash2,
} from 'lucide-react';
import type { ActiveTab } from './TitleBar';
import { pickLang, useI18n } from '../i18n';

interface FloatingDockProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

export function FloatingDock({ activeTab, onSelectTab }: FloatingDockProps) {
  const { lang, t } = useI18n();
  if (activeTab === 'home') return null;

  const dockCopy = pickLang(lang, {
    tr: { nav: 'Hızlı Gezinme', mainMenu: 'Ana Menü', menu: 'Ana Menü' },
    en: { nav: 'Quick Navigation', mainMenu: 'Main Menu', menu: 'Menu' },
    de: { nav: 'Schnellnavigation', mainMenu: 'Hauptmenü', menu: 'Menü' },
    es: { nav: 'Navegación rápida', mainMenu: 'Menú principal', menu: 'Menú' },
    fr: { nav: 'Navigation rapide', mainMenu: 'Menu principal', menu: 'Menu' },
    pt: { nav: 'Navegação rápida', mainMenu: 'Menu principal', menu: 'Menu' },
  });

  const items: Array<{ id: Exclude<ActiveTab, 'home'>; label: string; icon: ReactNode }> = [
    { id: 'desktop', label: t('tabDesktop'), icon: <MonitorCog size={15} /> },
    { id: 'folder', label: t('tabFolder'), icon: <FolderTree size={15} /> },
    { id: 'apps', label: t('tabApps'), icon: <LayoutGrid size={15} /> },
    { id: 'cleaner', label: t('tabCleaner'), icon: <Trash2 size={15} /> },
    { id: 'startup', label: t('tabStartup'), icon: <Rocket size={15} /> },
    { id: 'usage', label: t('tabUsage'), icon: <Activity size={15} /> },
    { id: 'settings', label: t('tabSettings'), icon: <Settings size={15} /> },
    { id: 'about', label: t('tabAbout'), icon: <Info size={15} /> },
  ];

  return (
    <div className="floating-dock-wrap">
      <nav className="floating-dock" aria-label={dockCopy.nav}>
        <button
          type="button"
          className="dock-btn home-btn"
          title={dockCopy.mainMenu}
          onClick={() => onSelectTab('home')}
        >
          <Grid2x2 size={15} />
          <span className="dock-label">{dockCopy.menu}</span>
        </button>

        <span className="dock-divider" aria-hidden="true" />

        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            data-tour={`dock-${item.id}`}
            className={`dock-btn ${activeTab === item.id ? 'active' : ''}`}
            title={item.label}
            onClick={() => onSelectTab(item.id)}
          >
            {item.icon}
            <span className="dock-label">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
