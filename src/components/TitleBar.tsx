import { useEffect, useRef, useState } from 'react';
import { Minus, Search, Square, Copy, X } from 'lucide-react';

export type ActiveTab = 'apps' | 'desktop' | 'folder' | 'cleaner';

const TAB_LABELS: Record<ActiveTab, string> = {
  apps: 'Uygulamalar & Oyunlar',
  desktop: 'Masaüstü Düzenleyici',
  folder: 'Klasör Kategorile',
  cleaner: 'Gereksiz Temizleyici',
};

interface TitleBarProps {
  activeTab: ActiveTab;
  globalQuery: string;
  onGlobalQueryChange: (q: string) => void;
  onFocusSearch?: () => void;
}

export function TitleBar({ activeTab, globalQuery, onGlobalQueryChange, onFocusSearch }: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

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
        <span className="brand-title">KAPSÜL</span>
        <span className="brand-sep">/</span>
        <span className="brand-section">{TAB_LABELS[activeTab]}</span>
      </div>

      <div className="titlebar-search">
        <Search size={14} className="titlebar-search-icon" />
        <input
          ref={inputRef}
          type="text"
          value={globalQuery}
          onChange={(e) => onGlobalQueryChange(e.target.value)}
          placeholder="Uygulama, oyun veya yayıncı ara (örn. VS Code, Steam, Chrome)..."
        />
        <span className="titlebar-kbd">Ctrl K</span>
      </div>

      <div className="titlebar-controls">
        <button
          className="win-btn"
          title="Küçült"
          onClick={() => window.kapsul?.window.minimize()}
        >
          <Minus size={14} />
        </button>
        <button
          className="win-btn"
          title={isMaximized ? 'Önceki Boyut' : 'Ekranı Kapla'}
          onClick={() => window.kapsul?.window.maximize().then(setIsMaximized)}
        >
          {isMaximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          className="win-btn close"
          title="Kapat"
          onClick={() => window.kapsul?.window.close()}
        >
          <X size={15} />
        </button>
      </div>
    </header>
  );
}
