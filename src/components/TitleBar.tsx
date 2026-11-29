import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Minus, RefreshCw, Search, Square, Copy, X } from 'lucide-react';
import type { UpdateState } from '@shared/types';
import { useI18n } from '../i18n';

export type ActiveTab =
  | 'apps'
  | 'desktop'
  | 'folder'
  | 'cleaner'
  | 'startup'
  | 'usage'
  | 'settings'
  | 'about';

interface TitleBarProps {
  activeTab: ActiveTab;
  globalQuery: string;
  onGlobalQueryChange: (q: string) => void;
  onFocusSearch?: () => void;
  updateState?: UpdateState | null;
  onOpenUpdateModal?: () => void;
}

export function TitleBar({
  activeTab,
  globalQuery,
  onGlobalQueryChange,
  onFocusSearch,
  updateState,
  onOpenUpdateModal,
}: TitleBarProps) {
  const { lang, setLang, t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const tabTitles: Record<ActiveTab, string> = {
    apps: t('titleApps'),
    desktop: t('titleDesktop'),
    folder: t('titleFolder'),
    cleaner: t('titleCleaner'),
    startup: t('titleStartup'),
    usage: t('titleUsage'),
    settings: t('titleSettings'),
    about: t('titleAbout'),
  };

  useEffect(() => {
    window.kapsul?.window.isMaximized().then(setIsMaximized).catch(() => {});
    const unsub = window.kapsul?.window.onMaximizedChange(setIsMaximized);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        onFocusSearch?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsub?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onFocusSearch]);

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <div className="brand-mark">K</div>
        <span className="brand-title">{t('appBrand')}</span>
        <span className="brand-sep">/</span>
        <span className="brand-section">{tabTitles[activeTab]}</span>
      </div>

      <div className="titlebar-search">
        <Search size={14} className="titlebar-search-icon" />
        <input
          ref={inputRef}
          type="text"
          value={globalQuery}
          onChange={(e) => onGlobalQueryChange(e.target.value)}
          placeholder={t('searchPlaceholder')}
        />
        <span className="titlebar-kbd">Ctrl K</span>
      </div>

      <div className="titlebar-right">
        {updateState?.release &&
          (updateState.status === 'downloading' ||
            updateState.status === 'downloaded' ||
            updateState.status === 'installing' ||
            (updateState.status === 'available' &&
              updateState.skippedVersion !== updateState.release.version)) && (
            <button
              className={`update-title-pill ${updateState.status === 'downloaded' ? 'ready' : ''}`}
              onClick={onOpenUpdateModal}
              title={t('updateBannerTitle')}
            >
              {updateState.status === 'downloaded' ? (
                <CheckCircle2 size={13} />
              ) : updateState.status === 'downloading' || updateState.status === 'installing' ? (
                <RefreshCw size={12} className="spin" />
              ) : (
                <ArrowUpCircle size={13} />
              )}
              <span>
                {updateState.status === 'downloading'
                  ? `${t('updateDownloadingPill')} ${updateState.percent}%`
                  : updateState.status === 'downloaded'
                    ? `${t('updateReadyPill')} v${updateState.release.version}`
                    : `${t('updateAvailablePill')} v${updateState.release.version}`}
              </span>
            </button>
          )}

        <div className="lang-pill" title={t('secLanguage')}>
          <button
            className={lang === 'tr' ? 'active' : ''}
            onClick={() => setLang('tr')}
          >
            TR
          </button>
          <button
            className={lang === 'en' ? 'active' : ''}
            onClick={() => setLang('en')}
          >
            EN
          </button>
        </div>

        <div className="titlebar-controls">
          <button
            className="win-btn"
            title={t('winMinimize')}
            onClick={() => window.kapsul?.window.minimize()}
          >
            <Minus size={14} />
          </button>
          <button
            className="win-btn"
            title={isMaximized ? t('winRestore') : t('winMaximize')}
            onClick={() => window.kapsul?.window.maximize().then(setIsMaximized)}
          >
            {isMaximized ? <Copy size={12} /> : <Square size={12} />}
          </button>
          <button
            className="win-btn close"
            title={t('winClose')}
            onClick={() => window.kapsul?.window.close()}
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}
