export type AppCategoryId =
  | 'dev'
  | 'browsers'
  | 'games'
  | 'creative'
  | 'communication'
  | 'productivity'
  | 'security'
  | 'utilities'
  | 'other';

export interface AppCategoryMeta {
  id: AppCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
  order: number;
}

export type AppSource =
  | 'steam'
  | 'epic'
  | 'riot'
  | 'startmenu'
  | 'registry'
  | 'uwp'
  | 'desktop';

export type SystemCriticalLevel = 'none' | 'warning' | 'critical';

export type SystemCriticalReasonKey =
  | 'driver-hardware'
  | 'windows-core'
  | 'security-av'
  | 'runtime-dev'
  | 'oem-vendor';

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string;
  version: string;
  category: AppCategoryId;
  categoryAuto: AppCategoryId;
  categoryOverridden: boolean;
  sources: AppSource[];
  launchTarget: string;
  launchType: 'exe' | 'lnk' | 'uri' | 'uwp';
  installLocation?: string;
  iconPath?: string;
  iconDataUrl?: string;
  sizeBytes?: number;
  installDate?: string;
  isGame: boolean;
  isFavorite?: boolean;
  platformBadge?: string;
  uninstallString?: string;
  quietUninstallString?: string;
  steamAppId?: string;
  systemCriticalLevel: SystemCriticalLevel;
  systemCriticalReasonKey?: SystemCriticalReasonKey;
}

export interface AppScanResult {
  apps: InstalledApp[];
  scannedAt: string;
  durationMs: number;
  stats: {
    total: number;
    games: number;
    byCategory: Record<AppCategoryId, number>;
  };
}

// Desktop Organizer Types
export type DesktopPatternId =
  | 'smart-categories'
  | 'developer-studio'
  | 'gamer-cockpit'
  | 'minimalist-zen'
  | 'by-file-type'
  | 'chronological';

export interface DesktopPatternMeta {
  id: DesktopPatternId;
  name: string;
  tagline: string;
  description: string;
  buckets: string[];
  accent: string;
  recommended?: boolean;
}

export interface DesktopItem {
  name: string;
  fullPath: string;
  isDirectory: boolean;
  isShortcut: boolean;
  isPublicDesktop: boolean;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  shortcutTarget?: string;
  detectedAppCategory?: AppCategoryId;
}

export interface DesktopAnalyzeResult {
  desktopPath: string;
  publicDesktopPath: string;
  items: DesktopItem[];
  totalSizeBytes: number;
  userItemCount: number;
  publicItemCount: number;
}

export interface OrganizePlanOptions {
  keepShortcutsLoose: boolean;
  includeExistingFolders: boolean;
  prefixNumbers: boolean;
}

export interface PlannedMove {
  id: string;
  sourcePath: string;
  targetDir: string;
  targetPath: string;
  fileName: string;
  bucket: string;
  sizeBytes: number;
  isDirectory: boolean;
  reason: string;
  enabled: boolean;
  collisionRename?: string;
}

export interface OrganizePlan {
  rootPath: string;
  patternId: string;
  patternName: string;
  moves: PlannedMove[];
  skipped: Array<{ name: string; fullPath: string; reason: string }>;
  buckets: Array<{ name: string; count: number; totalSizeBytes: number; items: string[] }>;
  totalFiles: number;
  totalSizeBytes: number;
}

export interface ApplyPlanResult {
  transactionId: string;
  movedCount: number;
  failedCount: number;
  errors: Array<{ path: string; message: string }>;
}

// Folder Categorizer Types
export type FolderMode =
  | 'smart-category'
  | 'by-extension'
  | 'by-date'
  | 'by-size'
  | 'custom-rules';

export interface CustomFolderRule {
  id: string;
  folderName: string;
  extensions: string[]; // lowercase without dot e.g. ['psd', 'fig']
  namePattern?: string; // optional glob/wildcard or /regex/ e.g. 'Fatura*', '*Screenshot*'
  minAgeDays?: number; // optional minimum file age in days e.g. 30
  minSizeMb?: number; // optional minimum file size in MB e.g. 500
  enabled: boolean;
}

export interface FolderAnalyzeOptions {
  mode: FolderMode;
  includeSubfolders: boolean;
  groupRareExtensions: boolean;
  prefixNumbers: boolean;
  customRules?: CustomFolderRule[];
}

