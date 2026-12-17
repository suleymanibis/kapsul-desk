import type {
  AppLanguage,
  DesktopGroupAppearanceFields,
  DesktopGroupBorderStyle,
  DesktopGroupHeaderIcon,
  DesktopGroupHeaderStyle,
  DesktopGroupIconSize,
  DesktopGroupItem,
  DesktopGroupLabelLines,
  DesktopGroupShadowStyle,
  DesktopGroupSortOrder,
  DesktopGroupSurfaceTheme,
  DesktopGroupTitleAlign,
  DesktopGroupViewMode,
} from './types';

export interface ResolvedGroupAppearance {
  surfaceTheme: DesktopGroupSurfaceTheme;
  blurEnabled: boolean;
  blurStrength: number;
  cornerRadius: number;
  borderStyle: DesktopGroupBorderStyle;
  shadowStyle: DesktopGroupShadowStyle;
  headerStyle: DesktopGroupHeaderStyle;
  titleAlign: DesktopGroupTitleAlign;
  headerIcon: DesktopGroupHeaderIcon;
  showItemCount: boolean;
  viewMode: DesktopGroupViewMode;
  iconSize: DesktopGroupIconSize;
  labelLines: DesktopGroupLabelLines;
  sortOrder: DesktopGroupSortOrder;
}

export const DEFAULT_GROUP_APPEARANCE: ResolvedGroupAppearance = {
  surfaceTheme: 'dark',
  blurEnabled: true,
  blurStrength: 20,
  cornerRadius: 12,
  borderStyle: 'subtle',
  shadowStyle: 'soft',
  headerStyle: 'bar',
  titleAlign: 'left',
  headerIcon: 'dot',
  showItemCount: true,
  viewMode: 'grid',
  iconSize: 'md',
  labelLines: 2,
  sortOrder: 'manual',
};

const VALID_SURFACE_THEMES = new Set<DesktopGroupSurfaceTheme>(['dark', 'light', 'tinted']);
const VALID_BORDER_STYLES = new Set<DesktopGroupBorderStyle>(['subtle', 'accent', 'none']);
const VALID_SHADOW_STYLES = new Set<DesktopGroupShadowStyle>(['soft', 'deep', 'none']);
const VALID_HEADER_STYLES = new Set<DesktopGroupHeaderStyle>(['bar', 'minimal', 'auto-hide']);
const VALID_TITLE_ALIGNS = new Set<DesktopGroupTitleAlign>(['left', 'center']);
export const DESKTOP_GROUP_HEADER_ICONS: DesktopGroupHeaderIcon[] = [
  'dot',
  'folder',
  'apps',
  'gamepad',
  'code',
  'star',
  'briefcase',
  'music',
  'image',
  'shield',
  'none',
];
const VALID_HEADER_ICONS = new Set<DesktopGroupHeaderIcon>(DESKTOP_GROUP_HEADER_ICONS);
const VALID_VIEW_MODES = new Set<DesktopGroupViewMode>(['grid', 'list']);
const VALID_ICON_SIZES = new Set<DesktopGroupIconSize>(['sm', 'md', 'lg']);
const VALID_LABEL_LINES = new Set<DesktopGroupLabelLines>([0, 1, 2]);
const VALID_SORT_ORDERS = new Set<DesktopGroupSortOrder>([
  'manual',
  'name-asc',
  'name-desc',
  'type',
  'recent',
]);

export const GROUP_APPEARANCE_KEYS = [
  'surfaceTheme',
  'blurEnabled',
  'blurStrength',
  'cornerRadius',
  'borderStyle',
  'shadowStyle',
  'headerStyle',
  'titleAlign',
  'headerIcon',
  'showItemCount',
  'viewMode',
  'iconSize',
  'labelLines',
  'sortOrder',
] as const;

/** Keys propagated when user clicks "Apply style to all groups" (preserves each group's color & headerIcon). */
export const GROUP_SHARED_STYLE_KEYS = [
  'bgOpacity',
  'surfaceTheme',
  'blurEnabled',
  'blurStrength',
  'cornerRadius',
  'borderStyle',
  'shadowStyle',
  'headerStyle',
  'titleAlign',
  'showItemCount',
  'viewMode',
  'iconSize',
  'labelLines',
  'sortOrder',
] as const;

export function clampBlurStrength(value: unknown, fallback = DEFAULT_GROUP_APPEARANCE.blurStrength): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(6, Math.min(32, Math.round(n)));
}

export function clampCornerRadius(value: unknown, fallback = DEFAULT_GROUP_APPEARANCE.cornerRadius): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(24, Math.round(n)));
}

