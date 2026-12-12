import path from 'node:path';
import type {
  AppCategoryId,
  DesktopZoneDef,
  LiveDesktopIcon,
  LiveDesktopState,
  SemanticDesktopGroup,
  ZoneIconPlacement,
  ZoneLayoutPlan,
} from '../../shared/types';
import { categorizeApp, categorizeFileExtension } from './categorizer';

function normMatchKey(v: string): string {
  return v.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '').trim();
}

export function classifyDesktopIcon(params: {
  name: string;
  parsingPath: string;
  isDirectory: boolean;
  shortcutTarget?: string;
  categoryOverrides?: Record<string, AppCategoryId>;
  installedAppCategories?: Map<string, AppCategoryId>;
}): SemanticDesktopGroup {
  const { name, parsingPath, isDirectory, shortcutTarget, categoryOverrides, installedAppCategories } =
    params;

  // Windows Shell GUID icons (This PC, Recycle Bin, Control Panel, Network, User Files)
  if (parsingPath.startsWith('::')) {
    return 'system';
  }

  const lowerName = name.toLocaleLowerCase('tr-TR');

  // Folders on desktop: map obvious category-named folders cleanly, else 'folders'
  if (isDirectory) {
    if (/(oyun|game|steam|epic)/i.test(lowerName)) return 'games';
    if (/(geliştir|gelistir|kod|code|ide|dev\b|programlama)/i.test(lowerName)) return 'dev';
    if (/(sosyal|iletişim|iletisim|sohbet|discord)/i.test(lowerName)) return 'communication';
    if (/(medya|video|foto|müzik|muzik|tasarım|tasarim)/i.test(lowerName)) return 'media';
    if (/(ofis|office|belge|doküman|dokuman)/i.test(lowerName)) return 'documents';
    return 'folders';
  }

  const ext = path.extname(parsingPath || name).toLowerCase().replace(/^\./, '');
  const isShortcut = ext === 'lnk' || ext === 'url' || ext === 'appref-ms';
  const isExecutable = ext === 'exe' || ext === 'bat' || ext === 'cmd' || ext === 'com';

  if (isShortcut || isExecutable) {
    const cleanName = path.parse(name).name;
    const cleanNorm = normMatchKey(cleanName);
    const targetLower = (shortcutTarget || '').toLowerCase();
    const targetBase = shortcutTarget ? path.parse(shortcutTarget).name : '';
    const targetNorm = targetBase ? normMatchKey(targetBase) : '';

    // 1. Honor explicit installed app category (including user overrides in Apps Hub)
    if (installedAppCategories) {
      const matched =
        installedAppCategories.get(cleanNorm) ??
        (targetNorm ? installedAppCategories.get(targetNorm) : undefined);
      if (matched) return matched;
    }
    if (categoryOverrides) {
      const direct = categoryOverrides[cleanName] ?? categoryOverrides[cleanNorm];
      if (direct) return direct;
    }

    // 2. Game launcher URI shortcuts (.url / Steam / Epic / Riot / Ubisoft / Battle.net / Roblox)
    const isGameUri =
      targetLower.startsWith('steam://') ||
      targetLower.startsWith('com.epicgames.launcher://') ||
      targetLower.startsWith('uplay://') ||
      targetLower.startsWith('battlenet://') ||
      targetLower.startsWith('riotclient://') ||
      targetLower.startsWith('roblox-player://');
    const sources = targetLower.startsWith('steam://')
      ? (['steam'] as const)
      : targetLower.startsWith('com.epicgames.launcher://')
        ? (['epic'] as const)
        : isGameUri
          ? (['riot'] as const)
          : (['desktop'] as const);

    const catByName = categorizeApp({
      name: cleanName,
      launchTarget: shortcutTarget || parsingPath,
      sources: [...sources],
    });
    if (catByName.category !== 'other') {
      return catByName.category;
    }

    // 3. Fallback: try categorizing by resolved target executable filename (e.g. shortcut named "Work" -> "Code.exe")
    if (targetBase && targetNorm !== cleanNorm) {
      const catByTarget = categorizeApp({
        name: targetBase,
        launchTarget: shortcutTarget || parsingPath,
        sources: [...sources],
      });
      if (catByTarget.category !== 'other') {
        return catByTarget.category;
      }
    }

    return 'other';
  }

  const domain = categorizeFileExtension(ext);
  switch (domain) {
    case 'Kod_ve_Veri':
      return 'dev';
    case 'Belgeler':
    case 'E_Kitaplar':
      return 'documents';
    case 'Gorseller':
    case 'Videolar':
    case 'Ses':
    case 'Tasarim_ve_3D':
      return 'media';
    default:
      return 'misc';
  }
}