export interface FolderStats {
  folderPath: string;
  totalFiles: number;
  totalFolders: number;
  totalSizeBytes: number;
  breakdown: Array<{ label: string; count: number; sizeBytes: number; color: string }>;
}

// Undo History Types
export interface HistoryTransaction {
  id: string;
  kind: 'desktop' | 'folder';
  label: string;
  rootPath: string;
  createdAt: string;
  undone: boolean;
  moves: Array<{ from: string; to: string }>;
  createdDirs: string[];
}

export interface UndoResult {
  transactionId: string;
  restoredCount: number;
  failedCount: number;
  removedDirs: number;
  errors: Array<{ path: string; message: string }>;
}

// Junk Cleaner Types (Declarative Command-Based Cleaning Engine)
export type JunkCategoryId =
  | 'user-temp'
  | 'windows-temp'
  | 'recycle-bin'
  | 'browser-cache'
  | 'app-caches'
  | 'windows-logs'
  | 'thumbnail-cache'
  | 'crash-dumps'
  | 'sqlite-vacuum'
  | 'explorer-mru'
  | 'old-installers'
  | 'empty-folders'
  | 'dev-caches'
  | 'gamer-caches';

export type JunkCategoryGroup = 'standard' | 'advanced' | 'developer' | 'gamer';

export type JunkCleanMode = 'trash' | 'permanent' | 'shred';

export type JunkActionCommandKind =
  | 'delete'
  | 'truncate'
  | 'json-prune'
  | 'ini-prune'
  | 'winreg-delete'
  | 'sqlite-vacuum'
  | 'empty-recycle-bin';

export interface JunkSubBreakdown {
  label: string;
  sizeBytes: number;
  fileCount: number;
}

export interface JunkFileEntry {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  isDirectory?: boolean;
  command?: JunkActionCommandKind;
  detail?: string;
}

export interface JunkCategoryScan {
  id: JunkCategoryId;
  group?: JunkCategoryGroup;
  title: string;
  description: string;
  risk: 'safe' | 'review';
  defaultSelected: boolean;
  fileCount: number;
  totalSizeBytes: number;
  sampleFiles: JunkFileEntry[];
  allPaths: string[];
  breakdown?: JunkSubBreakdown[];
  accessNote?: string;
  runningApps?: string[];
  engineCommands?: JunkActionCommandKind[];
}

export interface JunkScanOptions {
  whitelistPatterns?: string[];
  includeRecentTemp?: boolean;
}

export interface JunkScanResult {
  categories: JunkCategoryScan[];
  totalReclaimableBytes: number;
  totalFiles: number;
  scannedAt: string;
  durationMs: number;
  engineVersion?: string;
  customRulesLoaded?: number;
}

export interface JunkCleanResult {
  cleanedFiles: number;
  skippedFiles: number;
  failedFiles: number;
  freedBytes: number;
  mode: JunkCleanMode;
  cancelled?: boolean;
  durationMs: number;
  errors: Array<{ path: string; message: string }>;
  shreddedFiles?: number;
  vacuumedDbs?: number;
  truncatedFiles?: number;
  registryCleaned?: number;
  structuredPruned?: number;
  deferredToReboot?: number;
}

export interface JunkCleanProgress {
  activeCategoryId: JunkCategoryId;
  activeCommand?: JunkActionCommandKind;
  processedFiles: number;
  totalFiles: number;
  percent: number;
  cleanedFiles: number;
  skippedFiles: number;
  freedBytes: number;
  currentFile: string;
  elapsedMs: number;
  rateFilesPerSec: number;
}

// Startup Apps Manager Types
export type StartupScope = 'hkcu-run' | 'hklm-run' | 'hklm-run32' | 'user-folder' | 'common-folder';

export type StartupImpact = 'low' | 'medium' | 'high' | 'unknown';

export interface StartupAppEntry {
  id: string;
  name: string;
  command: string;
  targetPath: string;
  args?: string;
  scope: StartupScope;
  sourceDetail?: string;
  enabled: boolean;
  canToggle: boolean;
  canDelete: boolean;
  publisher: string;
  iconPath?: string;
  impact: StartupImpact;
  impactEstimated?: boolean;
}

