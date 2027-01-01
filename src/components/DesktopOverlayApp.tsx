import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AppWindow,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  CloudSun,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Monitor,
  Paintbrush,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { TodoWidgetBody, WeatherWidgetBody } from './DesktopGroupWidgets';
import { GroupHeaderIconGlyph } from './GroupHeaderIconGlyph';
import { SystemIconGlyph } from './SystemIconGlyph';
import { getLocaleTag } from '../i18n/localeTag';
import type {
  ActiveWallpaperInfo,
  AppLanguage,
  DesktopGroupItem,
  DesktopGroupRect,
  DesktopGroupWindow,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS } from '@shared/groupTemplates';
import {
  computeGroupSurfaceVisuals,
  resolveGroupAppearance,
  sortDesktopGroupItems,
} from '@shared/groupAppearance';
import {
  LAYOUT_EDGE_MARGIN,
  LAYOUT_GRID_SIZE,
  resolveGroupDragPosition,
  resolveGroupResize,
} from '@shared/groupLayoutEngine';
import {
  COLLAPSE_ANIM_MS,
  HEADER_HEIGHT,
  ITEM_DRAG_THRESHOLD_PX,
  MIN_HEIGHT,
  MIN_WIDTH,
  OVERLAY_UI as UI,
  SORT_CYCLE_ORDER,
} from './overlay/overlayI18n';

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

