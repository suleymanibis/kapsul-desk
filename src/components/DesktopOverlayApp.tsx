import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AppWindow,
  Check,
  CheckSquare,
  ChevronDown,
  CloudSun,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  KeyRound,
  Lock,
  Monitor,
  Palette,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { TodoWidgetBody, WeatherWidgetBody } from './DesktopGroupWidgets';
import type {
  ActiveWallpaperInfo,
  AppLanguage,
  DesktopGroupItem,
  DesktopGroupRect,
  DesktopGroupWindow,
  SystemDesktopIconId,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS } from '@shared/groupTemplates';
import {
  LAYOUT_EDGE_MARGIN,
  LAYOUT_GRID_SIZE,
  resolveGroupDragPosition,
  resolveGroupResize,
} from '@shared/groupLayoutEngine';

const HEADER_HEIGHT = 36;
const MIN_WIDTH = 220;
const MIN_HEIGHT = 150;
const COLLAPSE_ANIM_MS = 220;
const INTERNAL_DRAG_MIME = 'application/x-kapsul-group-item';

function SystemIconGlyph({ id }: { id: SystemDesktopIconId }) {
  switch (id) {
    case 'this-pc':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="18" rx="3" fill="url(#pcGrad)" stroke="#7dd3fc" strokeWidth="1.2" />
          <path d="M12 23h8l1.5 3.5h-11L12 23Z" fill="#94a3b8" />
          <rect x="9" y="26.5" width="14" height="1.8" rx="0.9" fill="#cbd5e1" />
          <defs>
            <linearGradient id="pcGrad" x1="3" y1="5" x2="29" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38bdf8" />
              <stop offset="1" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'recycle-bin':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M7 10h18l-1.8 17.5a2 2 0 0 1-2 1.8H10.8a2 2 0 0 1-2-1.8L7 10Z" fill="url(#binGrad)" stroke="#cbd5e1" strokeWidth="1.2" />
          <rect x="5" y="7" width="22" height="3" rx="1.5" fill="#e2e8f0" />
          <rect x="12" y="4.5" width="8" height="2.5" rx="1" fill="#94a3b8" />
          <path d="M12 14v10M16 14v10M20 14v10" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" opacity="0.85" />
          <defs>
            <linearGradient id="binGrad" x1="7" y1="10" x2="25" y2="29" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94a3b8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'control-panel':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="22" rx="3.5" fill="url(#cpGrad)" stroke="#93c5fd" strokeWidth="1.2" />
          <rect x="6" y="9" width="20" height="3.2" rx="1" fill="#e0f2fe" opacity="0.9" />
          <circle cx="11" cy="18.5" r="3" fill="#fbbf24" />
          <rect x="16.5" y="16" width="9" height="2" rx="1" fill="#e0f2fe" />
          <rect x="16.5" y="20" width="6.5" height="2" rx="1" fill="#bae6fd" />
          <defs>
            <linearGradient id="cpGrad" x1="3" y1="5" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0284c7" />
              <stop offset="1" stopColor="#1e3a8a" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'user-files':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M3 9a2.5 2.5 0 0 1 2.5-2.5h7l2.5 2.5h11.5A2.5 2.5 0 0 1 29 11.5v13A2.5 2.5 0 0 1 26.5 27h-21A2.5 2.5 0 0 1 3 24.5V9Z" fill="url(#ufGrad)" stroke="#fcd34d" strokeWidth="1.1" />
          <circle cx="16" cy="15.5" r="2.7" fill="#fef3c7" />
          <path d="M11.2 22.8c.7-2.4 2.6-3.6 4.8-3.6s4.1 1.2 4.8 3.6" stroke="#fef3c7" strokeWidth="1.8" strokeLinecap="round" />
          <defs>
            <linearGradient id="ufGrad" x1="3" y1="7" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#f59e0b" />
              <stop offset="1" stopColor="#b45309" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'network':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="11" fill="url(#netGrad)" stroke="#6ee7b7" strokeWidth="1.2" />
          <ellipse cx="16" cy="16" rx="5" ry="11" stroke="#d1fae5" strokeWidth="1.2" />
          <path d="M5.5 13h21M5.5 19h21" stroke="#d1fae5" strokeWidth="1.2" />
          <defs>
            <linearGradient id="netGrad" x1="5" y1="5" x2="27" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#10b981" />
              <stop offset="1" stopColor="#0f766e" />
            </linearGradient>
          </defs>
        </svg>
      );
  }
}

function parseHexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return [18, 20, 26];
  return [
    parseInt(m[1].slice(0, 2), 16),
    parseInt(m[1].slice(2, 4), 16),
    parseInt(m[1].slice(4, 6), 16),
  ];
}