export interface AddStartupAppInput {
  name: string;
  targetPath: string;
  args?: string;
}

// App Usage & Resource Telemetry Types
export type UsageRange = 'today' | '7d' | 'all';

export interface AppUsageSummary {
  key: string;
  displayName: string;
  processName: string;
  executablePath: string;
  iconPath?: string;
  category: AppCategoryId;
  isRunningNow: boolean;
  isForegroundNow: boolean;
  activeSeconds: number;
  runningSeconds: number;
  avgRamBytes: number;
  peakRamBytes: number;
  liveRamBytes: number;
  avgCpuPct: number;
  liveCpuPct: number;
  avgGpuPct: number;
  liveGpuPct: number;
  storageBytes: number;
  sampleCount: number;
  lastSeenAt: string;
}

export interface UsageTimelinePoint {
  key: string;
  label: string;
  activeSeconds: number;
  runningSeconds: number;
  isCurrent?: boolean;
}

export interface UsageSnapshot {
  range: UsageRange;
  items: AppUsageSummary[];
  timeline?: UsageTimelinePoint[];
  totalActiveSeconds: number;
  totalRunningSeconds: number;
  liveTotalRamBytes: number;
  liveTotalCpuPct: number;
  liveTotalGpuPct: number;
  lastSampledAt: string | null;
  trackingActive: boolean;
}

export type SystemDriveType = 'fixed' | 'removable' | 'network' | 'cdrom' | 'other';

export interface SystemDriveInfo {
  letter: string;
  mount: string;
  label: string;
  driveType: SystemDriveType;
  fileSystem?: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPct: number;
  isSystem: boolean;
}

export interface SystemTelemetry {
  hostname: string;
  username: string;
  osVersion: string;
  uptimeSeconds: number;
  totalMemBytes: number;
  freeMemBytes: number;
  diskFreeBytes: number;
  diskTotalBytes: number;
  drives: SystemDriveInfo[];
  quickPaths: {
    desktop: string;
    downloads: string;
    documents: string;
    pictures: string;
  };
}

// Visual Desktop Zones (Wallpaper Overlay + Native Icon Placement)
export type ZonePatternId =
  | 'command-quad'
  | 'dev-workbench'
  | 'gamer-arena'
  | 'edge-minimal'
  | 'six-deck';

export type ZoneWallpaperTheme =
  | 'current-wallpaper'
  | 'obsidian-grid'
  | 'midnight-slate'
  | 'amber-studio'
  | 'custom-image';

export type SemanticDesktopGroup =
  | AppCategoryId
  | 'folders'
  | 'documents'
  | 'media'
  | 'system'
  | 'misc';

export interface DesktopZoneDef {
  id: string;
  title: string;
  subtitle: string;
  accent: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  matchGroups: SemanticDesktopGroup[];
  isFallback?: boolean;
}

export interface ZonePatternMeta {
  id: ZonePatternId;
  name: string;
  tagline: string;
  description: string;
  recommended?: boolean;
  zones: DesktopZoneDef[];
}

export interface DesktopZoneRestoreResult {
  restoredIcons: number;
  totalSnapshotIcons: number;
  unplacedIcons: string[];
  restoredWallpaper: boolean;
  wallpaperWarning?: string;
}

export interface LiveDesktopIcon {
  index: number;
  name: string;
  parsingPath: string;
  x: number;
  y: number;
  isSystemIcon: boolean;
  isDirectory: boolean;
  isShortcut: boolean;
  semanticGroup: SemanticDesktopGroup;
}

export interface LiveDesktopState {
  screenWidth: number;
  screenHeight: number;
  workArea: { x: number; y: number; width: number; height: number };
  dpi: number;
  spacing: { x: number; y: number };
  folderFlags: number;
  autoArrange: boolean;
  snapToGrid: boolean;
  currentWallpaperPath: string;
  wallpaperStyle?: string;
  tileWallpaper?: string;
  wallpaperPreviewDataUrl: string | null;
  icons: LiveDesktopIcon[];
}

export interface ZoneVisualStyle {
  theme: ZoneWallpaperTheme;
  customImagePath?: string;
  panelOpacity: number; // 0.35..0.92
  showSubtitles: boolean;
  showGridOverlay: boolean;
  applyWallpaper: boolean;
  applyIconPositions: boolean;
}