export function pickZoneForIcon(
  icon: LiveDesktopIcon,
  zones: DesktopZoneDef[],
  manualOverrides: Record<string, string>
): DesktopZoneDef {
  const overrideId = manualOverrides[icon.parsingPath] ?? manualOverrides[icon.name];
  if (overrideId) {
    const found = zones.find((z) => z.id === overrideId);
    if (found) return found;
  }

  for (const zone of zones) {
    if (zone.matchGroups.includes(icon.semanticGroup)) {
      return zone;
    }
  }

  return zones.find((z) => z.isFallback) ?? zones[zones.length - 1];
}

export function computeZoneLayoutPlan(
  state: Pick<LiveDesktopState, 'workArea' | 'dpi' | 'spacing' | 'icons'>,
  zones: DesktopZoneDef[],
  manualOverrides: Record<string, string> = {}
): ZoneLayoutPlan {
  const scale = Math.max(1, (state.dpi || 96) / 96);
  const headerH = Math.round(52 * scale);
  const padX = Math.round(16 * scale);
  const padTop = Math.round(12 * scale);
  const padBottom = Math.round(12 * scale);

  // Use Windows actual desktop spacing with comfortable minimum so icon text doesn't collide
  const cellW = Math.max(state.spacing.x || 76, Math.round(86 * scale));
  const cellH = Math.max(state.spacing.y || 100, Math.round(102 * scale));

  const zoneBuckets = new Map<string, LiveDesktopIcon[]>();
  for (const z of zones) {
    zoneBuckets.set(z.id, []);
  }

  for (const icon of state.icons) {
    const targetZone = pickZoneForIcon(icon, zones, manualOverrides);
    const list = zoneBuckets.get(targetZone.id) ?? [];
    list.push(icon);
    zoneBuckets.set(targetZone.id, list);
  }

  const placements: ZoneIconPlacement[] = [];
  let overflowCount = 0;

  const computedZones = zones.map((zone) => {
    const pxRect = {
      x: Math.round(state.workArea.x + (zone.xPct / 100) * state.workArea.width),
      y: Math.round(state.workArea.y + (zone.yPct / 100) * state.workArea.height),
      width: Math.round((zone.wPct / 100) * state.workArea.width),
      height: Math.round((zone.hPct / 100) * state.workArea.height),
    };

    const innerX = pxRect.x + padX;
    const innerY = pxRect.y + headerH + padTop;
    const innerW = Math.max(cellW, pxRect.width - padX * 2);
    const innerH = Math.max(cellH, pxRect.height - headerH - padTop - padBottom);

    const cols = Math.max(1, Math.floor(innerW / cellW));
    const rows = Math.max(1, Math.floor(innerH / cellH));
    const capacity = cols * rows;

    // Sort icons inside each zone cleanly: system/folders first, then alphabetical
    const zoneIcons = [...(zoneBuckets.get(zone.id) ?? [])].sort((a, b) => {
      if (a.isSystemIcon !== b.isSystemIcon) return a.isSystemIcon ? -1 : 1;
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, 'tr');
    });

    const zonePlacements: ZoneIconPlacement[] = zoneIcons.map((icon, idx) => {
      const overflow = idx >= capacity;
      if (overflow) overflowCount++;

      let x: number;
      let y: number;

      if (!overflow) {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        x = innerX + col * cellW;
        y = innerY + row * cellH;
      } else {
        // Compress overflow gracefully along bottom row inside zone bounds
        const extraIdx = idx - capacity;
        const maxX = Math.max(innerX, pxRect.x + pxRect.width - cellW);
        const stepX = Math.round(28 * scale);
        x = Math.min(maxX, innerX + (extraIdx % Math.max(1, cols * 2)) * stepX);
        y = Math.max(innerY, pxRect.y + pxRect.height - cellH - Math.round(6 * scale));
      }

      const placement: ZoneIconPlacement = {
        name: icon.name,
        parsingPath: icon.parsingPath,
        zoneId: zone.id,
        x,
        y,
        overflow,
      };
      placements.push(placement);
      return placement;
    });

    return {
      ...zone,
      pxRect,
      capacity,
      icons: zonePlacements,
    };
  });

  return {
    zones: computedZones,
    placements,
    overflowCount,
  };
}