export function resolveGroupAppearance(
  raw?: DesktopGroupAppearanceFields | null
): ResolvedGroupAppearance {
  if (!raw) return { ...DEFAULT_GROUP_APPEARANCE };
  return {
    surfaceTheme:
      raw.surfaceTheme && VALID_SURFACE_THEMES.has(raw.surfaceTheme)
        ? raw.surfaceTheme
        : DEFAULT_GROUP_APPEARANCE.surfaceTheme,
    blurEnabled: raw.blurEnabled !== false,
    blurStrength:
      raw.blurStrength !== undefined
        ? clampBlurStrength(raw.blurStrength)
        : DEFAULT_GROUP_APPEARANCE.blurStrength,
    cornerRadius:
      raw.cornerRadius !== undefined
        ? clampCornerRadius(raw.cornerRadius)
        : DEFAULT_GROUP_APPEARANCE.cornerRadius,
    borderStyle:
      raw.borderStyle && VALID_BORDER_STYLES.has(raw.borderStyle)
        ? raw.borderStyle
        : DEFAULT_GROUP_APPEARANCE.borderStyle,
    shadowStyle:
      raw.shadowStyle && VALID_SHADOW_STYLES.has(raw.shadowStyle)
        ? raw.shadowStyle
        : DEFAULT_GROUP_APPEARANCE.shadowStyle,
    headerStyle:
      raw.headerStyle && VALID_HEADER_STYLES.has(raw.headerStyle)
        ? raw.headerStyle
        : DEFAULT_GROUP_APPEARANCE.headerStyle,
    titleAlign:
      raw.titleAlign && VALID_TITLE_ALIGNS.has(raw.titleAlign)
        ? raw.titleAlign
        : DEFAULT_GROUP_APPEARANCE.titleAlign,
    headerIcon:
      raw.headerIcon && VALID_HEADER_ICONS.has(raw.headerIcon)
        ? raw.headerIcon
        : DEFAULT_GROUP_APPEARANCE.headerIcon,
    showItemCount: raw.showItemCount !== false,
    viewMode:
      raw.viewMode && VALID_VIEW_MODES.has(raw.viewMode)
        ? raw.viewMode
        : DEFAULT_GROUP_APPEARANCE.viewMode,
    iconSize:
      raw.iconSize && VALID_ICON_SIZES.has(raw.iconSize)
        ? raw.iconSize
        : DEFAULT_GROUP_APPEARANCE.iconSize,
    labelLines:
      raw.labelLines !== undefined && VALID_LABEL_LINES.has(raw.labelLines as DesktopGroupLabelLines)
        ? (raw.labelLines as DesktopGroupLabelLines)
        : DEFAULT_GROUP_APPEARANCE.labelLines,
    sortOrder:
      raw.sortOrder && VALID_SORT_ORDERS.has(raw.sortOrder)
        ? raw.sortOrder
        : DEFAULT_GROUP_APPEARANCE.sortOrder,
  };
}

/**
 * Sanitizes an untrusted partial appearance object (from IPC, profile save, or JSON backup import).
 * Returns only explicitly present valid keys (omitting undefined/invalid values).
 */
