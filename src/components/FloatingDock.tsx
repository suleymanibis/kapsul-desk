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
import { useI18n } from '../i18n';

interface FloatingDockProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

export function FloatingDock({ activeTab, onSelectTab }: FloatingDockProps) {
  const { lang, t } = useI18n();
  if (activeTab === 'home') return null;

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
      <nav className="floating-dock" aria-label={lang === 'en' ? 'Quick Navigation' : 'Hızlı Gezinme'}>
        <button
          type="button"
          className="dock-btn home-btn"
          title={lang === 'en' ? 'Main Menu' : 'Ana Menü'}
          onClick={() => onSelectTab('home')}
        >
          <Grid2x2 size={15} />
          <span className="dock-label">{lang === 'en' ? 'Menu' : 'Ana Menü'}</span>
        </button>

        <span className="dock-divider" aria-hidden="true" />

        {items.map((item) => (
          <button
            key={item.id}
            type="button"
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
