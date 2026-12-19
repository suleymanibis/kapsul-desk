import {
  isSupportedLanguage,
  type AppCategoryId,
  type AppTheme,
  CustomFolderRule,
  DesktopGroupProfileSlot,
  DesktopZoneDef,
  FolderAutoWatchMode,
  KapsulBackupPayload,
  NamedDesktopGroupProfile,
  NamedZoneProfile,
  PortableAppSettings,
  SemanticDesktopGroup,
  ZonePatternId,
  ZoneVisualStyle,
  ZoneWallpaperTheme,
} from '../../shared/types';
import { sanitizeGroupAppearancePatch } from '../../shared/groupAppearance';
import { DEFAULT_SETTINGS, type PersistedUserData } from './storageService';

const VALID_CATEGORIES = new Set<AppCategoryId>([
  'dev',
  'browsers',
  'games',
  'creative',
  'communication',
  'productivity',
  'security',
  'utilities',
  'other',
]);

const VALID_PATTERNS = new Set<ZonePatternId>([
  'command-quad',
  'dev-workbench',
  'gamer-arena',
  'edge-minimal',
  'six-deck',
]);

const VALID_THEMES = new Set<ZoneWallpaperTheme>([
  'current-wallpaper',
  'obsidian-grid',
  'midnight-slate',
  'amber-studio',
  'custom-image',
]);

const VALID_WATCH_MODES = new Set<FolderAutoWatchMode>([
  'smart-category',
  'custom-rules',
  'by-extension',
]);

const VALID_SEMANTIC_GROUPS = new Set<SemanticDesktopGroup>([
  'dev',
  'browsers',
  'games',
  'creative',
  'communication',
  'productivity',
  'security',
  'utilities',
  'other',
  'folders',
  'documents',
  'media',
  'system',
  'misc',
]);

function sanitizeStyleForExport(style: ZoneVisualStyle): ZoneVisualStyle {
  // Never export machine-specific local wallpaper file paths
  const isCustom = style.theme === 'custom-image';
  return {
    theme: isCustom ? 'current-wallpaper' : style.theme,
    panelOpacity: Math.max(0.35, Math.min(0.92, Number(style.panelOpacity) || 0.72)),
    showSubtitles: Boolean(style.showSubtitles),
    showGridOverlay: Boolean(style.showGridOverlay),
    applyWallpaper: Boolean(style.applyWallpaper),
    applyIconPositions: Boolean(style.applyIconPositions),
  };
}

const VALID_APP_THEMES = new Set<AppTheme>(['dark', 'light', 'system']);