export interface ZoneIconPlacement {
  name: string;
  parsingPath: string;
  zoneId: string;
  x: number;
  y: number;
  overflow: boolean;
}

export interface ZoneLayoutPlan {
  zones: Array<
    DesktopZoneDef & {
      pxRect: { x: number; y: number; width: number; height: number };
      capacity: number;
      icons: ZoneIconPlacement[];
    }
  >;
  placements: ZoneIconPlacement[];
  overflowCount: number;
}

export interface DesktopZoneSnapshot {
  id: string;
  createdAt: string;
  label: string;
  originalWallpaperPath: string;
  originalWallpaperStyle: string;
  originalTileWallpaper: string;
  originalFolderFlags: number;
  icons: Array<{ name: string; parsingPath: string; x: number; y: number }>;
  restored: boolean;
}

export interface ApplyZoneLayoutResult {
  snapshotId: string;
  positionedCount: number;
  totalIcons: number;
  wallpaperPath: string | null;
}

// Subfolder Management & Organization Types
export type SubfolderCategoryGroup =
  | 'Projeler_ve_Kod'
  | 'Medya_ve_Tasarim'
  | 'Belgeler'
  | 'Oyun_ve_Uygulama'
  | 'Arsiv_ve_Yedek'
  | 'Bos_Klasorler'
  | 'Diger';

export interface SubfolderEntry {
  name: string;
  fullPath: string;
  fileCount: number;
  subfolderCount: number;
  totalSizeBytes: number;
  modifiedAt: string;
  dominantGroup: SubfolderCategoryGroup;
}

export type BulkRenameCaseMode = 'keep' | 'lower' | 'upper' | 'title' | 'slug';

export interface BulkRenameOptions {
  prefix: string;
  suffix: string;
  findText: string;
  replaceText: string;
  caseMode: BulkRenameCaseMode;
  addNumbering: boolean;
}

export interface BulkRenamePreviewItem {
  fullPath: string;
  oldName: string;
  newName: string;
  changed: boolean;
  conflict: boolean;
}

export interface BulkRenameResult {
  transactionId: string;
  renamedCount: number;
  failedCount: number;
  errors: Array<{ path: string; message: string }>;
}

// Settings, Language, Theme, Live Auto-Watch & About Types
export type AppLanguage = 'tr' | 'en' | 'de' | 'es' | 'fr' | 'pt';

export const SUPPORTED_LANGUAGES: readonly AppLanguage[] = [
  'tr',
  'en',
  'de',
  'es',
  'fr',
  'pt',
] as const;

export const LANGUAGE_META: Record<
  AppLanguage,
  { code: string; nativeName: string; locale: string }
> = {
  tr: { code: 'TR', nativeName: 'Türkçe', locale: 'tr-TR' },
  en: { code: 'EN', nativeName: 'English', locale: 'en-US' },
  de: { code: 'DE', nativeName: 'Deutsch', locale: 'de-DE' },
  es: { code: 'ES', nativeName: 'Español', locale: 'es-ES' },
  fr: { code: 'FR', nativeName: 'Français', locale: 'fr-FR' },
  pt: { code: 'PT', nativeName: 'Português', locale: 'pt-BR' },
};

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export type AppTheme = 'dark' | 'light' | 'system';

export type FolderAutoWatchMode = 'smart-category' | 'custom-rules' | 'by-extension';

export type AutoLaunchMode = 'store' | 'registry' | 'dev';

export type AutoLaunchState =
  | 'enabled'
  | 'disabled'
  | 'disabled-by-user'
  | 'disabled-by-policy'
  | 'unsupported';

export interface AutoLaunchStatus {
  mode: AutoLaunchMode;
  supported: boolean;
  enabled: boolean;
  state: AutoLaunchState;
  registeredCommand?: string;
  error?: string;
}

