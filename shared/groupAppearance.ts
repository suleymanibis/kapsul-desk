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

function mixRgb(
  base: [number, number, number],
  accent: [number, number, number],
  weight: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, weight));
  return [
    Math.round(base[0] + (accent[0] - base[0]) * t),
    Math.round(base[1] + (accent[1] - base[1]) * t),
    Math.round(base[2] + (accent[2] - base[2]) * t),
  ];
}

function rgbaTuple([r, g, b]: [number, number, number], alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(2)})`;
}

function rgbLuminance([r, g, b]: [number, number, number]): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function isNeutralGroupColor(hex: string): boolean {
  const [r, g, b] = parseHexRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return (max - min) / 255 < 0.08;
}

export interface GroupSurfaceVisuals {
  accentRgb: [number, number, number];
  accentRgbCss: string;
  isNeutralColor: boolean;
  /** True when dark foreground ink (#141418) should be rendered for high contrast. */
  useLightForegroundTheme: boolean;
  /** Window background when blur is disabled */
  nonBlurBg: string;
  /** Tint layer over blurred wallpaper */
  blurTintBg: string;
  /** Acrylic frosted glass when wallpaper is a solid color */
  solidBlurBg: string;
  /** Live preview card background (mirrors overlay) */
  previewBg: string;
  /** Header bar background (applied when headerStyle === 'bar') */
  headerBarBg: string;
  /** Header bar bottom divider color */
  headerBarBorder: string;
  /** Window outer border color */
  borderColor: string;
  /** Window outer box-shadow */
  boxShadow: string;
  /** Item count badge background */
  countBg: string;
  /** Readable icon/glyph accent color on the active header */
  headerGlyphColor: string;
}

/**
 * Single source of truth for rendering Desktop Group color & surface themes identically
 * across both the live Windows overlay (`DesktopOverlayApp`) and the Studio preview (`LiveDesktopPreview`).
 *
 * Standard behavior (Fences / modern OS widgets):
 * - Neutral colors (e.g. `#e4e4e7`) render classic neutral monochrome glass.
 * - Any chromatic color cohesively tints the header bar, glass/matte body, border, and badges
 *   proportionally to `surfaceTheme`:
 *     - `dark`: Deep dark glass richly infused with the group color + distinct tinted header bar.
 *     - `light`: Bright frosted glass softly tinted with the group color + pastel tinted header bar.
 *     - `tinted`: Full vibrant colored panel across header + body with automatic WCAG text contrast.
 */