export function buildPortableBackup(data: PersistedUserData, appVersion: string): KapsulBackupPayload {
  const s = data.settings;
  const portableSettings: PortableAppSettings = {
    language: isSupportedLanguage(s.language) ? s.language : 'tr',
    theme: VALID_APP_THEMES.has(s.theme) ? s.theme : 'dark',
    autoWatchDesktop: Boolean(s.autoWatchDesktop),
    autoWatchDelayMs: Math.max(800, Math.min(8000, Number(s.autoWatchDelayMs) || 2000)),
    autoWatchFolder: Boolean(s.autoWatchFolder),
    autoWatchFolderMode: VALID_WATCH_MODES.has(s.autoWatchFolderMode)
      ? s.autoWatchFolderMode
      : 'smart-category',
    autoWatchFolderPrefixNumbers: Boolean(s.autoWatchFolderPrefixNumbers),
    antiScrambleDesktop: Boolean(s.antiScrambleDesktop),
    minimizeToTray: Boolean(s.minimizeToTray),
    launchAtStartup: Boolean(s.launchAtStartup),
    defaultCleanMode: s.defaultCleanMode === 'permanent' ? 'permanent' : 'trash',
    autoCheckUpdates: Boolean(s.autoCheckUpdates),
    globalPaletteShortcut: Boolean(s.globalPaletteShortcut),
    uptimeAlertsEnabled: Boolean(s.uptimeAlertsEnabled),
    uptimeThresholdHours: Math.max(1, Math.min(48, Math.round(Number(s.uptimeThresholdHours) || 4))),
    uptimeMaxNotifications: Math.max(1, Math.min(20, Math.round(Number(s.uptimeMaxNotifications) || 3))),
    uptimeIntervalMinutes: Math.max(5, Math.min(240, Math.round(Number(s.uptimeIntervalMinutes) || 30))),
  };

  return {
    schemaVersion: 1,
    appVersion,
    exportedAt: new Date().toISOString(),
    settings: portableSettings,
    customFolderRules: data.customFolderRules.map((r) => {
      const rule: CustomFolderRule = {
        id: r.id,
        folderName: r.folderName,
        extensions: [...r.extensions],
        enabled: Boolean(r.enabled),
      };
      const pattern = typeof r.namePattern === 'string' ? r.namePattern.trim().slice(0, 120) : '';
      if (pattern) rule.namePattern = pattern;
      if (typeof r.minAgeDays === 'number' && Number.isFinite(r.minAgeDays) && r.minAgeDays > 0) {
        rule.minAgeDays = Math.min(36500, Math.round(r.minAgeDays));
      }
      if (typeof r.minSizeMb === 'number' && Number.isFinite(r.minSizeMb) && r.minSizeMb > 0) {
        rule.minSizeMb = Math.min(1048576, Math.round(r.minSizeMb * 100) / 100);
      }
      return rule;
    }),
    categoryOverrides: { ...data.categoryOverrides },
    favorites: Array.from(new Set(data.favorites)),
    palettePinnedApps: Array.isArray(data.palettePinnedApps)
      ? Array.from(new Set(data.palettePinnedApps)).slice(0, 24)
      : null,
    savedZoneProfiles: data.savedZoneProfiles.map((p) => ({
      id: p.id,
      name: p.name,
      patternId: p.patternId,
      zones: p.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] })),
      style: sanitizeStyleForExport(p.style),
      // Keep only non-path icon name overrides to stay machine-portable
      manualOverrides: Object.fromEntries(
        Object.entries(p.manualOverrides ?? {}).filter(
          ([k, v]) => typeof k === 'string' && typeof v === 'string' && !/^[a-z]:\\/i.test(k)
        )
      ),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
    savedGroupProfiles: (data.savedGroupProfiles ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      groups: p.groups.map((g) => ({
        ...g,
        matchGroups: [...g.matchGroups],
        ...(Array.isArray(g.pinnedItemKeys) && g.pinnedItemKeys.length > 0
          ? { pinnedItemKeys: [...g.pinnedItemKeys] }
          : {}),
        ...(g.weatherConfig ? { weatherConfig: { ...g.weatherConfig } } : {}),
      })),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateZoneDef(raw: unknown): DesktopZoneDef | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.title !== 'string') return null;
  const xPct = Number(raw.xPct);
  const yPct = Number(raw.yPct);
  const wPct = Number(raw.wPct);
  const hPct = Number(raw.hPct);
  if (
    !Number.isFinite(xPct) ||
    !Number.isFinite(yPct) ||
    !Number.isFinite(wPct) ||
    !Number.isFinite(hPct) ||
    xPct < 0 ||
    yPct < 0 ||
    wPct <= 0 ||
    hPct <= 0 ||
    xPct + wPct > 105 ||
    yPct + hPct > 105
  ) {
    return null;
  }
  const matchGroups = Array.isArray(raw.matchGroups)
    ? raw.matchGroups.filter(
        (g): g is SemanticDesktopGroup =>
          typeof g === 'string' && VALID_SEMANTIC_GROUPS.has(g as SemanticDesktopGroup)
      )
    : [];
  return {
    id: raw.id.trim().slice(0, 64),
    title: raw.title.slice(0, 64),
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle.slice(0, 120) : '',
    accent:
      typeof raw.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.accent)
        ? raw.accent
        : '#38bdf8',
    xPct,
    yPct,
    wPct,
    hPct,
    matchGroups,
    isFallback: raw.isFallback ? true : undefined,
  };
}