export interface AppSettings {
  language: AppLanguage;
  theme: AppTheme;
  autoWatchDesktop: boolean;
  autoWatchDelayMs: number;
  autoWatchFolder: boolean;
  autoWatchFolderPath: string;
  /** Up to 2 watched folders for Folder Auto-Watch (capped at 2) */
  autoWatchFolderPaths?: string[];
  autoWatchFolderMode: FolderAutoWatchMode;
  autoWatchFolderPrefixNumbers: boolean;
  antiScrambleDesktop: boolean;
  desktopGroupsEnabled: boolean;
  desktopGroupsGridSnap?: boolean;
  desktopContextMenuEnabled: boolean;
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  defaultCleanMode: 'trash' | 'permanent';
  autoCheckUpdates: boolean;
  /** Whether the user has completed the first-run startup update check consent choice */
  updateCheckPrompted?: boolean;
  skippedUpdateVersion: string | null;
  globalPaletteShortcut?: boolean;
  uptimeAlertsEnabled: boolean;
  uptimeThresholdHours: number;
  uptimeMaxNotifications: number;
  uptimeIntervalMinutes: number;
  onboardingCompleted?: boolean;
}

export interface UptimeAlertStatus {
  enabled: boolean;
  thresholdHours: number;
  maxNotifications: number;
  intervalMinutes: number;
  uptimeSeconds: number;
  sentCount: number;
  lastSentAt: string | null;
}

// Auto-Updater Types (Optional, User-Controlled)
export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export type UpdateInstallMode = 'installer' | 'portable' | 'store';

export type StoreUpdateAvailability = 'live' | 'pending-certification' | 'unknown';

export interface UpdateReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  notes: string;
  publishedAt: string;
  releaseUrl: string;
  assetName: string | null;
  downloadUrl: string | null;
  assetSize: number;
  expectedSha256?: string | null;
  installMode: UpdateInstallMode;
  storeAvailability?: StoreUpdateAvailability;
  storeLiveVersion?: string | null;
}

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  installMode: UpdateInstallMode;
  release: UpdateReleaseInfo | null;
  skippedVersion: string | null;
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
  downloadedPath: string | null;
  verifiedSha256?: boolean;
  pendingStoreVersion?: string | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface ActiveZoneProfile {
  profileId?: string | null;
  profileName?: string | null;
  patternId: ZonePatternId;
  zones: DesktopZoneDef[];
  style?: ZoneVisualStyle;
  manualOverrides: Record<string, string>;
  screenWidth?: number;
  screenHeight?: number;
  updatedAt: string;
}

export interface NamedZoneProfile {
  id: string;
  name: string;
  patternId: ZonePatternId;
  zones: DesktopZoneDef[];
  style: ZoneVisualStyle;
  manualOverrides: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface AutoWatchEvent {
  id: string;
  timestamp: string;
  iconName: string;
  zoneTitle: string;
  x: number;
  y: number;
}

export interface AutoWatchStatus {
  running: boolean;
  hasActiveProfile: boolean;
  watchedDir: string;
  recentEvents: AutoWatchEvent[];
}

export interface FolderAutoWatchEvent {
  id: string;
  timestamp: string;
  fileName: string;
  targetBucket: string;
  folderPath: string;
  transactionId: string;
}

export interface FolderAutoWatchStatus {
  running: boolean;
  watchedDir: string;
  watchedDirs: string[];
  maxFolders: number;
  mode: FolderAutoWatchMode;
  prefixNumbers: boolean;
  recentEvents: FolderAutoWatchEvent[];
}

export interface AntiScrambleStatus {
  enabled: boolean;
  lockedResolution: { width: number; height: number } | null;
  lastRestoredAt: string | null;
  restoreCount: number;
}

export interface PortableAppSettings {
  language: AppLanguage;
  theme: AppTheme;
  autoWatchDesktop: boolean;
  autoWatchDelayMs: number;
  autoWatchFolder: boolean;
  autoWatchFolderMode: FolderAutoWatchMode;
  autoWatchFolderPrefixNumbers: boolean;
  antiScrambleDesktop: boolean;
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  defaultCleanMode: 'trash' | 'permanent';
  autoCheckUpdates: boolean;
  globalPaletteShortcut?: boolean;
  uptimeAlertsEnabled?: boolean;
  uptimeThresholdHours?: number;
  uptimeMaxNotifications?: number;
  uptimeIntervalMinutes?: number;
}

export interface KapsulBackupPayload {
  schemaVersion: 1;
  appVersion: string;
  exportedAt: string;
  settings: PortableAppSettings;
  customFolderRules: CustomFolderRule[];
  categoryOverrides: Record<string, AppCategoryId>;
  favorites: string[];
  palettePinnedApps?: string[] | null;
  savedZoneProfiles: NamedZoneProfile[];
  savedGroupProfiles?: NamedDesktopGroupProfile[];
}

export interface BackupExportResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
}