interface ItemDragState {
  fromGroupId: string;
  item: DesktopGroupItem;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  active: boolean;
  targetGroupId: string | null;
  targetGroupTitle: string | null;
  overAnyGroup: boolean;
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
  const ui = UI[lang];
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
  const [itemDrag, setItemDrag] = useState<ItemDragState | null>(null);
  const itemDragRef = useRef<ItemDragState | null>(null);
  itemDragRef.current = itemDrag;
  const [dropSlot, setDropSlot] = useState<{ groupId: string; index: number; isExternal?: boolean } | null>(null);
  const [closingGroupIds, setClosingGroupIds] = useState<Set<string>>(new Set());
  const [removingItemIds, setRemovingItemIds] = useState<Set<string>>(new Set());
  const [itemMenu, setItemMenu] = useState<ItemContextMenuState | null>(null);
  const [groupMenu, setGroupMenu] = useState<GroupContextMenuState | null>(null);
  const [workAreaHint, setWorkAreaHint] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const suppressClickUntilRef = useRef(0);
  const dragCaptureRef = useRef<{ el: HTMLElement; pointerId: number } | null>(null);
  const nativeDragPathsRef = useRef<string[]>([]);
  const colorCommitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (colorCommitTimerRef.current !== null) {
        window.clearTimeout(colorCommitTimerRef.current);
      }
    };
  }, []);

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
        void window.kapsul.actions.undo().catch(() => {});
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void window.kapsul.actions.redo().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track previous rects so Win32 SetWindowRgn never clips roll-up or elastic reflow mid-animation
  const prevRectsRef = useRef<Map<string, DesktopGroupRect>>(new Map());
  const regionDelayTimerRef = useRef<number | null>(null);
  const displayGroupsRef = useRef<DesktopGroupWindow[]>([]);

  // Native Tauri v2 OS drag-and-drop bridge for adding Windows Explorer / Desktop files into Desktop Groups
  useEffect(() => {
    const sub = window.kapsul?.groups?.onNativeFileDrop;
    if (!sub) return;
    return sub((ev) => {
      if (ev.type === 'leave') {
        nativeDragPathsRef.current = [];
        setDropHighlightGroupId(null);
        setDropSlot(null);
        return;
      }
      if (ev.type === 'enter' && ev.paths.length > 0) {
        nativeDragPathsRef.current = ev.paths;
      }
      const dpr = window.devicePixelRatio || 1;
      const dipX = ev.x / dpr;
      const dipY = ev.y / dpr;
      const rendered = displayGroupsRef.current;
      let hit: DesktopGroupWindow | undefined;
      for (let i = rendered.length - 1; i >= 0; i--) {
        const g = rendered[i];
        if (g.kind === 'todo' || g.kind === 'weather' || g.isPasswordLocked) continue;
        const effH = g.collapsed ? HEADER_HEIGHT : g.height;
        if (dipX >= g.x && dipX <= g.x + g.width && dipY >= g.y && dipY <= g.y + effH) {
          hit = g;
          break;
        }
      }
      if (!hit) {
        for (let i = rendered.length - 1; i >= 0; i--) {
          const g = rendered[i];
          if (g.kind === 'todo' || g.kind === 'weather' || g.isPasswordLocked) continue;
          const effH = g.collapsed ? HEADER_HEIGHT : g.height;
          if (
            dipX >= g.x - 4 &&
            dipX <= g.x + g.width + 4 &&
            dipY >= g.y - 4 &&
            dipY <= g.y + effH + 4
          ) {
            hit = g;
            break;
          }
        }
      }
      if (ev.type === 'enter' || ev.type === 'over') {
        setDropHighlightGroupId(hit?.id ?? null);
        setDropSlot(hit ? { groupId: hit.id, index: 0, isExternal: true } : null);
        return;
      }
      const droppedPaths = ev.paths.length > 0 ? ev.paths : nativeDragPathsRef.current;
      nativeDragPathsRef.current = [];
      setDropHighlightGroupId(null);
      setDropSlot(null);
      if (hit && droppedPaths.length > 0) {
        void window.kapsul.groups.addItems(hit.id, droppedPaths).catch(() => {});
      }
    });
  }, []);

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
      if (st.workArea) setWorkAreaHint(st.workArea);
      void hydrateIcons(st.groups);
    });
    window.kapsul.groups
      .getWallpaperInfo?.(false)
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
      if (st.workArea) setWorkAreaHint(st.workArea);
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
    const syncViewport = () => {
      const nextW = Math.max(400, window.innerWidth, workAreaHint?.width ?? 0);
      const nextH = Math.max(300, window.innerHeight, workAreaHint?.height ?? 0);
      setViewport({
        w: nextW,
        h: nextH,
        screenW: Math.max(nextW, window.screen?.width || nextW),
        screenH: Math.max(nextH, window.screen?.height || nextH),
        offsetX: workAreaHint?.x ?? (Number.isFinite(window.screenX) ? window.screenX : 0),
        offsetY: workAreaHint?.y ?? (Number.isFinite(window.screenY) ? window.screenY : 0),
      });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);

    // Watch dynamic DPI scale changes (100% <-> 125% <-> 150% <-> 200%)
    let disposed = false;
    let activeMq: MediaQueryList | null = null;
    let activeOnDpr: (() => void) | null = null;
    const detachDprListener = () => {
      if (activeMq && activeOnDpr) {
        activeMq.removeEventListener('change', activeOnDpr);
      }
      activeMq = null;
      activeOnDpr = null;
    };
    const attachDprListener = () => {
      if (disposed) return;
      detachDprListener();
      const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      const onDpr = () => {
        if (disposed) return;
        syncViewport();
        attachDprListener();
      };
      activeMq = mq;
      activeOnDpr = onDpr;
      mq.addEventListener('change', onDpr, { once: true });
    };
    if (typeof window.matchMedia === 'function') {
      attachDprListener();
    }

    return () => {
      disposed = true;
      detachDprListener();
      window.removeEventListener('resize', syncViewport);
    };
  }, [workAreaHint]);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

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
          { width: maxW, height: maxH },
          { gridSnap: false }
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

  displayGroupsRef.current = displayGroups;

  const isItemDraggingActive = Boolean(itemDrag?.active);

  // Transition-aware Win32 SetWindowRgn sync (unions prev + next rects during 220ms roll-up & reflow glide)
  useEffect(() => {
    if (interaction || isItemDraggingActive) return;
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
        radius: resolveGroupAppearance(g).cornerRadius,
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
          width: 236,
          height: 382,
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
  }, [displayGroups, interaction, isItemDraggingActive, itemMenu, groupMenu]);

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
      const maxW = Math.max(window.innerWidth, viewportRef.current.w);
      const maxH = Math.max(window.innerHeight, viewportRef.current.h);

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
            {
              width: Math.max(window.innerWidth, viewportRef.current.w),
              height: Math.max(window.innerHeight, viewportRef.current.h),
            },
            { gridSnap: false }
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
    window.addEventListener('blur', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onPointerUp);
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
    setPwdSecQuestion(ui.defaultSecQuestion);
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
        setPwdError(res.error || ui.incorrectPassword);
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
      setPwdError(res.error || ui.couldNotSavePassword);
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
        setRecoverError(res.error || ui.groupNameMismatch);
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
      setRecoverError(res.error || ui.verificationFailed);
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
        [groupId]: res.error || ui.incorrectPassword,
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

  const computePointerDropTarget = useCallback(
    (
      clientX: number,
      clientY: number
    ): {
      overAnyGroup: boolean;
      targetGroup: DesktopGroupWindow | null;
      targetIndex: number | null;
    } => {
      const list = displayGroupsRef.current;
      let anyHit: DesktopGroupWindow | null = null;
      for (let i = list.length - 1; i >= 0; i--) {
        const g = list[i];
        const effH = g.collapsed ? HEADER_HEIGHT : g.height;
        if (clientX >= g.x && clientX <= g.x + g.width && clientY >= g.y && clientY <= g.y + effH) {
          anyHit = g;
          break;
        }
      }
      if (!anyHit) {
        return { overAnyGroup: false, targetGroup: null, targetIndex: null };
      }
      if (anyHit.kind === 'todo' || anyHit.kind === 'weather' || anyHit.isPasswordLocked) {
        return { overAnyGroup: true, targetGroup: null, targetIndex: null };
      }
      if (anyHit.collapsed || anyHit.items.length === 0) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }

      const escapedId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(anyHit.id)
          : anyHit.id.replace(/["\\]/g, '\\$&');
      const sectionEl = document.querySelector<HTMLElement>(
        `section.dg-window[data-group-id="${escapedId}"]`
      );
      if (!sectionEl) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: anyHit.items.length };
      }
      const itemEls = Array.from(
        sectionEl.querySelectorAll<HTMLElement>('.dg-item[data-item-index]')
      );
      if (itemEls.length === 0) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }

      const appearance = resolveGroupAppearance(anyHit);
      const isList = appearance.viewMode === 'list';

      for (let i = 0; i < itemEls.length; i++) {
        const rect = itemEls[i].getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const insertAfter = isList
            ? clientY > rect.top + rect.height / 2
            : clientX > rect.left + rect.width / 2;
          return {
            overAnyGroup: true,
            targetGroup: anyHit,
            targetIndex: insertAfter ? i + 1 : i,
          };
        }
      }

      if (isList) {
        for (let i = 0; i < itemEls.length; i++) {
          const rect = itemEls[i].getBoundingClientRect();
          if (clientY < rect.top + rect.height / 2) {
            return { overAnyGroup: true, targetGroup: anyHit, targetIndex: i };
          }
        }
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: itemEls.length };
      }

      let firstRowTop = Infinity;
      const rowEntries: Array<{ idx: number; rect: DOMRect }> = [];
      for (let i = 0; i < itemEls.length; i++) {
        const rect = itemEls[i].getBoundingClientRect();
        if (rect.top < firstRowTop) firstRowTop = rect.top;
        if (clientY >= rect.top - 8 && clientY <= rect.bottom + 8) {
          rowEntries.push({ idx: i, rect });
        }
      }
      if (rowEntries.length > 0) {
        for (const entry of rowEntries) {
          if (clientX < entry.rect.left + entry.rect.width / 2) {
            return { overAnyGroup: true, targetGroup: anyHit, targetIndex: entry.idx };
          }
        }
        return {
          overAnyGroup: true,
          targetGroup: anyHit,
          targetIndex: rowEntries[rowEntries.length - 1].idx + 1,
        };
      }
      if (clientY < firstRowTop) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }
      return { overAnyGroup: true, targetGroup: anyHit, targetIndex: itemEls.length };
    },
    []
  );

  // Pointer-based internal item drag-and-drop (works seamlessly alongside Tauri v2's native
  // Windows OLE IDropTarget, which disables WebView2 HTML5 draggable drops).
  useEffect(() => {
    if (!itemDrag) return;

    const clearItemDrag = () => {
      if (dragCaptureRef.current) {
        try {
          dragCaptureRef.current.el.releasePointerCapture(dragCaptureRef.current.pointerId);
        } catch {
          // ignore if capture was already released
        }
        dragCaptureRef.current = null;
      }
      itemDragRef.current = null;
      setItemDrag(null);
      setDraggingItemId(null);
      setDropHighlightGroupId(null);
      setDropSlot(null);
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      if (!cur) return;
      if (!cur.active) {
        const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
        if (dist < ITEM_DRAG_THRESHOLD_PX) return;
        setDraggingItemId(cur.item.id);
        window.kapsul.groups.setInteractiveMode(true);
        if (dragCaptureRef.current) {
          try {
            dragCaptureRef.current.el.setPointerCapture(dragCaptureRef.current.pointerId);
          } catch {
            // ignore if pointer capture is unavailable
          }
        }
      }

      const hit = computePointerDropTarget(e.clientX, e.clientY);
      if (hit.targetGroup && hit.targetIndex !== null) {
        setDropHighlightGroupId(hit.targetGroup.id);
        setDropSlot({
          groupId: hit.targetGroup.id,
          index: hit.targetIndex,
          isExternal: false,
        });
      } else {
        setDropHighlightGroupId(null);
        setDropSlot(null);
      }

      const next: ItemDragState = {
        ...cur,
        active: true,
        curX: e.clientX,
        curY: e.clientY,
        targetGroupId: hit.targetGroup?.id ?? null,
        targetGroupTitle: hit.targetGroup?.title ?? null,
        overAnyGroup: hit.overAnyGroup,
      };
      itemDragRef.current = next;
      setItemDrag(next);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && itemDragRef.current) {
        e.preventDefault();
        clearItemDrag();
      }
    };

    const onPointerCancel = () => {
      clearItemDrag();
    };

    const onPointerUp = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      clearItemDrag();
      if (!cur || !cur.active) return;

      suppressClickUntilRef.current = Date.now() + 250;
      const hit = computePointerDropTarget(e.clientX, e.clientY);

      if (hit.targetGroup) {
        const targetGroup = hit.targetGroup;
        const sameGroup = targetGroup.id === cur.fromGroupId;
        const targetAppearance = resolveGroupAppearance(targetGroup);
        const visualItems = sortDesktopGroupItems(
          targetGroup.items,
          targetAppearance.sortOrder,
          getLocaleTag(lang)
        );
        const rawSlot = hit.targetIndex ?? visualItems.length;

        let finalIndex = rawSlot;
        if (targetAppearance.sortOrder === 'manual') {
          if (sameGroup) {
            const origIdx = targetGroup.items.findIndex((it) => it.id === cur.item.id);
            if (origIdx >= 0 && rawSlot > origIdx) {
              finalIndex = rawSlot - 1;
            }
            if (finalIndex === origIdx) {
              return;
            }
          }
        } else {
          // Convert visual drop index in sorted order to the underlying storage index
          const origStorageIdx = sameGroup
            ? targetGroup.items.findIndex((it) => it.id === cur.item.id)
            : -1;
          const origVisualIdx = sameGroup
            ? visualItems.findIndex((it) => it.id === cur.item.id)
            : -1;
          if (
            sameGroup &&
            origVisualIdx >= 0 &&
            (rawSlot === origVisualIdx || rawSlot === origVisualIdx + 1)
          ) {
            return;
          }
          if (rawSlot <= 0) {
            finalIndex = 0;
          } else if (rawSlot >= visualItems.length) {
            finalIndex = sameGroup
              ? Math.max(0, targetGroup.items.length - 1)
              : targetGroup.items.length;
          } else {
            const anchorItem = visualItems[rawSlot];
            const anchorStorageIdx = targetGroup.items.findIndex((it) => it.id === anchorItem.id);
            if (anchorStorageIdx >= 0) {
              finalIndex =
                sameGroup && origStorageIdx >= 0 && anchorStorageIdx > origStorageIdx
                  ? anchorStorageIdx - 1
                  : anchorStorageIdx;
            }
          }
        }

        void (async () => {
          if (targetAppearance.sortOrder !== 'manual') {
            await window.kapsul.groups.update(targetGroup.id, { sortOrder: 'manual' });
          }
          await window.kapsul.groups.moveItem({
            fromGroupId: cur.fromGroupId,
            toGroupId: targetGroup.id,
            itemId: cur.item.id,
            targetIndex: finalIndex,
          });
        })().catch(() => {});
        return;
      }

      if (!hit.overAnyGroup) {
        void window.kapsul.groups.dropOutToDesktop(cur.fromGroupId, cur.item.id).catch(() => {});
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [Boolean(itemDrag), computePointerDropTarget, lang]);

  const startItemPointerDrag = (
    e: React.PointerEvent<HTMLElement>,
    group: DesktopGroupWindow,
    item: DesktopGroupItem
  ) => {
    if (e.button !== 0 || group.isPasswordLocked || removingItemIds.has(item.id)) return;
    setItemMenu(null);
    setGroupMenu(null);
    dragCaptureRef.current = { el: e.currentTarget, pointerId: e.pointerId };
    const initial: ItemDragState = {
      fromGroupId: group.id,
      item,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
      targetGroupId: null,
      targetGroupTitle: null,
      overAnyGroup: true,
    };
    itemDragRef.current = initial;
    setItemDrag(initial);
  };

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
        const appearance = resolveGroupAppearance(group);
        const useSmoothBlur = appearance.blurEnabled;
        const isSolidBackground = Boolean(
          wallpaperInfo?.isSolidColor ||
            (!wallpaperUrl && !wallpaperInfo) ||
            (wallpaperUrl && wallpaperUrl.startsWith('data:image/svg+xml'))
        );
        const solidBgHex = wallpaperInfo?.solidColorHex || '#0b0c10';
        const visuals = computeGroupSurfaceVisuals(
          group.color,
          group.bgOpacity,
          appearance,
          solidBgHex
        );
        const isLightSurface = visuals.useLightForegroundTheme;

        const sortedItems =
          !isWidget && !isVaultLocked
            ? sortDesktopGroupItems(group.items, appearance.sortOrder, getLocaleTag(lang))
            : group.items;

        const systemGlyphSize =
          appearance.viewMode === 'list'
            ? appearance.iconSize === 'sm'
              ? 16
              : appearance.iconSize === 'lg'
                ? 24
                : 20
            : appearance.iconSize === 'sm'
              ? 24
              : appearance.iconSize === 'lg'
                ? 40
                : 32;

        return (
          <section
            key={group.id}
            data-group-id={group.id}
            className={`dg-window theme-${appearance.surfaceTheme} ${isLightSurface ? 'theme-light' : ''} ${visuals.isNeutralColor ? 'color-neutral' : 'color-tinted'} border-${appearance.borderStyle} shadow-${appearance.shadowStyle} header-${appearance.headerStyle} ${appearance.titleAlign === 'center' ? 'title-center' : ''} ${useSmoothBlur ? 'has-blur' : ''} ${useSmoothBlur && isSolidBackground ? 'has-solid-blur' : ''} ${group.collapsed ? 'collapsed' : ''} ${group.locked ? 'locked' : ''} ${isDropTarget ? 'drop-active' : ''} ${isDragging ? 'dragging' : ''} ${isClosing ? 'closing' : ''} ${isStyleOpen || isPwdOpen ? 'has-drawer' : ''} ${isEditing ? 'is-editing' : ''}`}
            style={
              {
                left: group.x,
                top: group.y,
                width: group.width,
                height: effectiveHeight,
                borderRadius: appearance.cornerRadius,
                background: useSmoothBlur ? 'transparent' : visuals.nonBlurBg,
                borderColor: visuals.borderColor,
                boxShadow: visuals.boxShadow,
                '--dg-accent': group.color,
                '--dg-accent-rgb': visuals.accentRgbCss,
                '--dg-header-bg': visuals.headerBarBg,
                '--dg-header-border': visuals.headerBarBorder,
                '--dg-count-bg': visuals.countBg,
              } as CSSProperties
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setItemMenu(null);
              const mx = Math.min(Math.max(window.innerWidth, viewport.w) - 242, e.clientX);
              const my = Math.min(Math.max(window.innerHeight, viewport.h) - 388, e.clientY);
              setGroupMenu({ group, x: Math.max(8, mx), y: Math.max(8, my) });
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
                        filter: `blur(${appearance.blurStrength}px) saturate(1.26) brightness(${appearance.surfaceTheme === 'light' ? 1.12 : 1.06})`,
                      }}
                    />
                    <div className="dg-blur-tint" style={{ background: visuals.blurTintBg }} />
                  </>
                ) : (
                  <div
                    className="dg-blur-solid-glass"
                    style={{ background: visuals.solidBlurBg }}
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
                  color={visuals.headerGlyphColor}
                  style={{ flexShrink: 0 }}
                />
              ) : group.kind === 'weather' ? (
                <CloudSun
                  size={12.5}
                  color={visuals.headerGlyphColor}
                  style={{ flexShrink: 0 }}
                />
              ) : (
                <GroupHeaderIconGlyph
                  icon={appearance.headerIcon}
                  color={
                    appearance.headerIcon === 'dot'
                      ? group.color
                      : visuals.headerGlyphColor
                  }
                  size={12.5}
                />
              )}

              {group.passwordProtected && (
                <span
                  className="dg-vault-chip"
                  title={isVaultLocked ? ui.passwordLocked : ui.privateVaultUnlocked}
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

              {appearance.showItemCount && visibleCount !== null && (
                <span className="dg-count">{visibleCount}</span>
              )}

              <div className="dg-actions">
                {group.passwordProtected && !isVaultLocked && (
                  <button
                    type="button"
                    className="dg-icon-btn active"
                    title={ui.lockPrivateGroupTitle}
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
                  title={ui.colorAndOpacity}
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
                  title={group.locked ? ui.unpinPosSize : ui.pinPosSize}
                  onClick={() => void window.kapsul.groups.update(group.id, { locked: !group.locked })}
                >
                  {group.locked ? <Pin size={11.5} /> : <PinOff size={11.5} />}
                </button>
                <button
                  type="button"
                  className="dg-icon-btn"
                  title={group.collapsed ? ui.expandGroupTitle : ui.collapseToHeaderTitle}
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
                <div className="dg-style-section">
                  <div className="dg-style-head">
                    <span>{ui.drawerColor}</span>
                    <div className="dg-custom-color-wrap">
                      <label
                        className="dg-color-picker-btn"
                        title={ui.chooseAnyColor}
                      >
                        <input
                          type="color"
                          value={/^#[0-9a-f]{6}$/i.test(group.color) ? group.color : '#38bdf8'}
                          onPointerDown={() => window.kapsul.groups.setFocusable(true)}
                          onBlur={() => window.kapsul.groups.setFocusable(false)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGroups((prev) =>
                              prev.map((g) => (g.id === group.id ? { ...g, color: val } : g))
                            );
                            setHexDrafts((prev) => ({ ...prev, [group.id]: val }));
                            if (colorCommitTimerRef.current !== null) {
                              window.clearTimeout(colorCommitTimerRef.current);
                            }
                            const gid = group.id;
                            colorCommitTimerRef.current = window.setTimeout(() => {
                              colorCommitTimerRef.current = null;
                              void window.kapsul.groups.update(gid, { color: val });
                            }, 140);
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
                  </div>
                </div>

                {/* Surface Theme + Blur */}
                <div className="dg-quick-row">
                  <span className="dg-quick-label">{ui.drawerSurface}</span>
                  <div className="dg-seg-mini">
                    {(['dark', 'light', 'tinted'] as const).map((themeVal) => (
                      <button
                        key={themeVal}
                        type="button"
                        className={appearance.surfaceTheme === themeVal ? 'active' : ''}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { surfaceTheme: themeVal })
                        }
                      >
                        {themeVal === 'dark'
                          ? ui.themeDark
                          : themeVal === 'light'
                            ? ui.themeLight
                            : ui.themeTinted}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`dg-quick-chip ${useSmoothBlur ? 'active' : ''}`}
                    title={ui.toggleSmoothBlur}
                    onClick={() =>
                      void window.kapsul.groups.update(group.id, { blurEnabled: !useSmoothBlur })
                    }
                  >
                    <Sparkles size={10} />
                    <span>{ui.drawerBlur}</span>
                  </button>
                </div>

                {/* Opacity */}
                <div className="dg-opacity-row">
                  <span className="dg-quick-label">{ui.opacity}</span>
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
                  <span className="mono dg-opacity-val">{Math.round(group.bgOpacity * 100)}%</span>
                </div>

                {/* Quick View Mode, Icon Size & Sort Row (File groups) */}
                {!isWidget && !isVaultLocked && (
                  <div className="dg-quick-row">
                    <span className="dg-quick-label">{ui.drawerView}</span>
                    <div className="dg-seg-mini">
                      <button
                        type="button"
                        className={appearance.viewMode === 'grid' ? 'active' : ''}
                        title={ui.viewGrid}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { viewMode: 'grid' })
                        }
                      >
                        <LayoutGrid size={11} />
                      </button>
                      <button
                        type="button"
                        className={appearance.viewMode === 'list' ? 'active' : ''}
                        title={ui.viewList}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { viewMode: 'list' })
                        }
                      >
                        <List size={11} />
                      </button>
                    </div>
                    <div className="dg-seg-mini">
                      {(['sm', 'md', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className={appearance.iconSize === sz ? 'active' : ''}
                          onClick={() =>
                            void window.kapsul.groups.update(group.id, { iconSize: sz })
                          }
                        >
                          {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className={`dg-quick-chip ${appearance.sortOrder !== 'manual' ? 'active' : ''}`}
                      onClick={() => {
                        const idx = SORT_CYCLE_ORDER.indexOf(appearance.sortOrder);
                        const nextSort = SORT_CYCLE_ORDER[(idx + 1) % SORT_CYCLE_ORDER.length];
                        void window.kapsul.groups.update(group.id, { sortOrder: nextSort });
                      }}
                    >
                      <ArrowUpDown size={10} />
                      <span>{ui.sortLabels[appearance.sortOrder]}</span>
                    </button>
                  </div>
                )}

                {/* Footer: Full Customize + Security + Delete */}
                <div className="dg-style-footer">
                  <button
                    type="button"
                    className="dg-style-open-btn"
                    onClick={() => {
                      setStyleOpenGroupId(null);
                      void window.kapsul.groups.openCustomize(group.id);
                    }}
                  >
                    <SlidersHorizontal size={11} />
                    <span>{ui.drawerAllSettings}</span>
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {!isVaultLocked && !isWidget && (
                      <button
                        type="button"
                        className="dg-icon-btn"
                        title={
                          group.passwordProtected
                            ? ui.managePasswordTitle
                            : ui.protectWithPasswordTitle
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
                        title={ui.deleteGroupRestoreTitle}
                        onClick={() => animatedDeleteGroup(group.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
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
                      placeholder={ui.currentPassword}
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
                            ? ui.newPasswordMin3
                            : ui.setPasswordMin3
                        }
                        value={pwdNew}
                        autoFocus={!group.passwordProtected}
                        onChange={(e) => setPwdNew(e.target.value)}
                      />
                    </div>
                    <div className="dg-pwd-row">
                      <input
                        className="dg-pwd-input"
                        placeholder={ui.secAnswerOptional}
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
                    {pwdMode === 'remove' ? ui.remove : ui.save}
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
                      {ui.removeLock}
                    </button>
                  )}
                  <button type="button" className="dg-pwd-btn ghost" onClick={closePasswordDrawer}>
                    {ui.cancel}
                  </button>
                </div>
                {pwdError && <div className="dg-pwd-error">{pwdError}</div>}
              </div>
            )}

            {/* One-Time Recovery Key Banner */}
            {pwdRecoveryNotice && pwdRecoveryNotice.groupId === group.id && !group.collapsed && (
              <div className="dg-pwd-drawer">
                <div style={{ fontSize: 10.5, color: '#e4e4e7', fontWeight: 600 }}>
                  {ui.saveRecoveryKeyPrompt}
                </div>
                <div className="dg-pwd-row">
                  <code className="dg-recovery-code">{pwdRecoveryNotice.key}</code>
                  <button
                    type="button"
                    className="dg-pwd-btn"
                    onClick={() => void navigator.clipboard.writeText(pwdRecoveryNotice.key)}
                    title={ui.copy}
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
                        {ui.passwordRecovery}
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
                              {ui.keyTab}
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
                                {ui.questionTab}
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
                                : ui.secAnswerPlaceholder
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
                            placeholder={ui.newPasswordPlaceholder}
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
                            {ui.legacyResetPrompt(group.title)}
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
                          {ui.reset}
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
                          {ui.back}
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
                        {ui.protectedHiddenItems(visibleCount ?? 0)}
                      </div>
                      <div className="dg-locked-form">
                        <input
                          type="password"
                          className="dg-pwd-input"
                          placeholder={ui.enterPasswordPlaceholder}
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
                          {ui.unlock}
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
                        {ui.forgotPassword}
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
                      <span>
                        {dropSlot && dropSlot.groupId === group.id
                          ? ui.dropAtSlot(dropSlot.index + 1)
                          : ui.dropIntoSlot1}
                      </span>
                    </div>
                  )}

                  {group.items.length === 0 ? (
                    <div className={`dg-empty ${isDropTarget ? 'drop-ready' : ''}`}>
                      <Upload size={16} style={{ opacity: isDropTarget ? 1 : 0.65 }} />
                      <span>{isDropTarget ? ui.dropHereSlot : ui.emptyDropHint}</span>
                    </div>
                  ) : (
                    <div
                      className={`dg-grid view-${appearance.viewMode} size-${appearance.iconSize} labels-${appearance.labelLines}`}
                    >
                      {isDropTarget && dropSlot?.groupId === group.id && dropSlot.isExternal && (
                        <div className="dg-drop-ghost-slot" aria-hidden="true">
                          <Plus size={16} />
                          <span>{ui.dropHereSlot}</span>
                        </div>
                      )}
                      {sortedItems.map((item, idx) => {
                        const iconSrc = icons[item.currentPath];
                        const isItemDragging = draggingItemId === item.id;
                        const activeSlot =
                          dropSlot && dropSlot.groupId === group.id && !dropSlot.isExternal
                            ? dropSlot.index
                            : null;
                        const isDropBefore = activeSlot === idx && draggingItemId !== item.id;
                        const isDropAfter =
                          activeSlot === idx + 1 &&
                          idx === sortedItems.length - 1 &&
                          draggingItemId !== item.id;
                        const isRemoving = removingItemIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            data-item-index={idx}
                            className={`dg-item ${isItemDragging ? 'dragging-item' : ''} ${isDropBefore ? 'drop-before' : ''} ${isDropAfter ? 'drop-after' : ''} ${isRemoving ? 'removing' : ''}`}
                            title={item.name}
                            onPointerDown={(e) => startItemPointerDrag(e, group, item)}
                            onDoubleClick={() => {
                              if (Date.now() < suppressClickUntilRef.current) return;
                              void window.kapsul.groups.openItem(item.currentPath);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setGroupMenu(null);
                              const mx = Math.min(Math.max(window.innerWidth, viewport.w) - 210, e.clientX);
                              const my = Math.min(Math.max(window.innerHeight, viewport.h) - 138, e.clientY);
                              setItemMenu({ groupId: group.id, item, x: Math.max(8, mx), y: Math.max(8, my) });
                            }}
                          >
                            <div className="dg-item-glyph">
                              {item.storageMode === 'system' && item.systemIconId ? (
                                <SystemIconGlyph id={item.systemIconId} size={systemGlyphSize} />
                              ) : iconSrc ? (
                                <img src={iconSrc} alt="" draggable={false} />
                              ) : item.isDirectory ? (
                                <Folder size={Math.max(16, systemGlyphSize - 6)} color="#c49a5c" />
                              ) : (
                                <AppWindow
                                  size={Math.max(15, systemGlyphSize - 8)}
                                  color={isLightSurface ? '#52525b' : '#a1a1aa'}
                                />
                              )}
                            </div>
                            {(appearance.labelLines > 0 || appearance.viewMode === 'list') && (
                              <span className="dg-item-label">{item.name}</span>
                            )}
                          </button>
                        );
                      })}
                      {isDropTarget &&
                        dropSlot?.groupId === group.id &&
                        !dropSlot.isExternal &&
                        dropSlot.index >= sortedItems.length && (
                          <div className="dg-drop-ghost-slot" aria-hidden="true">
                            <Plus size={14} />
                            <span>{ui.dropHereSlot}</span>
                          </div>
                        )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Resize Grip */}
            {!group.locked && !group.collapsed && (
              <div
                className="dg-resize-handle"
                title={ui.resizeTitle}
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
          style={{ left: groupMenu.x, top: groupMenu.y, width: 232 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const targetId = groupMenu.group.id;
              setGroupMenu(null);
              void window.kapsul.groups.openCustomize(targetId);
            }}
          >
            <SlidersHorizontal size={12} />
            {ui.ctxCustomize}
          </button>
          <button
            type="button"
            onClick={() => {
              setGroupMenu(null);
              void handleRefreshGroup();
            }}
          >
            <RefreshCw size={12} />
            {ui.ctxRefreshIcons}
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
            {ui.ctxRenameGroup}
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
                ? ui.ctxLockPrivateGroup
                : ui.ctxProtectWithPassword}
            </button>
          )}
          {groupMenu.group.passwordProtected && !groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              onClick={() => beginPasswordDrawer(groupMenu.group, 'remove')}
            >
              <ShieldOff size={12} />
              {ui.ctxRemovePassword}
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
              {ui.ctxPullSystemIcons}
            </button>
          )}
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const target = groupMenu.group;
                const nextView =
                  resolveGroupAppearance(target).viewMode === 'list' ? 'grid' : 'list';
                setGroupMenu(null);
                void window.kapsul.groups.update(target.id, { viewMode: nextView });
              }}
            >
              {resolveGroupAppearance(groupMenu.group).viewMode === 'list' ? (
                <LayoutGrid size={12} />
              ) : (
                <List size={12} />
              )}
              {resolveGroupAppearance(groupMenu.group).viewMode === 'list'
                ? ui.ctxSwitchToGrid
                : ui.ctxSwitchToList}
            </button>
          )}
          {groups.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const targetId = groupMenu.group.id;
                setGroupMenu(null);
                void window.kapsul.groups.applyStyleToAll(targetId);
              }}
            >
              <Paintbrush size={12} />
              {ui.ctxApplyStyleAll}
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
            {groupMenu.group.locked ? ui.ctxUnpinPosition : ui.ctxPinPosition}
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
            {groupMenu.group.collapsed ? ui.ctxExpandGroup : ui.ctxCollapseToHeader}
          </button>
          {!groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              className="danger"
              onClick={() => animatedDeleteGroup(groupMenu.group.id)}
            >
              <Trash2 size={12} />
              {ui.ctxRemoveGroupRestore}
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
            {ui.ctxOpen}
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
              {ui.ctxShowInFolder}
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => animatedRemoveItem(itemMenu.groupId, itemMenu.item.id)}
          >
            <RotateCcw size={12} />
            {itemMenu.item.storageMode === 'vaulted' || itemMenu.item.storageMode === 'system'
              ? ui.ctxReturnToDesktop
              : ui.ctxRemoveFromGroup}
          </button>
        </div>
      )}
      {/* Floating Drag Ghost for Pointer-Based Item Dragging */}
      {itemDrag?.active && (
        <div
          className="dg-drag-ghost"
          style={{ left: itemDrag.curX + 14, top: itemDrag.curY + 14 }}
          aria-hidden="true"
        >
          <div className="dg-drag-ghost-icon">
            {itemDrag.item.storageMode === 'system' && itemDrag.item.systemIconId ? (
              <SystemIconGlyph id={itemDrag.item.systemIconId} size={20} />
            ) : icons[itemDrag.item.currentPath] ? (
              <img src={icons[itemDrag.item.currentPath]} alt="" draggable={false} />
            ) : itemDrag.item.isDirectory ? (
              <Folder size={18} color="#c49a5c" />
            ) : (
              <AppWindow size={18} color="#d4d4d8" />
            )}
          </div>
          <div className="dg-drag-ghost-meta">
            <span className="dg-drag-ghost-label">{itemDrag.item.name}</span>
            {itemDrag.targetGroupId && itemDrag.targetGroupId !== itemDrag.fromGroupId && itemDrag.targetGroupTitle ? (
              <span className="dg-drag-ghost-badge">{itemDrag.targetGroupTitle}</span>
            ) : !itemDrag.overAnyGroup ? (
              <span className="dg-drag-ghost-badge">{ui.dropToDesktop}</span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