export function computeGroupSurfaceVisuals(
  colorHex: string,
  bgOpacity: number,
  appearance: ResolvedGroupAppearance,
  solidWallpaperHex = '#0b0c10'
): GroupSurfaceVisuals {
  const accent = parseHexRgb(colorHex);
  const accentRgbCss = `${accent[0]}, ${accent[1]}, ${accent[2]}`;
  const isNeutral = isNeutralGroupColor(colorHex);
  const op = Math.max(0.15, Math.min(0.95, Number.isFinite(bgOpacity) ? bgOpacity : 0.72));
  const theme = appearance.surfaceTheme;

  let useLightForegroundTheme = theme === 'light';
  let nonBlurBg: string;
  let blurTintBg: string;
  let solidBlurBg: string;
  let previewBg: string;
  let headerBarBg: string;
  let headerBarBorder: string;
  let countBg: string;

  if (theme === 'light') {
    if (isNeutral) {
      nonBlurBg = `rgba(246, 247, 250, ${op.toFixed(2)})`;
      blurTintBg = `rgba(246, 247, 251, ${Math.min(0.86, Math.max(0.42, op * 0.82)).toFixed(2)})`;
      solidBlurBg = `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.94) 0%, rgba(244, 245, 249, ${Math.min(0.92, Math.max(0.58, op * 0.92)).toFixed(2)}) 58%, rgba(232, 235, 242, ${Math.min(0.88, Math.max(0.5, op * 0.85)).toFixed(2)}) 100%)`;
      previewBg = appearance.blurEnabled ? solidBlurBg : nonBlurBg;
      headerBarBg = 'rgba(255, 255, 255, 0.36)';
      headerBarBorder = 'rgba(15, 15, 20, 0.09)';
      countBg = 'rgba(15, 15, 20, 0.08)';
    } else {
      const top = mixRgb([248, 249, 252], accent, 0.22);
      const bot = mixRgb([240, 242, 248], accent, 0.14);
      const bTopA = Math.min(0.88, Math.max(0.46, op * 0.84));
      const bBotA = Math.min(0.84, Math.max(0.4, op * 0.78));
      nonBlurBg = `linear-gradient(160deg, ${rgbaTuple(top, op)} 0%, ${rgbaTuple(bot, op)} 100%)`;
      blurTintBg = `linear-gradient(160deg, ${rgbaTuple(top, bTopA)} 0%, ${rgbaTuple(bot, bBotA)} 100%)`;
      solidBlurBg = `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.86) 0%, ${rgbaTuple(top, Math.min(0.94, Math.max(0.62, op * 0.92)))} 52%, ${rgbaTuple(bot, Math.min(0.9, Math.max(0.56, op * 0.88)))} 100%)`;
      previewBg = appearance.blurEnabled ? blurTintBg : nonBlurBg;
      headerBarBg = `linear-gradient(180deg, ${rgbaTuple(accent, 0.30)} 0%, ${rgbaTuple(accent, 0.14)} 100%)`;
      headerBarBorder = rgbaTuple(accent, 0.28);
      countBg = rgbaTuple(accent, 0.18);
    }
  } else if (theme === 'tinted') {
    const top = isNeutral ? mixRgb([34, 36, 44], accent, 0.45) : mixRgb([16, 18, 24], accent, 0.84);
    const bot = isNeutral ? mixRgb([18, 20, 26], accent, 0.32) : mixRgb([12, 14, 20], accent, 0.62);
    const blendedLum = rgbLuminance(mixRgb(top, bot, 0.45));
    useLightForegroundTheme = blendedLum > 0.62 && op >= 0.45;

    const bTopA = Math.min(0.84, Math.max(0.36, op * 0.76));
    const bBotA = Math.min(0.88, Math.max(0.4, op * 0.82));
    nonBlurBg = `linear-gradient(160deg, ${rgbaTuple(top, op)} 0%, ${rgbaTuple(bot, op)} 100%)`;
    blurTintBg = `linear-gradient(160deg, ${rgbaTuple(top, bTopA)} 0%, ${rgbaTuple(bot, bBotA)} 100%)`;
    solidBlurBg = `radial-gradient(130% 115% at 14% 0%, ${rgbaTuple(top, Math.min(0.92, Math.max(0.5, op * 0.88)))} 0%, ${rgbaTuple(bot, Math.min(0.94, Math.max(0.56, op * 0.92)))} 100%)`;
    previewBg = appearance.blurEnabled ? blurTintBg : nonBlurBg;
    headerBarBg = useLightForegroundTheme
      ? `linear-gradient(180deg, rgba(255, 255, 255, 0.24) 0%, rgba(0, 0, 0, 0.04) 100%)`
      : `linear-gradient(180deg, ${rgbaTuple(accent, 0.52)} 0%, ${rgbaTuple(accent, 0.26)} 100%)`;
    headerBarBorder = useLightForegroundTheme
      ? 'rgba(15, 15, 20, 0.14)'
      : 'rgba(255, 255, 255, 0.16)';
    countBg = useLightForegroundTheme ? 'rgba(15, 15, 20, 0.12)' : 'rgba(0, 0, 0, 0.24)';
  } else {
    // 'dark' surfaceTheme (Default): dark glass cohesively infused with group color
    if (isNeutral) {
      const [sr, sg, sb] = parseHexRgb(solidWallpaperHex);
      const solidLum = rgbLuminance([sr, sg, sb]);
      const baseA = Math.min(0.84, Math.max(0.42, op * 0.82));
      nonBlurBg = `rgba(10, 11, 14, ${op.toFixed(2)})`;
      blurTintBg = `rgba(10, 11, 15, ${Math.min(0.66, Math.max(0.2, op * 0.56)).toFixed(2)})`;
      solidBlurBg =
        solidLum < 0.35
          ? `radial-gradient(125% 110% at 12% 0%, rgba(255, 255, 255, 0.15) 0%, rgba(255, 255, 255, 0.03) 48%, rgba(0, 0, 0, 0.16) 100%), linear-gradient(155deg, rgba(${Math.min(255, sr + 28)}, ${Math.min(255, sg + 30)}, ${Math.min(255, sb + 36)}, ${baseA.toFixed(2)}) 0%, rgba(${Math.min(255, sr + 12)}, ${Math.min(255, sg + 14)}, ${Math.min(255, sb + 18)}, ${baseA.toFixed(2)}) 100%)`
          : `radial-gradient(125% 105% at 12% 0%, rgba(255, 255, 255, 0.2) 0%, rgba(22, 24, 30, ${Math.min(0.76, Math.max(0.44, op * 0.72)).toFixed(2)}) 58%, rgba(12, 14, 18, ${Math.min(0.82, op * 0.8).toFixed(2)}) 100%)`;
      previewBg = appearance.blurEnabled
        ? `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.14) 0%, rgba(15, 16, 22, ${Math.min(0.72, Math.max(0.32, op * 0.66)).toFixed(2)}) 64%, rgba(10, 11, 15, ${Math.min(0.78, Math.max(0.38, op * 0.74)).toFixed(2)}) 100%)`
        : nonBlurBg;
      headerBarBg = 'rgba(255, 255, 255, 0.04)';
      headerBarBorder = 'rgba(255, 255, 255, 0.08)';
      countBg = 'rgba(255, 255, 255, 0.07)';
    } else {
      const top = mixRgb([12, 13, 18], accent, 0.30);
      const bot = mixRgb([9, 10, 14], accent, 0.16);
      const bTopA = Math.min(0.74, Math.max(0.24, op * 0.64));
      const bBotA = Math.min(0.80, Math.max(0.28, op * 0.72));
      nonBlurBg = `linear-gradient(160deg, ${rgbaTuple(top, op)} 0%, ${rgbaTuple(bot, op)} 100%)`;
      blurTintBg = `linear-gradient(160deg, ${rgbaTuple(top, bTopA)} 0%, ${rgbaTuple(bot, bBotA)} 100%)`;
      solidBlurBg = `radial-gradient(125% 110% at 14% 0%, ${rgbaTuple(accent, Math.min(0.40, Math.max(0.18, op * 0.36)))} 0%, ${rgbaTuple(top, Math.min(0.82, Math.max(0.44, op * 0.78)))} 44%, ${rgbaTuple(bot, Math.min(0.88, Math.max(0.5, op * 0.84)))} 100%)`;
      previewBg = appearance.blurEnabled ? blurTintBg : nonBlurBg;
      headerBarBg = `linear-gradient(180deg, ${rgbaTuple(accent, 0.34)} 0%, ${rgbaTuple(accent, 0.16)} 100%)`;
      headerBarBorder = rgbaTuple(accent, 0.30);
      countBg = rgbaTuple(accent, 0.22);
    }
  }

  const borderColor =
    appearance.borderStyle === 'none'
      ? 'transparent'
      : appearance.borderStyle === 'accent'
        ? isNeutral
          ? useLightForegroundTheme
            ? 'rgba(15, 15, 20, 0.38)'
            : 'rgba(255, 255, 255, 0.44)'
          : rgbaTuple(accent, theme === 'tinted' ? 0.90 : 0.78)
        : isNeutral
          ? useLightForegroundTheme
            ? 'rgba(15, 15, 20, 0.15)'
            : 'rgba(255, 255, 255, 0.13)'
          : rgbaTuple(accent, theme === 'tinted' ? 0.56 : 0.38);

  const boxShadow =
    appearance.shadowStyle === 'none'
      ? 'none'
      : appearance.shadowStyle === 'deep'
        ? useLightForegroundTheme
          ? 'inset 0 1px 0 rgba(255, 255, 255, 0.85), inset 0 0 0 1px rgba(15, 15, 20, 0.08), 0 14px 36px rgba(0, 0, 0, 0.34)'
          : 'inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 -1px 0 rgba(0, 0, 0, 0.45), 0 14px 36px rgba(0, 0, 0, 0.56)'
        : useLightForegroundTheme
          ? 'inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 8px 24px rgba(0, 0, 0, 0.16)'
          : '0 8px 24px rgba(0, 0, 0, 0.34)';

  const lum = rgbLuminance(accent);
  const headerGlyphColor = useLightForegroundTheme
    ? lum > 0.72
      ? '#27272a'
      : colorHex
    : lum < 0.30
      ? '#f4f4f5'
      : colorHex;

  return {
    accentRgb: accent,
    accentRgbCss,
    isNeutralColor: isNeutral,
    useLightForegroundTheme,
    nonBlurBg,
    blurTintBg,
    solidBlurBg,
    previewBg,
    headerBarBg,
    headerBarBorder,
    borderColor,
    boxShadow,
    countBg,
    headerGlyphColor,
  };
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