/**
 * Finds the first unoccupied grid slot inside a target zone for a newly created desktop icon,
 * avoiding overlap with icons already placed in that zone.
 */
export function findFreeSlotInZone(params: {
  workArea: { x: number; y: number; width: number; height: number };
  dpi: number;
  spacing: { x: number; y: number };
  zone: DesktopZoneDef;
  existingIcons: Array<{ x: number; y: number; parsingPath: string }>;
  ignoreParsingPath?: string;
}): { x: number; y: number } {
  const scale = Math.max(1, (params.dpi || 96) / 96);
  const headerH = Math.round(52 * scale);
  const padX = Math.round(16 * scale);
  const padTop = Math.round(12 * scale);
  const padBottom = Math.round(12 * scale);
  const cellW = Math.max(params.spacing.x || 76, Math.round(86 * scale));
  const cellH = Math.max(params.spacing.y || 100, Math.round(102 * scale));

  const pxRect = {
    x: Math.round(params.workArea.x + (params.zone.xPct / 100) * params.workArea.width),
    y: Math.round(params.workArea.y + (params.zone.yPct / 100) * params.workArea.height),
    width: Math.round((params.zone.wPct / 100) * params.workArea.width),
    height: Math.round((params.zone.hPct / 100) * params.workArea.height),
  };

  const innerX = pxRect.x + padX;
  const innerY = pxRect.y + headerH + padTop;
  const innerW = Math.max(cellW, pxRect.width - padX * 2);
  const innerH = Math.max(cellH, pxRect.height - headerH - padTop - padBottom);

  const cols = Math.max(1, Math.floor(innerW / cellW));
  const rows = Math.max(1, Math.floor(innerH / cellH));

  const others = params.existingIcons.filter(
    (ic) => !params.ignoreParsingPath || ic.parsingPath.toLowerCase() !== params.ignoreParsingPath.toLowerCase()
  );

  const tolX = Math.round(cellW * 0.55);
  const tolY = Math.round(cellH * 0.55);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = innerX + col * cellW;
      const cy = innerY + row * cellH;
      const occupied = others.some((o) => Math.abs(o.x - cx) < tolX && Math.abs(o.y - cy) < tolY);
      if (!occupied) {
        return { x: cx, y: cy };
      }
    }
  }

  // Fallback inside zone bottom-left if zone is completely full
  return {
    x: innerX,
    y: Math.max(innerY, pxRect.y + pxRect.height - cellH - Math.round(6 * scale)),
  };
}

/**
 * Checks whether an icon's current desktop (x, y) coordinates already lie inside
 * its target zone's usable content region (below the zone header and within bounds).
 */
export function isIconInsideZone(params: {
  x: number;
  y: number;
  workArea: { x: number; y: number; width: number; height: number };
  dpi: number;
  zone: DesktopZoneDef;
}): boolean {
  const scale = Math.max(1, (params.dpi || 96) / 96);
  const headerH = Math.round(52 * scale);
  const padTol = Math.round(12 * scale);

  const pxX = Math.round(params.workArea.x + (params.zone.xPct / 100) * params.workArea.width);
  const pxY = Math.round(params.workArea.y + (params.zone.yPct / 100) * params.workArea.height);
  const pxW = Math.round((params.zone.wPct / 100) * params.workArea.width);
  const pxH = Math.round((params.zone.hPct / 100) * params.workArea.height);

  const minX = pxX - padTol;
  const maxX = pxX + pxW - padTol;
  const minY = pxY + headerH - padTol;
  const maxY = pxY + pxH - padTol;

  return params.x >= minX && params.x <= maxX && params.y >= minY && params.y <= maxY;
}