export function parseAndValidateBackup(
  rawJson: string
): { ok: true; payload: KapsulBackupPayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Geçersiz JSON dosyası.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Yedek dosyası geçerli bir nesne değil.' };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: `Desteklenmeyen yedek şema sürümü: ${String(parsed.schemaVersion ?? 'yok')}.`,
    };
  }

  if (!isRecord(parsed.settings)) {
    return { ok: false, error: 'Yedek dosyasında settings alanı eksik veya geçersiz.' };
  }

  const rs = parsed.settings;
  const settings: PortableAppSettings = {
    language: isSupportedLanguage(rs.language) ? rs.language : 'tr',
    theme:
      typeof rs.theme === 'string' && VALID_APP_THEMES.has(rs.theme as AppTheme)
        ? (rs.theme as AppTheme)
        : DEFAULT_SETTINGS.theme,
    autoWatchDesktop:
      typeof rs.autoWatchDesktop === 'boolean'
        ? rs.autoWatchDesktop
        : DEFAULT_SETTINGS.autoWatchDesktop,
    autoWatchDelayMs:
      typeof rs.autoWatchDelayMs === 'number' && Number.isFinite(rs.autoWatchDelayMs)
        ? Math.max(800, Math.min(8000, Math.round(rs.autoWatchDelayMs)))
        : DEFAULT_SETTINGS.autoWatchDelayMs,
    autoWatchFolder:
      typeof rs.autoWatchFolder === 'boolean'
        ? rs.autoWatchFolder
        : DEFAULT_SETTINGS.autoWatchFolder,
    autoWatchFolderMode:
      typeof rs.autoWatchFolderMode === 'string' &&
      VALID_WATCH_MODES.has(rs.autoWatchFolderMode as FolderAutoWatchMode)
        ? (rs.autoWatchFolderMode as FolderAutoWatchMode)
        : DEFAULT_SETTINGS.autoWatchFolderMode,
    autoWatchFolderPrefixNumbers:
      typeof rs.autoWatchFolderPrefixNumbers === 'boolean'
        ? rs.autoWatchFolderPrefixNumbers
        : DEFAULT_SETTINGS.autoWatchFolderPrefixNumbers,
    antiScrambleDesktop:
      typeof rs.antiScrambleDesktop === 'boolean'
        ? rs.antiScrambleDesktop
        : DEFAULT_SETTINGS.antiScrambleDesktop,
    minimizeToTray:
      typeof rs.minimizeToTray === 'boolean' ? rs.minimizeToTray : DEFAULT_SETTINGS.minimizeToTray,
    launchAtStartup:
      typeof rs.launchAtStartup === 'boolean'
        ? rs.launchAtStartup
        : DEFAULT_SETTINGS.launchAtStartup,
    defaultCleanMode: rs.defaultCleanMode === 'permanent' ? 'permanent' : 'trash',
    autoCheckUpdates:
      typeof rs.autoCheckUpdates === 'boolean'
        ? rs.autoCheckUpdates
        : DEFAULT_SETTINGS.autoCheckUpdates,
    globalPaletteShortcut:
      typeof rs.globalPaletteShortcut === 'boolean'
        ? rs.globalPaletteShortcut
        : Boolean(DEFAULT_SETTINGS.globalPaletteShortcut),
    uptimeAlertsEnabled:
      typeof rs.uptimeAlertsEnabled === 'boolean'
        ? rs.uptimeAlertsEnabled
        : DEFAULT_SETTINGS.uptimeAlertsEnabled,
    uptimeThresholdHours:
      typeof rs.uptimeThresholdHours === 'number' && Number.isFinite(rs.uptimeThresholdHours)
        ? Math.max(1, Math.min(48, Math.round(rs.uptimeThresholdHours)))
        : DEFAULT_SETTINGS.uptimeThresholdHours,
    uptimeMaxNotifications:
      typeof rs.uptimeMaxNotifications === 'number' && Number.isFinite(rs.uptimeMaxNotifications)
        ? Math.max(1, Math.min(20, Math.round(rs.uptimeMaxNotifications)))
        : DEFAULT_SETTINGS.uptimeMaxNotifications,
    uptimeIntervalMinutes:
      typeof rs.uptimeIntervalMinutes === 'number' && Number.isFinite(rs.uptimeIntervalMinutes)
        ? Math.max(5, Math.min(240, Math.round(rs.uptimeIntervalMinutes)))
        : DEFAULT_SETTINGS.uptimeIntervalMinutes,
  };

  if (!Array.isArray(parsed.customFolderRules)) {
    return { ok: false, error: 'customFolderRules alanı dizi olmalıdır.' };
  }

  const customFolderRules: CustomFolderRule[] = [];
  for (const rawRule of parsed.customFolderRules.slice(0, 100)) {
    if (!isRecord(rawRule)) continue;
    const id = typeof rawRule.id === 'string' && rawRule.id.trim() ? rawRule.id.trim() : `rule-${customFolderRules.length + 1}`;
    const folderName =
      typeof rawRule.folderName === 'string' ? rawRule.folderName.trim().slice(0, 80) : '';
    if (!folderName) continue;
    const extensions = Array.isArray(rawRule.extensions)
      ? Array.from(
          new Set(
            rawRule.extensions
              .filter((e): e is string => typeof e === 'string')
              .map((e) => e.trim().toLowerCase().replace(/^\./, ''))
              .filter((e) => e.length > 0 && e.length <= 20)
          )
        )
      : [];
    const rule: CustomFolderRule = {
      id,
      folderName,
      extensions,
      enabled: typeof rawRule.enabled === 'boolean' ? rawRule.enabled : true,
    };
    const namePattern =
      typeof rawRule.namePattern === 'string' ? rawRule.namePattern.trim().slice(0, 120) : '';
    if (namePattern) {
      rule.namePattern = namePattern;
    }
    if (
      typeof rawRule.minAgeDays === 'number' &&
      Number.isFinite(rawRule.minAgeDays) &&
      rawRule.minAgeDays > 0
    ) {
      rule.minAgeDays = Math.min(36500, Math.round(rawRule.minAgeDays));
    }
    if (
      typeof rawRule.minSizeMb === 'number' &&
      Number.isFinite(rawRule.minSizeMb) &&
      rawRule.minSizeMb > 0
    ) {
      rule.minSizeMb = Math.min(1048576, Math.round(rawRule.minSizeMb * 100) / 100);
    }
    customFolderRules.push(rule);
  }

  if (!isRecord(parsed.categoryOverrides)) {
    return { ok: false, error: 'categoryOverrides alanı nesne olmalıdır.' };
  }

  const categoryOverrides: Record<string, AppCategoryId> = {};
  for (const [k, v] of Object.entries(parsed.categoryOverrides)) {
    if (typeof v === 'string' && VALID_CATEGORIES.has(v as AppCategoryId)) {
      categoryOverrides[k] = v as AppCategoryId;
    }
  }

  if (!Array.isArray(parsed.favorites)) {
    return { ok: false, error: 'favorites alanı dizi olmalıdır.' };
  }
  const favorites = Array.from(
    new Set(parsed.favorites.filter((f): f is string => typeof f === 'string' && f.trim().length > 0))
  ).slice(0, 500);

  let palettePinnedApps: string[] | null | undefined;
  if (parsed.palettePinnedApps === null) {
    palettePinnedApps = null;
  } else if (Array.isArray(parsed.palettePinnedApps)) {
    palettePinnedApps = Array.from(
      new Set(
        parsed.palettePinnedApps.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      )
    ).slice(0, 24);
  }

  if (parsed.savedZoneProfiles !== undefined && !Array.isArray(parsed.savedZoneProfiles)) {
    return { ok: false, error: 'savedZoneProfiles alanı dizi olmalıdır.' };
  }

  const savedZoneProfiles: NamedZoneProfile[] = [];
  for (const rawProf of (parsed.savedZoneProfiles ?? []).slice(0, 20)) {
    if (!isRecord(rawProf)) continue;
    const name = typeof rawProf.name === 'string' ? rawProf.name.trim().slice(0, 48) : '';
    const patternId =
      typeof rawProf.patternId === 'string' && VALID_PATTERNS.has(rawProf.patternId as ZonePatternId)
        ? (rawProf.patternId as ZonePatternId)
        : null;
    if (!name || !patternId || !Array.isArray(rawProf.zones)) continue;
    const zones = rawProf.zones
      .map(validateZoneDef)
      .filter((z): z is DesktopZoneDef => z !== null);
    if (zones.length === 0) continue;

    const rawStyle = isRecord(rawProf.style) ? rawProf.style : {};
    const theme =
      typeof rawStyle.theme === 'string' && VALID_THEMES.has(rawStyle.theme as ZoneWallpaperTheme)
        ? (rawStyle.theme as ZoneWallpaperTheme)
        : 'current-wallpaper';
    const style = sanitizeStyleForExport({
      theme,
      panelOpacity: typeof rawStyle.panelOpacity === 'number' ? rawStyle.panelOpacity : 0.72,
      showSubtitles: typeof rawStyle.showSubtitles === 'boolean' ? rawStyle.showSubtitles : true,
      showGridOverlay:
        typeof rawStyle.showGridOverlay === 'boolean' ? rawStyle.showGridOverlay : true,
      applyWallpaper:
        typeof rawStyle.applyWallpaper === 'boolean' ? rawStyle.applyWallpaper : true,
      applyIconPositions:
        typeof rawStyle.applyIconPositions === 'boolean' ? rawStyle.applyIconPositions : true,
    });

    const manualOverrides: Record<string, string> = {};
    if (isRecord(rawProf.manualOverrides)) {
      const validZoneIds = new Set(zones.map((z) => z.id));
      for (const [k, v] of Object.entries(rawProf.manualOverrides)) {
        if (typeof v === 'string' && validZoneIds.has(v) && !/^[a-z]:\\/i.test(k)) {
          manualOverrides[k] = v;
        }
      }
    }

    const now = new Date().toISOString();
    savedZoneProfiles.push({
      id:
        typeof rawProf.id === 'string' && rawProf.id.trim()
          ? rawProf.id.trim().slice(0, 64)
          : `zprof-imp-${savedZoneProfiles.length + 1}`,
      name,
      patternId,
      zones,
      style,
      manualOverrides,
      createdAt: typeof rawProf.createdAt === 'string' ? rawProf.createdAt : now,
      updatedAt: typeof rawProf.updatedAt === 'string' ? rawProf.updatedAt : now,
    });
  }

  const savedGroupProfiles: NamedDesktopGroupProfile[] = [];
  if (Array.isArray(parsed.savedGroupProfiles)) {
    const now = new Date().toISOString();
    for (const rawProf of parsed.savedGroupProfiles.slice(0, 20)) {
      if (!isRecord(rawProf)) continue;
      const name = typeof rawProf.name === 'string' ? rawProf.name.trim().slice(0, 48) : '';
      if (!name || !Array.isArray(rawProf.groups)) continue;
      const slots: DesktopGroupProfileSlot[] = [];
      for (const rawSlot of rawProf.groups.slice(0, 7)) {
        if (!isRecord(rawSlot)) continue;
        const title = typeof rawSlot.title === 'string' ? rawSlot.title.trim().slice(0, 48) : '';
        if (!title) continue;
        const kind =
          rawSlot.kind === 'todo' || rawSlot.kind === 'weather' ? rawSlot.kind : 'files';
        const matchGroups = Array.isArray(rawSlot.matchGroups)
          ? rawSlot.matchGroups.filter(
              (g): g is SemanticDesktopGroup =>
                typeof g === 'string' && VALID_SEMANTIC_GROUPS.has(g as SemanticDesktopGroup)
            )
          : [];
        const pinnedItemKeys = Array.isArray(rawSlot.pinnedItemKeys)
          ? Array.from(
              new Set(
                rawSlot.pinnedItemKeys
                  .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
                  .map((k) => k.trim().toLowerCase())
              )
            ).slice(0, 200)
          : undefined;
        const rawWeather = isRecord(rawSlot.weatherConfig) ? rawSlot.weatherConfig : null;
        const weatherConfig =
          kind === 'weather' && rawWeather
            ? (() => {
                const consent = rawWeather.autoLocationConsent === true;
                const mode = rawWeather.mode === 'auto' && consent ? ('auto' as const) : ('manual' as const);
                return {
                  mode,
                  autoLocationConsent: consent,
                  city: typeof rawWeather.city === 'string' ? rawWeather.city.trim().slice(0, 80) : '',
                  ...(typeof rawWeather.country === 'string' && rawWeather.country.trim()
                    ? { country: rawWeather.country.trim().slice(0, 60) }
                    : {}),
                  ...(typeof rawWeather.latitude === 'number' && Number.isFinite(rawWeather.latitude)
                    ? { latitude: rawWeather.latitude }
                    : {}),
                  ...(typeof rawWeather.longitude === 'number' && Number.isFinite(rawWeather.longitude)
                    ? { longitude: rawWeather.longitude }
                    : {}),
                  unit: rawWeather.unit === 'f' ? ('f' as const) : ('c' as const),
                };
              })()
            : undefined;
        slots.push({
          title,
          kind,
          color:
            typeof rawSlot.color === 'string' && /^#[0-9a-f]{6}$/i.test(rawSlot.color)
              ? rawSlot.color
              : '#6b8cae',
          bgOpacity:
            typeof rawSlot.bgOpacity === 'number' && Number.isFinite(rawSlot.bgOpacity)
              ? Math.max(0.15, Math.min(0.95, rawSlot.bgOpacity))
              : 0.72,
          ...sanitizeGroupAppearancePatch(rawSlot),
          ...(rawSlot.locked === true ? { locked: true } : {}),
          ...(rawSlot.collapsed === true ? { collapsed: true } : {}),
          xPct: Math.max(0, Math.min(92, Number(rawSlot.xPct) || 2)),
          yPct: Math.max(0, Math.min(92, Number(rawSlot.yPct) || 3)),
          wPct: Math.max(12, Math.min(96, Number(rawSlot.wPct) || 28)),
          hPct: Math.max(14, Math.min(96, Number(rawSlot.hPct) || 40)),
          matchGroups,
          isFallback: rawSlot.isFallback ? true : undefined,
          ...(pinnedItemKeys && pinnedItemKeys.length > 0 ? { pinnedItemKeys } : {}),
          ...(weatherConfig ? { weatherConfig } : {}),
        });
      }
      if (slots.length === 0) continue;
      savedGroupProfiles.push({
        id:
          typeof rawProf.id === 'string' && rawProf.id.trim()
            ? rawProf.id.trim().slice(0, 64)
            : `gprof-imp-${savedGroupProfiles.length + 1}`,
        name,
        groups: slots,
        createdAt: typeof rawProf.createdAt === 'string' ? rawProf.createdAt : now,
        updatedAt: typeof rawProf.updatedAt === 'string' ? rawProf.updatedAt : now,
      });
    }
  }

  return {
    ok: true,
    payload: {
      schemaVersion: 1,
      appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : 'unknown',
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      settings,
      customFolderRules,
      categoryOverrides,
      favorites,
      ...(palettePinnedApps !== undefined ? { palettePinnedApps } : {}),
      savedZoneProfiles,
      ...(savedGroupProfiles.length > 0 ? { savedGroupProfiles } : {}),
    },
  };
}
