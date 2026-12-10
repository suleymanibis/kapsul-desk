import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpCircle,
  CheckCircle2,
  Copy,
  Minus,
  Moon,
  Redo2,
  RefreshCw,
  Search,
  Square,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import type { AppTheme, UndoRedoStatus, UpdateState } from '@shared/types';
import { useI18n } from '../i18n';

export type ActiveTab =
  | 'home'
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
  onGoHome: () => void;
  onOpenPalette: () => void;
  updateState?: UpdateState | null;
  onOpenUpdateModal?: () => void;
  resolvedTheme: 'dark' | 'light';
  onToggleTheme: (next: AppTheme) => void;
  undoRedoStatus?: UndoRedoStatus;
  onUndoAction?: () => void;
  onRedoAction?: () => void;
}

export function TitleBar({
  activeTab,
  onGoHome,
  onOpenPalette,
  updateState,
  onOpenUpdateModal,
  resolvedTheme,
  onToggleTheme,
  undoRedoStatus,
  onUndoAction,
  onRedoAction,
}: TitleBarProps) {
  const { lang, setLang, t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);

  const tabTitles: Record<ActiveTab, string> = {
    home: lang === 'en' ? 'Main Menu' : 'Ana Menü',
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
        onOpenPalette();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsub?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenPalette]);

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <button
          type="button"
          className="brand-btn"
          onClick={onGoHome}
          title={lang === 'en' ? 'Main Menu' : 'Ana Menü'}
        >
          <div className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.95" />
              <rect x="13" y="3" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="3" y="13" width="8" height="8" rx="2.5" fill="currentColor" opacity="0.65" />
              <rect x="13" y="13" width="8" height="8" rx="4" fill="currentColor" />
            </svg>
          </div>
          <span className="brand-title">{t('appBrand')}</span>
        </button>
        {activeTab !== 'home' ? (
          <>
            <button
              type="button"
              className="titlebar-home-pill"
              onClick={onGoHome}
            >
              <ArrowLeft size={13} />
              <span>{lang === 'en' ? 'Main Menu' : 'Ana Menü'}</span>
            </button>
            <span className="brand-sep">/</span>
            <span className="brand-section">{tabTitles[activeTab]}</span>
          </>
        ) : (
          <>
            <span className="brand-sep">/</span>
            <span className="brand-section">{tabTitles.home}</span>
          </>
        )}
      </div>

      <button
        type="button"
        className="titlebar-search palette-trigger"
        onClick={onOpenPalette}
        style={{
          display: 'flex',
          alignItems: 'center',
          height: 34,
          padding: '0 66px 0 36px',
          borderRadius: 999,
          border: '1px solid var(--border-hairline)',
          background: 'var(--bg-inset)',
          color: 'var(--ink-muted)',
          fontSize: 12.5,
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <Search size={14} className="titlebar-search-icon" />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t('searchPlaceholder')}
        </span>
        <span className="titlebar-kbd">Ctrl K</span>
      </button>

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

        {(onUndoAction || onRedoAction) && (
          <div className="lang-pill" style={{ gap: 2 }}>
            <button
              type="button"
              disabled={!undoRedoStatus?.canUndo}
              onClick={onUndoAction}
              style={{
                opacity: undoRedoStatus?.canUndo ? 1 : 0.35,
                cursor: undoRedoStatus?.canUndo ? 'pointer' : 'default',
                padding: '0 7px',
              }}
              title={
                undoRedoStatus?.nextUndoLabel
                  ? `${lang === 'en' ? 'Undo' : 'Geri Al'} (Ctrl+Z): ${undoRedoStatus.nextUndoLabel}`
                  : `${lang === 'en' ? 'Undo' : 'Geri Al'} (Ctrl+Z)`
              }
            >
              <Undo2 size={12.5} />
            </button>
            <button
              type="button"
              disabled={!undoRedoStatus?.canRedo}
              onClick={onRedoAction}
              style={{
                opacity: undoRedoStatus?.canRedo ? 1 : 0.35,
                cursor: undoRedoStatus?.canRedo ? 'pointer' : 'default',
                padding: '0 7px',
              }}
              title={
                undoRedoStatus?.nextRedoLabel
                  ? `${lang === 'en' ? 'Redo' : 'Yinele'} (Ctrl+Y): ${undoRedoStatus.nextRedoLabel}`
                  : `${lang === 'en' ? 'Redo' : 'Yinele'} (Ctrl+Y)`
              }
            >
              <Redo2 size={12.5} />
            </button>
          </div>
        )}

        <button
          type="button"
          className="theme-toggle-btn"
          title={resolvedTheme === 'dark' ? t('switchToLightTitle') : t('switchToDarkTitle')}
          onClick={() => onToggleTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        >
          {resolvedTheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          <span>
            {resolvedTheme === 'dark'
              ? lang === 'en'
                ? 'Light'
                : 'Açık'
              : lang === 'en'
                ? 'Dark'
                : 'Koyu'}
          </span>
        </button>

        <div className="lang-pill" title={t('secLanguage')}>
          <button
            type="button"
            className={lang === 'tr' ? 'active' : ''}
            onClick={() => setLang('tr')}
          >
            TR
          </button>
          <button
            type="button"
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