export interface BackupImportResult {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  summary?: {
    rulesCount: number;
    overridesCount: number;
    favoritesCount: number;
    profilesCount: number;
  };
}

export interface RuntimeAboutInfo {
  appVersion: string;
  electronVersion: string;
  nodeVersion: string;
  chromeVersion: string;
  dataDir: string;
}

export interface DiagnosticsExportResult {
  canceled: boolean;
  filePath?: string;
  generatedAt?: string;
  error?: string;
}

// Floating Desktop Group Windows (Fences-style Single-Overlay Architecture)
export type DesktopGroupTemplateId =
  | 'command-quad'
  | 'dev-workbench'
  | 'minimal-rails'
  | 'gamer-arena'
  | 'blank-starter';

export type SystemDesktopIconId =
  | 'this-pc'
  | 'recycle-bin'
  | 'control-panel'
  | 'user-files'
  | 'network';

export interface DesktopGroupItem {
  id: string;
  name: string;
  /** Current path on disk (vault path if vaulted, original path if reference, or shell URI if system) */
  currentPath: string;
  /** Original path on user Desktop (or CLSID for system desktop icons) so item restores 1:1 */
  originalPath: string;
  /** 'vaulted' = moved off Desktop; 'reference' = stays in place; 'system' = Windows shell icon */
  storageMode: 'vaulted' | 'reference' | 'system';
  systemIconId?: SystemDesktopIconId;
  isDirectory: boolean;
  extension: string;
  addedAt: string;
}

export type DesktopGroupKind = 'files' | 'todo' | 'weather';

export type DesktopGroupSurfaceTheme = 'dark' | 'light' | 'tinted';
export type DesktopGroupBorderStyle = 'subtle' | 'accent' | 'none';
export type DesktopGroupShadowStyle = 'soft' | 'deep' | 'none';
export type DesktopGroupHeaderStyle = 'bar' | 'minimal' | 'auto-hide';
export type DesktopGroupTitleAlign = 'left' | 'center';
export type DesktopGroupHeaderIcon =
  | 'dot'
  | 'folder'
  | 'apps'
  | 'gamepad'
  | 'code'
  | 'star'
  | 'briefcase'
  | 'music'
  | 'image'
  | 'shield'
  | 'none';
export type DesktopGroupViewMode = 'grid' | 'list';
export type DesktopGroupIconSize = 'sm' | 'md' | 'lg';
export type DesktopGroupLabelLines = 0 | 1 | 2;
export type DesktopGroupSortOrder = 'manual' | 'name-asc' | 'name-desc' | 'type' | 'recent';

export interface DesktopGroupAppearanceFields {
  surfaceTheme?: DesktopGroupSurfaceTheme;
  blurEnabled?: boolean;
  blurStrength?: number; // 6..32 px
  cornerRadius?: number; // 0..24 px
  borderStyle?: DesktopGroupBorderStyle;
  shadowStyle?: DesktopGroupShadowStyle;
  headerStyle?: DesktopGroupHeaderStyle;
  titleAlign?: DesktopGroupTitleAlign;
  headerIcon?: DesktopGroupHeaderIcon;
  showItemCount?: boolean;
  viewMode?: DesktopGroupViewMode;
  iconSize?: DesktopGroupIconSize;
  labelLines?: DesktopGroupLabelLines;
  sortOrder?: DesktopGroupSortOrder;
}

export type DesktopGroupUpdatePatch = Partial<
  Pick<
    DesktopGroupWindow,
    | 'title'
    | 'x'
    | 'y'
    | 'width'
    | 'height'
    | 'color'
    | 'bgOpacity'
    | 'locked'
    | 'collapsed'
    | 'matchGroups'
  > &
    DesktopGroupAppearanceFields
>;

export interface DesktopTodoItem {
  id: string;
  text: string;
  completed: boolean;
  /** Local calendar date YYYY-MM-DD */
  dueDate: string;
  createdAt: string;
}

export interface DesktopWeatherConfig {
  mode: 'auto' | 'manual';
  /** Explicit user consent required before sending IP to ipwho.is / geojs.io */
  autoLocationConsent?: boolean;
  city: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  unit: 'c' | 'f';
}

