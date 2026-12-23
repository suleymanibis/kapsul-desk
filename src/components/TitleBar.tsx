import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Globe,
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
import {
  LANGUAGE_META,
  SUPPORTED_LANGUAGES,
  type AppTheme,
  type UndoRedoStatus,
  type UpdateState,
} from '@shared/types';
import { pickLang, useI18n } from '../i18n';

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
  onStartTour?: () => void;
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
  onStartTour,
}: TitleBarProps) {
  const { lang, setLang, t } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const mainMenuLabel = pickLang(lang, {
    tr: 'Ana Menü',
    en: 'Main Menu',
    de: 'Hauptmenü',
    es: 'Menú principal',
    fr: 'Menu principal',
    pt: 'Menu principal',
  });
  const tourLabel = pickLang(lang, {
    tr: 'Rehber Turu',
    en: 'Guided Tour',
    de: 'Geführte Tour',
    es: 'Guía rápida',
    fr: 'Visite guidée',
    pt: 'Tour guiado',
  });
  const redoLabel = pickLang(lang, {
    tr: 'Yinele',
    en: 'Redo',
    de: 'Wiederholen',
    es: 'Rehacer',
    fr: 'Rétablir',
    pt: 'Refazer',
  });

  const tabTitles: Record<ActiveTab, string> = {
    home: mainMenuLabel,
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
    if (!langMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    window.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [langMenuOpen]);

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
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-left" data-tauri-drag-region>
        <button
          type="button"
          className="brand-btn"
          onClick={onGoHome}
          title={mainMenuLabel}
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
              <span>{mainMenuLabel}</span>
            </button>
            <span className="brand-sep" data-tauri-drag-region>/</span>
            <span className="brand-section" data-tauri-drag-region>{tabTitles[activeTab]}</span>
          </>
        ) : (
          <>
            <span className="brand-sep" data-tauri-drag-region>/</span>
            <span className="brand-section" data-tauri-drag-region>{tabTitles.home}</span>
          </>
        )}
      </div>

      <button
        type="button"
        className="titlebar-search palette-trigger"
        data-tour="palette-trigger"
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

        {onStartTour && (
          <button
            type="button"
            className="theme-toggle-btn"
            style={{ padding: '0 8px' }}
            title={tourLabel}
            onClick={onStartTour}
          >
            <Compass size={13} />
          </button>
        )}

        {(onUndoAction || onRedoAction) && (
          <div className="lang-pill" style={{ gap: 2 }} data-tour="undo-controls">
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
                  ? `${t('undoBtn')} (Ctrl+Z): ${undoRedoStatus.nextUndoLabel}`
                  : `${t('undoBtn')} (Ctrl+Z)`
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
                  ? `${redoLabel} (Ctrl+Y): ${undoRedoStatus.nextRedoLabel}`
                  : `${redoLabel} (Ctrl+Y)`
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
          <span>{resolvedTheme === 'dark' ? t('themeLight') : t('themeDark')}</span>
        </button>

        <div className="lang-dropdown-wrap" ref={langMenuRef}>
          <button
            type="button"
            className="theme-toggle-btn lang-dropdown-trigger"
            title={t('secLanguage')}
            aria-expanded={langMenuOpen}
            aria-haspopup="listbox"
            onClick={() => setLangMenuOpen((v) => !v)}
          >
            <Globe size={12.5} />
            <span className="mono">{LANGUAGE_META[lang]?.code ?? 'EN'}</span>
            <ChevronDown size={11} />
          </button>
          {langMenuOpen && (
            <div className="lang-dropdown-menu" role="listbox" aria-label={t('secLanguage')}>
              {SUPPORTED_LANGUAGES.map((code) => {
                const meta = LANGUAGE_META[code];
                const active = lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`lang-dropdown-item ${active ? 'active' : ''}`}
                    onClick={() => {
                      setLang(code);
                      setLangMenuOpen(false);
                    }}
                  >
                    <span className="mono lang-code-tag">{meta.code}</span>
                    <span className="lang-native-name">{meta.nativeName}</span>
                    {active && <Check size={12} />}
                  </button>
                );
              })}
            </div>
          )}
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