export function sanitizeGroupAppearancePatch(
  raw: Record<string, unknown> | DesktopGroupAppearanceFields | null | undefined
): DesktopGroupAppearanceFields {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: DesktopGroupAppearanceFields = {};

  if (typeof obj.surfaceTheme === 'string' && VALID_SURFACE_THEMES.has(obj.surfaceTheme as DesktopGroupSurfaceTheme)) {
    out.surfaceTheme = obj.surfaceTheme as DesktopGroupSurfaceTheme;
  }
  if (typeof obj.blurEnabled === 'boolean') {
    out.blurEnabled = obj.blurEnabled;
  }
  if (obj.blurStrength !== undefined && Number.isFinite(Number(obj.blurStrength))) {
    out.blurStrength = clampBlurStrength(obj.blurStrength);
  }
  if (obj.cornerRadius !== undefined && Number.isFinite(Number(obj.cornerRadius))) {
    out.cornerRadius = clampCornerRadius(obj.cornerRadius);
  }
  if (typeof obj.borderStyle === 'string' && VALID_BORDER_STYLES.has(obj.borderStyle as DesktopGroupBorderStyle)) {
    out.borderStyle = obj.borderStyle as DesktopGroupBorderStyle;
  }
  if (typeof obj.shadowStyle === 'string' && VALID_SHADOW_STYLES.has(obj.shadowStyle as DesktopGroupShadowStyle)) {
    out.shadowStyle = obj.shadowStyle as DesktopGroupShadowStyle;
  }
  if (typeof obj.headerStyle === 'string' && VALID_HEADER_STYLES.has(obj.headerStyle as DesktopGroupHeaderStyle)) {
    out.headerStyle = obj.headerStyle as DesktopGroupHeaderStyle;
  }
  if (typeof obj.titleAlign === 'string' && VALID_TITLE_ALIGNS.has(obj.titleAlign as DesktopGroupTitleAlign)) {
    out.titleAlign = obj.titleAlign as DesktopGroupTitleAlign;
  }
  if (typeof obj.headerIcon === 'string' && VALID_HEADER_ICONS.has(obj.headerIcon as DesktopGroupHeaderIcon)) {
    out.headerIcon = obj.headerIcon as DesktopGroupHeaderIcon;
  }
  if (typeof obj.showItemCount === 'boolean') {
    out.showItemCount = obj.showItemCount;
  }
  if (typeof obj.viewMode === 'string' && VALID_VIEW_MODES.has(obj.viewMode as DesktopGroupViewMode)) {
    out.viewMode = obj.viewMode as DesktopGroupViewMode;
  }
  if (typeof obj.iconSize === 'string' && VALID_ICON_SIZES.has(obj.iconSize as DesktopGroupIconSize)) {
    out.iconSize = obj.iconSize as DesktopGroupIconSize;
  }
  if (obj.labelLines !== undefined) {
    const n = Number(obj.labelLines);
    if (n === 0 || n === 1 || n === 2) {
      out.labelLines = n;
    }
  }
  if (typeof obj.sortOrder === 'string' && VALID_SORT_ORDERS.has(obj.sortOrder as DesktopGroupSortOrder)) {
    out.sortOrder = obj.sortOrder as DesktopGroupSortOrder;
  }
  return out;
}

/**
 * Extracts compact non-default appearance fields (plus blurEnabled explicitly) for profile slots.
 */
export function extractAppearanceForProfile(
  raw?: DesktopGroupAppearanceFields | null
): DesktopGroupAppearanceFields {
  const r = resolveGroupAppearance(raw);
  const out: DesktopGroupAppearanceFields = {
    blurEnabled: r.blurEnabled,
  };
  if (r.surfaceTheme !== DEFAULT_GROUP_APPEARANCE.surfaceTheme) out.surfaceTheme = r.surfaceTheme;
  if (r.blurStrength !== DEFAULT_GROUP_APPEARANCE.blurStrength) out.blurStrength = r.blurStrength;
  if (r.cornerRadius !== DEFAULT_GROUP_APPEARANCE.cornerRadius) out.cornerRadius = r.cornerRadius;
  if (r.borderStyle !== DEFAULT_GROUP_APPEARANCE.borderStyle) out.borderStyle = r.borderStyle;
  if (r.shadowStyle !== DEFAULT_GROUP_APPEARANCE.shadowStyle) out.shadowStyle = r.shadowStyle;
  if (r.headerStyle !== DEFAULT_GROUP_APPEARANCE.headerStyle) out.headerStyle = r.headerStyle;
  if (r.titleAlign !== DEFAULT_GROUP_APPEARANCE.titleAlign) out.titleAlign = r.titleAlign;
  if (r.headerIcon !== DEFAULT_GROUP_APPEARANCE.headerIcon) out.headerIcon = r.headerIcon;
  if (r.showItemCount !== DEFAULT_GROUP_APPEARANCE.showItemCount) out.showItemCount = r.showItemCount;
  if (r.viewMode !== DEFAULT_GROUP_APPEARANCE.viewMode) out.viewMode = r.viewMode;
  if (r.iconSize !== DEFAULT_GROUP_APPEARANCE.iconSize) out.iconSize = r.iconSize;
  if (r.labelLines !== DEFAULT_GROUP_APPEARANCE.labelLines) out.labelLines = r.labelLines;
  if (r.sortOrder !== DEFAULT_GROUP_APPEARANCE.sortOrder) out.sortOrder = r.sortOrder;
  return out;
}

export interface DesktopGroupStylePreset {
  id: 'classic-glass' | 'frosted-light' | 'borderless-minimal' | 'tinted-acrylic' | 'sharp-matte';
  names: Record<AppLanguage, string>;
  patch: DesktopGroupAppearanceFields & { bgOpacity: number };
}