export interface WeatherForecastDay {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
}

export interface WeatherData {
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  weatherCode: number;
  isDay: boolean;
  daily: WeatherForecastDay[];
  fetchedAt: string;
}

export interface WeatherCityMatch {
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
}

export interface DesktopGroupProfileSlot extends DesktopGroupAppearanceFields {
  title: string;
  kind?: DesktopGroupKind;
  color: string;
  bgOpacity: number;
  locked?: boolean;
  collapsed?: boolean;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  matchGroups: SemanticDesktopGroup[];
  isFallback?: boolean;
  /** Optional saved desktop item keys (lowercase filename or system:<id>) to restore manual placement */
  pinnedItemKeys?: string[];
  /** Preserved location & unit settings for 'weather' widget slots */
  weatherConfig?: DesktopWeatherConfig;
}

export interface NamedDesktopGroupProfile {
  id: string;
  name: string;
  groups: DesktopGroupProfileSlot[];
  createdAt: string;
  updatedAt: string;
}

export interface DesktopGroupWindow extends DesktopGroupAppearanceFields {
  id: string;
  title: string;
  /** Group widget type (defaults to 'files') */
  kind?: DesktopGroupKind;
  x: number;
  y: number;
  /** User's intended resting X position before elastic reflow shifts */
  anchorX?: number;
  /** User's intended resting Y position before elastic reflow shifts */
  anchorY?: number;
  width: number;
  height: number;
  color: string; // hex accent color e.g. '#6b8cae'
  bgOpacity: number; // 0.15..0.95
  locked: boolean;
  collapsed: boolean;
  /** Semantic categories assigned to this group (used by auto-watch and templates/profiles) */
  matchGroups?: SemanticDesktopGroup[];
  isFallback?: boolean;
  items: DesktopGroupItem[];
  /** Tasks for 'todo' widget groups */
  todoItems?: DesktopTodoItem[];
  /** Location & unit settings for 'weather' widget groups */
  weatherConfig?: DesktopWeatherConfig;
  /** True when this group requires a password to reveal/open its hidden items */
  passwordProtected?: boolean;
  /** Stored only on disk in main process (never sent to renderer) */
  passwordHash?: string;
  /** Stored only on disk in main process (never sent to renderer) */
  passwordSalt?: string;
  /** Stored only on disk in main process (never sent to renderer) */
  recoveryKeyHash?: string;
  /** Stored only on disk in main process (never sent to renderer) */
  recoveryKeySalt?: string;
  /** Safe user-facing security question shown on Forgot Password */
  securityQuestion?: string;
  /** Stored only on disk in main process (never sent to renderer) */
  securityAnswerHash?: string;
  /** Stored only on disk in main process (never sent to renderer) */
  securityAnswerSalt?: string;
  /** Runtime computed flag sent to renderer: true if recovery key or security question exists */
  hasRecovery?: boolean;
  /** Runtime computed flag sent to renderer: true while locked and contents hidden */
  isPasswordLocked?: boolean;
  /** Runtime count of hidden items while locked (so filenames never leak) */
  hiddenItemCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RedoResult {
  transactionId: string;
  reappliedCount: number;
  failedCount: number;
  errors: Array<{ path: string; message: string }>;
}

export interface UndoRedoStatus {
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
}

export interface UndoRedoActionResult {
  ok: boolean;
  direction: 'undo' | 'redo';
  label?: string;
  error?: string;
  status: UndoRedoStatus;
}

export interface DesktopGroupTemplateDef {
  id: DesktopGroupTemplateId;
  nameTr: string;
  nameEn: string;
  names?: Record<AppLanguage, string>;
  taglineTr: string;
  taglineEn: string;
  taglines?: Record<AppLanguage, string>;
  recommended?: boolean;
  groups: Array<{
    titleTr: string;
    titleEn: string;
    titles?: Record<AppLanguage, string>;
    color: string;
    bgOpacity: number;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    matchGroups: SemanticDesktopGroup[];
    isFallback?: boolean;
  }>;
}

export interface DesktopGroupRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
}