function buildSolidFrostedStyle(solidHex: string, bgOpacity: number): CSSProperties {
  const [r, g, b] = parseHexRgb(solidHex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const clamped = Math.max(0.2, Math.min(0.92, bgOpacity));
  if (lum < 0.35) {
    const lr = Math.min(255, r + 34);
    const lg = Math.min(255, g + 36);
    const lb = Math.min(255, b + 44);
    const baseAlpha = Math.min(0.84, Math.max(0.42, clamped * 0.82)).toFixed(2);
    return {
      background: `radial-gradient(125% 110% at 12% 0%, rgba(255, 255, 255, 0.17) 0%, rgba(255, 255, 255, 0.04) 48%, rgba(0, 0, 0, 0.16) 100%), linear-gradient(155deg, rgba(${lr}, ${lg}, ${lb}, ${baseAlpha}) 0%, rgba(${Math.min(255, r + 14)}, ${Math.min(255, g + 16)}, ${Math.min(255, b + 22)}, ${baseAlpha}) 100%)`,
    };
  }
  if (lum < 0.72) {
    const tintAlpha = Math.min(0.62, Math.max(0.26, clamped * 0.58)).toFixed(2);
    return {
      background: `radial-gradient(125% 105% at 14% 0%, rgba(255, 255, 255, 0.24) 0%, rgba(${r}, ${g}, ${b}, 0.28) 50%, rgba(10, 12, 18, ${tintAlpha}) 100%), linear-gradient(160deg, rgba(${r}, ${g}, ${b}, 0.42) 0%, rgba(12, 14, 20, ${tintAlpha}) 100%)`,
    };
  }
  const darkAlpha = Math.min(0.76, Math.max(0.46, clamped * 0.72)).toFixed(2);
  return {
    background: `radial-gradient(125% 105% at 12% 0%, rgba(255, 255, 255, 0.24) 0%, rgba(28, 32, 40, ${darkAlpha}) 54%, rgba(14, 16, 22, ${Math.min(0.82, clamped * 0.8).toFixed(2)}) 100%)`,
  };
}

function readableHeaderAccent(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return '#d4d4d8';
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 85 ? '#d4d4d8' : `#${m[1]}`;
}

interface DragInteraction {
  kind: 'move' | 'resize';
  groupId: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  curX: number;
  curY: number;
  curW: number;
  curH: number;
}

interface ItemContextMenuState {
  groupId: string;
  item: DesktopGroupItem;
  x: number;
  y: number;
}

interface GroupContextMenuState {
  group: DesktopGroupWindow;
  x: number;
  y: number;
}

export function DesktopOverlayApp() {
  const [groups, setGroups] = useState<DesktopGroupWindow[]>([]);
  const groupsRef = useRef<DesktopGroupWindow[]>([]);
  groupsRef.current = groups;

  const [lang, setLang] = useState<AppLanguage>('tr');
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const gridSnapRef = useRef(true);
  gridSnapRef.current = gridSnapEnabled;
  const [gridOverlayVisible, setGridOverlayVisible] = useState(false);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const iconsRef = useRef<Record<string, string>>({});
  iconsRef.current = icons;

  const [interaction, setInteraction] = useState<DragInteraction | null>(null);
  const interactionRef = useRef<DragInteraction | null>(null);
  interactionRef.current = interaction;

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [styleOpenGroupId, setStyleOpenGroupId] = useState<string | null>(null);
  const [hexDrafts, setHexDrafts] = useState<Record<string, string>>({});
  const [pwdOpenGroupId, setPwdOpenGroupId] = useState<string | null>(null);
  const [pwdMode, setPwdMode] = useState<'set' | 'remove'>('set');
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdSecQuestion, setPwdSecQuestion] = useState('');
  const [pwdSecAnswer, setPwdSecAnswer] = useState('');
  const [pwdRecoveryNotice, setPwdRecoveryNotice] = useState<{ groupId: string; key: string } | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [unlockInputs, setUnlockInputs] = useState<Record<string, string>>({});
  const [unlockErrors, setUnlockErrors] = useState<Record<string, string>>({});
  const [recoverGroupId, setRecoverGroupId] = useState<string | null>(null);
  const [recoverMethod, setRecoverMethod] = useState<'recovery-key' | 'security-question'>('recovery-key');
  const [recoverSecret, setRecoverSecret] = useState('');
  const [recoverNewPwd, setRecoverNewPwd] = useState('');
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [wallpaperInfo, setWallpaperInfo] = useState<ActiveWallpaperInfo | null>(null);
  const [dropHighlightGroupId, setDropHighlightGroupId] = useState<string | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dropBeforeItemId, setDropBeforeItemId] = useState<string | null>(null);
  const [closingGroupIds, setClosingGroupIds] = useState<Set<string>>(new Set());
  const [removingItemIds, setRemovingItemIds] = useState<Set<string>>(new Set());
  const [itemMenu, setItemMenu] = useState<ItemContextMenuState | null>(null);
  const [groupMenu, setGroupMenu] = useState<GroupContextMenuState | null>(null);

  const internalDropHandledRef = useRef(false);
  const dragCancelledByKeyRef = useRef(false);

  // Global Ctrl+Z (Undo) and Ctrl+Y / Ctrl+Shift+Z (Redo) inside desktop overlay (never breaks text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void window.kapsul.actions.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void window.kapsul.actions.redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track Escape key during internal item drag so pressing Escape never ejects item to Desktop
  useEffect(() => {
    if (!draggingItemId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dragCancelledByKeyRef.current = true;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draggingItemId]);

  // Track previous rects so Win32 SetWindowRgn never clips roll-up or elastic reflow mid-animation
  const prevRectsRef = useRef<Map<string, DesktopGroupRect>>(new Map());
  const regionDelayTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('kapsul-overlay-mode');
    document.body.classList.add('kapsul-overlay-mode');
    return () => {
      document.documentElement.classList.remove('kapsul-overlay-mode');
      document.body.classList.remove('kapsul-overlay-mode');
    };
  }, []);

  const hydrateIcons = useCallback(async (list: DesktopGroupWindow[], forceRefresh = false) => {
    const req: Array<{ id: string; iconPath: string }> = [];
    for (const g of list) {
      for (const it of g.items) {
        if (
          it.storageMode !== 'system' &&
          !it.isDirectory &&
          it.currentPath &&
          (forceRefresh || !iconsRef.current[it.currentPath])
        ) {
          req.push({ id: it.currentPath, iconPath: it.currentPath });
        }
      }
    }
    if (req.length === 0) return;
    try {
      const map = await window.kapsul.apps.getIcons(req, forceRefresh);
      if (Object.keys(map).length > 0) {
        setIcons((prev) => ({ ...prev, ...map }));
      }
    } catch {
      // ignore icon lookup failure
    }
  }, []);

  const handleRefreshGroup = useCallback(async () => {
    const fresh = await window.kapsul.groups.refresh();
    setGroups(fresh);
    await hydrateIcons(fresh, true);
    window.kapsul.groups.getWallpaper?.(true).then(setWallpaperUrl).catch(() => {});
    window.kapsul.groups
      .getWallpaperInfo?.(true)
      .then((info) => {
        setWallpaperInfo(info);
        setWallpaperUrl(info.dataUrl);
      })
      .catch(() => {});
  }, [hydrateIcons]);

  useEffect(() => {
    void window.kapsul.groups.getState().then((st) => {
      setGroups(st.groups);
      void hydrateIcons(st.groups);
    });
    window.kapsul.groups.getWallpaper?.(true).then(setWallpaperUrl).catch(() => {});
    window.kapsul.groups
      .getWallpaperInfo?.(true)
      .then((info) => {
        setWallpaperInfo(info);
        setWallpaperUrl(info.dataUrl);
      })
      .catch(() => {});
    const unsubWallpaper = window.kapsul.groups.onWallpaperChanged?.((url) => {
      setWallpaperUrl(url);
    });
    const unsubWallpaperInfo = window.kapsul.groups.onWallpaperInfoChanged?.((info) => {
      setWallpaperInfo(info);
      setWallpaperUrl(info.dataUrl);
    });
    void window.kapsul.settings
      .get()
      .then((s) => {
        setLang(s.language);
        setGridSnapEnabled(s.desktopGroupsGridSnap !== false);
      })
      .catch(() => {});

    const unsubGroups = window.kapsul.groups.onChanged((st) => {
      setGroups(st.groups);
      void hydrateIcons(st.groups);
    });
    const unsubSettings = window.kapsul.settings.onChanged(() => {
      void window.kapsul.settings
        .get()
        .then((s) => {
          setLang(s.language);
          setGridSnapEnabled(s.desktopGroupsGridSnap !== false);
        })
        .catch(() => {});
    });
    return () => {
      unsubGroups();
      unsubSettings();
      unsubWallpaper?.();
      unsubWallpaperInfo?.();
    };
  }, [hydrateIcons]);

  const [viewport, setViewport] = useState(() => ({
    w: Math.max(400, window.innerWidth),
    h: Math.max(300, window.innerHeight),
    screenW: Math.max(window.innerWidth, window.screen?.width || window.innerWidth),
    screenH: Math.max(window.innerHeight, window.screen?.height || window.innerHeight),
    offsetX: Number.isFinite(window.screenX) ? window.screenX : 0,
    offsetY: Number.isFinite(window.screenY) ? window.screenY : 0,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({
        w: Math.max(400, window.innerWidth),
        h: Math.max(300, window.innerHeight),
        screenW: Math.max(window.innerWidth, window.screen?.width || window.innerWidth),
        screenH: Math.max(window.innerHeight, window.screen?.height || window.innerHeight),
        offsetX: Number.isFinite(window.screenX) ? window.screenX : 0,
        offsetY: Number.isFinite(window.screenY) ? window.screenY : 0,
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Clamp all group coordinates safely inside current viewport (and preview live resize reflow)
  const displayGroups = useMemo(() => {
    const maxW = viewport.w;
    const maxH = viewport.h;

    let working = groups;
    if (interaction) {
      if (interaction.kind === 'resize') {
        const resized = resolveGroupResize(
          groups,
          interaction.groupId,
          interaction.curW,
          interaction.curH,
          { width: maxW, height: maxH }
        );
        working = resized.groups;
      } else {
        working = groups.map((g) =>
          g.id === interaction.groupId
            ? {
                ...g,
                x: interaction.curX,
                y: interaction.curY,
              }
            : g
        );
      }
    }

    return working.map((raw) => {
      const clampedW = Math.min(raw.width, maxW - 16);
      const clampedH = Math.min(raw.height, maxH - 16);
      const effH = raw.collapsed ? HEADER_HEIGHT : clampedH;
      const clampedX = Math.max(4, Math.min(maxW - clampedW - 4, raw.x));
      const clampedY = Math.max(4, Math.min(maxH - effH - 4, raw.y));
      return { ...raw, x: clampedX, y: clampedY, width: clampedW, height: clampedH };
    });
  }, [groups, interaction, viewport]);

  // Transition-aware Win32 SetWindowRgn sync (unions prev + next rects during 220ms roll-up & reflow glide)
  useEffect(() => {
    if (interaction) return;
    if (regionDelayTimerRef.current !== null) {
      window.clearTimeout(regionDelayTimerRef.current);
      regionDelayTimerRef.current = null;
    }

    const buildRects = (): DesktopGroupRect[] => {
      const rects: DesktopGroupRect[] = displayGroups.map((g) => ({
        id: g.id,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.collapsed ? HEADER_HEIGHT : g.height,
        radius: 12,
      }));
      if (itemMenu) {
        rects.push({
          id: '__ctx_menu',
          x: itemMenu.x,
          y: itemMenu.y,
          width: 214,
          height: 132,
          radius: 10,
        });
      }
      if (groupMenu) {
        rects.push({
          id: '__grp_ctx_menu',
          x: groupMenu.x,
          y: groupMenu.y,
          width: 224,
          height: 264,
          radius: 10,
        });
      }
      return rects;
    };

    const nextRects = buildRects();
    const transitionRects: DesktopGroupRect[] = [];
    let needsAnimationUnion = false;

    for (const r of nextRects) {
      const prev = prevRectsRef.current.get(r.id);
      if (prev && (prev.x !== r.x || prev.y !== r.y || prev.height !== r.height || prev.width !== r.width)) {
        needsAnimationUnion = true;
        // Bounding union box covering full glide path from prev -> next
        const minX = Math.min(prev.x, r.x);
        const minY = Math.min(prev.y, r.y);
        const maxX = Math.max(prev.x + prev.width, r.x + r.width);
        const maxY = Math.max(prev.y + prev.height, r.y + r.height);
        transitionRects.push({
          id: r.id,
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
          radius: r.radius,
        });
      } else {
        transitionRects.push(r);
      }
    }

    const nextMap = new Map<string, DesktopGroupRect>();
    for (const r of nextRects) nextMap.set(r.id, r);
    prevRectsRef.current = nextMap;

    if (needsAnimationUnion) {
      window.kapsul.groups.syncRegions(transitionRects);
      regionDelayTimerRef.current = window.setTimeout(() => {
        regionDelayTimerRef.current = null;
        window.kapsul.groups.syncRegions(nextRects);
      }, COLLAPSE_ANIM_MS + 30);
    } else {
      window.kapsul.groups.syncRegions(nextRects);
    }

    return () => {
      if (regionDelayTimerRef.current !== null) {
        window.clearTimeout(regionDelayTimerRef.current);
        regionDelayTimerRef.current = null;
      }
    };
  }, [displayGroups, interaction, itemMenu, groupMenu]);

  // Close context menus on Escape or outside click
  useEffect(() => {
    if (!itemMenu && !groupMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setItemMenu(null);
        setGroupMenu(null);
      }
    };
    const onDown = () => {
      setItemMenu(null);
      setGroupMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [itemMenu, groupMenu]);

  // Pointer drag / resize lifecycle (reads groupsRef to avoid listener teardown mid-drag)
  useEffect(() => {
    if (!interaction) return;

    const onPointerMove = (e: PointerEvent) => {
      const cur = interactionRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.startClientX;
      const dy = e.clientY - cur.startClientY;
      const maxW = window.innerWidth;
      const maxH = window.innerHeight;

      if (cur.kind === 'move') {
        const useGrid = gridSnapRef.current && !e.altKey;
        setGridOverlayVisible(useGrid);
        const desiredX = Math.round(cur.origX + dx);
        const desiredY = Math.round(cur.origY + dy);
        const resolved = resolveGroupDragPosition(
          groupsRef.current,
          cur.groupId,
          desiredX,
          desiredY,
          { width: maxW, height: maxH },
          cur.curX,
          cur.curY,
          { gridSnap: useGrid }
        );
        setInteraction({ ...cur, curX: resolved.x, curY: resolved.y });
      } else {
        const useGrid = gridSnapRef.current && !e.altKey;
        setGridOverlayVisible(useGrid);
        const desiredW = Math.max(
          MIN_WIDTH,
          Math.min(maxW - cur.origX - 8, Math.round(cur.origW + dx))
        );
        const desiredH = Math.max(
          MIN_HEIGHT,
          Math.min(maxH - cur.origY - 8, Math.round(cur.origH + dy))
        );
        const resolved = resolveGroupResize(
          groupsRef.current,
          cur.groupId,
          desiredW,
          desiredH,
          { width: maxW, height: maxH },
          { gridSnap: useGrid }
        );
        setInteraction({ ...cur, curW: resolved.width, curH: resolved.height });
      }
    };

    const onPointerUp = () => {
      const cur = interactionRef.current;
      setInteraction(null);
      setGridOverlayVisible(false);
      if (!cur) return;
      const patch =
        cur.kind === 'move'
          ? { x: cur.curX, y: cur.curY }
          : { width: cur.curW, height: cur.curH };
      setGroups((prev) => {
        if (cur.kind === 'resize') {
          return resolveGroupResize(
            prev,
            cur.groupId,
            cur.curW,
            cur.curH,
            { width: window.innerWidth, height: window.innerHeight }
          ).groups;
        }
        return prev.map((g) =>
          g.id === cur.groupId
            ? { ...g, x: cur.curX, y: cur.curY, anchorX: cur.curX, anchorY: cur.curY }
            : g
        );
      });
      void window.kapsul.groups.update(cur.groupId, patch);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [Boolean(interaction)]);

  const startDragMove = (e: React.PointerEvent, group: DesktopGroupWindow) => {
    if (e.button !== 0 || group.locked || editingGroupId === group.id) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    setItemMenu(null);
    setGroupMenu(null);
    window.kapsul.groups.setInteractiveMode(true);
    setGridOverlayVisible(gridSnapRef.current && !e.altKey);
    setInteraction({
      kind: 'move',
      groupId: group.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: group.x,
      origY: group.y,
      origW: group.width,
      origH: group.height,
      curX: group.x,
      curY: group.y,
      curW: group.width,
      curH: group.height,
    });
  };

  const startResize = (e: React.PointerEvent, group: DesktopGroupWindow) => {
    if (e.button !== 0 || group.locked || group.collapsed) return;
    e.preventDefault();
    e.stopPropagation();
    setItemMenu(null);
    setGroupMenu(null);
    window.kapsul.groups.setInteractiveMode(true);
    setGridOverlayVisible(gridSnapRef.current && !e.altKey);
    setInteraction({
      kind: 'resize',
      groupId: group.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: group.x,
      origY: group.y,
      origW: group.width,
      origH: group.height,
      curX: group.x,
      curY: group.y,
      curW: group.width,
      curH: group.height,
    });
  };

  const beginRename = (group: DesktopGroupWindow) => {
    setGroupMenu(null);
    setItemMenu(null);
    setEditingGroupId(group.id);
    setEditingTitle(group.title);
    window.kapsul.groups.setFocusable(true);
  };

  const commitRename = async (group: DesktopGroupWindow) => {
    const clean = editingTitle.trim();
    setEditingGroupId(null);
    window.kapsul.groups.setFocusable(false);
    if (!clean || clean === group.title) return;
    await window.kapsul.groups.update(group.id, { title: clean });
  };

  const beginPasswordDrawer = (group: DesktopGroupWindow, mode: 'set' | 'remove') => {
    setGroupMenu(null);
    setItemMenu(null);
    setStyleOpenGroupId(null);
    setPwdOpenGroupId(group.id);
    setPwdMode(mode);
    setPwdCurrent('');
    setPwdNew('');
    setPwdSecQuestion(lang !== 'tr' ? 'What was the name of your first pet?' : 'İlk evcil hayvanının adı nedir?');
    setPwdSecAnswer('');
    setPwdError(null);
    if (group.collapsed) {
      void window.kapsul.groups.update(group.id, { collapsed: false });
    }
    window.kapsul.groups.setFocusable(true);
  };

  const closePasswordDrawer = () => {
    setPwdOpenGroupId(null);
    setPwdCurrent('');
    setPwdNew('');
    setPwdSecAnswer('');
    setPwdError(null);
    window.kapsul.groups.setFocusable(false);
  };

  const submitPasswordDrawer = async (group: DesktopGroupWindow) => {
    setPwdError(null);
    if (pwdMode === 'remove') {
      const res = await window.kapsul.groups.removePassword(group.id, pwdCurrent);
      if (!res.ok) {
        setPwdError(res.error || (lang !== 'tr' ? 'Incorrect password.' : 'Şifre hatalı.'));
        return;
      }
      closePasswordDrawer();
      return;
    }
    const res = await window.kapsul.groups.setPassword(
      group.id,
      pwdNew,
      group.passwordProtected ? pwdCurrent : undefined,
      pwdSecAnswer.trim() ? pwdSecQuestion.trim() : undefined,
      pwdSecAnswer.trim() || undefined
    );
    if (!res.ok) {
      setPwdError(res.error || (lang !== 'tr' ? 'Could not save password.' : 'Şifre kaydedilemedi.'));
      return;
    }
    if (res.recoveryKey) {
      setPwdRecoveryNotice({ groupId: group.id, key: res.recoveryKey });
    }
    closePasswordDrawer();
  };

  const submitRecoverGroup = async (group: DesktopGroupWindow) => {
    setRecoverError(null);
    if (!group.hasRecovery) {
      const res = await window.kapsul.groups.emergencyResetLegacy(group.id, recoverSecret);
      if (!res.ok) {
        setRecoverError(res.error || (lang !== 'tr' ? 'Group name does not match.' : 'Grup adı eşleşmiyor.'));
        return;
      }
      setRecoverGroupId(null);
      setRecoverSecret('');
      setRecoverNewPwd('');
      window.kapsul.groups.setFocusable(false);
      return;
    }
    const res = await window.kapsul.groups.recoverPassword({
      groupId: group.id,
      method: recoverMethod,
      secret: recoverSecret,
      newPassword: recoverNewPwd,
    });
    if (!res.ok) {
      setRecoverError(res.error || (lang !== 'tr' ? 'Verification failed.' : 'Doğrulama başarısız.'));
      return;
    }
    if (res.newRecoveryKey) {
      setPwdRecoveryNotice({ groupId: group.id, key: res.newRecoveryKey });
    }
    setRecoverGroupId(null);
    setRecoverSecret('');
    setRecoverNewPwd('');
    window.kapsul.groups.setFocusable(false);
  };

  const submitUnlockGroup = async (groupId: string) => {
    const attempt = (unlockInputs[groupId] || '').trim();
    if (!attempt) return;
    const res = await window.kapsul.groups.unlock(groupId, attempt);
    if (!res.ok) {
      setUnlockErrors((prev) => ({
        ...prev,
        [groupId]: res.error || (lang !== 'tr' ? 'Incorrect password.' : 'Şifre hatalı.'),
      }));
      return;
    }
    setUnlockInputs((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
    setUnlockErrors((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
    window.kapsul.groups.setFocusable(false);
  };

  const applyCustomHexColor = (groupId: string, raw: string) => {
    const clean = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    if (/^#[0-9a-f]{6}$/i.test(clean)) {
      void window.kapsul.groups.update(groupId, { color: clean });
    }
  };

  const animatedDeleteGroup = (groupId: string) => {
    const target = groupsRef.current.find((g) => g.id === groupId);
    if (target?.isPasswordLocked) return;
    setStyleOpenGroupId(null);
    setPwdOpenGroupId(null);
    setGroupMenu(null);
    setClosingGroupIds((prev) => new Set(prev).add(groupId));
    window.setTimeout(() => {
      void window.kapsul.groups.delete(groupId).finally(() => {
        setClosingGroupIds((prev) => {
          const next = new Set(prev);
          next.delete(groupId);
          return next;
        });
      });
    }, 170);
  };

  const animatedRemoveItem = (groupId: string, itemId: string) => {
    setItemMenu(null);
    setRemovingItemIds((prev) => new Set(prev).add(itemId));
    window.setTimeout(() => {
      void window.kapsul.groups.removeItem(groupId, itemId).finally(() => {
        setRemovingItemIds((prev) => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
      });
    }, 150);
  };

  const handleGroupDragOver = (e: React.DragEvent, groupId: string) => {
    const target = groupsRef.current.find((g) => g.id === groupId);
    if (target?.isPasswordLocked || target?.kind === 'todo' || target?.kind === 'weather') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(INTERNAL_DRAG_MIME) ? 'move' : 'copy';
    if (dropHighlightGroupId !== groupId) {
      setDropHighlightGroupId(groupId);
    }
  };

  const handleGroupDrop = async (e: React.DragEvent, groupId: string, targetIndex?: number) => {
    const target = groupsRef.current.find((g) => g.id === groupId);
    if (target?.isPasswordLocked || target?.kind === 'todo' || target?.kind === 'weather') return;
    e.preventDefault();
    e.stopPropagation();
    setDropHighlightGroupId(null);
    setDropBeforeItemId(null);
    setDraggingItemId(null);

    const internalRaw = e.dataTransfer.getData(INTERNAL_DRAG_MIME);
    if (internalRaw) {
      try {
        const parsed = JSON.parse(internalRaw) as { fromGroupId: string; itemId: string };
        if (parsed.fromGroupId && parsed.itemId) {
          internalDropHandledRef.current = true;
          await window.kapsul.groups.moveItem({
            fromGroupId: parsed.fromGroupId,
            toGroupId: groupId,
            itemId: parsed.itemId,
            targetIndex: targetIndex ?? 0,
          });
          return;
        }
      } catch {
        // fall through to OS file drop
      }
    }

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    const paths = files
      .map((f) => window.kapsul.groups.getPathForFile(f))
      .filter((p): p is string => Boolean(p && p.trim()));

    if (paths.length > 0) {
      await window.kapsul.groups.addItems(groupId, paths);
    }
  };

  const isEn = lang !== 'tr';

  return (
    <div
      className={`kapsul-overlay-stage ${interaction && gridOverlayVisible ? 'grid-active' : ''}`}
      style={
        interaction && gridOverlayVisible
          ? ({
              '--dg-grid-size': `${LAYOUT_GRID_SIZE}px`,
              '--dg-grid-origin': `${LAYOUT_EDGE_MARGIN}px`,
            } as CSSProperties)
          : undefined
      }
    >
      {displayGroups.map((group) => {
        const isEditing = editingGroupId === group.id;
        const isStyleOpen = styleOpenGroupId === group.id && !group.collapsed;
        const isPwdOpen = pwdOpenGroupId === group.id && !group.collapsed;
        const isDropTarget = dropHighlightGroupId === group.id;
        const isDragging = interaction?.groupId === group.id;
        const isClosing = closingGroupIds.has(group.id);
        const isVaultLocked = Boolean(group.isPasswordLocked);
        const isWidget = group.kind === 'todo' || group.kind === 'weather';
        const visibleCount =
          group.kind === 'todo'
            ? (group.todoItems ?? []).filter((t) => !t.completed).length
            : group.kind === 'weather'
              ? null
              : isVaultLocked
                ? (group.hiddenItemCount ?? 0)
                : group.items.length;
        const effectiveHeight = group.collapsed ? HEADER_HEIGHT : group.height;
        const useSmoothBlur = group.blurEnabled !== false;
        const isSolidBackground = Boolean(
          wallpaperInfo?.isSolidColor ||
            (!wallpaperUrl && !wallpaperInfo) ||
            (wallpaperUrl && wallpaperUrl.startsWith('data:image/svg+xml'))
        );
        const solidBgHex = wallpaperInfo?.solidColorHex || '#0b0c10';

        return (
          <section
            key={group.id}
            className={`dg-window ${useSmoothBlur ? 'has-blur' : ''} ${useSmoothBlur && isSolidBackground ? 'has-solid-blur' : ''} ${group.collapsed ? 'collapsed' : ''} ${group.locked ? 'locked' : ''} ${isDropTarget ? 'drop-active' : ''} ${isDragging ? 'dragging' : ''} ${isClosing ? 'closing' : ''} ${isStyleOpen || isPwdOpen ? 'has-drawer' : ''}`}
            style={
              {
                left: group.x,
                top: group.y,
                width: group.width,
                height: effectiveHeight,
                backgroundColor: useSmoothBlur
                  ? 'transparent'
                  : `rgba(10, 10, 12, ${group.bgOpacity})`,
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.34)',
                '--dg-accent': group.color,
              } as CSSProperties
            }
            onDragOver={(e) => handleGroupDragOver(e, group.id)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                if (dropHighlightGroupId === group.id) setDropHighlightGroupId(null);
                setDropBeforeItemId(null);
              }
            }}
            onDrop={(e) => void handleGroupDrop(e, group.id, 0)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setItemMenu(null);
              const mx = Math.min(window.innerWidth - 230, e.clientX);
              const my = Math.min(window.innerHeight - 270, e.clientY);
              setGroupMenu({ group, x: mx, y: my });
            }}
          >
            {/* Real wallpaper-backed blur OR luminosity-adaptive Acrylic frosted glass for solid backgrounds */}
            {useSmoothBlur && (
              <div className="dg-blur-layer" aria-hidden="true">
                {!isSolidBackground && wallpaperUrl ? (
                  <>
                    <img
                      src={wallpaperUrl}
                      alt=""
                      draggable={false}
                      style={{
                        left: -(group.x + viewport.offsetX),
                        top: -(group.y + viewport.offsetY),
                        width: viewport.screenW,
                        height: viewport.screenH,
                        objectFit: wallpaperInfo?.objectFit || 'cover',
                      }}
                    />
                    <div
                      className="dg-blur-tint"
                      style={{
                        backgroundColor: `rgba(10, 11, 15, ${Math.min(0.62, Math.max(0.16, group.bgOpacity * 0.52)).toFixed(2)})`,
                      }}
                    />
                  </>
                ) : (
                  <div
                    className="dg-blur-solid-glass"
                    style={buildSolidFrostedStyle(solidBgHex, group.bgOpacity)}
                  />
                )}
                <div className="dg-blur-grain" />
              </div>
            )}

            {/* Header Strip */}
            <header
              className="dg-header"
              style={{ cursor: group.locked ? 'default' : 'grab' }}
              onPointerDown={(e) => startDragMove(e, group)}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest('button, input')) return;
                void window.kapsul.groups.update(group.id, { collapsed: !group.collapsed });
              }}
            >
              {group.kind === 'todo' ? (
                <CheckSquare
                  size={12}
                  color={readableHeaderAccent(group.color)}
                  style={{ flexShrink: 0 }}
                />
              ) : group.kind === 'weather' ? (
                <CloudSun
                  size={12.5}
                  color={readableHeaderAccent(group.color)}
                  style={{ flexShrink: 0 }}
                />
              ) : (
                <span className="dg-accent-dot" style={{ background: group.color }} />
              )}

              {group.passwordProtected && (
                <span
                  className="dg-vault-chip"
                  title={
                    isVaultLocked
                      ? isEn
                        ? 'Password locked'
                        : 'Şifre ile kilitli'
                      : isEn
                        ? 'Private vault unlocked'
                        : 'Gizli grup açık'
                  }
                >
                  {isVaultLocked ? <Lock size={10} /> : <Shield size={10} />}
                </span>
              )}

              {isEditing ? (
                <div className="dg-title-edit">
                  <input
                    className="dg-title-input"
                    value={editingTitle}
                    autoFocus
                    maxLength={48}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(group);
                      if (e.key === 'Escape') {
                        setEditingGroupId(null);
                        window.kapsul.groups.setFocusable(false);
                      }
                    }}
                    onBlur={() => void commitRename(group)}
                  />
                  <button
                    type="button"
                    className="dg-icon-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void commitRename(group)}
                    title="OK"
                  >
                    <Check size={12} />
                  </button>
                </div>
              ) : (
                <span
                  className="dg-title"
                  title={group.title}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    beginRename(group);
                  }}
                >
                  {group.title}
                </span>
              )}

              {visibleCount !== null && <span className="dg-count">{visibleCount}</span>}

              <div className="dg-actions">
                {group.passwordProtected && !isVaultLocked && (
                  <button
                    type="button"
                    className="dg-icon-btn active"
                    title={isEn ? 'Lock private group' : 'Gizli grubu kilitle'}
                    onClick={() => {
                      setStyleOpenGroupId(null);
                      setPwdOpenGroupId(null);
                      void window.kapsul.groups.lock(group.id);
                    }}
                  >
                    <Lock size={11.5} />
                  </button>
                )}
                <button
                  type="button"
                  className={`dg-icon-btn ${isStyleOpen ? 'active' : ''}`}
                  title={isEn ? 'Color & Opacity' : 'Renk ve Şeffaflık'}
                  onClick={() => {
                    setPwdOpenGroupId(null);
                    if (group.collapsed) {
                      void window.kapsul.groups.update(group.id, { collapsed: false });
                      setStyleOpenGroupId(group.id);
                    } else {
                      setStyleOpenGroupId(isStyleOpen ? null : group.id);
                    }
                  }}
                >
                  <Palette size={11.5} />
                </button>
                <button
                  type="button"
                  className={`dg-icon-btn ${group.locked ? 'active' : ''}`}
                  title={
                    group.locked
                      ? isEn
                        ? 'Unpin position & size'
                        : 'Konum sabitlemeyi kaldır'
                      : isEn
                        ? 'Pin position & size'
                        : 'Konum ve boyutu sabitle'
                  }
                  onClick={() => void window.kapsul.groups.update(group.id, { locked: !group.locked })}
                >
                  {group.locked ? <Pin size={11.5} /> : <PinOff size={11.5} />}
                </button>
                <button
                  type="button"
                  className="dg-icon-btn"
                  title={
                    group.collapsed
                      ? isEn
                        ? 'Expand group'
                        : 'Pencereyi aç'
                      : isEn
                        ? 'Collapse to header'
                        : 'Başlığa katla'
                  }
                  onClick={() => {
                    setStyleOpenGroupId(null);
                    setPwdOpenGroupId(null);
                    void window.kapsul.groups.update(group.id, { collapsed: !group.collapsed });
                  }}
                >
                  <ChevronDown
                    size={13}
                    className={`dg-chevron ${group.collapsed ? '' : 'expanded'}`}
                  />
                </button>
              </div>
            </header>

            {/* Inline Style & Custom Color Drawer */}
            {isStyleOpen && (
              <div className="dg-style-bar">
                <div className="dg-swatch-row">
                  {DESKTOP_GROUP_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`dg-swatch ${group.color.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                      style={{ background: hex }}
                      onClick={() => {
                        setHexDrafts((prev) => {
                          const next = { ...prev };
                          delete next[group.id];
                          return next;
                        });
                        void window.kapsul.groups.update(group.id, { color: hex });
                      }}
                      title={hex}
                    />
                  ))}
                  <div className="dg-custom-color-wrap">
                    <label
                      className="dg-color-picker-btn"
                      title={isEn ? 'Choose any color' : 'İstediğin rengi seç'}
                    >
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(group.color) ? group.color : '#6b8cae'}
                        onPointerDown={() => window.kapsul.groups.setFocusable(true)}
                        onBlur={() => window.kapsul.groups.setFocusable(false)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGroups((prev) =>
                            prev.map((g) => (g.id === group.id ? { ...g, color: val } : g))
                          );
                          setHexDrafts((prev) => ({ ...prev, [group.id]: val }));
                          void window.kapsul.groups.update(group.id, { color: val });
                        }}
                      />
                    </label>
                    <input
                      className="dg-hex-input"
                      value={hexDrafts[group.id] ?? group.color}
                      maxLength={7}
                      onFocus={() => window.kapsul.groups.setFocusable(true)}
                      onChange={(e) => {
                        const v = e.target.value;
                        setHexDrafts((prev) => ({ ...prev, [group.id]: v }));
                        if (/^#[0-9a-f]{6}$/i.test(v.trim())) {
                          void window.kapsul.groups.update(group.id, { color: v.trim() });
                        }
                      }}
                      onBlur={() => {
                        const draft = hexDrafts[group.id];
                        if (draft) applyCustomHexColor(group.id, draft);
                        setHexDrafts((prev) => {
                          const next = { ...prev };
                          delete next[group.id];
                          return next;
                        });
                        window.kapsul.groups.setFocusable(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                    />
                  </div>
                </div>
                <div className="dg-opacity-row">
                  <span>{isEn ? 'Opacity' : 'Şeffaflık'}</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.95}
                    step={0.05}
                    value={group.bgOpacity}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setGroups((prev) =>
                        prev.map((g) => (g.id === group.id ? { ...g, bgOpacity: val } : g))
                      );
                    }}
                    onPointerUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                    onKeyUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                    onBlur={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                  />
                  <span className="mono">{Math.round(group.bgOpacity * 100)}%</span>
                  <button
                    type="button"
                    className={`dg-icon-btn ${useSmoothBlur ? 'active' : ''}`}
                    title={isEn ? 'Toggle smooth blur' : 'Yumuşak bulanıklığı aç/kapat'}
                    onClick={() =>
                      void window.kapsul.groups.update(group.id, { blurEnabled: !useSmoothBlur })
                    }
                  >
                    <Sparkles size={11.5} />
                  </button>
                  {!isVaultLocked && !isWidget && (
                    <button
                      type="button"
                      className="dg-icon-btn"
                      title={
                        group.passwordProtected
                          ? isEn
                            ? 'Manage password'
                            : 'Şifreyi yönet'
                          : isEn
                            ? 'Protect with password'
                            : 'Şifre ekle'
                      }
                      onClick={() => beginPasswordDrawer(group, 'set')}
                    >
                      <KeyRound size={12} />
                    </button>
                  )}
                  {!isVaultLocked && (
                    <button
                      type="button"
                      className="dg-delete-btn"
                      title={
                        isEn
                          ? 'Delete group (restores all icons to Desktop)'
                          : 'Grubu sil (tüm ikonlar masaüstüne geri döner)'
                      }
                      onClick={() => animatedDeleteGroup(group.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Inline Password Setup / Remove Drawer */}
            {isPwdOpen && (
              <div className="dg-pwd-drawer">
                {group.passwordProtected && (
                  <div className="dg-pwd-row">
                    <input
                      type="password"
                      className="dg-pwd-input"
                      placeholder={isEn ? 'Current password' : 'Mevcut şifre'}
                      value={pwdCurrent}
                      autoFocus
                      onChange={(e) => setPwdCurrent(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') closePasswordDrawer();
                        if (e.key === 'Enter' && pwdMode === 'remove') void submitPasswordDrawer(group);
                      }}
                    />
                  </div>
                )}
                {pwdMode === 'set' && (
                  <>
                    <div className="dg-pwd-row">
                      <input
                        type="password"
                        className="dg-pwd-input"
                        placeholder={
                          group.passwordProtected
                            ? isEn
                              ? 'New password (min 3)'
                              : 'Yeni şifre (en az 3)'
                            : isEn
                              ? 'Set password (min 3)'
                              : 'Şifre belirle (en az 3)'
                        }
                        value={pwdNew}
                        autoFocus={!group.passwordProtected}
                        onChange={(e) => setPwdNew(e.target.value)}
                      />
                    </div>
                    <div className="dg-pwd-row">
                      <input
                        className="dg-pwd-input"
                        placeholder={isEn ? 'Security answer (optional)' : 'Güvenlik sorusu cevabı (opsiyonel)'}
                        title={pwdSecQuestion}
                        value={pwdSecAnswer}
                        onChange={(e) => setPwdSecAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') closePasswordDrawer();
                          if (e.key === 'Enter') void submitPasswordDrawer(group);
                        }}
                      />
                    </div>
                  </>
                )}
                <div className="dg-pwd-row">
                  <button
                    type="button"
                    className="dg-pwd-btn"
                    onClick={() => void submitPasswordDrawer(group)}
                  >
                    {pwdMode === 'remove'
                      ? isEn
                        ? 'Remove'
                        : 'Kaldır'
                      : isEn
                        ? 'Save'
                        : 'Kaydet'}
                  </button>
                  {group.passwordProtected && pwdMode === 'set' && (
                    <button
                      type="button"
                      className="dg-pwd-btn ghost"
                      onClick={() => {
                        setPwdMode('remove');
                        setPwdError(null);
                      }}
                    >
                      {isEn ? 'Remove Lock' : 'Şifreyi Kaldır'}
                    </button>
                  )}
                  <button type="button" className="dg-pwd-btn ghost" onClick={closePasswordDrawer}>
                    {isEn ? 'Cancel' : 'İptal'}
                  </button>
                </div>
                {pwdError && <div className="dg-pwd-error">{pwdError}</div>}
              </div>
            )}

            {/* One-Time Recovery Key Banner */}
            {pwdRecoveryNotice && pwdRecoveryNotice.groupId === group.id && !group.collapsed && (
              <div className="dg-pwd-drawer">
                <div style={{ fontSize: 10.5, color: '#e4e4e7', fontWeight: 600 }}>
                  {isEn ? 'Save your recovery key:' : 'Kurtarma anahtarını kaydet:'}
                </div>
                <div className="dg-pwd-row">
                  <code className="dg-recovery-code">{pwdRecoveryNotice.key}</code>
                  <button
                    type="button"
                    className="dg-pwd-btn"
                    onClick={() => void navigator.clipboard.writeText(pwdRecoveryNotice.key)}
                    title={isEn ? 'Copy' : 'Kopyala'}
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    className="dg-pwd-btn ghost"
                    onClick={() => setPwdRecoveryNotice(null)}
                  >
                    OK
                  </button>
                </div>
              </div>
            )}

            {/* Icon Grid Body, Widget Body, OR Private Vault Lock Screen */}
            <div className={`dg-body ${group.collapsed ? 'collapsed' : ''}`}>
              {group.kind === 'todo' ? (
                <TodoWidgetBody group={group} lang={lang} />
              ) : group.kind === 'weather' ? (
                <WeatherWidgetBody group={group} lang={lang} />
              ) : isVaultLocked ? (
                <div className="dg-locked-vault">
                  {recoverGroupId === group.id ? (
                    <>
                      <div className="dg-locked-meta" style={{ fontWeight: 600, color: '#f4f4f5' }}>
                        {isEn ? 'Password Recovery' : 'Şifre Kurtarma'}
                      </div>
                      {group.hasRecovery ? (
                        <>
                          <div className="dg-todo-tabs" style={{ width: '100%' }}>
                            <button
                              type="button"
                              className={`dg-todo-tab ${recoverMethod === 'recovery-key' ? 'active' : ''}`}
                              onClick={() => {
                                setRecoverMethod('recovery-key');
                                setRecoverSecret('');
                                setRecoverError(null);
                              }}
                            >
                              {isEn ? 'Key' : 'Anahtar'}
                            </button>
                            {group.securityQuestion && (
                              <button
                                type="button"
                                className={`dg-todo-tab ${recoverMethod === 'security-question' ? 'active' : ''}`}
                                onClick={() => {
                                  setRecoverMethod('security-question');
                                  setRecoverSecret('');
                                  setRecoverError(null);
                                }}
                              >
                                {isEn ? 'Question' : 'Soru'}
                              </button>
                            )}
                          </div>
                          {recoverMethod === 'security-question' && group.securityQuestion && (
                            <div className="dg-locked-meta">{group.securityQuestion}</div>
                          )}
                          <input
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={
                              recoverMethod === 'recovery-key'
                                ? 'KPS-XXXX-XXXX-XXXX'
                                : isEn
                                  ? 'Security answer'
                                  : 'Cevap'
                            }
                            value={recoverSecret}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverSecret(e.target.value)}
                          />
                          <input
                            type="password"
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={isEn ? 'New password' : 'Yeni şifre'}
                            value={recoverNewPwd}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverNewPwd(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitRecoverGroup(group);
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <div className="dg-locked-meta">
                            {isEn
                              ? `Type "${group.title}" to unlock & restore items:`
                              : `Kilidi sıfırlamak için "${group.title}" yaz:`}
                          </div>
                          <input
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={group.title}
                            value={recoverSecret}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverSecret(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitRecoverGroup(group);
                            }}
                          />
                        </>
                      )}
                      <div className="dg-pwd-row" style={{ width: '100%' }}>
                        <button
                          type="button"
                          className="dg-pwd-btn"
                          style={{ flex: 1 }}
                          onClick={() => void submitRecoverGroup(group)}
                        >
                          {isEn ? 'Reset' : 'Sıfırla'}
                        </button>
                        <button
                          type="button"
                          className="dg-pwd-btn ghost"
                          onClick={() => {
                            setRecoverGroupId(null);
                            setRecoverError(null);
                            window.kapsul.groups.setFocusable(false);
                          }}
                        >
                          {isEn ? 'Back' : 'Geri'}
                        </button>
                      </div>
                      {recoverError && <div className="dg-pwd-error">{recoverError}</div>}
                    </>
                  ) : (
                    <>
                      <div className="dg-locked-icon">
                        <Lock size={16} />
                      </div>
                      <div className="dg-locked-meta">
                        {isEn
                          ? `Protected · ${visibleCount} hidden item${visibleCount === 1 ? '' : 's'}`
                          : `Şifre korumalı · ${visibleCount} gizli öğe`}
                      </div>
                      <div className="dg-locked-form">
                        <input
                          type="password"
                          className="dg-pwd-input"
                          placeholder={isEn ? 'Enter password...' : 'Şifreyi gir...'}
                          value={unlockInputs[group.id] || ''}
                          onFocus={() => window.kapsul.groups.setFocusable(true)}
                          onBlur={() => window.kapsul.groups.setFocusable(false)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUnlockInputs((prev) => ({ ...prev, [group.id]: val }));
                            if (unlockErrors[group.id]) {
                              setUnlockErrors((prev) => {
                                const next = { ...prev };
                                delete next[group.id];
                                return next;
                              });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void submitUnlockGroup(group.id);
                          }}
                        />
                        <button
                          type="button"
                          className="dg-pwd-btn"
                          onClick={() => void submitUnlockGroup(group.id)}
                        >
                          {isEn ? 'Unlock' : 'Aç'}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="dg-forgot-link"
                        onClick={() => {
                          setRecoverGroupId(group.id);
                          setRecoverMethod('recovery-key');
                          setRecoverSecret('');
                          setRecoverNewPwd('');
                          setRecoverError(null);
                          window.kapsul.groups.setFocusable(true);
                        }}
                      >
                        {isEn ? 'Forgot password?' : 'Şifremi unuttum?'}
                      </button>
                      {unlockErrors[group.id] && (
                        <div className="dg-pwd-error">{unlockErrors[group.id]}</div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
                  {isDropTarget && !group.collapsed && (
                    <div className="dg-drop-pill">
                      <Upload size={11} />
                      <span>{isEn ? 'Drop to add into slot #1' : '1. sıraya eklemek için bırak'}</span>
                    </div>
                  )}

                  {group.items.length === 0 ? (
                    <div className="dg-empty">
                      <Upload size={16} style={{ opacity: 0.65 }} />
                      <span>
                        {isEn
                          ? 'Drag apps, files or folders here'
                          : 'Uygulama, dosya veya klasör sürükleyip bırak'}
                      </span>
                    </div>
                  ) : (
                    <div className="dg-grid">
                      {group.items.map((item, idx) => {
                        const iconSrc = icons[item.currentPath];
                        const isItemDragging = draggingItemId === item.id;
                        const isDropBefore = dropBeforeItemId === item.id && draggingItemId !== item.id;
                        const isRemoving = removingItemIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`dg-item ${isItemDragging ? 'dragging-item' : ''} ${isDropBefore ? 'drop-before' : ''} ${isRemoving ? 'removing' : ''}`}
                            draggable
                            title={item.name}
                            onDragStart={(e) => {
                              internalDropHandledRef.current = false;
                              dragCancelledByKeyRef.current = false;
                              setDraggingItemId(item.id);
                              e.dataTransfer.setData(
                                INTERNAL_DRAG_MIME,
                                JSON.stringify({ fromGroupId: group.id, itemId: item.id })
                              );
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              const wasHandledInGroup = internalDropHandledRef.current;
                              const wasCancelled = dragCancelledByKeyRef.current;
                              setDraggingItemId(null);
                              setDropBeforeItemId(null);
                              setDropHighlightGroupId(null);
                              if (!wasHandledInGroup && !wasCancelled) {
                                void window.kapsul.groups.dropOutToDesktop(group.id, item.id);
                              }
                            }}
                            onDragOver={(e) => {
                              if (e.dataTransfer.types.includes(INTERNAL_DRAG_MIME)) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (dropBeforeItemId !== item.id) setDropBeforeItemId(item.id);
                                if (dropHighlightGroupId !== group.id) setDropHighlightGroupId(group.id);
                              }
                            }}
                            onDrop={(e) => void handleGroupDrop(e, group.id, idx)}
                            onDoubleClick={() => void window.kapsul.groups.openItem(item.currentPath)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setGroupMenu(null);
                              const mx = Math.min(window.innerWidth - 210, e.clientX);
                              const my = Math.min(window.innerHeight - 138, e.clientY);
                              setItemMenu({ groupId: group.id, item, x: mx, y: my });
                            }}
                          >
                            <div className="dg-item-glyph">
                              {item.storageMode === 'system' && item.systemIconId ? (
                                <SystemIconGlyph id={item.systemIconId} />
                              ) : iconSrc ? (
                                <img src={iconSrc} alt="" draggable={false} />
                              ) : item.isDirectory ? (
                                <Folder size={26} color="#c49a5c" />
                              ) : (
                                <AppWindow size={24} color="#a1a1aa" />
                              )}
                            </div>
                            <span className="dg-item-label">{item.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Resize Grip */}
            {!group.locked && !group.collapsed && (
              <div
                className="dg-resize-handle"
                title={isEn ? 'Resize' : 'Boyutlandır'}
                onPointerDown={(e) => startResize(e, group)}
              />
            )}
          </section>
        );
      })}

      {/* Group Right-Click Context Menu */}
      {groupMenu && (
        <div
          className="dg-ctx-menu"
          style={{ left: groupMenu.x, top: groupMenu.y, width: 220 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setGroupMenu(null);
              void handleRefreshGroup();
            }}
          >
            <RefreshCw size={12} />
            {isEn ? 'Refresh Icons' : 'Yenile'}
          </button>
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              beginRename(target);
            }}
          >
            <Pencil size={12} />
            {isEn ? 'Rename Group' : 'İsimlendir'}
          </button>
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const target = groupMenu.group;
                if (target.passwordProtected) {
                  setGroupMenu(null);
                  void window.kapsul.groups.lock(target.id);
                } else {
                  beginPasswordDrawer(target, 'set');
                }
              }}
            >
              {groupMenu.group.passwordProtected ? <Lock size={12} /> : <KeyRound size={12} />}
              {groupMenu.group.passwordProtected
                ? isEn
                  ? 'Lock Private Group'
                  : 'Gizli Grubu Kilitle'
                : isEn
                  ? 'Protect with Password'
                  : 'Şifre Ekle'}
            </button>
          )}
          {groupMenu.group.passwordProtected && !groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              onClick={() => beginPasswordDrawer(groupMenu.group, 'remove')}
            >
              <ShieldOff size={12} />
              {isEn ? 'Remove Password' : 'Şifreyi Kaldır'}
            </button>
          )}
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const targetId = groupMenu.group.id;
                setGroupMenu(null);
                void window.kapsul.groups.addSystemIcons(targetId);
              }}
            >
              <Monitor size={12} />
              {isEn ? 'Pull System Icons Here' : 'Sistem İkonlarını Buraya Al'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              void window.kapsul.groups.update(target.id, { locked: !target.locked });
            }}
          >
            {groupMenu.group.locked ? <PinOff size={12} /> : <Pin size={12} />}
            {groupMenu.group.locked
              ? isEn
                ? 'Unpin Position'
                : 'Konum Sabitlemeyi Kaldır'
              : isEn
                ? 'Pin Position'
                : 'Konumu Sabitle'}
          </button>
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              void window.kapsul.groups.update(target.id, { collapsed: !target.collapsed });
            }}
          >
            <ChevronDown size={12} className={`dg-chevron ${groupMenu.group.collapsed ? '' : 'expanded'}`} />
            {groupMenu.group.collapsed
              ? isEn
                ? 'Expand Group'
                : 'Pencereyi Aç'
              : isEn
                ? 'Collapse to Header'
                : 'Başlığa Katla'}
          </button>
          {!groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              className="danger"
              onClick={() => animatedDeleteGroup(groupMenu.group.id)}
            >
              <Trash2 size={12} />
              {isEn ? 'Remove Group (Restore Icons)' : 'Grubu Kaldır (İkonları Geri Koy)'}
            </button>
          )}
        </div>
      )}

      {/* Item Right-Click Context Menu */}
      {itemMenu && (
        <div
          className="dg-ctx-menu"
          style={{ left: itemMenu.x, top: itemMenu.y, width: 200 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const target = itemMenu.item.currentPath;
              setItemMenu(null);
              void window.kapsul.groups.openItem(target);
            }}
          >
            <ExternalLink size={12} />
            {isEn ? 'Open' : 'Aç'}
          </button>
          {itemMenu.item.storageMode !== 'system' && (
            <button
              type="button"
              onClick={() => {
                const target = itemMenu.item.currentPath;
                setItemMenu(null);
                void window.kapsul.groups.showItemInFolder(target);
              }}
            >
              <FolderOpen size={12} />
              {isEn ? 'Show in Folder' : 'Klasörde Göster'}
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => animatedRemoveItem(itemMenu.groupId, itemMenu.item.id)}
          >
            <RotateCcw size={12} />
            {itemMenu.item.storageMode === 'vaulted' || itemMenu.item.storageMode === 'system'
              ? isEn
                ? 'Return to Desktop'
                : 'Masaüstüne Geri Koy'
              : isEn
                ? 'Remove from Group'
                : 'Gruptan Kaldır'}
          </button>
        </div>
      )}
    </div>
  );
}