export const DESKTOP_GROUP_STYLE_PRESETS: DesktopGroupStylePreset[] = [
  {
    id: 'classic-glass',
    names: {
      tr: 'Klasik Cam',
      en: 'Classic Glass',
      de: 'Klassisches Glas',
      es: 'Cristal clásico',
      fr: 'Verre classique',
      pt: 'Vidro clássico',
    },
    patch: {
      surfaceTheme: 'dark',
      bgOpacity: 0.72,
      blurEnabled: true,
      blurStrength: 20,
      cornerRadius: 12,
      borderStyle: 'subtle',
      shadowStyle: 'soft',
      headerStyle: 'bar',
    },
  },
  {
    id: 'frosted-light',
    names: {
      tr: 'Buzlu Açık',
      en: 'Frosted Light',
      de: 'Helles Mattglas',
      es: 'Claro esmerilado',
      fr: 'Clair givré',
      pt: 'Claro fosco',
    },
    patch: {
      surfaceTheme: 'light',
      bgOpacity: 0.7,
      blurEnabled: true,
      blurStrength: 22,
      cornerRadius: 14,
      borderStyle: 'subtle',
      shadowStyle: 'soft',
      headerStyle: 'bar',
    },
  },
  {
    id: 'borderless-minimal',
    names: {
      tr: 'Minimal',
      en: 'Minimal',
      de: 'Minimal',
      es: 'Minimalista',
      fr: 'Minimal',
      pt: 'Minimal',
    },
    patch: {
      surfaceTheme: 'dark',
      bgOpacity: 0.45,
      blurEnabled: true,
      blurStrength: 16,
      cornerRadius: 14,
      borderStyle: 'none',
      shadowStyle: 'none',
      headerStyle: 'minimal',
    },
  },
  {
    id: 'tinted-acrylic',
    names: {
      tr: 'Renkli Cam',
      en: 'Tinted Glass',
      de: 'Getöntes Glas',
      es: 'Cristal tintado',
      fr: 'Verre teinté',
      pt: 'Vidro colorido',
    },
    patch: {
      surfaceTheme: 'tinted',
      bgOpacity: 0.72,
      blurEnabled: true,
      blurStrength: 24,
      cornerRadius: 16,
      borderStyle: 'accent',
      shadowStyle: 'soft',
      headerStyle: 'bar',
    },
  },
  {
    id: 'sharp-matte',
    names: {
      tr: 'Keskin Mat',
      en: 'Sharp Matte',
      de: 'Kantig Matt',
      es: 'Mate recto',
      fr: 'Mat net',
      pt: 'Fosco reto',
    },
    patch: {
      surfaceTheme: 'dark',
      bgOpacity: 0.88,
      blurEnabled: false,
      blurStrength: 12,
      cornerRadius: 4,
      borderStyle: 'subtle',
      shadowStyle: 'deep',
      headerStyle: 'bar',
    },
  },
];

export function parseHexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return [18, 20, 26];
  return [
    parseInt(m[1].slice(0, 2), 16),
    parseInt(m[1].slice(2, 4), 16),
    parseInt(m[1].slice(4, 6), 16),
  ];
}

export function rgbaFromHex(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(2)})`;
}

function getItemTypeRank(item: DesktopGroupItem): number {
  if (item.storageMode === 'system') return 0;
  if (item.isDirectory) return 1;
  const ext = (item.extension || '').toLowerCase();
  if (ext === '.lnk' || ext === '.url' || ext === '.exe' || ext === '.appref-ms') return 2;
  return 3;
}

export function sortDesktopGroupItems(
  items: DesktopGroupItem[],
  sortOrder: DesktopGroupSortOrder = 'manual',
  localeTag = 'tr-TR'
): DesktopGroupItem[] {
  if (sortOrder === 'manual' || items.length <= 1) return items;
  const copy = [...items];
  const cmpName = (a: DesktopGroupItem, b: DesktopGroupItem) =>
    a.name.localeCompare(b.name, localeTag, { sensitivity: 'base', numeric: true });

  if (sortOrder === 'name-asc') {
    return copy.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return cmpName(a, b);
    });
  }
  if (sortOrder === 'name-desc') {
    return copy.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return cmpName(b, a);
    });
  }
  if (sortOrder === 'type') {
    return copy.sort((a, b) => {
      const ra = getItemTypeRank(a);
      const rb = getItemTypeRank(b);
      if (ra !== rb) return ra - rb;
      const extCmp = (a.extension || '').toLowerCase().localeCompare((b.extension || '').toLowerCase());
      if (extCmp !== 0) return extCmp;
      return cmpName(a, b);
    });
  }
  if (sortOrder === 'recent') {
    return copy.sort((a, b) => {
      const ta = Date.parse(a.addedAt || '') || 0;
      const tb = Date.parse(b.addedAt || '') || 0;
      if (tb !== ta) return tb - ta;
      return cmpName(a, b);
    });
  }
  return copy;
}