export interface DesktopGroupsState {
  enabled: boolean;
  contextMenuEnabled: boolean;
  groups: DesktopGroupWindow[];
  /** Primary display workArea in Electron DIPs so preview & profile capture match overlay coords 1:1 */
  workArea?: { x: number; y: number; width: number; height: number };
}

export interface ActiveWallpaperInfo {
  dataUrl: string | null;
  sourcePath: string | null;
  isSolidColor: boolean;
  solidColorHex: string | null;
  objectFit: 'cover' | 'contain' | 'fill' | 'none';
}

// v1.8.0: WinGet App Updater (Official Microsoft Package Manager)
export interface WingetUpgradeItem {
  id: string;
  name: string;
  currentVersion: string;
  availableVersion: string;
  source: string;
}

export interface WingetCheckResult {
  available: boolean;
  wingetVersion?: string;
  upgrades: WingetUpgradeItem[];
  checkedAt: string;
  error?: string;
}

export interface WingetUpgradeProgress {
  activeId: string;
  activeName: string;
  completed: number;
  total: number;
  status: 'running' | 'success' | 'failed';
  message?: string;
}

export interface WingetUpgradeResult {
  ok: boolean;
  id: string;
  name: string;
  message?: string;
}

export interface WingetBatchUpgradeResult {
  total: number;
  succeeded: number;
  failed: number;
  cancelled?: boolean;
  results: WingetUpgradeResult[];
}

// v1.8.0: Post-Uninstall Safe Leftover Scanner
export type LeftoverRootKind = 'appdata' | 'localappdata' | 'programdata' | 'install-location';

export interface LeftoverCandidate {
  path: string;
  name: string;
  rootKind: LeftoverRootKind;
  sizeBytes: number;
  fileCount: number;
  confidence: 'high' | 'medium';
  reason: string;
}

export interface LeftoverScanResult {
  appName: string;
  candidates: LeftoverCandidate[];
  totalSizeBytes: number;
  scannedAt: string;
  durationMs: number;
}

export interface LeftoverCleanResult {
  cleanedCount: number;
  failedCount: number;
  freedBytes: number;
  errors: Array<{ path: string; message: string }>;
}

// v1.8.0: 3-Stage Duplicate & Large File Disk Analyzer
export interface DuplicateFileItem {
  path: string;
  name: string;
  directory: string;
  sizeBytes: number;
  modifiedAt: string;
  createdAt: string;
  isOriginal: boolean;
}

export interface DuplicateGroup {
  hash: string;
  sizeBytes: number;
  wastedBytes: number;
  files: DuplicateFileItem[];
}

export interface LargeFileItem {
  path: string;
  name: string;
  directory: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface DiskAnalysisResult {
  roots: string[];
  duplicateGroups: DuplicateGroup[];
  largeFiles: LargeFileItem[];
  totalScannedFiles: number;
  stage1Candidates: number;
  stage2Candidates: number;
  totalWastedBytes: number;
  totalLargeBytes: number;
  scannedAt: string;
  durationMs: number;
}

export interface DiskCleanResult {
  cleanedCount: number;
  failedCount: number;
  freedBytes: number;
  errors: Array<{ path: string; message: string }>;
}

// v1.8.0: Stale node_modules Hunter
export interface StaleNodeModulesEntry {
  path: string;
  projectName: string;
  projectPath: string;
  sizeBytes: number;
  fileCount: number;
  daysUntouched: number;
  lastModifiedAt: string;
}

export interface StaleNodeModulesScanResult {
  rootPath: string;
  minDays: number;
  entries: StaleNodeModulesEntry[];
  totalSizeBytes: number;
  scannedAt: string;
  durationMs: number;
}

// v1.8.1: PC Health Summary & Unused App Radar
export interface UnusedHeavyAppEntry {
  id: string;
  name: string;
  publisher: string;
  sizeBytes: number;
  daysSinceUsed: number | null; // null = never opened while tracking
  category: AppCategoryId;
}

export interface PcHealthSummary {
  status: 'good' | 'attention' | 'warning';
  unusedHeavyApps: UnusedHeavyAppEntry[];
  unusedHeavyTotalBytes: number;
  highImpactStartupApps: Array<{ id: string; name: string; scope: StartupScope }>;
  pendingJunkBytes: number;
  pendingJunkFiles: number;
  lastJunkCleanedAt: string | null;
  computedAt: string;
}





