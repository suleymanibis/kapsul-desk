import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { categorizeApp, categorizeFileExtension } from '../electron/services/categorizer';
import { buildDesktopPlan } from '../electron/services/desktopOrganizer';
import { analyzeFolderStats, buildFolderPlan, matchesCustomFolderRule } from '../electron/services/folderOrganizer';
import { buildPcHealthSummary } from '../electron/services/pcHealthService';
import { readUrlShortcutTarget, resolveShortcutTargetsBatch } from '../electron/services/shortcutResolver';
import { normalizeTurkishSearch } from '../src/utils/format';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../src/components/MarkdownNotes';
import {
  applyPlannedMoves,
  redoHistoryTransaction,
  resolveCollisionPath,
  undoHistoryTransaction,
} from '../electron/services/moveExecutor';
import { UndoRedoManager } from '../electron/services/undoRedoManager';
import {
  setDataDir,
  loadUserData,
  updateAppSettings,
  appendAutoWatchEvent,
  saveActiveZoneProfile,
  toggleAppFavorite,
  saveNamedZoneProfile,
  listSavedZoneProfiles,
  deleteNamedZoneProfile,
  saveNamedGroupProfile,
  listSavedGroupProfiles,
  deleteNamedGroupProfile,
  applyImportedBackup,
  saveCustomFolderRules,
  savePalettePinnedApps,
  setAppCategoryOverride,
  clearHistoryLog,
  resetCategoryOverrides,
  recordLastJunkCleanedAt,
} from '../electron/services/storageService';
import {
  FolderAutoWatcher,
  isIncompleteDownloadFile,
  MAX_WATCHED_FOLDERS,
  normalizeWatchedFolderPaths,
} from '../electron/services/folderWatcher';
import { desktopAutoWatcher, IGNORED_TEMP_RE, pickDesktopGroupForItem } from '../electron/services/desktopWatcher';
import { getKnownWindowsPaths } from '../electron/services/windowsPaths';
import { getSystemTelemetry } from '../electron/services/systemInfo';
import { extractProcessCandidates } from '../electron/services/windowActivator';
import { AntiScrambleGuard } from '../electron/services/antiScrambleGuard';
import { buildPortableBackup, parseAndValidateBackup } from '../electron/services/backupService';
import {
  DEFAULT_GROUP_APPEARANCE,
  DESKTOP_GROUP_STYLE_PRESETS,
  resolveGroupAppearance,
  sanitizeGroupAppearancePatch,
  sortDesktopGroupItems,
} from '../shared/groupAppearance';
import {
  addItemsToDesktopGroup,
  addSystemIconsToDesktopGroup,
  addTodoToDesktopGroup,
  applyDesktopGroupProfile,
  applyDesktopGroupStyleToAll,
  applyDesktopGroupTemplate,
  buildDesktopItemProfileKey,
  buildElevatedPowerShellCommand,
  buildGroupProfileSlotsFromGroups,
  createDesktopGroup,
  deleteDesktopGroup,
  deleteTodoFromDesktopGroup,
  emergencyResetLegacyLockedGroup,
  hashGroupPassword,
  restoreDesktopGroupStylesBatch,
  isPathInsideLockedGroup,
  isPointOutsideAllGroups,
  lockDesktopGroup,
  moveItemBetweenDesktopGroups,
  recoverDesktopGroupPassword,
  refreshDesktopGroups,
  removeDesktopGroupPassword,
  removeItemFromDesktopGroup,
  resetUnlockedDesktopGroups,
  restoreAllVaultedDesktopItems,
  restoreDeletedDesktopGroupSnapshot,
  sanitizeDesktopGroupsForRenderer,
  setDesktopGroupPassword,
  toggleTodoInDesktopGroup,
  unlockDesktopGroup,
  updateDesktopGroupProps,
  updateWeatherConfigInDesktopGroup,
  verifyGroupPassword,
} from '../electron/services/desktopGroupManager';
import { evaluateUptimeNotification, formatUptimeText } from '../electron/services/uptimeNotifier';
import {
  decodeTranscodedImageCacheHex,
  mapWallpaperStyleToObjectFit,
  parseWindowsRgbToHex,
} from '../electron/services/wallpaperService';
import { DE_LOCALE } from '../src/i18n/locales/de';
import { ES_LOCALE } from '../src/i18n/locales/es';
import { FR_LOCALE } from '../src/i18n/locales/fr';
import { PT_LOCALE } from '../src/i18n/locales/pt';
import { isSupportedLanguage, SUPPORTED_LANGUAGES } from '../shared/types';
import { classifyDesktopIcon } from '../electron/services/zonePlanner';
import {
  estimateStartupImpact,
  extractCommandArguments,
  getStartupSourceDetail,
} from '../electron/services/startupManager';
import { getSystemIconLabel, resolveVisibleSystemIconIds } from '../electron/services/systemDesktopIcons';
import { formatRegionCommand } from '../electron/services/desktopWindowBridge';
import {
  boxesOverlap,
  getEffectiveGroupHeight,
  LAYOUT_EDGE_MARGIN,
  LAYOUT_GRID_SIZE,
  LAYOUT_HEADER_HEIGHT,
  LAYOUT_MIN_GAP,
  pickNonOverlappingGroupCoords,
  resolveDesktopGroupReflow,
  resolveGroupDragPosition,
  resolveGroupResize,
  snapCoordinateToGrid,
  snapSizeToGrid,
} from '../shared/groupLayoutEngine';
import type { DesktopGroupWindow } from '../shared/types';
import { buildContextMenuCommand } from '../electron/services/desktopContextMenu';
import {
  isProtectedPath,
  isProtectedRegistryPath,
  isSafeSteamRedistPath,
  matchesWhitelist,
  inspectSqliteFreeSpace,
  executeSqliteVacuum,
  inspectJsonPrune,
  executeJsonPrune,
  pruneIniContent,
  inspectIniPrune,
  executeIniPrune,
  executeTruncateFile,
  executeShredFile,
  discoverActionCommands,
  loadCustomCleanerRules,
  previewAllCleaners,
  executeCleanerSelection,
  cancelJunkClean,
} from '../electron/services/junkCleaner';
import { parseWingetUpgradeOutput, matchWingetUpgradeToApp } from '../electron/services/wingetUpdater';
import {
  cleanLeftoverPaths,
  isBlacklistedLeftoverFolder,
  scanAppLeftovers,
} from '../electron/services/leftoverScanner';
import {
  analyzeDuplicatesAndLargeFiles,
  cleanStaleNodeModules,
  scanStaleNodeModules,
  trashAnalyzedFiles,
} from '../electron/services/diskAnalyzer';
import { classifySystemCriticality, parseUninstallCommand } from '../electron/services/appUninstaller';
import { addStartupApp, estimateStartupImpact, extractExecutableFromCommand } from '../electron/services/startupManager';
import {
  detectAutoLaunchMode,
  formatStartupRunCommand,
  isStartupApprovedBytesEnabled,
  parseStoreStartupTaskState,
  resolvePersistentExecPath,
} from '../electron/services/autoLaunchService';
import { buildUsageTimeline, normalizeAppProcessKey, usageTracker } from '../electron/services/usageTracker';
import { hasHealthSuggestions, isSystemComponentApp, matchAppToUsage } from '../shared/appHelpers';
import { buildRelaunchCommand, resolveWindowsAumid } from '../electron/services/windowIconService';
import {
  AppUpdaterService,
  buildUpdaterPowerShellScript,
  cleanupUpdateCache,
  compareSemver,
  detectInstallMode,
  isTrustedDownloadUrl,
  parseSha256Sums,
  parseStoreCatalogVersion,
  safelyDestroyWriteStream,
  selectReleaseAsset,
  verifyWindowsExecutable,
} from '../electron/services/appUpdater';
import { classifyDesktopIcon, computeZoneLayoutPlan, findFreeSlotInZone, isIconInsideZone } from '../electron/services/zonePlanner';
import {
  buildSubfolderAutoGroupPlan,
  createSubfolder,
  listSubfolders,
  moveSubfoldersToDestination,
  previewBulkRename,
  renameSubfoldersBatch,
} from '../electron/services/subfolderManager';
import { ZONE_PATTERNS } from '../shared/zonePatterns';
import type { DesktopItem, LiveDesktopIcon } from '../shared/types';

describe('Smart App Categorizer', () => {
  it('groups VS Code and IntelliJ together under dev, strictly separate from Chrome under browsers', () => {
    const vscode = categorizeApp({ name: 'Visual Studio Code', publisher: 'Microsoft Corporation' });
    const intellij = categorizeApp({ name: 'IntelliJ IDEA Community Edition 2025.1', publisher: 'JetBrains s.r.o.' });
    const pycharm = categorizeApp({ name: 'PyCharm Professional', publisher: 'JetBrains' });
    const chrome = categorizeApp({ name: 'Google Chrome', publisher: 'Google LLC' });
    const edge = categorizeApp({ name: 'Microsoft Edge', publisher: 'Microsoft Corporation' });
    const firefox = categorizeApp({ name: 'Mozilla Firefox', publisher: 'Mozilla' });

    expect(vscode.category).toBe('dev');
    expect(intellij.category).toBe('dev');
    expect(pycharm.category).toBe('dev');
    expect(vscode.category).toBe(intellij.category);

    expect(chrome.category).toBe('browsers');
    expect(edge.category).toBe('browsers');
    expect(firefox.category).toBe('browsers');
    expect(vscode.category).not.toBe(chrome.category);
  });

  it('classifies Steam/Epic/Riot games as games while keeping Steam utilities out of games', () => {
    const cs2 = categorizeApp({ name: 'Counter-Strike 2', sources: ['steam'] });
    const valorant = categorizeApp({ name: 'VALORANT', sources: ['riot'] });
    const fortnite = categorizeApp({ name: 'Fortnite', sources: ['epic'] });
    const wallpaper = categorizeApp({ name: 'Wallpaper Engine', sources: ['steam'] });

    expect(cs2.category).toBe('games');
    expect(cs2.isGame).toBe(true);
    expect(valorant.category).toBe('games');
    expect(fortnite.category).toBe('games');
    expect(wallpaper.category).toBe('utilities');
    expect(wallpaper.isGame).toBe(false);
  });

  it('categorizes creative, communication, productivity, security, and utilities accurately', () => {
    expect(categorizeApp({ name: 'Adobe Photoshop 2025' }).category).toBe('creative');
    expect(categorizeApp({ name: 'Spotify' }).category).toBe('creative');
    expect(categorizeApp({ name: 'Discord' }).category).toBe('communication');
    expect(categorizeApp({ name: 'Slack' }).category).toBe('communication');
    expect(categorizeApp({ name: 'Obsidian' }).category).toBe('productivity');
    expect(categorizeApp({ name: 'Bitwarden' }).category).toBe('security');
    expect(categorizeApp({ name: '7-Zip 24.08 (x64)' }).category).toBe('utilities');
    expect(categorizeApp({ name: 'Docker Desktop' }).category).toBe('dev');
  });

  it('maps file extensions to domain categories cleanly', () => {
    expect(categorizeFileExtension('.pdf')).toBe('Belgeler');
    expect(categorizeFileExtension('png')).toBe('Gorseller');
    expect(categorizeFileExtension('ts')).toBe('Kod_ve_Veri');
    expect(categorizeFileExtension('zip')).toBe('Arsivler');
    expect(categorizeFileExtension('psd')).toBe('Tasarim_ve_3D');
    expect(categorizeFileExtension('mp4')).toBe('Videolar');
  });
});

describe('Desktop Organizer Patterns', () => {
  const sampleItems: DesktopItem[] = [
    {
      name: 'Visual Studio Code.lnk',
      fullPath: 'C:\\Users\\Test\\Desktop\\Visual Studio Code.lnk',
      isDirectory: false,
      isShortcut: true,
      isPublicDesktop: false,
      extension: 'lnk',
      sizeBytes: 2048,
      modifiedAt: '2026-11-20T10:00:00.000Z',
      detectedAppCategory: 'dev',
    },
    {
      name: 'Google Chrome.lnk',
      fullPath: 'C:\\Users\\Test\\Desktop\\Google Chrome.lnk',
      isDirectory: false,
      isShortcut: true,
      isPublicDesktop: false,
      extension: 'lnk',
      sizeBytes: 2048,
      modifiedAt: '2026-11-20T10:00:00.000Z',
      detectedAppCategory: 'browsers',
    },
    {
      name: 'Counter-Strike 2.url',
      fullPath: 'C:\\Users\\Test\\Desktop\\Counter-Strike 2.url',
      isDirectory: false,
      isShortcut: true,
      isPublicDesktop: false,
      extension: 'url',
      sizeBytes: 256,
      modifiedAt: '2026-11-20T10:00:00.000Z',
      detectedAppCategory: 'games',
    },
    {
      name: 'rapor.pdf',
      fullPath: 'C:\\Users\\Test\\Desktop\\rapor.pdf',
      isDirectory: false,
      isShortcut: false,
      isPublicDesktop: false,
      extension: 'pdf',
      sizeBytes: 50000,
      modifiedAt: '2026-10-15T10:00:00.000Z',
    },
    {
      name: 'SystemTool.lnk',
      fullPath: 'C:\\Users\\Public\\Desktop\\SystemTool.lnk',
      isDirectory: false,
      isShortcut: true,
      isPublicDesktop: true,
      extension: 'lnk',
      sizeBytes: 1024,
      modifiedAt: '2026-11-01T10:00:00.000Z',
      detectedAppCategory: 'utilities',
    },
  ];

  it('builds smart-categories plan separating dev, browsers, games, and documents while skipping public desktop', () => {
    const plan = buildDesktopPlan(sampleItems, 'C:\\Users\\Test\\Desktop', 'smart-categories', {
      keepShortcutsLoose: false,
      includeExistingFolders: false,
      prefixNumbers: true,
    });

    expect(plan.skipped.some((s) => s.name === 'SystemTool.lnk')).toBe(true);
    const moveMap = new Map(plan.moves.map((m) => [m.fileName, m.bucket]));
    expect(moveMap.get('Visual Studio Code.lnk')).toBe('01_Gelistirme');
    expect(moveMap.get('Google Chrome.lnk')).toBe('02_Tarayici_ve_Iletisim');
    expect(moveMap.get('Counter-Strike 2.url')).toBe('03_Oyunlar');
    expect(moveMap.get('rapor.pdf')).toBe('04_Belgeler');
  });

  it('respects keepShortcutsLoose option', () => {
    const plan = buildDesktopPlan(sampleItems, 'C:\\Users\\Test\\Desktop', 'minimalist-zen', {
      keepShortcutsLoose: true,
      includeExistingFolders: false,
      prefixNumbers: false,
    });

    expect(plan.moves.length).toBe(1);
    expect(plan.moves[0].fileName).toBe('rapor.pdf');
    expect(plan.moves[0].bucket).toMatch(/^Masaustu_Arsivi_\d{4}-\d{2}\/Belgeler$/);
  });

  it('supports chronological pattern using modification dates', () => {
    const plan = buildDesktopPlan(sampleItems, 'C:\\Users\\Test\\Desktop', 'chronological', {
      keepShortcutsLoose: true,
      includeExistingFolders: false,
      prefixNumbers: false,
    });

    expect(plan.moves[0].bucket).toBe('Arsiv_2026-10');
  });
});

describe('Folder Categorizer + Move Executor + Undo Rollback', () => {
  let tempRoot: string;
  let stateDir: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-test-folder-'));
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-test-state-'));
    setDataDir(stateDir);

    await fs.writeFile(path.join(tempRoot, 'notlar.pdf'), 'pdf-content');
    await fs.writeFile(path.join(tempRoot, 'ekran.png'), 'png-content');
    await fs.writeFile(path.join(tempRoot, 'app.ts'), 'export const x = 1;');
    await fs.writeFile(path.join(tempRoot, 'arsiv.zip'), 'zip-content');
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  it('categorizes files into subfolders and fully restores them on undo', async () => {
    const stats = await analyzeFolderStats(tempRoot, false);
    expect(stats.totalFiles).toBe(4);

    const plan = await buildFolderPlan(tempRoot, {
      mode: 'smart-category',
      includeSubfolders: false,
      groupRareExtensions: true,
      prefixNumbers: false,
    });
    expect(plan.moves.length).toBe(4);

    const applied = await applyPlannedMoves({
      kind: 'folder',
      label: 'Test Categorize',
      rootPath: tempRoot,
      moves: plan.moves,
    });
    expect(applied.movedCount).toBe(4);
    expect(applied.failedCount).toBe(0);

    // Verify new locations exist
    await expect(fs.access(path.join(tempRoot, 'Belgeler', 'notlar.pdf'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempRoot, 'Gorseller', 'ekran.png'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempRoot, 'Kod_ve_Veri', 'app.ts'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempRoot, 'Arsivler', 'arsiv.zip'))).resolves.toBeUndefined();

    // Undo and verify full restoration + empty folder cleanup
    const undone = await undoHistoryTransaction(applied.transactionId);
    expect(undone.restoredCount).toBe(4);
    expect(undone.failedCount).toBe(0);
    expect(undone.removedDirs).toBe(4);

    await expect(fs.access(path.join(tempRoot, 'notlar.pdf'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempRoot, 'ekran.png'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(tempRoot, 'Belgeler'))).rejects.toThrow();
  });

  it('applies custom folder rules properly', async () => {
    await fs.writeFile(path.join(tempRoot, 'taslak.fig'), 'figma-data');
    const plan = await buildFolderPlan(tempRoot, {
      mode: 'custom-rules',
      includeSubfolders: false,
      groupRareExtensions: false,
      prefixNumbers: false,
      customRules: [
        { id: 'r1', folderName: 'UI_Tasarim', extensions: ['fig', 'png'], enabled: true },
      ],
    });

    const moveMap = new Map(plan.moves.map((m) => [m.fileName, m.bucket]));
    expect(moveMap.get('taslak.fig')).toBe('UI_Tasarim');
    expect(moveMap.get('ekran.png')).toBe('UI_Tasarim');
    expect(moveMap.get('notlar.pdf')).toBe('Diger');
  });
});

describe('Junk Cleaner Safety Guardrails', () => {
  it('blocks protected system directories and git metadata', () => {
    expect(isProtectedPath('C:\\Windows\\System32\\kernel32.dll')).toBe(true);
    expect(isProtectedPath('C:\\Program Files\\NodeJS\\node.exe')).toBe(true);
    expect(isProtectedPath('C:\\')).toBe(true);
    expect(isProtectedPath(os.homedir())).toBe(true);
    expect(isProtectedPath('C:\\Projects\\repo\\.git\\HEAD')).toBe(true);

    // Safe temp path should NOT be blocked
    expect(isProtectedPath(path.join(os.tmpdir(), 'old-cache-file.tmp'))).toBe(false);
  });
});

describe('Visual Desktop Zones Planner', () => {
  it('classifies system icons, folders, IDE shortcuts, browsers, and games accurately', () => {
    expect(
      classifyDesktopIcon({
        name: 'Bu bilgisayar',
        parsingPath: '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
        isDirectory: false,
      })
    ).toBe('system');

    expect(
      classifyDesktopIcon({
        name: 'IntelliJ IDEA 2026.3',
        parsingPath: 'C:\\Users\\Public\\Desktop\\IntelliJ IDEA 2026.3.lnk',
        isDirectory: false,
        shortcutTarget: 'C:\\Program Files\\JetBrains\\IntelliJ IDEA\\bin\\idea64.exe',
      })
    ).toBe('dev');

    expect(
      classifyDesktopIcon({
        name: 'Google Chrome',
        parsingPath: 'C:\\Users\\Public\\Desktop\\Google Chrome.lnk',
        isDirectory: false,
      })
    ).toBe('browsers');

    expect(
      classifyDesktopIcon({
        name: 'Oyunlar',
        parsingPath: 'C:\\Users\\Test\\Desktop\\Oyunlar',
        isDirectory: true,
      })
    ).toBe('games');

    expect(
      classifyDesktopIcon({
        name: 'GDRE',
        parsingPath: 'C:\\Users\\Test\\Desktop\\GDRE',
        isDirectory: true,
      })
    ).toBe('folders');
  });

  it('places all icons strictly inside their zone bounds below headers and above taskbar', () => {
    const quad = ZONE_PATTERNS.find((p) => p.id === 'command-quad')!;
    const icons: LiveDesktopIcon[] = [
      {
        index: 0,
        name: 'Visual Studio Code',
        parsingPath: 'C:\\Users\\Test\\Desktop\\Visual Studio Code.lnk',
        x: 0,
        y: 0,
        isSystemIcon: false,
        isDirectory: false,
        isShortcut: true,
        semanticGroup: 'dev',
      },
      {
        index: 1,
        name: 'IntelliJ IDEA',
        parsingPath: 'C:\\Users\\Test\\Desktop\\IntelliJ IDEA.lnk',
        x: 0,
        y: 100,
        isSystemIcon: false,
        isDirectory: false,
        isShortcut: true,
        semanticGroup: 'dev',
      },
      {
        index: 2,
        name: 'Google Chrome',
        parsingPath: 'C:\\Users\\Test\\Desktop\\Google Chrome.lnk',
        x: 0,
        y: 200,
        isSystemIcon: false,
        isDirectory: false,
        isShortcut: true,
        semanticGroup: 'browsers',
      },
      {
        index: 3,
        name: 'Steam',
        parsingPath: 'C:\\Users\\Test\\Desktop\\Steam.lnk',
        x: 0,
        y: 300,
        isSystemIcon: false,
        isDirectory: false,
        isShortcut: true,
        semanticGroup: 'games',
      },
      {
        index: 4,
        name: 'Bu bilgisayar',
        parsingPath: '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}',
        x: 0,
        y: 400,
        isSystemIcon: true,
        isDirectory: false,
        isShortcut: false,
        semanticGroup: 'system',
      },
    ];

    const plan = computeZoneLayoutPlan(
      {
        workArea: { x: 0, y: 0, width: 1920, height: 1032 },
        dpi: 96,
        spacing: { x: 76, y: 100 },
        icons,
      },
      quad.zones
    );

    expect(plan.overflowCount).toBe(0);
    expect(plan.placements.length).toBe(5);

    const byName = new Map(plan.placements.map((p) => [p.name, p]));
    expect(byName.get('Visual Studio Code')?.zoneId).toBe('dev');
    expect(byName.get('IntelliJ IDEA')?.zoneId).toBe('dev');
    expect(byName.get('Google Chrome')?.zoneId).toBe('web-comm');
    expect(byName.get('Steam')?.zoneId).toBe('games');
    expect(byName.get('Bu bilgisayar')?.zoneId).toBe('files-sys');

    // Every placement sits strictly within its zone rect and below header (> y + 52) and above taskbar (< 1032)
    for (const z of plan.zones) {
      for (const p of z.icons) {
        expect(p.x).toBeGreaterThanOrEqual(z.pxRect.x);
        expect(p.x).toBeLessThan(z.pxRect.x + z.pxRect.width);
        expect(p.y).toBeGreaterThanOrEqual(z.pxRect.y + 52);
        expect(p.y).toBeLessThan(1032);
      }
    }

    // Manual override moves Chrome into 'dev' if user chooses
    const overridden = computeZoneLayoutPlan(
      {
        workArea: { x: 0, y: 0, width: 1920, height: 1032 },
        dpi: 96,
        spacing: { x: 76, y: 100 },
        icons,
      },
      quad.zones,
      { 'C:\\Users\\Test\\Desktop\\Google Chrome.lnk': 'dev' }
    );
    expect(overridden.placements.find((p) => p.name === 'Google Chrome')?.zoneId).toBe('dev');
  });
});

describe('Subfolder Manager (Rename, Bulk Rename, Move, Auto-Group, Undo)', () => {
  let rootDir: string;
  let stateDir: string;

  beforeEach(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-sub-test-'));
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-sub-state-'));
    setDataDir(stateDir);

    await fs.mkdir(path.join(rootDir, 'Web Projesi'));
    await fs.writeFile(path.join(rootDir, 'Web Projesi', 'package.json'), '{}');

    await fs.mkdir(path.join(rootDir, 'Tatil Fotolari'));
    await fs.writeFile(path.join(rootDir, 'Tatil Fotolari', 'deniz.jpg'), 'img');

    await fs.mkdir(path.join(rootDir, 'Bos Alan'));
  });

  afterEach(async () => {
    await fs.rm(rootDir, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  it('inspects subfolders, classifies by content, bulk renames, and undoes cleanly', async () => {
    const list = await listSubfolders(rootDir);
    expect(list.length).toBe(3);
    const byName = new Map(list.map((s) => [s.name, s.dominantGroup]));
    expect(byName.get('Web Projesi')).toBe('Projeler_ve_Kod');
    expect(byName.get('Tatil Fotolari')).toBe('Medya_ve_Tasarim');
    expect(byName.get('Bos Alan')).toBe('Bos_Klasorler');

    const preview = previewBulkRename(list, {
      prefix: '',
      suffix: '',
      findText: '',
      replaceText: '',
      caseMode: 'slug',
      addNumbering: true,
    });
    expect(preview.every((p) => p.changed && !p.conflict)).toBe(true);

    const renamed = await renameSubfoldersBatch({
      parentDir: rootDir,
      items: preview.map((p) => ({ fullPath: p.fullPath, newName: p.newName })),
    });
    expect(renamed.renamedCount).toBe(3);
    expect(renamed.failedCount).toBe(0);

    // Undo restores all original folder names
    const undone = await undoHistoryTransaction(renamed.transactionId);
    expect(undone.restoredCount).toBe(3);
    await expect(fs.access(path.join(rootDir, 'Web Projesi'))).resolves.toBeUndefined();
  });

  it('creates new group folder, moves subfolders into it, blocks self-move, and undoes', async () => {
    const created = await createSubfolder(rootDir, 'Grup_Arsiv');
    const moved = await moveSubfoldersToDestination({
      parentDir: rootDir,
      sourcePaths: [path.join(rootDir, 'Tatil Fotolari'), path.join(rootDir, 'Bos Alan')],
      destinationDir: created.path,
    });
    expect(moved.movedCount).toBe(2);
    await expect(fs.access(path.join(created.path, 'Tatil Fotolari', 'deniz.jpg'))).resolves.toBeUndefined();

    // Moving a folder into itself must throw
    await expect(
      moveSubfoldersToDestination({
        parentDir: rootDir,
        sourcePaths: [created.path],
        destinationDir: path.join(created.path, 'Tatil Fotolari'),
      })
    ).rejects.toThrow();

    // Undo restores moved subfolders back to rootDir
    const undone = await undoHistoryTransaction(moved.transactionId);
    expect(undone.restoredCount).toBe(2);
    await expect(fs.access(path.join(rootDir, 'Tatil Fotolari'))).resolves.toBeUndefined();
  });

  it('builds auto-group plan for scattered subfolders', async () => {
    const list = await listSubfolders(rootDir);
    const plan = buildSubfolderAutoGroupPlan(rootDir, list, true);
    expect(plan.moves.length).toBe(3);
    const map = new Map(plan.moves.map((m) => [m.fileName, m.bucket]));
    expect(map.get('Web Projesi')).toBe('01_Projeler_ve_Kod');
    expect(map.get('Tatil Fotolari')).toBe('02_Medya_ve_Tasarim');
    expect(map.get('Bos Alan')).toBe('06_Bos_Klasorler');
  });
});

describe('Live Desktop Auto-Watch Slot Finding & Settings Persistence', () => {
  let stateDir: string;

  beforeEach(async () => {
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-settings-test-'));
    setDataDir(stateDir);
  });

  afterEach(async () => {
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  it('finds first unoccupied slot inside a zone without colliding with existing icons', () => {
    const devZone = ZONE_PATTERNS[0].zones[0];
    const workArea = { x: 0, y: 0, width: 1920, height: 1032 };
    const firstSlot = findFreeSlotInZone({
      workArea,
      dpi: 96,
      spacing: { x: 76, y: 100 },
      zone: devZone,
      existingIcons: [],
    });

    const secondSlot = findFreeSlotInZone({
      workArea,
      dpi: 96,
      spacing: { x: 76, y: 100 },
      zone: devZone,
      existingIcons: [{ x: firstSlot.x, y: firstSlot.y, parsingPath: 'C:\\Users\\Test\\Desktop\\existing.lnk' }],
      ignoreParsingPath: 'C:\\Users\\Test\\Desktop\\new.lnk',
    });

    expect(secondSlot.x).not.toBe(firstSlot.x);
    expect(secondSlot.y).toBe(firstSlot.y);
  });

  it('persists language, autoWatch settings, active zone profile, and watch events', async () => {
    const updated = await updateAppSettings({
      language: 'en',
      autoWatchDesktop: true,
      autoWatchDelayMs: 1000,
      minimizeToTray: true,
    });
    expect(updated.language).toBe('en');
    expect(updated.autoWatchDesktop).toBe(true);

    await saveActiveZoneProfile({
      patternId: 'command-quad',
      zones: ZONE_PATTERNS[0].zones,
      manualOverrides: {},
      updatedAt: new Date().toISOString(),
    });

    await appendAutoWatchEvent({
      id: 'aw-1',
      timestamp: new Date().toISOString(),
      iconName: 'notes.pdf',
      zoneTitle: 'FOLDERS & SYSTEM',
      x: 1000,
      y: 600,
    });

    const loaded = await loadUserData();
    expect(loaded.settings.language).toBe('en');
    expect(loaded.settings.minimizeToTray).toBe(true);
    expect(loaded.activeZoneProfile?.patternId).toBe('command-quad');
    expect(loaded.autoWatchEvents[0].iconName).toBe('notes.pdf');
  });
});

describe('App Uninstaller Criticality, Startup Manager & Usage Telemetry Helpers', () => {
  it('flags drivers, Windows core, and security apps as critical; runtimes as warning; normal apps as none', () => {
    expect(classifySystemCriticality({ name: 'NVIDIA Graphics Driver 566.14' }).level).toBe('critical');
    expect(classifySystemCriticality({ name: 'Realtek Audio Driver' }).level).toBe('critical');
    expect(classifySystemCriticality({ name: 'Windows Defender Firewall' }).level).toBe('critical');
    expect(classifySystemCriticality({ name: 'Bitwarden' }).level).toBe('critical');
    expect(classifySystemCriticality({ name: 'Python 3.15' }).level).toBe('warning');
    expect(classifySystemCriticality({ name: 'Spotify', publisher: 'Spotify AB' }).level).toBe('none');
  });

  it('parses MSI and quoted Win32 uninstall commands accurately', () => {
    expect(parseUninstallCommand('MsiExec.exe /I{1234-ABCD}')).toEqual({
      file: 'msiexec.exe',
      args: '/X{1234-ABCD}',
    });
    expect(parseUninstallCommand('"C:\\Program Files\\App\\unins000.exe" /SILENT')).toEqual({
      file: 'C:\\Program Files\\App\\unins000.exe',
      args: '/SILENT',
    });
  });

  it('extracts startup executable path and estimates boot impact', () => {
    expect(extractExecutableFromCommand('"C:\\Program Files\\Discord\\Update.exe" --processStart Discord.exe')).toBe(
      'C:\\Program Files\\Discord\\Update.exe'
    );
    expect(estimateStartupImpact('Docker Desktop', 'C:\\Program Files\\Docker\\Docker.exe')).toBe('high');
    expect(estimateStartupImpact('AutoHotkey', 'C:\\Program Files\\AutoHotkey\\AutoHotkey.exe')).toBe('low');
    expect(estimateStartupImpact('TinyHelper', 'C:\\Tools\\tiny.exe')).toBe('unknown');
  });

  it('normalizes multi-process app names into unified display entries', () => {
    expect(normalizeAppProcessKey('Code').displayName).toBe('Visual Studio Code');
    expect(normalizeAppProcessKey('chrome').displayName).toBe('Google Chrome');
    expect(normalizeAppProcessKey('steamwebhelper').displayName).toBe('Steam');
    expect(normalizeAppProcessKey('idea64').displayName).toBe('IntelliJ IDEA');
  });
});

describe('Optional GitHub Releases Auto-Updater', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-updater-test-'));
    setDataDir(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('compares semantic versions accurately including v-prefix and prereleases', () => {
    expect(compareSemver('1.5.0', '1.4.0')).toBe(1);
    expect(compareSemver('v1.10.0', 'v1.9.9')).toBe(1);
    expect(compareSemver('v1.4.0', '1.4.0')).toBe(0);
    expect(compareSemver('1.5.0', '1.5.0-beta.1')).toBe(1);
    expect(compareSemver('1.3.9', '1.4.0')).toBe(-1);
  });

  it('detects portable vs installer mode and selects matching trusted GitHub asset', () => {
    expect(detectInstallMode({}).mode).toBe('installer');
    expect(
      detectInstallMode({ PORTABLE_EXECUTABLE_FILE: 'D:\\Apps\\Kapsul-1.4.0-Portable.exe' })
    ).toEqual({
      mode: 'portable',
      portableExePath: 'D:\\Apps\\Kapsul-1.4.0-Portable.exe',
    });

    const assets = [
      {
        name: 'Kapsul-Setup-1.5.0.exe.blockmap',
        browser_download_url: 'https://github.com/suleymanibis/kapsul-desk/releases/download/v1.5.0/Kapsul-Setup-1.5.0.exe.blockmap',
        size: 12000,
      },
      {
        name: 'Kapsul-Setup-1.5.0.exe',
        browser_download_url: 'https://github.com/suleymanibis/kapsul-desk/releases/download/v1.5.0/Kapsul-Setup-1.5.0.exe',
        size: 85000000,
      },
      {
        name: 'Kapsul-1.5.0-Portable.exe',
        browser_download_url: 'https://github.com/suleymanibis/kapsul-desk/releases/download/v1.5.0/Kapsul-1.5.0-Portable.exe',
        size: 84000000,
      },
      {
        name: 'Kapsul-Fake.exe',
        browser_download_url: 'https://evil.example.com/Kapsul-Fake.exe',
        size: 84000000,
      },
    ];

    expect(selectReleaseAsset(assets, 'installer')?.name).toBe('Kapsul-Setup-1.5.0.exe');
    expect(selectReleaseAsset(assets, 'portable')?.name).toBe('Kapsul-1.5.0-Portable.exe');
    expect(isTrustedDownloadUrl('https://objects.githubusercontent.com/file.exe')).toBe(true);
    expect(isTrustedDownloadUrl('http://github.com/file.exe')).toBe(false);
    expect(isTrustedDownloadUrl('https://evil.example.com/file.exe')).toBe(false);
  });

  it('verifies Windows MZ executable header and size, and rejects invalid binaries', async () => {
    const validExe = path.join(tmpDir, 'valid.exe');
    const buf = Buffer.alloc(1024, 0);
    buf[0] = 0x4d; // 'M'
    buf[1] = 0x5a; // 'Z'
    await fs.writeFile(validExe, buf);

    expect((await verifyWindowsExecutable(validExe, 1024, 100)).ok).toBe(true);
    expect((await verifyWindowsExecutable(validExe, 2048, 100)).ok).toBe(false);

    const htmlFile = path.join(tmpDir, 'error.exe');
    await fs.writeFile(htmlFile, '<html>404 Not Found</html>'.repeat(20));
    expect((await verifyWindowsExecutable(htmlFile, undefined, 100)).ok).toBe(false);
  });

  it('builds safe PowerShell updater script for portable swap and installer launch, and persists skipped version', async () => {
    const portableScript = buildUpdaterPowerShellScript({
      pid: 4321,
      mode: 'portable',
      downloadedPath: "C:\\Temp\\Kapsul-1.5.0-Portable.exe",
      portableExePath: "C:\\Users\\O'Connor\\Apps\\Kapsul.exe",
      scriptPath: 'C:\\Temp\\apply.ps1',
    });
    expect(portableScript).toContain('$parentPid = 4321');
    expect(portableScript).toContain('Wait-Process -Id $parentPid');
    expect(portableScript).toContain("C:\\Users\\O''Connor\\Apps\\Kapsul.exe");
    expect(portableScript).toContain('Copy-Item -LiteralPath $downloaded -Destination $stagedPortable -Force');
    expect(portableScript).toContain('Move-Item -LiteralPath $stagedPortable -Destination $targetPortable -Force');

    const installerScript = buildUpdaterPowerShellScript({
      pid: 9876,
      mode: 'installer',
      downloadedPath: 'C:\\Temp\\Kapsul-Setup-1.5.0.exe',
      installDir: 'C:\\Program Files\\Kapsul',
      scriptPath: 'C:\\Temp\\apply.ps1',
    });
    expect(installerScript).toContain('Start-Process -FilePath $downloaded');
    expect(installerScript).toContain("Get-Process -Name 'Kapsul'");

    const svc = new AppUpdaterService();
    svc.init({ currentVersion: '1.4.0', skippedVersion: null, onQuitForInstall: () => {} });
    await svc.skipVersion('v1.5.0');
    expect(svc.getState().skippedVersion).toBe('1.5.0');
    const saved = await loadUserData();
    expect(saved.settings.skippedUpdateVersion).toBe('1.5.0');
  });
});

describe('Deep Debug Regression Suite (Concurrency, Windows NTFS, Security)', () => {
  let tmpDir: string;
  let stateDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-reg-dir-'));
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-reg-state-'));
    setDataDir(stateDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  it('handles case-only folder rename and exact case-preserving undo on Windows NTFS', async () => {
    const origDir = path.join(tmpDir, 'my_project');
    await fs.mkdir(origDir);

    const renamed = await renameSubfoldersBatch({
      parentDir: tmpDir,
      items: [{ fullPath: origDir, newName: 'MY_PROJECT' }],
    });
    expect(renamed.renamedCount).toBe(1);
    expect(renamed.failedCount).toBe(0);

    const afterRename = await fs.readdir(tmpDir);
    expect(afterRename).toEqual(['MY_PROJECT']);

    const undone = await undoHistoryTransaction(renamed.transactionId);
    expect(undone.restoredCount).toBe(1);
    expect(undone.failedCount).toBe(0);

    const afterUndo = await fs.readdir(tmpDir);
    expect(afterUndo).toEqual(['my_project']);
  });

  it('supports chained/overlapping batch subfolder renames (01->02, 02->03) and flags unselected sibling conflicts', async () => {
    const f1 = path.join(tmpDir, '01_Alpha');
    const f2 = path.join(tmpDir, '02_Alpha');
    const f3 = path.join(tmpDir, 'ExistingSibling');
    await fs.mkdir(f1);
    await fs.mkdir(f2);
    await fs.mkdir(f3);

    const previewWithSibling = previewBulkRename(
      [{ fullPath: f1, name: '01_Alpha' }],
      { prefix: '', suffix: '', findText: '01_Alpha', replaceText: 'ExistingSibling', caseMode: 'keep', addNumbering: false },
      ['01_Alpha', '02_Alpha', 'ExistingSibling']
    );
    expect(previewWithSibling[0].conflict).toBe(true);

    const chained = await renameSubfoldersBatch({
      parentDir: tmpDir,
      items: [
        { fullPath: f1, newName: '02_Alpha' },
        { fullPath: f2, newName: '03_Alpha' },
      ],
    });
    expect(chained.renamedCount).toBe(2);
    expect(chained.failedCount).toBe(0);

    const names = (await fs.readdir(tmpDir)).sort();
    expect(names).toEqual(['02_Alpha', '03_Alpha', 'ExistingSibling']);
  });

  it('prevents lost updates during concurrent atomic state.json writes', async () => {
    await Promise.all([
      toggleAppFavorite('app-1'),
      toggleAppFavorite('app-2'),
      toggleAppFavorite('app-3'),
      toggleAppFavorite('app-4'),
      updateAppSettings({ language: 'en' }),
      updateAppSettings({ minimizeToTray: true }),
    ]);

    const finalData = await loadUserData();
    expect(finalData.favorites.sort()).toEqual(['app-1', 'app-2', 'app-3', 'app-4']);
    expect(finalData.settings.language).toBe('en');
    expect(finalData.settings.minimizeToTray).toBe(true);
  });

  it('sanitizes custom folder rules against path traversal and Windows reserved names', async () => {
    await fs.writeFile(path.join(tmpDir, 'doc.xyz'), 'payload');
    const plan = await buildFolderPlan(tmpDir, {
      mode: 'custom-rules',
      includeSubfolders: false,
      groupRareExtensions: false,
      prefixNumbers: false,
      customRules: [
        { id: 'r-evil', folderName: '../../Outside', extensions: ['xyz'], enabled: true },
      ],
    });
    expect(plan.moves.length).toBe(1);
    expect(path.resolve(plan.moves[0].targetDir).startsWith(path.resolve(tmpDir) + path.sep)).toBe(true);
    expect(plan.moves[0].bucket).not.toContain('..');
  });

  it('parses spaced MsiExec /I {GUID} commands and blocks directories in startupManager.addStartupApp', async () => {
    expect(parseUninstallCommand('MsiExec.exe /I {9999-AAAA-BBBB}')).toEqual({
      file: 'msiexec.exe',
      args: '/X{9999-AAAA-BBBB}',
    });

    const dirAddRes = await addStartupApp({ name: 'BadDirEntry', targetPath: tmpDir });
    expect(dirAddRes.ok).toBe(false);
  });

  it('classifies .ts strictly as Kod_ve_Veri and .m2ts as Videolar without overlap', () => {
    expect(categorizeFileExtension('.ts')).toBe('Kod_ve_Veri');
    expect(categorizeFileExtension('.m2ts')).toBe('Videolar');
  });

  it('detects whether a desktop icon lies inside or outside its assigned zone bounds', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1032 };
    const devZone = ZONE_PATTERNS[0].zones[0]; // top-left quadrant (2%..49%, 3%..48%)
    const slot = findFreeSlotInZone({
      workArea,
      dpi: 96,
      spacing: { x: 76, y: 100 },
      zone: devZone,
      existingIcons: [],
    });
    expect(isIconInsideZone({ x: slot.x, y: slot.y, workArea, dpi: 96, zone: devZone })).toBe(true);
    // Top-right quadrant icon is outside top-left devZone
    expect(isIconInsideZone({ x: 1400, y: 200, workArea, dpi: 96, zone: devZone })).toBe(false);
    // Above zone header bar is outside usable content region
    expect(isIconInsideZone({ x: slot.x, y: 5, workArea, dpi: 96, zone: devZone })).toBe(false);
  });

  it('never overwrites same-name files during apply or undo and reports partial/locked/missing failures', async () => {
    // 1. Pre-existing same-name file in target folder -> must rename to "report (1).pdf", never overwrite
    await fs.mkdir(path.join(tmpDir, 'Belgeler'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'Belgeler', 'report.pdf'), 'ORIGINAL_TARGET_CONTENT');
    await fs.writeFile(path.join(tmpDir, 'report.pdf'), 'MOVED_SOURCE_CONTENT');
    await fs.writeFile(path.join(tmpDir, 'keep.txt'), 'KEEP_CONTENT');

    const missingPath = path.join(tmpDir, 'disappeared-mid-batch.pdf');
    const applied = await applyPlannedMoves({
      kind: 'folder',
      label: 'Collision + Partial Batch Test',
      rootPath: tmpDir,
      moves: [
        {
          id: 'm1',
          sourcePath: path.join(tmpDir, 'report.pdf'),
          targetDir: path.join(tmpDir, 'Belgeler'),
          targetPath: path.join(tmpDir, 'Belgeler', 'report.pdf'),
          fileName: 'report.pdf',
          bucket: 'Belgeler',
          reason: 'Belgeler',
          sizeBytes: 20,
          enabled: true,
        },
        {
          id: 'm2',
          sourcePath: missingPath,
          targetDir: path.join(tmpDir, 'Belgeler'),
          targetPath: path.join(tmpDir, 'Belgeler', 'disappeared-mid-batch.pdf'),
          fileName: 'disappeared-mid-batch.pdf',
          bucket: 'Belgeler',
          reason: 'Belgeler',
          sizeBytes: 10,
          enabled: true,
        },
        {
          id: 'm3',
          sourcePath: path.join(tmpDir, 'keep.txt'),
          targetDir: path.join(tmpDir, 'Belgeler'),
          targetPath: path.join(tmpDir, 'Belgeler', 'keep.txt'),
          fileName: 'keep.txt',
          bucket: 'Belgeler',
          reason: 'Belgeler',
          sizeBytes: 12,
          enabled: true,
        },
      ],
    });

    expect(applied.movedCount).toBe(2);
    expect(applied.failedCount).toBe(1);
    expect(applied.errors[0].path).toBe(missingPath);

    // Original target untouched; moved file safely renamed to report (1).pdf
    expect(await fs.readFile(path.join(tmpDir, 'Belgeler', 'report.pdf'), 'utf-8')).toBe('ORIGINAL_TARGET_CONTENT');
    expect(await fs.readFile(path.join(tmpDir, 'Belgeler', 'report (1).pdf'), 'utf-8')).toBe('MOVED_SOURCE_CONTENT');

    // 2. Simulate new file created at original source path + one moved file deleted before Undo
    await fs.writeFile(path.join(tmpDir, 'report.pdf'), 'NEW_USER_FILE_AT_SOURCE');
    await fs.rm(path.join(tmpDir, 'Belgeler', 'keep.txt'), { force: true });

    const undone = await undoHistoryTransaction(applied.transactionId);
    expect(undone.restoredCount).toBe(1);
    expect(undone.failedCount).toBe(1);
    expect(undone.errors[0].path).toContain('keep.txt');

    // Neither NEW_USER_FILE_AT_SOURCE nor MOVED_SOURCE_CONTENT is lost
    expect(await fs.readFile(path.join(tmpDir, 'report.pdf'), 'utf-8')).toBe('NEW_USER_FILE_AT_SOURCE');
    expect(await fs.readFile(path.join(tmpDir, 'report (1).pdf'), 'utf-8')).toBe('MOVED_SOURCE_CONTENT');
  });

  it('previews collisionRename in buildFolderPlan when target folder already has same filename', async () => {
    await fs.mkdir(path.join(tmpDir, 'Belgeler'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'Belgeler', 'fatura.pdf'), 'existing');
    await fs.writeFile(path.join(tmpDir, 'fatura.pdf'), 'new-incoming');

    const plan = await buildFolderPlan(tmpDir, {
      mode: 'smart-category',
      includeSubfolders: false,
      groupRareExtensions: false,
      prefixNumbers: false,
    });
    const faturaMove = plan.moves.find((m) => m.fileName === 'fatura.pdf');
    expect(faturaMove?.collisionRename).toBe('fatura (1).pdf');
  });

  it('detects Microsoft Store MSIX install mode cleanly without breaking installer/portable detection', () => {
    expect(detectInstallMode({}, { isWindowsStore: true })).toEqual({
      mode: 'store',
      portableExePath: null,
    });
    expect(
      detectInstallMode({}, { execPath: 'C:\\Program Files\\WindowsApps\\SuleymanIbis.Kapsl_1.5.5.0_x64\\app\\Kapsul.exe' })
    ).toEqual({
      mode: 'store',
      portableExePath: null,
    });
    expect(
      detectInstallMode({ PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\Kapsul-1.5.5-Portable.exe' }, { isWindowsStore: false })
    ).toEqual({
      mode: 'portable',
      portableExePath: 'D:\\Tools\\Kapsul-1.5.5-Portable.exe',
    });
  });

  it('compares SemVer 2.0.0 numeric prereleases and 4-part Store versions accurately', () => {
    expect(compareSemver('1.5.0-beta.10', '1.5.0-beta.2')).toBe(1);
    expect(compareSemver('1.5.0-beta.2', '1.5.0-beta.10')).toBe(-1);
    expect(compareSemver('1.5.5.0', '1.5.5')).toBe(0);
    expect(compareSemver('1.5.5.1', '1.5.5.0')).toBe(1);
  });

  it('parses SHA256SUMS.txt, verifies SHA-256 on executables, and prunes stale update caches', async () => {
    const crypto = await import('node:crypto');
    const validExe = path.join(tmpDir, 'Kapsul-Setup-1.5.6.exe');
    const staleExe = path.join(tmpDir, 'Kapsul-Setup-1.5.4.exe');
    const buf = Buffer.alloc(1024, 0x22);
    buf[0] = 0x4d;
    buf[1] = 0x5a;
    await fs.writeFile(validExe, buf);
    await fs.writeFile(staleExe, buf);

    const goodHash = crypto.createHash('sha256').update(buf).digest('hex');
    const badHash = '0'.repeat(64);
    const parsedSums = parseSha256Sums(`${goodHash}  Kapsul-Setup-1.5.6.exe\n${badHash} *other.exe\ninvalid line`);
    expect(parsedSums.get('kapsul-setup-1.5.6.exe')).toBe(goodHash);
    expect(parsedSums.get('other.exe')).toBe(badHash);

    const okRes = await verifyWindowsExecutable(validExe, 1024, 100, goodHash);
    expect(okRes.ok).toBe(true);
    expect(okRes.sha256Verified).toBe(true);

    const failRes = await verifyWindowsExecutable(validExe, 1024, 100, badHash);
    expect(failRes.ok).toBe(false);
    expect(failRes.reason).toContain('SHA-256');

    const removed = await cleanupUpdateCache('1.5.5', tmpDir);
    expect(removed).toBe(1);
    await expect(fs.access(staleExe)).rejects.toThrow();
    await expect(fs.access(validExe)).resolves.toBeUndefined();
  });

  it('reconciles Microsoft Store DisplayCatalog vs GitHub Releases to avoid premature Store update banners', async () => {
    const http = await import('node:http');
    let storePublishedVersion = '1.5.5.0';

    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/github-latest') {
        res.end(
          JSON.stringify({
            tag_name: 'v1.6.0',
            name: 'Kapsül v1.6.0',
            body: 'New release notes',
            published_at: '2026-12-04T10:00:00Z',
            html_url: 'https://github.com/suleymanibis/kapsul-desk/releases/tag/v1.6.0',
            assets: [],
          })
        );
        return;
      }
      if (req.url === '/store-catalog') {
        res.end(
          JSON.stringify({
            Products: [
              {
                LastModifiedDate: '2026-12-04T11:00:00Z',
                DisplaySkuAvailabilities: [
                  {
                    Sku: {
                      Properties: {
                        Packages: [
                          {
                            PackageFullName: `SuleymanIbis.Kapsl_${storePublishedVersion}_x64__g56vcdrqkbqn8`,
                          },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          })
        );
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      expect(
        parseStoreCatalogVersion({
          Products: [
            {
              DisplaySkuAvailabilities: [
                { Sku: { Properties: { Packages: [{ PackageFullName: 'SuleymanIbis.Kapsl_1.6.0.0_x64__g56vcdrqkbqn8' }] } } },
              ],
            },
          ],
        })?.version
      ).toBe('1.6.0');

      const svc = new AppUpdaterService();
      svc.init({
        currentVersion: '1.5.5',
        skippedVersion: null,
        installModeOverride: 'store',
        onQuitForInstall: () => {},
      });

      // Phase 1: GitHub has v1.6.0, Store still has v1.5.5.0 -> pending certification, NOT misleading 'available'
      const pendingState = await svc.checkForUpdates({
        silent: false,
        apiUrl: `http://127.0.0.1:${port}/github-latest`,
        storeCatalogUrl: `http://127.0.0.1:${port}/store-catalog`,
      });
      expect(pendingState.status).toBe('up-to-date');
      expect(pendingState.pendingStoreVersion).toBe('1.6.0');

      // Phase 2: Store certification completes -> v1.6.0.0 is live in Store
      storePublishedVersion = '1.6.0.0';
      const liveState = await svc.checkForUpdates({
        silent: false,
        apiUrl: `http://127.0.0.1:${port}/github-latest`,
        storeCatalogUrl: `http://127.0.0.1:${port}/store-catalog`,
      });
      expect(liveState.status).toBe('available');
      expect(liveState.release?.version).toBe('1.6.0');
      expect(liveState.release?.storeAvailability).toBe('live');

      // Store mode must refuse direct binary install
      const installAttempt = await svc.installUpdate();
      expect(installAttempt.ok).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('validates dynamic Microsoft Store publish engine (zero-copy ZIP, delta payload, parallel chunked Azure upload)', async () => {
    const storePub = await import('../scripts/store-publish.mjs');
    const crypto = await import('node:crypto');

    // 1. Test zero-recompression ZIP packaging & AppxManifest.xml inspection
    const manifestXml = `<?xml version="1.0" encoding="utf-8"?><Package><Identity Name="SuleymanIbis.Kapsl" Publisher="CN=05ADAFF0-D3E1-4A6B-8530-E6143C840426" Version="1.6.0.0" ProcessorArchitecture="x64" /></Package>`;
    const xmlPath = path.join(tmpDir, 'AppxManifest.xml');
    const mockAppxPath = path.join(tmpDir, 'Kapsul-1.6.0-Store.appx');
    await fs.writeFile(xmlPath, manifestXml, 'utf-8');
    await storePub.packStoreZipZeroCopy(xmlPath, mockAppxPath, 'AppxManifest.xml');

    const inspected = await storePub.inspectAppxManifest(mockAppxPath);
    expect(inspected.name).toBe('SuleymanIbis.Kapsl');
    expect(inspected.version).toBe('1.6.0.0');
    expect(inspected.architecture).toBe('x64');

    // 2. Test submission delta builder (PendingDelete + PendingUpload + bilingual notes + rollout)
    const delta = storePub.buildSubmissionDeltaPayload(
      {
        applicationPackages: [
          { fileName: 'Kapsul-1.5.5-Store.appx', fileStatus: 'Uploaded', version: '1.5.5.0' },
        ],
        listings: {
          'tr-tr': { baseListing: { releaseNotes: 'old' } },
          'en-us': { baseListing: { releaseNotes: 'old' } },
        },
      },
      {
        fileName: 'Kapsul-1.6.0-Store.appx',
        version: '1.6.0.0',
        releaseNotesTr: 'Yeni guncelleme TR',
        releaseNotesEn: 'New update EN',
        rolloutPercentage: 25,
      }
    );
    expect(delta.applicationPackages[0].fileStatus).toBe('PendingDelete');
    expect(delta.applicationPackages[1]).toMatchObject({
      fileName: 'Kapsul-1.6.0-Store.appx',
      fileStatus: 'PendingUpload',
      version: '1.6.0.0',
      minimumDirectXVersion: 'None',
      minimumSystemRam: 'None',
    });
    expect(delta.listings['tr-tr'].baseListing.releaseNotes).toBe('Yeni guncelleme TR');
    expect(delta.listings['en-us'].baseListing.releaseNotes).toBe('New update EN');
    expect(delta.packageDeliveryOptions.packageRollout.packageRolloutPercentage).toBe(25);

    // 3. Test parallel chunked Azure Block Blob upload + MD5 + blocklist order + retry on transient 503
    const blobFile = path.join(tmpDir, 'chunk-test.zip');
    const rawBlob = crypto.randomBytes(10 * 1024); // 10 KiB across 4 blocks (3 KiB each)
    await fs.writeFile(blobFile, rawBlob);

    const receivedBlocks = new Map<string, Buffer>();
    let blockListOrder: string[] = [];
    let simulatedFailureCount = 0;

    const mockFetch = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: Buffer | string }) => {
      const parsed = new URL(url);
      const comp = parsed.searchParams.get('comp');
      if (comp === 'block') {
        const bid = parsed.searchParams.get('blockid') || '';
        if (bid === Buffer.from('blk-000001', 'ascii').toString('base64') && simulatedFailureCount === 0) {
          simulatedFailureCount++;
          throw new Error('Simulated transient socket reset');
        }
        const bodyBuf = Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body || '');
        const expectedMd5 = crypto.createHash('md5').update(bodyBuf).digest('base64');
        expect(init.headers?.['Content-MD5']).toBe(expectedMd5);
        receivedBlocks.set(bid, Buffer.from(bodyBuf));
        return { ok: true, status: 201, text: async () => '' };
      }
      if (comp === 'blocklist') {
        const xml = String(init.body || '');
        blockListOrder = Array.from(xml.matchAll(/<Latest>([^<]+)<\/Latest>/g)).map((m) => m[1]);
        return { ok: true, status: 201, text: async () => '' };
      }
      return { ok: false, status: 400, text: async () => 'unexpected' };
    };

    const uploadRes = await storePub.uploadBlockBlobParallel(
      'https://blob.example.test/container/blob.zip?sv=1',
      blobFile,
      {
        blockSize: 3 * 1024,
        concurrency: 3,
        fetchImpl: async (u: string, init: { method?: string; headers?: Record<string, string>; body?: Buffer | string }) => {
          try {
            return await mockFetch(u, init);
          } catch {
            return await mockFetch(u, init);
          }
        },
      }
    );

    expect(uploadRes.blockCount).toBe(4);
    expect(blockListOrder.length).toBe(4);
    const reassembled = Buffer.concat(blockListOrder.map((id) => receivedBlocks.get(id)!));
    expect(reassembled.equals(rawBlob)).toBe(true);
  });

  it('categorizes RocketDock as utility (not game) and respects SystemRoot in isProtectedPath', () => {
    const rocketDock = categorizeApp({ name: 'RocketDock', publisher: 'Punk Labs' });
    expect(rocketDock.category).toBe('utilities');
    expect(rocketDock.isGame).toBe(false);

    const prevRoot = process.env.SystemRoot;
    const prevDrive = process.env.SystemDrive;
    try {
      process.env.SystemRoot = 'D:\\Windows';
      process.env.SystemDrive = 'D:';
      expect(isProtectedPath('D:\\Windows\\System32\\drivers\\etc\\hosts')).toBe(true);
      expect(isProtectedPath('D:\\Program Files\\SomeApp\\app.exe')).toBe(true);
      expect(isProtectedPath('C:\\Windows\\System32\\cmd.exe')).toBe(true);
      expect(isProtectedPath(path.join(tmpDir, 'safe-cache.tmp'))).toBe(false);
    } finally {
      if (prevRoot === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = prevRoot;
      if (prevDrive === undefined) delete process.env.SystemDrive;
      else process.env.SystemDrive = prevDrive;
    }
  });

  it('persists and restores activeZoneProfile with custom titles and manualOverrides', async () => {
    const customZones = ZONE_PATTERNS[1].zones.map((z, idx) => ({
      ...z,
      title: idx === 0 ? 'Özel Çalışma Alanım' : z.title,
      accent: idx === 0 ? '#34d399' : z.accent,
    }));
    await saveActiveZoneProfile({
      patternId: 'dev-workbench',
      zones: customZones,
      manualOverrides: { 'C:\\Users\\Test\\Desktop\\Notes.txt': customZones[0].id },
      updatedAt: '2026-12-09T12:00:00.000Z',
    });

    const loaded = await loadUserData();
    expect(loaded.activeZoneProfile).not.toBeNull();
    expect(loaded.activeZoneProfile?.patternId).toBe('dev-workbench');
    expect(loaded.activeZoneProfile?.zones[0]?.title).toBe('Özel Çalışma Alanım');
    expect(loaded.activeZoneProfile?.zones[0]?.accent).toBe('#34d399');
    expect(loaded.activeZoneProfile?.manualOverrides['C:\\Users\\Test\\Desktop\\Notes.txt']).toBe(
      customZones[0].id
    );
  });

  it('skips incomplete browser downloads and auto-sorts finished files with full Undo in FolderAutoWatcher', async () => {
    expect(isIncompleteDownloadFile('report.pdf.crdownload')).toBe(true);
    expect(isIncompleteDownloadFile('video.mp4.part')).toBe(true);
    expect(isIncompleteDownloadFile('installer.tmp')).toBe(true);
    expect(isIncompleteDownloadFile('bundle.opdownload')).toBe(true);
    expect(isIncompleteDownloadFile('~$budget.xlsx')).toBe(true);
    expect(isIncompleteDownloadFile('report.pdf')).toBe(false);
    expect(isIncompleteDownloadFile('Kapsul-Setup.exe')).toBe(false);

    const watchDir = path.join(tmpDir, 'watch-downloads');
    await fs.mkdir(watchDir, { recursive: true });

    const watcher = new FolderAutoWatcher();
    const receivedEvents: Array<{ fileName: string; targetBucket: string; transactionId: string }> = [];
    watcher.onEvents((evs) => {
      for (const e of evs) receivedEvents.push(e);
    });

    await watcher.configure({
      enabled: true,
      targetPath: watchDir,
      mode: 'smart-category',
      prefixNumbers: false,
      delayMs: 120,
      stabilityCheckMs: 60,
    });

    try {
      // 1. Write partial browser download -> must NOT be moved
      const partialFile = path.join(watchDir, 'fatura.pdf.crdownload');
      await fs.writeFile(partialFile, 'downloading...', 'utf-8');
      await new Promise((r) => setTimeout(r, 320));
      await expect(fs.access(partialFile)).resolves.toBeUndefined();
      expect(receivedEvents.length).toBe(0);

      // 2. Finish download by renaming to final .pdf -> must auto-sort to Belgeler/ and log Undo
      const finalFile = path.join(watchDir, 'fatura.pdf');
      await fs.rename(partialFile, finalFile);

      const deadline = Date.now() + 4000;
      while (receivedEvents.length === 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 80));
      }

      expect(receivedEvents.length).toBe(1);
      expect(receivedEvents[0].fileName).toBe('fatura.pdf');
      expect(receivedEvents[0].targetBucket).toBe('Belgeler');
      const movedPath = path.join(watchDir, 'Belgeler', 'fatura.pdf');
      await expect(fs.access(movedPath)).resolves.toBeUndefined();

      // 3. Undo transaction restores file back to watchDir
      const undoRes = await undoHistoryTransaction(receivedEvents[0].transactionId);
      expect(undoRes.restoredCount).toBe(1);
      await expect(fs.access(finalFile)).resolves.toBeUndefined();
    } finally {
      watcher.stop();
    }
  });

  it('triggers AntiScrambleGuard restore after fullscreen game resolution drop returns to normal', async () => {
    let restoreCalls = 0;
    const restoredEvents: number[] = [];
    const guard = new AntiScrambleGuard();
    guard.configure({
      enabled: true,
      lockedResolution: { width: 1920, height: 1080 },
      debounceMs: 60,
      restoreFn: async () => {
        restoreCalls++;
        return { restoredIcons: 14, reason: 'active-profile' };
      },
    });
    guard.onRestored((info) => restoredEvents.push(info.restoredIcons));

    // Fullscreen game switches display to 1280x720 -> should NOT restore yet
    guard.handleDisplayMetricsChanged({ width: 1280, height: 720 });
    await new Promise((r) => setTimeout(r, 120));
    expect(restoreCalls).toBe(0);

    // Game exits and display returns to 1920x1080 -> should restore once after settle delay
    guard.handleDisplayMetricsChanged({ width: 1920, height: 1080 });
    await new Promise((r) => setTimeout(r, 150));
    expect(restoreCalls).toBe(1);
    expect(restoredEvents).toEqual([14]);
    expect(guard.getStatus().restoreCount).toBe(1);
    expect(guard.getStatus().lastRestoredAt).toBeTruthy();

    // Monitor topology change at locked resolution also restores
    guard.handleDisplayMetricsChanged({ width: 1920, height: 1080 }, { topologyChanged: true });
    await new Promise((r) => setTimeout(r, 150));
    expect(restoreCalls).toBe(2);
  });

  it('saves, updates, lists and deletes Named Desktop Profiles cleanly', async () => {
    const baseStyle = {
      theme: 'current-wallpaper' as const,
      panelOpacity: 0.72,
      showSubtitles: true,
      showGridOverlay: true,
      applyWallpaper: true,
      applyIconPositions: true,
    };

    const workRes = await saveNamedZoneProfile({
      name: 'İş',
      patternId: 'dev-workbench',
      zones: ZONE_PATTERNS[1].zones,
      style: baseStyle,
      manualOverrides: { 'Code.lnk': ZONE_PATTERNS[1].zones[0].id },
    });
    expect(workRes.profiles.length).toBe(1);

    const gameRes = await saveNamedZoneProfile({
      name: 'Oyun',
      patternId: 'gamer-arena',
      zones: ZONE_PATTERNS[2].zones,
      style: { ...baseStyle, theme: 'obsidian-grid' },
      manualOverrides: {},
    });
    expect(gameRes.profiles.length).toBe(2);

    // Upsert by same name updates instead of creating duplicates
    const updatedWork = await saveNamedZoneProfile({
      name: 'iş',
      patternId: 'command-quad',
      zones: ZONE_PATTERNS[0].zones,
      style: baseStyle,
      manualOverrides: {},
    });
    expect(updatedWork.profiles.length).toBe(2);
    expect(updatedWork.profile.patternId).toBe('command-quad');

    await saveActiveZoneProfile({
      profileId: gameRes.profile.id,
      profileName: 'Oyun',
      patternId: 'gamer-arena',
      zones: ZONE_PATTERNS[2].zones,
      manualOverrides: {},
      updatedAt: new Date().toISOString(),
    });

    const afterDelete = await deleteNamedZoneProfile(gameRes.profile.id);
    expect(afterDelete.length).toBe(1);
    expect((await listSavedZoneProfiles()).length).toBe(1);
    expect((await loadUserData()).activeZoneProfile?.profileId).toBeNull();
  });

  it('exports portable JSON backup excluding machine paths and validates/imports cleanly', async () => {
    await updateAppSettings({
      language: 'en',
      autoWatchFolder: true,
      autoWatchFolderPath: 'D:\\MachineOnly\\Downloads',
      autoWatchFolderMode: 'custom-rules',
      antiScrambleDesktop: true,
      skippedUpdateVersion: '9.9.9',
    });
    await setAppCategoryOverride('app-1', 'dev');
    await toggleAppFavorite('app-1');
    await saveCustomFolderRules([
      { id: 'r1', folderName: 'Faturalar', extensions: ['pdf'], enabled: true },
    ]);
    await saveNamedZoneProfile({
      name: 'Odak',
      patternId: 'edge-minimal',
      zones: ZONE_PATTERNS[3].zones,
      style: {
        theme: 'custom-image',
        customImagePath: 'C:\\Users\\Secret\\Pictures\\wp.jpg',
        panelOpacity: 0.65,
        showSubtitles: false,
        showGridOverlay: false,
        applyWallpaper: true,
        applyIconPositions: true,
      },
      manualOverrides: {
        'C:\\Users\\Secret\\Desktop\\Foo.lnk': ZONE_PATTERNS[3].zones[0].id,
        'Notes.txt': ZONE_PATTERNS[3].zones[0].id,
      },
    });

    const exported = buildPortableBackup(await loadUserData(), '1.6.0');
    const jsonText = JSON.stringify(exported);
    expect(jsonText).not.toContain('MachineOnly');
    expect(jsonText).not.toContain('Secret');
    expect(exported.savedZoneProfiles[0].style.theme).toBe('current-wallpaper');
    expect(exported.savedZoneProfiles[0].style.customImagePath).toBeUndefined();
    expect(exported.savedZoneProfiles[0].manualOverrides).toEqual({
      'Notes.txt': ZONE_PATTERNS[3].zones[0].id,
    });

    // Reject malformed/unsupported schema
    expect(parseAndValidateBackup('{bad json').ok).toBe(false);
    expect(parseAndValidateBackup(JSON.stringify({ schemaVersion: 99 })).ok).toBe(false);

    // Import onto a different machine with its own folder path
    const machine2Dir = path.join(tmpDir, 'machine2-state');
    setDataDir(machine2Dir);
    await updateAppSettings({ autoWatchFolderPath: 'E:\\OtherPC\\Downloads' });

    const validated = parseAndValidateBackup(jsonText);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      const merged = await applyImportedBackup(validated.payload);
      expect(merged.settings.language).toBe('en');
      expect(merged.settings.antiScrambleDesktop).toBe(true);
      expect(merged.settings.autoWatchFolderPath).toBe('E:\\OtherPC\\Downloads');
      expect(merged.customFolderRules[0].folderName).toBe('Faturalar');
      expect(merged.categoryOverrides['app-1']).toBe('dev');
      expect(merged.favorites).toContain('app-1');
      expect(merged.savedZoneProfiles[0].name).toBe('Odak');
    }
  });

  it('manages floating Desktop Group Windows with Fences single-icon vaulting, slot #1 insertion and zero-loss restore', async () => {
    const fakeDesktop = path.join(tmpDir, 'fake-desktop');
    const externalDir = path.join(tmpDir, 'external-files');
    await fs.mkdir(fakeDesktop, { recursive: true });
    await fs.mkdir(externalDir, { recursive: true });

    const deskFile1 = path.join(fakeDesktop, 'Report.pdf');
    const deskFile2 = path.join(fakeDesktop, 'Priority.txt');
    const extFile = path.join(externalDir, 'External.exe');
    await fs.writeFile(deskFile1, 'pdf-body', 'utf-8');
    await fs.writeFile(deskFile2, 'top-priority', 'utf-8');
    await fs.writeFile(extFile, 'binary', 'utf-8');

    const workArea = { x: 0, y: 0, width: 1920, height: 1032 };
    const { group: g1 } = await createDesktopGroup({ title: 'İşlerim', workArea, lang: 'tr' });
    const { group: g2 } = await createDesktopGroup({ title: 'Araçlar', workArea, lang: 'tr' });

    // Update lock, collapse, color, opacity
    const updated = await updateDesktopGroupProps(g1.id, {
      color: '#34d399',
      bgOpacity: 0.45,
      locked: true,
      collapsed: true,
    });
    expect(updated.find((g) => g.id === g1.id)).toMatchObject({
      color: '#34d399',
      bgOpacity: 0.45,
      locked: true,
      collapsed: true,
    });

    // Drop deskFile1 + extFile into g1 -> deskFile1 vaulted (single icon), extFile reference
    const add1 = await addItemsToDesktopGroup(g1.id, [deskFile1, extFile], {
      userDesktopOverride: fakeDesktop,
    });
    expect(add1.addedCount).toBe(2);
    await expect(fs.access(deskFile1)).rejects.toThrow(); // removed from desktop (vaulted)
    await expect(fs.access(extFile)).resolves.toBeUndefined(); // external file stays in place

    // Drop deskFile2 -> must snap into Grid Slot #1 (index 0) and auto-expand collapsed group
    const add2 = await addItemsToDesktopGroup(g1.id, [deskFile2], {
      userDesktopOverride: fakeDesktop,
    });
    const g1After = add2.groups.find((g) => g.id === g1.id)!;
    expect(g1After.collapsed).toBe(false);
    expect(g1After.items[0].name).toBe('Priority.txt');
    expect(g1After.items[0].storageMode).toBe('vaulted');

    // Move Priority.txt from g1 to g2
    const movedItemId = g1After.items[0].id;
    const afterTransfer = await moveItemBetweenDesktopGroups({
      fromGroupId: g1.id,
      toGroupId: g2.id,
      itemId: movedItemId,
      targetIndex: 0,
    });
    expect(afterTransfer.find((g) => g.id === g2.id)?.items[0]?.name).toBe('Priority.txt');

    // Removing Report.pdf from g1 restores it back to Desktop
    const reportItem = afterTransfer.find((g) => g.id === g1.id)!.items.find((i) => i.name === 'Report.pdf')!;
    const remRes = await removeItemFromDesktopGroup(g1.id, reportItem.id);
    expect(remRes.restoredToDesktop).toBe(true);
    await expect(fs.access(deskFile1)).resolves.toBeUndefined();

    // Deleting g2 restores Priority.txt back to Desktop automatically
    const delRes = await deleteDesktopGroup(g2.id);
    expect(delRes.restoredCount).toBe(1);
    await expect(fs.access(deskFile2)).resolves.toBeUndefined();

    // Enforce maximum 5 desktop group windows limit
    await createDesktopGroup({ title: 'G2', workArea, lang: 'tr' });
    await createDesktopGroup({ title: 'G3', workArea, lang: 'tr' });
    await createDesktopGroup({ title: 'G4', workArea, lang: 'tr' });
    await createDesktopGroup({ title: 'G5', workArea, lang: 'tr' });
    await expect(createDesktopGroup({ title: 'G6', workArea, lang: 'tr' })).rejects.toThrow(/5/);
  });

  it('applies Desktop Group Template with auto-populate and restores all vaulted items cleanly', async () => {
    const fakeDesktop = path.join(tmpDir, 'tpl-desktop');
    await fs.mkdir(fakeDesktop, { recursive: true });
    await fs.writeFile(path.join(fakeDesktop, 'Visual Studio Code.lnk'), 'lnk', 'utf-8');
    await fs.writeFile(path.join(fakeDesktop, 'Notes.pdf'), 'pdf', 'utf-8');
    await fs.writeFile(path.join(fakeDesktop, 'Counter-Strike 2.url'), 'URL=steam://rungameid/730', 'utf-8');

    const res = await applyDesktopGroupTemplate({
      templateId: 'command-quad',
      workArea: { x: 0, y: 0, width: 1920, height: 1032 },
      lang: 'tr',
      autoPopulateDesktop: true,
      userDesktopOverride: fakeDesktop,
    });
    expect(res.groups.length).toBe(4);
    expect(res.populatedCount).toBe(3);

    // Desktop should be clean now (single icon inside windows)
    expect((await fs.readdir(fakeDesktop)).length).toBe(0);

    // Full 1-click restore returns every file to Desktop
    const restored = await restoreAllVaultedDesktopItems({ clearGroups: true });
    expect(restored.restoredCount).toBe(3);
    expect(restored.groups.length).toBe(0);
    expect((await fs.readdir(fakeDesktop)).length).toBe(3);
  });

  it('formats Win32 SetWindowRgn commands with DPI scaling and builds HKCU context menu commands', () => {
    expect(formatRegionCommand([], 1.25)).toBe('RGN EMPTY');
    expect(
      formatRegionCommand(
        [
          { id: 'g1', x: 20, y: 40, width: 300, height: 200, radius: 14 },
          { id: 'g2', x: 400, y: 40, width: 300, height: 38, radius: 14 },
        ],
        1.5
      )
    ).toBe('RGN 30,60,450,300,21;600,60,450,57,21');

    expect(
      buildContextMenuCommand({
        isPackaged: true,
        execPath: 'C:\\Program Files\\Kapsul\\Kapsul.exe',
        appPath: 'C:\\unused',
      })
    ).toBe('"C:\\Program Files\\Kapsul\\Kapsul.exe" --new-desktop-group');

    expect(
      buildContextMenuCommand({
        isPackaged: false,
        execPath: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
        appPath: 'C:\\repo',
      })
    ).toBe('"C:\\repo\\node_modules\\electron\\dist\\electron.exe" "C:\\repo" --new-desktop-group');
  });

  it('handles Windows System Desktop Icons (This PC, Control Panel, Recycle Bin) and prunes dead refs on refresh', async () => {
    // 1. Default registry resolution (Recycle Bin visible by default, This PC + Control Panel when 0)
    expect(resolveVisibleSystemIconIds({})).toEqual(['recycle-bin']);
    expect(
      resolveVisibleSystemIconIds({
        '{20D04FE0-3AEA-1069-A2D8-08002B30309D}': 0,
        '{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}': 0,
        '{645FF040-5081-101B-9F08-00AA002F954E}': 0,
      })
    ).toEqual(['this-pc', 'control-panel', 'recycle-bin']);
    expect(
      resolveVisibleSystemIconIds({
        '{645FF040-5081-101B-9F08-00AA002F954E}': 1,
      })
    ).toEqual([]);

    // 2. Template auto-populates Windows System Icons into 'system'-matching group
    const fakeDesk = path.join(tmpDir, 'sys-tpl-desk');
    const extDir = path.join(tmpDir, 'sys-ext');
    await fs.mkdir(fakeDesk, { recursive: true });
    await fs.mkdir(extDir, { recursive: true });

    const res = await applyDesktopGroupTemplate({
      templateId: 'command-quad',
      workArea: { x: 0, y: 0, width: 1920, height: 1032 },
      lang: 'tr',
      autoPopulateDesktop: true,
      userDesktopOverride: fakeDesk,
      systemIconsOverride: ['this-pc', 'control-panel', 'recycle-bin'],
    });
    expect(res.populatedCount).toBe(3);
    const appsGroup = res.groups.find((g) => g.title === 'Uygulamalar')!;
    expect(appsGroup.items.map((i) => i.systemIconId)).toEqual([
      'this-pc',
      'control-panel',
      'recycle-bin',
    ]);

    // Deduplication prevents adding the same system icon twice
    const dup = await addSystemIconsToDesktopGroup(appsGroup.id, ['this-pc'], {
      lang: 'tr',
      hideOnDesktop: false,
    });
    expect(dup.addedCount).toBe(0);

    // 3. Refresh prunes deleted external reference files while preserving system icons
    const tempExt = path.join(extDir, 'TempTool.exe');
    await fs.writeFile(tempExt, 'bin', 'utf-8');
    await addItemsToDesktopGroup(appsGroup.id, [tempExt], { userDesktopOverride: fakeDesk });
    await fs.rm(tempExt, { force: true });

    const refreshed = await refreshDesktopGroups();
    const refreshedApps = refreshed.find((g) => g.id === appsGroup.id)!;
    expect(refreshedApps.items.some((i) => i.name === 'TempTool.exe')).toBe(false);
    expect(refreshedApps.items.length).toBe(3);

    // 4. Deleting group counts system icons as restored
    const del = await deleteDesktopGroup(appsGroup.id, { syncSystemRegistry: false });
    expect(del.restoredCount).toBe(3);
  });

  it('detects drag-out-to-desktop drop coordinates accurately (respects collapsed headers and taskbar)', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const sampleGroups = [
      { x: 40, y: 40, width: 320, height: 280, collapsed: false },
      { x: 500, y: 40, width: 320, height: 280, collapsed: true },
    ];

    // Inside expanded group -> NOT outside
    expect(isPointOutsideAllGroups({ x: 150, y: 200 }, wa, sampleGroups)).toBe(false);
    // Inside collapsed group's 38px header -> NOT outside
    expect(isPointOutsideAllGroups({ x: 600, y: 60 }, wa, sampleGroups)).toBe(false);
    // Below collapsed group's header (bare desktop space!) -> OUTSIDE (drop to desktop!)
    expect(isPointOutsideAllGroups({ x: 600, y: 180 }, wa, sampleGroups)).toBe(true);
    // Empty center of desktop -> OUTSIDE (drop to desktop!)
    expect(isPointOutsideAllGroups({ x: 1000, y: 500 }, wa, sampleGroups)).toBe(true);
    // On Windows taskbar below workArea -> NOT valid desktop drop
    expect(isPointOutsideAllGroups({ x: 1000, y: 1060 }, wa, sampleGroups)).toBe(false);
  });
});

describe('v1.8.0 WinGet App Updater, Safe Leftover Scanner, 3-Stage Disk Analyzer & Specialist Packs', () => {
  let tmpRoot: string;
  let stateDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-v180-test-'));
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-v180-state-'));
    setDataDir(stateDir);
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  it('parses both English and Turkish winget upgrade tables and matches installed app cards accurately', () => {
    const enTable = [
      '\r   -\r   \\\r   |\rName                          Id                            Version      Available    Source',
      '------------------------------------------------------------------------------------------------',
      'Visual Studio Code            Microsoft.VisualStudioCode    1.95.0       1.96.2       winget',
      'Discord                       Discord.Discord               1.0.9160     1.0.9175     winget',
      '7-Zip 24.08 (x64)             7zip.7zip                     24.08        24.09        winget',
      '3 upgrades available.',
    ].join('\n');

    const trTable = [
      'Ad                            Kimlik                        Sürüm        Kullanılabilir Kaynak',
      '--------------------------------------------------------------------------------------------------',
      'Mozilla Firefox (x64 tr)      Mozilla.Firefox               132.0        133.0.1        winget',
      'Git                           Git.Git                       2.46.0       2.47.1         winget',
      '2 yükseltme kullanılabilir.',
    ].join('\n');

    const enParsed = parseWingetUpgradeOutput(enTable);
    expect(enParsed.length).toBe(3);
    expect(enParsed[0]).toEqual({
      id: 'Microsoft.VisualStudioCode',
      name: 'Visual Studio Code',
      currentVersion: '1.95.0',
      availableVersion: '1.96.2',
      source: 'winget',
    });

    const trParsed = parseWingetUpgradeOutput(trTable);
    expect(trParsed.length).toBe(2);
    expect(trParsed[0].id).toBe('Mozilla.Firefox');
    expect(trParsed[0].availableVersion).toBe('133.0.1');

    const matchedVsCode = matchWingetUpgradeToApp(
      { name: 'Microsoft Visual Studio Code (User)', publisher: 'Microsoft Corporation' },
      enParsed
    );
    expect(matchedVsCode?.id).toBe('Microsoft.VisualStudioCode');

    const matched7z = matchWingetUpgradeToApp(
      { name: '7-Zip 24.08 (x64 edition)', publisher: 'Igor Pavlov' },
      enParsed
    );
    expect(matched7z?.id).toBe('7zip.7zip');

    const matchedFirefox = matchWingetUpgradeToApp(
      { name: 'Mozilla Firefox', publisher: 'Mozilla' },
      trParsed
    );
    expect(matchedFirefox?.id).toBe('Mozilla.Firefox');
  });

  it('scans post-uninstall leftovers strictly within allowed roots while blacklisting OS/driver/vendor folders', async () => {
    const fakeAppData = path.join(tmpRoot, 'AppData', 'Roaming');
    const fakeLocal = path.join(tmpRoot, 'AppData', 'Local');
    const fakeProgData = path.join(tmpRoot, 'ProgramData');
    const fakeInstall = path.join(tmpRoot, 'CustomApps', 'ObsidianNote');

    await fs.mkdir(path.join(fakeAppData, 'ObsidianNote'), { recursive: true });
    await fs.writeFile(path.join(fakeAppData, 'ObsidianNote', 'config.json'), '{"a":1}');
    await fs.mkdir(path.join(fakeLocal, 'Dynalist', 'ObsidianNote'), { recursive: true });
    await fs.writeFile(path.join(fakeLocal, 'Dynalist', 'ObsidianNote', 'cache.bin'), Buffer.alloc(2048));
    await fs.mkdir(path.join(fakeLocal, 'Microsoft'), { recursive: true });
    await fs.mkdir(path.join(fakeProgData, 'NVIDIA'), { recursive: true });
    await fs.mkdir(fakeInstall, { recursive: true });
    await fs.writeFile(path.join(fakeInstall, 'leftover.log'), 'log');

    expect(isBlacklistedLeftoverFolder('Microsoft')).toBe(true);
    expect(isBlacklistedLeftoverFolder('NVIDIA')).toBe(true);
    expect(isBlacklistedLeftoverFolder('Windows')).toBe(true);
    expect(isBlacklistedLeftoverFolder('ObsidianNote')).toBe(false);

    const scan = await scanAppLeftovers({
      name: 'ObsidianNote 1.7.4',
      publisher: 'Dynalist Inc.',
      installLocation: fakeInstall,
      rootsOverride: {
        appData: fakeAppData,
        localAppData: fakeLocal,
        programData: fakeProgData,
      },
    });

    expect(scan.candidates.length).toBe(3);
    expect(scan.candidates.some((c) => c.rootKind === 'appdata')).toBe(true);
    expect(scan.candidates.some((c) => c.rootKind === 'localappdata')).toBe(true);
    expect(scan.candidates.some((c) => c.rootKind === 'install-location')).toBe(true);
    expect(scan.candidates.some((c) => /microsoft|nvidia/i.test(c.path))).toBe(false);

    const trashed: string[] = [];
    const cleaned = await cleanLeftoverPaths({
      paths: [
        scan.candidates[0].path,
        path.join(fakeLocal, 'Microsoft'), // must be blocked by safety shield
      ],
      allowedInstallLocation: fakeInstall,
      rootsOverride: {
        appData: fakeAppData,
        localAppData: fakeLocal,
        programData: fakeProgData,
      },
      trashItemFn: async (p) => {
        trashed.push(p);
      },
    });

    expect(cleaned.cleanedCount).toBe(1);
    expect(cleaned.failedCount).toBe(1);
    expect(trashed).toEqual([scan.candidates[0].path]);
  });

  it('runs 3-stage duplicate detection (size -> 64KB head/tail -> full SHA-256) and auto-protects oldest original', async () => {
    const scanDir = path.join(tmpRoot, 'UserFiles');
    const subDir = path.join(scanDir, 'Archive');
    await fs.mkdir(subDir, { recursive: true });

    // Create 200 KB identical payload for true duplicates (triggers Stage 3 full hash since > 128 KB)
    const payload = Buffer.alloc(200 * 1024, 0x41);
    const origPath = path.join(scanDir, 'report.bin');
    const copyPath = path.join(subDir, 'report-copy.bin');
    await fs.writeFile(origPath, payload);
    await fs.writeFile(copyPath, payload);

    // Explicitly backdate origPath so it is guaranteed oldest/original
    const olderDate = new Date('2025-01-10T10:00:00Z');
    const newerDate = new Date('2026-06-10T10:00:00Z');
    await fs.utimes(origPath, olderDate, olderDate);
    await fs.utimes(copyPath, newerDate, newerDate);

    // Create a Stage-2 head+tail decoy: SAME size (200 KB), SAME first 64 KB & last 64 KB, DIFFERENT middle byte!
    const decoyPayload = Buffer.from(payload);
    decoyPayload[100 * 1024] = 0x99;
    const decoyPath = path.join(scanDir, 'same-head-tail-diff-mid.bin');
    await fs.writeFile(decoyPath, decoyPayload);

    // Create a unique-size large file (300 KB) to verify Stage 1 pruning + Large Files detection
    const largePath = path.join(scanDir, 'big-video.mp4');
    await fs.writeFile(largePath, Buffer.alloc(300 * 1024, 0x55));

    const res = await analyzeDuplicatesAndLargeFiles({
      roots: [scanDir],
      minDuplicateBytes: 100 * 1024,
      minLargeFileBytes: 250 * 1024,
    });

    expect(res.totalScannedFiles).toBe(4);
    expect(res.stage1Candidates).toBe(3); // 3 files share 200 KB size; 300 KB eliminated in Stage 1
    expect(res.stage2Candidates).toBe(3); // All 3 share head+tail 64 KB
    // Stage 3 full SHA-256 MUST separate decoyPath from origPath+copyPath!
    expect(res.duplicateGroups.length).toBe(1);
    expect(res.duplicateGroups[0].files.length).toBe(2);
    expect(res.duplicateGroups[0].files[0].path).toBe(origPath);
    expect(res.duplicateGroups[0].files[0].isOriginal).toBe(true);
    expect(res.duplicateGroups[0].files[1].path).toBe(copyPath);
    expect(res.duplicateGroups[0].files[1].isOriginal).toBe(false);
    expect(res.totalWastedBytes).toBe(200 * 1024);

    // Large file detected cleanly
    expect(res.largeFiles.length).toBe(1);
    expect(res.largeFiles[0].path).toBe(largePath);

    // Trash selected copy cleanly
    const trashed: string[] = [];
    const cleanRes = await trashAnalyzedFiles({
      paths: [copyPath],
      trashItemFn: async (p) => {
        trashed.push(p);
      },
    });
    expect(cleanRes.cleanedCount).toBe(1);
    expect(cleanRes.freedBytes).toBe(200 * 1024);
    expect(trashed).toEqual([copyPath]);
  });

  it('finds stale 30+ day node_modules folders, skips fresh projects, and enforces node_modules-only deletion', async () => {
    const projectsRoot = path.join(tmpRoot, 'Projects');
    const oldProj = path.join(projectsRoot, 'legacy-app');
    const oldNm = path.join(oldProj, 'node_modules');
    const freshProj = path.join(projectsRoot, 'active-app');
    const freshNm = path.join(freshProj, 'node_modules');

    await fs.mkdir(oldNm, { recursive: true });
    await fs.writeFile(path.join(oldProj, 'package.json'), '{"name":"legacy"}');
    await fs.writeFile(path.join(oldNm, 'bundle.js'), Buffer.alloc(4096));

    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(oldProj, 'package.json'), sixtyDaysAgo, sixtyDaysAgo);
    await fs.utimes(oldNm, sixtyDaysAgo, sixtyDaysAgo);

    await fs.mkdir(freshNm, { recursive: true });
    await fs.writeFile(path.join(freshProj, 'package.json'), '{"name":"active"}');
    await fs.writeFile(path.join(freshNm, 'bundle.js'), Buffer.alloc(4096));

    const scan = await scanStaleNodeModules({ rootPath: projectsRoot, minDays: 30 });
    expect(scan.entries.length).toBe(1);
    expect(scan.entries[0].projectName).toBe('legacy-app');
    expect(scan.entries[0].daysUntouched).toBeGreaterThanOrEqual(59);
    expect(scan.entries[0].sizeBytes).toBe(4096);

    // Cleaning refuses non-node_modules directories and permanently removes valid stale node_modules
    const clean = await cleanStaleNodeModules({
      paths: [oldNm, oldProj],
      mode: 'permanent',
      trashItemFn: async () => {},
    });
    expect(clean.cleanedCount).toBe(1);
    expect(clean.failedCount).toBe(1);
    await expect(fs.access(oldNm)).rejects.toThrow();
    await expect(fs.access(oldProj)).resolves.toBeUndefined();
  });

  it('validates Steam _CommonRedist allowlist and persists/exports Light & Dark theme preference', async () => {
    expect(
      isSafeSteamRedistPath('C:\\Program Files (x86)\\Steam\\steamapps\\common\\CS2\\_CommonRedist\\DirectX\\setup.exe')
    ).toBe(true);
    expect(isSafeSteamRedistPath('C:\\Program Files (x86)\\Steam\\steam.exe')).toBe(false);
    expect(isProtectedPath('C:\\Program Files (x86)\\Steam\\steam.exe')).toBe(true);

    const updated = await updateAppSettings({ theme: 'light' });
    expect(updated.theme).toBe('light');

    const loaded = await loadUserData();
    const exported = buildPortableBackup(loaded, '1.8.0');
    expect(exported.settings.theme).toBe('light');

    const validated = parseAndValidateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.payload.settings.theme).toBe('light');
    }
  });
});

describe('Kapsül v1.8.1 rich rules, PC health summary, Turkish search & shortcut resolver', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-v181-'));
    setDataDir(path.join(tmpRoot, 'userdata'));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  it('evaluates rich CustomFolderRule criteria (glob, regex, minAgeDays, minSizeMb, AND logic)', async () => {
    const nowMs = Date.parse('2026-12-09T12:00:00Z');
    const oldMs = nowMs - 45 * 86_400_000;
    const recentMs = nowMs - 5 * 86_400_000;
    const MB = 1024 * 1024;

    const invoiceRule = {
      id: 'r-inv',
      folderName: 'Faturalar',
      extensions: ['pdf'],
      namePattern: 'Fatura*',
      enabled: true,
    };
    expect(
      matchesCustomFolderRule({ name: 'Fatura_2026_12.pdf', ext: 'pdf', sizeBytes: 12000, mtimeMs: recentMs }, invoiceRule, nowMs)
    ).toBe(true);
    expect(
      matchesCustomFolderRule({ name: 'Fatura_2026_12.docx', ext: 'docx', sizeBytes: 12000, mtimeMs: recentMs }, invoiceRule, nowMs)
    ).toBe(false);
    expect(
      matchesCustomFolderRule({ name: 'Sozlesme.pdf', ext: 'pdf', sizeBytes: 12000, mtimeMs: recentMs }, invoiceRule, nowMs)
    ).toBe(false);

    const screenshotRegexRule = {
      id: 'r-ss',
      folderName: 'Ekran_Goruntuleri',
      extensions: [],
      namePattern: '/^IMG_2026_\\d+/i',
      enabled: true,
    };
    expect(
      matchesCustomFolderRule({ name: 'IMG_2026_0042.png', ext: 'png', sizeBytes: 50000, mtimeMs: recentMs }, screenshotRegexRule, nowMs)
    ).toBe(true);
    expect(
      matchesCustomFolderRule({ name: 'photo_2025.png', ext: 'png', sizeBytes: 50000, mtimeMs: recentMs }, screenshotRegexRule, nowMs)
    ).toBe(false);

    const archiveAgeRule = {
      id: 'r-old',
      folderName: 'Arsiv',
      extensions: [],
      minAgeDays: 30,
      enabled: true,
    };
    expect(
      matchesCustomFolderRule({ name: 'notes.txt', ext: 'txt', sizeBytes: 500, mtimeMs: oldMs }, archiveAgeRule, nowMs)
    ).toBe(true);
    expect(
      matchesCustomFolderRule({ name: 'notes.txt', ext: 'txt', sizeBytes: 500, mtimeMs: recentMs }, archiveAgeRule, nowMs)
    ).toBe(false);

    const bigFileRule = {
      id: 'r-big',
      folderName: 'Buyuk_Dosyalar',
      extensions: [],
      minSizeMb: 500,
      enabled: true,
    };
    expect(
      matchesCustomFolderRule({ name: 'backup.iso', ext: 'iso', sizeBytes: 600 * MB, mtimeMs: recentMs }, bigFileRule, nowMs)
    ).toBe(true);
    expect(
      matchesCustomFolderRule({ name: 'small.iso', ext: 'iso', sizeBytes: 120 * MB, mtimeMs: recentMs }, bigFileRule, nowMs)
    ).toBe(false);

    // Disabled or empty rule never matches
    expect(
      matchesCustomFolderRule({ name: 'a.txt', ext: 'txt', sizeBytes: 10, mtimeMs: oldMs }, {
        id: 'r-empty',
        folderName: 'Empty',
        extensions: [],
        enabled: true,
      }, nowMs)
    ).toBe(false);
    expect(
      matchesCustomFolderRule({ name: 'Fatura_1.pdf', ext: 'pdf', sizeBytes: 10, mtimeMs: oldMs }, {
        ...invoiceRule,
        enabled: false,
      }, nowMs)
    ).toBe(false);

    // End-to-end buildFolderPlan using rich rules on disk
    const inbox = path.join(tmpRoot, 'inbox');
    await fs.mkdir(inbox, { recursive: true });
    await fs.writeFile(path.join(inbox, 'Fatura_Aralik.pdf'), 'pdf');
    await fs.writeFile(path.join(inbox, 'old_report.txt'), 'old');
    const oldDate = new Date(Date.now() - 45 * 86_400_000);
    await fs.utimes(path.join(inbox, 'old_report.txt'), oldDate, oldDate);

    const plan = await buildFolderPlan(inbox, {
      mode: 'custom-rules',
      includeSubfolders: false,
      groupRareExtensions: false,
      prefixNumbers: false,
      customRules: [invoiceRule, archiveAgeRule],
    });
    const faturaMove = plan.moves.find((m) => m.fileName === 'Fatura_Aralik.pdf');
    const oldMove = plan.moves.find((m) => m.fileName === 'old_report.txt');
    expect(faturaMove?.bucket).toBe('Faturalar');
    expect(oldMove?.bucket).toBe('Arsiv');
  });

  it('builds PcHealthSummary detecting 60+ day unused >500 MB apps, high-impact startups, and junk bytes', () => {
    const nowMs = Date.parse('2026-12-09T12:00:00Z');
    const MB = 1024 * 1024;
    const GB = 1024 * MB;

    const baseApp = {
      publisher: 'Vendor',
      version: '1.0',
      category: 'games' as const,
      categoryAuto: 'games' as const,
      categoryOverridden: false,
      sources: ['registry' as const],
      launchTarget: 'C:\\Games\\BigGame\\biggame.exe',
      launchType: 'exe' as const,
      isGame: true,
      isFavorite: false,
      systemCriticalLevel: 'none' as const,
    };

    const summary = buildPcHealthSummary({
      nowMs,
      lastJunkCleanedAt: '2026-12-01T10:00:00Z',
      apps: [
        { ...baseApp, id: 'app-unused-huge', name: 'Forgotten RPG', sizeBytes: 12 * GB, installLocation: 'C:\\Games\\ForgottenRPG' },
        { ...baseApp, id: 'app-active', name: 'Active Game', sizeBytes: 20 * GB, launchTarget: 'C:\\Games\\Active\\active.exe', installLocation: 'C:\\Games\\Active' },
        { ...baseApp, id: 'app-small', name: 'Tiny Tool', sizeBytes: 80 * MB, launchTarget: 'C:\\Tools\\tiny.exe', installLocation: 'C:\\Tools\\Tiny' },
        { ...baseApp, id: 'app-critical', name: 'GPU Driver', sizeBytes: 2 * GB, systemCriticalLevel: 'critical', launchTarget: 'C:\\Drivers\\gpu.exe' },
      ],
      usageItems: [
        {
          key: 'active',
          processName: 'active.exe',
          displayName: 'Active Game',
          category: 'games',
          executablePath: 'C:\\Games\\Active\\active.exe',
          activeSeconds: 7200,
          runningSeconds: 9000,
          avgRamBytes: 512 * MB,
          peakRamBytes: 1 * GB,
          avgCpuPct: 12,
          avgGpuPct: 45,
          liveRamBytes: 512 * MB,
          liveCpuPct: 10,
          liveGpuPct: 40,
          storageBytes: 20 * GB,
          isRunningNow: true,
          isForegroundNow: false,
          lastSeenAt: new Date(nowMs - 60_000).toISOString(),
        },
        {
          key: 'forgottenrpg',
          processName: 'biggame.exe',
          displayName: 'Forgotten RPG',
          category: 'games',
          executablePath: 'C:\\Games\\ForgottenRPG\\biggame.exe',
          activeSeconds: 600,
          runningSeconds: 600,
          avgRamBytes: 400 * MB,
          peakRamBytes: 600 * MB,
          avgCpuPct: 5,
          avgGpuPct: 20,
          liveRamBytes: 0,
          liveCpuPct: 0,
          liveGpuPct: 0,
          storageBytes: 12 * GB,
          isRunningNow: false,
          isForegroundNow: false,
          lastSeenAt: new Date(nowMs - 90 * 86_400_000).toISOString(),
        },
      ],
      startupApps: [
        {
          id: 'st-1',
          name: 'Heavy Launcher',
          command: 'C:\\Launcher\\app.exe',
          targetPath: 'C:\\Launcher\\app.exe',
          publisher: 'Launcher Co',
          scope: 'hkcu-run',
          enabled: true,
          impact: 'high',
          canToggle: true,
          canDelete: true,
        },
        {
          id: 'st-2',
          name: 'Disabled Heavy',
          command: 'C:\\Old\\app.exe',
          targetPath: 'C:\\Old\\app.exe',
          publisher: 'Old Co',
          scope: 'hkcu-run',
          enabled: false,
          impact: 'high',
          canToggle: true,
          canDelete: true,
        },
      ],
      junkScan: {
        scannedAt: new Date(nowMs).toISOString(),
        totalReclaimableBytes: 3 * GB,
        totalFiles: 150,
        durationMs: 120,
        categories: [
          {
            id: 'user-temp',
            title: 'User Temp',
            description: 'Temp',
            risk: 'safe',
            defaultSelected: true,
            group: 'standard',
            totalSizeBytes: 2.5 * GB,
            fileCount: 100,
            allPaths: [],
            sampleFiles: [],
          },
          {
            id: 'dev-caches',
            title: 'Dev Caches',
            description: 'Dev',
            risk: 'review',
            defaultSelected: false,
            group: 'developer',
            totalSizeBytes: 500 * MB,
            fileCount: 50,
            allPaths: [],
            sampleFiles: [],
          },
        ],
      },
    });

    expect(summary.unusedHeavyApps.length).toBe(1);
    expect(summary.unusedHeavyApps[0].id).toBe('app-unused-huge');
    expect(summary.unusedHeavyApps[0].daysSinceUsed).toBe(90);
    expect(summary.unusedHeavyTotalBytes).toBe(12 * GB);
    expect(summary.highImpactStartupApps.length).toBe(1);
    expect(summary.highImpactStartupApps[0].name).toBe('Heavy Launcher');
    // Standard junk excludes developer/gamer opt-in groups
    expect(summary.pendingJunkBytes).toBe(2.5 * GB);
    expect(summary.status).toBe('warning');
  });

  it('normalizes Turkish characters safely, resolves .url targets, and round-trips v1.8.1 backup fields', async () => {
    expect(normalizeTurkishSearch('İSTANBUL Şehir Işık')).toBe('istanbul şehir ışık');
    expect(normalizeTurkishSearch('KAPSÜL')).toBe('kapsül');

    const urlFile = path.join(tmpRoot, 'game.url');
    await fs.writeFile(urlFile, '[InternetShortcut]\r\nURL=steam://rungameid/730\r\n', 'utf-8');
    expect(await readUrlShortcutTarget(urlFile)).toBe('steam://rungameid/730');
    expect((await resolveShortcutTargetsBatch([])).size).toBe(0);

    await updateAppSettings({ globalPaletteShortcut: true });
    await saveCustomFolderRules([
      {
        id: 'rich-1',
        folderName: 'Faturalar',
        extensions: ['pdf'],
        namePattern: 'Fatura*',
        minAgeDays: 30,
        minSizeMb: 2.5,
        enabled: true,
      },
    ]);
    const loaded = await loadUserData();
    const exported = buildPortableBackup(loaded, '1.8.1');
    expect(exported.settings.globalPaletteShortcut).toBe(true);
    expect(exported.customFolderRules[0].namePattern).toBe('Fatura*');
    expect(exported.customFolderRules[0].minAgeDays).toBe(30);
    expect(exported.customFolderRules[0].minSizeMb).toBe(2.5);

    const parsed = parseAndValidateBackup(JSON.stringify(exported));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.settings.globalPaletteShortcut).toBe(true);
      expect(parsed.payload.customFolderRules[0].namePattern).toBe('Fatura*');
      expect(parsed.payload.customFolderRules[0].minAgeDays).toBe(30);
      expect(parsed.payload.customFolderRules[0].minSizeMb).toBe(2.5);
    }
  });

  it('persists, reorders, resets, and exports palettePinnedApps for Command Palette frequent apps', async () => {
    const initial = await loadUserData();
    expect(initial.palettePinnedApps).toBeNull();

    const saved = await savePalettePinnedApps(['app-vscode', 'app-chrome', 'app-vscode', 'app-discord']);
    expect(saved).toEqual(['app-vscode', 'app-chrome', 'app-discord']);

    const reloaded = await loadUserData();
    expect(reloaded.palettePinnedApps).toEqual(['app-vscode', 'app-chrome', 'app-discord']);

    const exported = buildPortableBackup(reloaded, '1.8.2');
    expect(exported.palettePinnedApps).toEqual(['app-vscode', 'app-chrome', 'app-discord']);

    const validated = parseAndValidateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.payload.palettePinnedApps).toEqual(['app-vscode', 'app-chrome', 'app-discord']);
    }

    // Reset back to automatic usage mode
    const reset = await savePalettePinnedApps(null);
    expect(reset).toBeNull();
    expect((await loadUserData()).palettePinnedApps).toBeNull();
  });

  it('handles Windows Auto-Launch detection, Portable executable path, StartupApproved bytes, and Store StartupTask states', () => {
    expect(
      detectAutoLaunchMode({ isPackaged: false, execPath: 'C:\\repo\\electron.exe' })
    ).toBe('dev');
    expect(
      detectAutoLaunchMode({
        isPackaged: true,
        isWindowsStore: true,
        execPath: 'C:\\Program Files\\WindowsApps\\SuleymanIbis.Kapsl_1.9.0.0_x64__abc\\app\\Kapsul.exe',
      })
    ).toBe('store');
    expect(
      detectAutoLaunchMode({
        isPackaged: true,
        isWindowsStore: false,
        execPath: 'C:\\Program Files\\WindowsApps\\SuleymanIbis.Kapsl_1.9.0.0_x64__abc\\app\\Kapsul.exe',
      })
    ).toBe('store');
    expect(
      detectAutoLaunchMode({
        isPackaged: true,
        isWindowsStore: false,
        execPath: 'C:\\Users\\Test\\AppData\\Local\\Programs\\Kapsul\\Kapsul.exe',
      })
    ).toBe('registry');

    // Portable builds must register PORTABLE_EXECUTABLE_FILE instead of transient %TEMP% execPath
    expect(
      resolvePersistentExecPath('C:\\Users\\Test\\AppData\\Local\\Temp\\2xY\\Kapsul.exe', {
        PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\Kapsul-1.9.0-Portable.exe',
      })
    ).toBe('D:\\Tools\\Kapsul-1.9.0-Portable.exe');
    expect(
      resolvePersistentExecPath('C:\\Program Files\\Kapsul\\Kapsul.exe', {})
    ).toBe('C:\\Program Files\\Kapsul\\Kapsul.exe');

    // Always quote paths containing spaces and append --autostart
    expect(formatStartupRunCommand('C:\\Program Files\\Kapsul\\Kapsul.exe')).toBe(
      '"C:\\Program Files\\Kapsul\\Kapsul.exe" --autostart'
    );
    expect(formatStartupRunCommand('"D:\\My Apps\\Kapsul.exe"', ['--autostart'])).toBe(
      '"D:\\My Apps\\Kapsul.exe" --autostart'
    );

    // Windows StartupApproved binary flag: even byte = enabled, odd byte = disabled
    expect(isStartupApprovedBytesEnabled(undefined)).toBe(true);
    expect(isStartupApprovedBytesEnabled([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(true);
    expect(isStartupApprovedBytesEnabled([3, 0, 0, 0, 98, 164, 35, 175])).toBe(false);
    expect(isStartupApprovedBytesEnabled([7, 0, 0, 0])).toBe(false);

    // Store WinRT StartupTaskState parser
    expect(parseStoreStartupTaskState('Enabled')).toEqual({ enabled: true, state: 'enabled' });
    expect(parseStoreStartupTaskState('EnabledByPolicy')).toEqual({ enabled: true, state: 'enabled' });
    expect(parseStoreStartupTaskState('Disabled')).toEqual({ enabled: false, state: 'disabled' });
    expect(parseStoreStartupTaskState('DisabledByUser')).toEqual({
      enabled: false,
      state: 'disabled-by-user',
    });
    expect(parseStoreStartupTaskState('DisabledByPolicy')).toEqual({
      enabled: false,
      state: 'disabled-by-policy',
    });
  });

  it('protects private desktop groups with scrypt passwords, hides locked contents, and supports arbitrary custom colors', async () => {
    resetUnlockedDesktopGroups();
    const { hash, salt } = hashGroupPassword('gizli123');
    expect(verifyGroupPassword('gizli123', hash, salt)).toBe(true);
    expect(verifyGroupPassword('yanlis', hash, salt)).toBe(false);

    const fakeDesk = path.join(tmpRoot, 'priv-desktop');
    await fs.mkdir(fakeDesk, { recursive: true });
    const secretFile = path.join(fakeDesk, 'sozlesme.pdf');
    await fs.writeFile(secretFile, 'secret-content', 'utf-8');

    const { group } = await createDesktopGroup({
      title: 'Gizli Dosyalar',
      color: '#2a7f62',
      password: 'kasa-99',
      workArea: { x: 0, y: 0, width: 1920, height: 1032 },
      lang: 'tr',
    });
    expect(group.color).toBe('#2a7f62');
    expect(group.passwordProtected).toBe(true);

    // Custom hex update works for any 6-digit hex color
    const recolored = await updateDesktopGroupProps(group.id, { color: '#7c3aed' });
    expect(recolored.find((g) => g.id === group.id)?.color).toBe('#7c3aed');

    // Add secret file while newly created group is unlocked
    const added = await addItemsToDesktopGroup(group.id, [secretFile], { userDesktopOverride: fakeDesk });
    expect(added.addedCount).toBe(1);
    const vaultedPath = added.groups.find((g) => g.id === group.id)!.items[0].currentPath;

    // Lock the group -> renderer state hides items, strips hash/salt, blocks open & delete
    const lockedRaw = await lockDesktopGroup(group.id);
    const sanitized = sanitizeDesktopGroupsForRenderer(lockedRaw);
    const safeGrp = sanitized.find((g) => g.id === group.id)!;
    expect(safeGrp.isPasswordLocked).toBe(true);
    expect(safeGrp.hiddenItemCount).toBe(1);
    expect(safeGrp.items).toEqual([]);
    expect(safeGrp.passwordHash).toBeUndefined();
    expect(safeGrp.passwordSalt).toBeUndefined();
    expect(isPathInsideLockedGroup(vaultedPath, lockedRaw)).toBe(true);
    await expect(deleteDesktopGroup(group.id)).rejects.toThrow();

    // Wrong password stays locked; correct password unlocks
    const wrong = await unlockDesktopGroup({ groupId: group.id, password: 'wrong', lang: 'tr' });
    expect(wrong.ok).toBe(false);
    const okUnlock = await unlockDesktopGroup({ groupId: group.id, password: 'kasa-99', lang: 'tr' });
    expect(okUnlock.ok).toBe(true);
    const afterUnlock = sanitizeDesktopGroupsForRenderer(okUnlock.groups).find((g) => g.id === group.id)!;
    expect(afterUnlock.isPasswordLocked).toBe(false);
    expect(afterUnlock.items.length).toBe(1);
    expect(isPathInsideLockedGroup(vaultedPath, okUnlock.groups)).toBe(false);

    // Update & remove password require correct current password
    const badChange = await setDesktopGroupPassword({
      groupId: group.id,
      newPassword: 'new-pass',
      currentPassword: 'nope',
      lang: 'tr',
    });
    expect(badChange.ok).toBe(false);
    const goodRemove = await removeDesktopGroupPassword({
      groupId: group.id,
      currentPassword: 'kasa-99',
      lang: 'tr',
    });
    expect(goodRemove.ok).toBe(true);
    expect(goodRemove.groups.find((g) => g.id === group.id)?.passwordProtected).toBe(false);
  });

  it('supports exact Ctrl+Z undo and Ctrl+Y redo across file moves and UndoRedoManager stacks', async () => {
    const workDir = path.join(tmpRoot, 'undo-redo-dir');
    await fs.mkdir(workDir, { recursive: true });
    const srcFile = path.join(workDir, 'report.pdf');
    await fs.writeFile(srcFile, 'pdf-bytes', 'utf-8');

    const applyRes = await applyPlannedMoves({
      kind: 'folder',
      label: 'Test Organize',
      rootPath: workDir,
      moves: [
        {
          id: 'mv-1',
          sourcePath: srcFile,
          targetDir: path.join(workDir, 'Belgeler'),
          targetPath: path.join(workDir, 'Belgeler', 'report.pdf'),
          fileName: 'report.pdf',
          bucket: 'Belgeler',
          reason: 'test',
          enabled: true,
        },
      ],
    });
    expect(applyRes.movedCount).toBe(1);

    const movedPath = path.join(workDir, 'Belgeler', 'report.pdf');
    await expect(fs.access(movedPath)).resolves.toBeUndefined();

    const mgr = new UndoRedoManager();
    mgr.push({
      id: applyRes.transactionId,
      label: 'Test Organize',
      undo: async () => {
        await undoHistoryTransaction(applyRes.transactionId);
      },
      redo: async () => {
        await redoHistoryTransaction(applyRes.transactionId);
      },
    });
    expect(mgr.getStatus()).toMatchObject({ canUndo: true, canRedo: false, nextUndoLabel: 'Test Organize' });

    // Ctrl+Z -> Undo
    const uRes = await mgr.undo();
    expect(uRes.ok).toBe(true);
    expect(uRes.status).toMatchObject({ canUndo: false, canRedo: true, nextRedoLabel: 'Test Organize' });
    await expect(fs.access(srcFile)).resolves.toBeUndefined();
    await expect(fs.access(movedPath)).rejects.toThrow();

    // Ctrl+Y -> Redo
    const rRes = await mgr.redo();
    expect(rRes.ok).toBe(true);
    expect(rRes.status).toMatchObject({ canUndo: true, canRedo: false, nextUndoLabel: 'Test Organize' });
    await expect(fs.access(movedPath)).resolves.toBeUndefined();
    await expect(fs.access(srcFile)).rejects.toThrow();

    // Pushing a new action clears the redo branch
    await mgr.undo();
    expect(mgr.getStatus().canRedo).toBe(true);
    mgr.push({ id: 'op-2', label: 'New Op', undo: async () => {}, redo: async () => {} });
    expect(mgr.getStatus().canRedo).toBe(false);
  });

  it('matches desktop auto-watch items to non-private groups, extracts focus process candidates, and enforces 2-folder watch cap', async () => {
    // 1. Desktop Auto-Watch group matcher skips password-protected private groups
    const sampleGroups = [
      {
        id: 'g-priv',
        title: 'Gizli Kasa',
        x: 0, y: 0, width: 300, height: 240, color: '#c49a5c', bgOpacity: 0.7,
        locked: false, collapsed: false, passwordProtected: true, items: [], createdAt: '', updatedAt: '',
      },
      {
        id: 'g-dev',
        title: 'Geliştirme & Araçlar',
        x: 0, y: 0, width: 300, height: 240, color: '#6b8cae', bgOpacity: 0.7,
        locked: false, collapsed: false, passwordProtected: false, items: [], createdAt: '', updatedAt: '',
      },
      {
        id: 'g-docs',
        title: 'Belgeler & Klasörler',
        x: 0, y: 0, width: 300, height: 240, color: '#5f9a82', bgOpacity: 0.7,
        locked: false, collapsed: false, passwordProtected: false, items: [], createdAt: '', updatedAt: '',
      },
    ];

    expect(
      pickDesktopGroupForItem(
        { name: 'Visual Studio Code.lnk', parsingPath: 'C:\\Desktop\\Visual Studio Code.lnk', isDirectory: false },
        sampleGroups
      )?.id
    ).toBe('g-dev');

    expect(
      pickDesktopGroupForItem(
        { name: 'sozlesme.pdf', parsingPath: 'C:\\Desktop\\sozlesme.pdf', isDirectory: false },
        sampleGroups
      )?.id
    ).toBe('g-docs');

    // Only private group -> never auto-drops random files into private vault
    expect(
      pickDesktopGroupForItem(
        { name: 'random.txt', parsingPath: 'C:\\Desktop\\random.txt', isDirectory: false },
        [sampleGroups[0]]
      )
    ).toBeNull();

    // 2. Window Activator process candidate extractor
    expect(
      extractProcessCandidates({
        launchTarget: 'C:\\Users\\Test\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        launchType: 'exe',
        appName: 'Visual Studio Code',
      })
    ).toContain('Code');
    expect(
      extractProcessCandidates({
        launchTarget: 'C:\\Users\\Test\\AppData\\Local\\Discord\\Update.exe',
        launchType: 'exe',
        appName: 'Discord',
      })
    ).toEqual(['Discord']);

    // 3. Folder Auto-Watch strict 2-folder cap + simultaneous dual-folder watching
    expect(MAX_WATCHED_FOLDERS).toBe(2);
    const dirA = path.join(tmpRoot, 'watch-a');
    const dirB = path.join(tmpRoot, 'watch-b');
    const dirC = path.join(tmpRoot, 'watch-c');
    await fs.mkdir(dirA, { recursive: true });
    await fs.mkdir(dirB, { recursive: true });
    await fs.mkdir(dirC, { recursive: true });

    const capped = normalizeWatchedFolderPaths([dirA, dirB, dirC, dirA]);
    expect(capped).toEqual([dirA, dirB]);

    const watcher = new FolderAutoWatcher();
    await watcher.configure({
      enabled: true,
      targetPaths: [dirA, dirB, dirC],
      mode: 'smart-category',
      prefixNumbers: false,
      delayMs: 120,
      stabilityCheckMs: 60,
    });
    expect(watcher.getWatchedDirs()).toEqual([dirA, dirB]);
    const st = await watcher.getStatus();
    expect(st.running).toBe(true);
    expect(st.maxFolders).toBe(2);
    expect(st.watchedDirs).toEqual([dirA, dirB]);
    watcher.stop();
  });

  it('prevents desktop group overlap, cascades stacked collapsed groups on expand, respects screen bounds, and restores exact positions on collapse', async () => {
    const makeGroup = (
      id: string,
      x: number,
      y: number,
      width: number,
      height: number,
      collapsed: boolean
    ): DesktopGroupWindow => ({
      id,
      title: id,
      x,
      y,
      anchorX: x,
      anchorY: y,
      width,
      height,
      color: '#6b8cae',
      bgOpacity: 0.8,
      locked: false,
      collapsed,
      items: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const assertZeroOverlapAndInBounds = (
      list: DesktopGroupWindow[],
      bounds: { width: number; height: number }
    ) => {
      for (const g of list) {
        const effH = getEffectiveGroupHeight(g);
        expect(g.x).toBeGreaterThanOrEqual(LAYOUT_EDGE_MARGIN);
        expect(g.y).toBeGreaterThanOrEqual(LAYOUT_EDGE_MARGIN);
        expect(g.x + g.width).toBeLessThanOrEqual(bounds.width - LAYOUT_EDGE_MARGIN);
        expect(g.y + effH).toBeLessThanOrEqual(bounds.height - LAYOUT_EDGE_MARGIN);
      }
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = {
            id: list[i].id,
            x: list[i].x,
            y: list[i].y,
            width: list[i].width,
            height: getEffectiveGroupHeight(list[i]),
          };
          const b = {
            id: list[j].id,
            x: list[j].x,
            y: list[j].y,
            width: list[j].width,
            height: getEffectiveGroupHeight(list[j]),
          };
          expect(boxesOverlap(a, b, 0)).toBe(false);
        }
      }
    };

    const bounds = { width: 1920, height: 1032 };

    // 1. Vertically stacked collapsed groups with minimal spacing (6px gap)
    const stacked = [
      makeGroup('g1', 40, 40, 320, 280, true),
      makeGroup('g2', 40, 40 + LAYOUT_HEADER_HEIGHT + 6, 320, 260, true), // y = 82
      makeGroup('g3', 40, 82 + LAYOUT_HEADER_HEIGHT + 6, 320, 240, true), // y = 124
    ];

    // Expand g1 -> g2 and g3 must shift downward cleanly
    const expanded1 = resolveDesktopGroupReflow(
      stacked.map((g) => (g.id === 'g1' ? { ...g, collapsed: false } : g)),
      bounds,
      'g1'
    );
    assertZeroOverlapAndInBounds(expanded1, bounds);
    expect(expanded1[0].y).toBe(40);
    expect(expanded1[1].y).toBe(40 + 280 + 6); // 326
    expect(expanded1[2].y).toBe(326 + LAYOUT_HEADER_HEIGHT + 6); // 368

    // Collapse g1 again -> g2 and g3 return to their EXACT original coordinates
    const collapsedBack = resolveDesktopGroupReflow(
      expanded1.map((g) => (g.id === 'g1' ? { ...g, collapsed: true } : g)),
      bounds,
      'g1'
    );
    assertZeroOverlapAndInBounds(collapsedBack, bounds);
    expect(collapsedBack[0].y).toBe(40);
    expect(collapsedBack[1].y).toBe(82);
    expect(collapsedBack[2].y).toBe(124);

    // 2. Bottom screen boundary recovery: stacked near bottom of 1032px workArea
    const nearBottom = [
      makeGroup('b1', 40, 820, 320, 280, true),
      makeGroup('b2', 40, 862, 320, 220, true),
      makeGroup('b3', 40, 904, 320, 220, true),
    ];
    const expandedBottom = resolveDesktopGroupReflow(
      nearBottom.map((g) => (g.id === 'b1' ? { ...g, collapsed: false } : g)),
      bounds,
      'b1'
    );
    assertZeroOverlapAndInBounds(expandedBottom, bounds);
    // Entire stack pulled upward so bottommost group sits flush inside screen bottom
    expect(expandedBottom[2].y + LAYOUT_HEADER_HEIGHT).toBeLessThanOrEqual(bounds.height - LAYOUT_EDGE_MARGIN);
    expect(expandedBottom[0].y).toBeLessThan(820);

    // Collapsing b1 restores ALL THREE (including b1!) to exact original bottom positions
    const restoredBottom = resolveDesktopGroupReflow(
      expandedBottom.map((g) => (g.id === 'b1' ? { ...g, collapsed: true } : g)),
      bounds,
      'b1'
    );
    expect(restoredBottom[0].y).toBe(820);
    expect(restoredBottom[1].y).toBe(862);
    expect(restoredBottom[2].y).toBe(904);

    // 3. Extreme vertical overflow (4 large expanded groups taller than a 760px screen) -> relocates cleanly
    const smallScreen = { width: 1366, height: 760 };
    const tallStack = [
      makeGroup('t1', 30, 30, 300, 260, false),
      makeGroup('t2', 30, 80, 300, 260, false),
      makeGroup('t3', 30, 130, 300, 260, false),
      makeGroup('t4', 30, 180, 300, 260, false),
    ];
    const resolvedTall = resolveDesktopGroupReflow(tallStack, smallScreen, 't1');
    assertZeroOverlapAndInBounds(resolvedTall, smallScreen);

    // 4. Live drag collision prevention: dragging g2 directly onto g1 snaps outside g1
    const pair = [
      makeGroup('d1', 100, 100, 320, 260, false),
      makeGroup('d2', 500, 100, 320, 260, false),
    ];
    const draggedPos = resolveGroupDragPosition(pair, 'd2', 140, 140, bounds, 500, 100);
    expect(
      boxesOverlap(
        { id: 'd1', x: 100, y: 100, width: 320, height: 260 },
        { id: 'd2', x: draggedPos.x, y: draggedPos.y, width: 320, height: 260 },
        LAYOUT_MIN_GAP - 1
      )
    ).toBe(false);

    // 5. Resize prevents horizontal overlap & pushes vertical neighbor cleanly
    const resizeSet = [
      makeGroup('r1', 40, 40, 300, 200, false),
      makeGroup('r2', 360, 40, 300, 200, false), // side neighbor at x=360
      makeGroup('r3', 40, 250, 300, 180, true), // vertical neighbor below r1
    ];
    const resized = resolveGroupResize(resizeSet, 'r1', 460, 340, bounds, { gridSnap: false });
    expect(resized.width).toBeLessThanOrEqual(360 - LAYOUT_MIN_GAP - 40);
    assertZeroOverlapAndInBounds(resized.groups, bounds);
    expect(resized.groups.find((g) => g.id === 'r3')!.y).toBeGreaterThanOrEqual(40 + 340 + LAYOUT_MIN_GAP);

    // 6. Newly created group never spawns overlapping an existing group at same coords
    const newCoords = pickNonOverlappingGroupCoords([pair[0]], bounds, {
      x: 100,
      y: 100,
      width: 320,
      height: 260,
    });
    expect(
      boxesOverlap(
        { id: 'd1', x: 100, y: 100, width: 320, height: 260 },
        { id: 'new', x: newCoords.x, y: newCoords.y, width: newCoords.width, height: newCoords.height },
        0
      )
    ).toBe(false);

    // 7. Persisted updateDesktopGroupProps end-to-end expand -> collapse restoration
    const gA = (await createDesktopGroup({ title: 'A', x: 40, y: 40, width: 300, height: 260, workArea: { x: 0, y: 0, ...bounds } })).group;
    const gB = (await createDesktopGroup({ title: 'B', x: 40, y: 400, width: 300, height: 240, workArea: { x: 0, y: 0, ...bounds } })).group;
    await updateDesktopGroupProps(gA.id, { collapsed: true }, bounds);
    await updateDesktopGroupProps(gB.id, { collapsed: true }, bounds);
    await updateDesktopGroupProps(gA.id, { x: 40, y: 40 }, bounds);
    await updateDesktopGroupProps(gB.id, { x: 40, y: 82 }, bounds);

    const afterExpand = await updateDesktopGroupProps(gA.id, { collapsed: false }, bounds);
    expect(afterExpand.find((g) => g.id === gB.id)!.y).toBeGreaterThanOrEqual(40 + 260 + LAYOUT_MIN_GAP);

    const afterCollapse = await updateDesktopGroupProps(gA.id, { collapsed: true }, bounds);
    expect(afterCollapse.find((g) => g.id === gB.id)!.y).toBe(82);

    // 8. Desktop grid snapping aligns drag coordinates & resize dimensions cleanly to 24px grid
    expect(snapCoordinateToGrid(55)).toBe(LAYOUT_EDGE_MARGIN + 2 * LAYOUT_GRID_SIZE); // 8 + 48 = 56
    expect(snapSizeToGrid(315, 220)).toBe(312); // 13 * 24 = 312
    const gridDragged = resolveGroupDragPosition(pair, 'd2', 515, 117, bounds, 500, 100, {
      gridSnap: true,
    });
    expect((gridDragged.x - LAYOUT_EDGE_MARGIN) % LAYOUT_GRID_SIZE).toBe(0);
    expect((gridDragged.y - LAYOUT_EDGE_MARGIN) % LAYOUT_GRID_SIZE).toBe(0);
    const gridResized = resolveGroupResize(
      [makeGroup('gr1', LAYOUT_EDGE_MARGIN, LAYOUT_EDGE_MARGIN, 312, 240, false)],
      'gr1',
      350,
      275,
      bounds,
      { gridSnap: true }
    );
    expect(gridResized.width % LAYOUT_GRID_SIZE).toBe(0);
    expect(gridResized.height % LAYOUT_GRID_SIZE).toBe(0);
  });

  it('parses Markdown release notes blocks and safe inline tokens cleanly', () => {
    const sample = [
      '## Kapsül v1.9.3',
      '',
      '### Yenilikler (TR)',
      '- **24px Izgara:** `Alt` tuşu ile serbest taşıma.',
      '- *İtalik* ve [GitHub](https://github.com/suleymanibis/kapsul-desk) linki.',
      '- Güvenlik: [XSS](javascript:alert(1)) engellenir.',
      '---',
      '1. Birinci adım',
      '2. İkinci adım',
    ].join('\n');

    const blocks = parseMarkdownBlocks(sample);
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'heading', 'ul', 'hr', 'ol']);
    expect(blocks[0]).toEqual({ type: 'heading', level: 2, text: 'Kapsül v1.9.3' });
    expect(blocks[1]).toEqual({ type: 'heading', level: 3, text: 'Yenilikler (TR)' });
    expect(blocks[2].type === 'ul' ? blocks[2].items.length : 0).toBe(3);

    const inline1 = parseInlineMarkdown('**24px Izgara:** `Alt` tuşu');
    expect(inline1).toEqual([
      { type: 'bold', value: '24px Izgara:' },
      { type: 'text', value: ' ' },
      { type: 'code', value: 'Alt' },
      { type: 'text', value: ' tuşu' },
    ]);

    const inlineSafeLink = parseInlineMarkdown('[GitHub](https://github.com/suleymanibis/kapsul-desk)');
    expect(inlineSafeLink).toEqual([
      { type: 'link', label: 'GitHub', url: 'https://github.com/suleymanibis/kapsul-desk' },
    ]);

    const inlineBlockedLink = parseInlineMarkdown('[XSS](javascript:alert(1))');
    expect(inlineBlockedLink).toEqual([{ type: 'text', value: 'XSS' }]);
  });

  it('separates Windows system components, matches real app usage, builds usage timelines, and avoids warning status for unused apps alone', () => {
    const mkApp = (overrides: Partial<import('../shared/types').InstalledApp>): import('../shared/types').InstalledApp => ({
      id: 'id-1',
      name: 'Visual Studio Code',
      publisher: 'Microsoft',
      version: '1.95.0',
      category: 'dev',
      categoryAuto: 'dev',
      categoryOverridden: false,
      sources: ['registry'],
      launchTarget: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
      launchType: 'exe',
      installLocation: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code',
      isGame: false,
      systemCriticalLevel: 'none',
      ...overrides,
    });

    // Built-in Windows system tools detected; everyday apps remain visible
    expect(isSystemComponentApp(mkApp({ name: 'Administrative Tools', launchTarget: 'C:\\Windows\\System32\\control.exe' }))).toBe(true);
    expect(isSystemComponentApp(mkApp({ name: 'Character Map', launchTarget: 'C:\\Windows\\System32\\charmap.exe' }))).toBe(true);
    expect(isSystemComponentApp(mkApp({ name: 'Settings', launchTarget: 'ms-settings:' }))).toBe(true);
    expect(isSystemComponentApp(mkApp({ name: 'Karakter Eşlem', launchTarget: '' }))).toBe(true);
    expect(isSystemComponentApp(mkApp({ name: 'Visual Studio Code' }))).toBe(false);
    expect(isSystemComponentApp(mkApp({ name: 'Spotify', launchTarget: 'C:\\Users\\Dev\\AppData\\Roaming\\Spotify\\Spotify.exe' }))).toBe(false);

    // Real usage matching (zero speculative fallback)
    const usageItems: import('../shared/types').AppUsageSummary[] = [
      {
        key: 'visual-studio-code',
        displayName: 'Visual Studio Code',
        processName: 'Code.exe',
        executablePath: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        category: 'dev',
        isRunningNow: true,
        isForegroundNow: true,
        activeSeconds: 3600,
        runningSeconds: 7200,
        avgRamBytes: 600 * 1024 * 1024,
        peakRamBytes: 900 * 1024 * 1024,
        liveRamBytes: 650 * 1024 * 1024,
        avgCpuPct: 4.5,
        liveCpuPct: 3.2,
        avgGpuPct: 1.0,
        liveGpuPct: 0.5,
        storageBytes: 420 * 1024 * 1024,
        sampleCount: 100,
        lastSeenAt: '2026-12-12T10:00:00.000Z',
      },
    ];
    expect(matchAppToUsage(mkApp({}), usageItems)?.key).toBe('visual-studio-code');
    expect(matchAppToUsage(mkApp({ id: 'untracked', name: 'Blender', launchTarget: 'C:\\Blender\\blender.exe', installLocation: 'C:\\Blender' }), usageItems)).toBeNull();

    // Usage timeline builds 24 hourly buckets for 'today' and 7 daily buckets for '7d'
    const nowDate = new Date(2026, 11, 12, 14, 30, 0);
    const sampleRecords = {
      code: {
        daily: {
          '2026-12-12': {
            activeSeconds: 1800,
            runningSeconds: 3600,
            ramSumBytes: 0,
            peakRamBytes: 0,
            cpuPctSum: 0,
            gpuPctSum: 0,
            sampleCount: 10,
            hourlyActive: { '09': 600, '14': 1200 },
            hourlyRunning: { '09': 1800, '14': 1800 },
          },
          '2026-12-10': {
            activeSeconds: 900,
            runningSeconds: 1800,
            ramSumBytes: 0,
            peakRamBytes: 0,
            cpuPctSum: 0,
            gpuPctSum: 0,
            sampleCount: 5,
          },
        },
      },
    };
    const todayTimeline = buildUsageTimeline(sampleRecords, 'today', nowDate);
    expect(todayTimeline.length).toBe(24);
    expect(todayTimeline[9].activeSeconds).toBe(600);
    expect(todayTimeline[14].activeSeconds).toBe(1200);
    expect(todayTimeline[14].isCurrent).toBe(true);

    const weekTimeline = buildUsageTimeline(sampleRecords, '7d', nowDate);
    expect(weekTimeline.length).toBe(7);
    expect(weekTimeline[6].key).toBe('2026-12-12');
    expect(weekTimeline[6].activeSeconds).toBe(1800);
    expect(weekTimeline[4].key).toBe('2026-12-10');
    expect(weekTimeline[4].activeSeconds).toBe(900);

    // Unused heavy apps alone never trigger aggressive 'warning' status
    const nowMs = Date.parse('2026-12-12T12:00:00Z');
    const GB = 1024 * 1024 * 1024;
    const calmSummary = buildPcHealthSummary({
      nowMs,
      apps: Array.from({ length: 6 }, (_, i) =>
        mkApp({
          id: `unused-${i}`,
          name: `Big Game ${i}`,
          category: 'games',
          categoryAuto: 'games',
          isGame: true,
          sizeBytes: 3 * GB,
          launchTarget: `C:\\Games\\G${i}\\game.exe`,
          installLocation: `C:\\Games\\G${i}`,
        })
      ),
      usageItems: [],
      startupApps: [],
      junkScan: {
        scannedAt: new Date(nowMs).toISOString(),
        totalReclaimableBytes: 40 * 1024 * 1024,
        totalFiles: 12,
        durationMs: 50,
        categories: [
          {
            id: 'user-temp',
            group: 'standard',
            title: 'User Temp',
            description: 'Temp',
            risk: 'safe',
            defaultSelected: true,
            totalSizeBytes: 40 * 1024 * 1024,
            fileCount: 12,
            sampleFiles: [],
            allPaths: [],
          },
        ],
      },
    });
    expect(calmSummary.unusedHeavyApps.length).toBe(6);
    expect(calmSummary.status).toBe('attention');
  });

  it('v1.9.5 maintenance regressions: dotted dir collisions, unified usage matching, template locked-slot safety, storage empty rules, temp ignore & updater cache', async () => {
    // 1. Dotted directory collision keeps full folder name intact
    const colDir = path.join(tmpRoot, 'collisions');
    await fs.mkdir(path.join(colDir, 'v1.2.3'), { recursive: true });
    const nextDir = await resolveCollisionPath(colDir, 'v1.2.3', true);
    expect(path.basename(nextDir)).toBe('v1.2.3 (1)');
    await fs.writeFile(path.join(colDir, 'report.pdf'), 'x');
    const nextFile = await resolveCollisionPath(colDir, 'report.pdf', false);
    expect(path.basename(nextFile)).toBe('report (1).pdf');

    // 2. Unified matchAppToUsage: Turkish I/ı, version stripping, shallow dir guard & path boundary
    const mkApp = (overrides: Partial<import('../shared/types').InstalledApp>): import('../shared/types').InstalledApp => ({
      id: 'app-1',
      name: 'IntelliJ IDEA 2025.1',
      publisher: 'JetBrains',
      version: '2025.1',
      category: 'dev',
      categoryAuto: 'dev',
      categoryOverridden: false,
      sources: ['registry'],
      launchTarget: 'C:\\Program Files\\JetBrains\\IntelliJ IDEA\\bin\\idea64.exe',
      launchType: 'exe',
      installLocation: 'C:\\Program Files\\JetBrains\\IntelliJ IDEA',
      isGame: false,
      systemCriticalLevel: 'none',
      ...overrides,
    });
    const usageList: import('../shared/types').AppUsageSummary[] = [
      {
        key: 'intellij-idea',
        displayName: 'IntelliJ IDEA',
        processName: 'idea64.exe',
        executablePath: 'C:\\Program Files\\JetBrains\\IntelliJ IDEA\\bin\\idea64.exe',
        category: 'dev',
        isRunningNow: false,
        isForegroundNow: false,
        activeSeconds: 4200,
        runningSeconds: 5000,
        avgRamBytes: 1e9,
        peakRamBytes: 1.5e9,
        liveRamBytes: 0,
        avgCpuPct: 5,
        liveCpuPct: 0,
        avgGpuPct: 0,
        liveGpuPct: 0,
        storageBytes: 2e9,
        sampleCount: 40,
        lastSeenAt: '2026-12-12T10:00:00.000Z',
      },
      {
        key: 'app2',
        displayName: 'App Two',
        processName: 'app2.exe',
        executablePath: 'C:\\Apps\\App2\\app2.exe',
        category: 'utilities',
        isRunningNow: false,
        isForegroundNow: false,
        activeSeconds: 300,
        runningSeconds: 300,
        avgRamBytes: 1e8,
        peakRamBytes: 1e8,
        liveRamBytes: 0,
        avgCpuPct: 1,
        liveCpuPct: 0,
        avgGpuPct: 0,
        liveGpuPct: 0,
        storageBytes: 1e8,
        sampleCount: 5,
        lastSeenAt: '2026-12-12T09:00:00.000Z',
      },
    ];
    expect(matchAppToUsage(mkApp({}), usageList)?.key).toBe('intellij-idea');
    // Shallow C:\Program Files must NEVER falsely match IntelliJ
    expect(
      matchAppToUsage(
        mkApp({
          id: 'shallow',
          name: 'Unrelated Tool',
          launchTarget: '',
          installLocation: 'C:\\Program Files',
        }),
        usageList
      )
    ).toBeNull();
    // Trailing backslash boundary prevents C:\Apps\App from matching C:\Apps\App2\app2.exe
    expect(
      matchAppToUsage(
        mkApp({
          id: 'boundary',
          name: 'App One',
          launchTarget: 'C:\\Apps\\App\\app1.exe',
          installLocation: 'C:\\Apps\\App',
        }),
        usageList
      )
    ).toBeNull();

    // 3. Shared hasHealthSuggestions stays consistent for small temp vs actionable thresholds
    expect(
      hasHealthSuggestions({
        status: 'good',
        unusedHeavyApps: [],
        unusedHeavyTotalBytes: 0,
        highImpactStartupApps: [],
        pendingJunkBytes: 10 * 1024 * 1024,
        pendingJunkFiles: 4,
        lastJunkCleanedAt: null,
        computedAt: new Date().toISOString(),
      })
    ).toBe(false);
    expect(
      hasHealthSuggestions({
        status: 'good',
        unusedHeavyApps: [],
        unusedHeavyTotalBytes: 0,
        highImpactStartupApps: [],
        pendingJunkBytes: 80 * 1024 * 1024,
        pendingJunkFiles: 20,
        lastJunkCleanedAt: null,
        computedAt: new Date().toISOString(),
      })
    ).toBe(true);

    // 4. applyDesktopGroupTemplate never crashes when 3..5 locked private groups occupy slots
    resetUnlockedDesktopGroups();
    const fakeDesk = path.join(tmpRoot, 'tpl-desk');
    await fs.mkdir(fakeDesk, { recursive: true });
    await fs.writeFile(path.join(fakeDesk, 'notes.txt'), 'hello');
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    for (let i = 0; i < 4; i++) {
      const created = await createDesktopGroup({
        title: `Vault ${i}`,
        password: 'secret',
        workArea: wa,
        lang: 'en',
      });
      await lockDesktopGroup(created.group.id);
    }
    const tplRes = await applyDesktopGroupTemplate({
      templateId: 'command-quad',
      workArea: wa,
      autoPopulateDesktop: true,
      lang: 'en',
      userDesktopOverride: fakeDesk,
    });
    expect(tplRes.groups.length).toBe(5);
    expect(tplRes.populatedCount).toBe(1);

    // createDesktopGroup with isScreenPoint: false preserves exact workArea-relative coordinates (no -24/-18 drift)
    await setDataDir(path.join(tmpRoot, 'userdata-coords'));
    const exact = await createDesktopGroup({
      title: 'Exact',
      x: 120,
      y: 88,
      isScreenPoint: false,
      workArea: wa,
      lang: 'en',
    });
    expect(exact.group.x).toBe(120);
    expect(exact.group.y).toBe(88);

    // 5. storageService persists empty customFolderRules: [] and exposes maintenance helpers
    await saveCustomFolderRules([]);
    const afterEmpty = await loadUserData();
    expect(afterEmpty.customFolderRules).toEqual([]);
    await setAppCategoryOverride('app-x', 'dev');
    await resetCategoryOverrides();
    expect((await loadUserData()).categoryOverrides).toEqual({});
    await clearHistoryLog();
    expect((await loadUserData()).history).toEqual([]);
    await recordLastJunkCleanedAt();
    const cleanedAt = (await loadUserData()).lastJunkCleanedAt;
    expect(typeof cleanedAt).toBe('string');
    expect(Number.isFinite(Date.parse(cleanedAt!))).toBe(true);

    // 6. junkCleaner protects C:\Windows & explorer.exe; appUpdater cleanupUpdateCache preserves newer Portable exe
    expect(isProtectedPath('C:\\Windows')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\explorer.exe')).toBe(true);
    const cacheDir = path.join(tmpRoot, 'upd-cache');
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'Kapsul-1.9.4-Portable.exe'), 'old');
    await fs.writeFile(path.join(cacheDir, 'Kapsul-1.9.6-Portable.exe'), 'new');
    const pruned = await cleanupUpdateCache('1.9.5', cacheDir);
    expect(pruned).toBe(1);
    await expect(fs.access(path.join(cacheDir, 'Kapsul-1.9.6-Portable.exe'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(cacheDir, 'Kapsul-1.9.4-Portable.exe'))).rejects.toThrow();

    // 7. desktopWatcher IGNORED_TEMP_RE catches Office lock files & partial browser downloads
    expect(IGNORED_TEMP_RE.test('~$Budget.docx')).toBe(true);
    expect(IGNORED_TEMP_RE.test('file.opdownload')).toBe(true);
    expect(IGNORED_TEMP_RE.test('archive.partial')).toBe(true);
    expect(IGNORED_TEMP_RE.test('video.aria2')).toBe(true);
    expect(IGNORED_TEMP_RE.test('Budget.docx')).toBe(false);

    // 8. windowsPaths & systemInfo smoke checks
    const paths = getKnownWindowsPaths();
    expect(paths.desktop.length).toBeGreaterThan(0);
    expect(paths.downloads.length).toBeGreaterThan(0);
    const tel = await getSystemTelemetry();
    expect(tel.totalMemBytes).toBeGreaterThan(0);
    expect(tel.hostname.length).toBeGreaterThan(0);
    expect(tel.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(tel.drives)).toBe(true);
    expect(tel.drives.length).toBeGreaterThan(0);
    expect(tel.drives[0].totalBytes).toBeGreaterThan(0);
    expect(tel.drives[0].usedPct).toBeGreaterThanOrEqual(0);
    expect(tel.drives[0].usedPct).toBeLessThanOrEqual(100);
  });
});

describe('Kapsül v1.9.6 features, recovery, widgets, profiles, uptime & startup helpers', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-v196-'));
    setDataDir(path.join(tmpRoot, 'userdata'));
    resetUnlockedDesktopGroups();
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  it('evaluates PC uptime notifications with threshold, max count, interval, and session reset', () => {
    const base = 1_700_000_000_000;
    // Below 4h threshold -> no fire
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 3.5 * 3600,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 0,
        lastSentAtMs: null,
        nowMs: base,
      })
    ).toEqual({ shouldNotify: false, nextSentCount: 0, resetSession: false });

    // Crosses 4h threshold -> fire #1
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 4 * 3600 + 10,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 0,
        lastSentAtMs: null,
        nowMs: base,
      })
    ).toEqual({ shouldNotify: true, nextSentCount: 1, resetSession: false });

    // 10 mins later (< 30m interval) -> wait
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 4 * 3600 + 610,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 1,
        lastSentAtMs: base,
        nowMs: base + 10 * 60_000,
      }).shouldNotify
    ).toBe(false);

    // 30 mins later -> fire #2
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 4 * 3600 + 1810,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 1,
        lastSentAtMs: base,
        nowMs: base + 30 * 60_000,
      })
    ).toEqual({ shouldNotify: true, nextSentCount: 2, resetSession: false });

    // Already reached maxNotifications (3) -> stop
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 8 * 3600,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 3,
        lastSentAtMs: base,
        nowMs: base + 120 * 60_000,
      }).shouldNotify
    ).toBe(false);

    // Rebooted (uptime below threshold) -> resets session
    expect(
      evaluateUptimeNotification({
        enabled: true,
        uptimeSeconds: 600,
        thresholdHours: 4,
        maxNotifications: 3,
        intervalMinutes: 30,
        sentCount: 2,
        lastSentAtMs: base,
        nowMs: base + 60_000,
      })
    ).toEqual({ shouldNotify: false, nextSentCount: 0, resetSession: true });
  });

  it('categorizes uncategorized desktop apps into Applications instead of Docs & Folders and resolves target executables', async () => {
    // Shortcut named "Work" pointing to Code.exe should classify as dev via shortcutTarget
    expect(
      classifyDesktopIcon({
        name: 'Work.lnk',
        parsingPath: 'C:\\Users\\Test\\Desktop\\Work.lnk',
        isDirectory: false,
        shortcutTarget: 'C:\\Users\\Test\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
      })
    ).toBe('dev');

    // Steam URL shortcut classifies as games
    expect(
      classifyDesktopIcon({
        name: 'MyIndieGame.url',
        parsingPath: 'C:\\Users\\Test\\Desktop\\MyIndieGame.url',
        isDirectory: false,
        shortcutTarget: 'steam://rungameid/12345',
      })
    ).toBe('games');

    // Unrecognized app shortcut classifies as 'other' and lands in Applications (NOT Docs & Folders!)
    const fakeDesktop = path.join(tmpRoot, 'cat-desktop');
    await fs.mkdir(fakeDesktop, { recursive: true });
    await fs.writeFile(path.join(fakeDesktop, 'MysteryApp.lnk'), 'lnk', 'utf-8');
    await fs.writeFile(path.join(fakeDesktop, 'Budget.pdf'), 'pdf', 'utf-8');

    const res = await applyDesktopGroupTemplate({
      templateId: 'command-quad',
      workArea: { x: 0, y: 0, width: 1920, height: 1032 },
      lang: 'en',
      autoPopulateDesktop: true,
      userDesktopOverride: fakeDesktop,
    });

    const appsGroup = res.groups.find((g) => g.title === 'Applications')!;
    const docsGroup = res.groups.find((g) => g.title === 'Docs & Folders')!;
    expect(appsGroup.items.some((i) => i.name === 'MysteryApp')).toBe(true);
    expect(docsGroup.items.some((i) => i.name === 'Budget.pdf')).toBe(true);
    expect(docsGroup.items.some((i) => i.name === 'MysteryApp')).toBe(false);
  });

  it('supports password recovery via one-time recovery key and security question without leaking hashes', async () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const created = await createDesktopGroup({
      title: 'Secret Box',
      password: 'old-password',
      securityQuestion: 'First pet?',
      securityAnswer: 'Pamuk',
      workArea: wa,
      lang: 'en',
    });
    expect(created.recoveryKey).toMatch(/^KPS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Lock and verify renderer sanitization strips all hashes while exposing hasRecovery + securityQuestion
    await lockDesktopGroup(created.group.id);
    const sanitized = sanitizeDesktopGroupsForRenderer((await loadUserData()).desktopGroups);
    const safeGrp = sanitized.find((g) => g.id === created.group.id)!;
    expect(safeGrp.isPasswordLocked).toBe(true);
    expect(safeGrp.hasRecovery).toBe(true);
    expect(safeGrp.securityQuestion).toBe('First pet?');
    expect('passwordHash' in safeGrp).toBe(false);
    expect('recoveryKeyHash' in safeGrp).toBe(false);
    expect('securityAnswerHash' in safeGrp).toBe(false);

    // Wrong recovery key fails
    const badRec = await recoverDesktopGroupPassword({
      groupId: created.group.id,
      method: 'recovery-key',
      secret: 'KPS-0000-0000-0000',
      newPassword: 'new-password-1',
      lang: 'en',
    });
    expect(badRec.ok).toBe(false);

    // Valid security question (case-insensitive) resets password and unlocks
    const sqRec = await recoverDesktopGroupPassword({
      groupId: created.group.id,
      method: 'security-question',
      secret: '  pamuk  ',
      newPassword: 'new-password-1',
      lang: 'en',
    });
    expect(sqRec.ok).toBe(true);

    // Lock again and unlock with new password
    await lockDesktopGroup(created.group.id);
    expect((await unlockDesktopGroup({ groupId: created.group.id, password: 'old-password' })).ok).toBe(false);
    expect((await unlockDesktopGroup({ groupId: created.group.id, password: 'new-password-1' })).ok).toBe(true);

    // Valid recovery key resets password and rotates the recovery key
    await lockDesktopGroup(created.group.id);
    const keyRec = await recoverDesktopGroupPassword({
      groupId: created.group.id,
      method: 'recovery-key',
      secret: created.recoveryKey!,
      newPassword: 'new-password-2',
      lang: 'en',
    });
    expect(keyRec.ok).toBe(true);
    expect(keyRec.newRecoveryKey).toMatch(/^KPS-/);
    expect(keyRec.newRecoveryKey).not.toBe(created.recoveryKey);

    // Legacy group without recovery can be reset by typing exact group name
    const legacy = await createDesktopGroup({ title: 'Old Vault', workArea: wa, lang: 'en' });
    const rawPwd = hashGroupPassword('legacy123');
    const dataBefore = await loadUserData();
    const updatedLegacy = dataBefore.desktopGroups.map((g) =>
      g.id === legacy.group.id
        ? { ...g, passwordProtected: true, passwordHash: rawPwd.hash, passwordSalt: rawPwd.salt }
        : g
    );
    await (await import('../electron/services/storageService')).saveDesktopGroups(updatedLegacy);
    await lockDesktopGroup(legacy.group.id);

    const badLegacy = await emergencyResetLegacyLockedGroup({
      groupId: legacy.group.id,
      confirmTitle: 'Wrong',
      lang: 'en',
    });
    expect(badLegacy.ok).toBe(false);

    const okLegacy = await emergencyResetLegacyLockedGroup({
      groupId: legacy.group.id,
      confirmTitle: 'Old Vault',
      lang: 'en',
    });
    expect(okLegacy.ok).toBe(true);
  });

  it('enforces 1-instance limit for To-Do and Weather widgets, manages tasks/weather config, and builds consolidated context menu commands', async () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const todo1 = await createDesktopGroup({ kind: 'todo', workArea: wa, lang: 'en' });
    expect(todo1.group.kind).toBe('todo');
    await expect(createDesktopGroup({ kind: 'todo', workArea: wa, lang: 'en' })).rejects.toThrow();

    const weather1 = await createDesktopGroup({ kind: 'weather', workArea: wa, lang: 'en' });
    expect(weather1.group.kind).toBe('weather');
    await expect(createDesktopGroup({ kind: 'weather', workArea: wa, lang: 'en' })).rejects.toThrow();

    // Auto-watch never routes files into widget groups
    expect(
      pickDesktopGroupForItem(
        { name: 'Report.pdf', parsingPath: 'C:\\Desktop\\Report.pdf', isDirectory: false },
        [todo1.group, weather1.group]
      )
    ).toBeNull();

    // Add, toggle, delete To-Do items
    let next = await addTodoToDesktopGroup(todo1.group.id, {
      text: 'Finish v1.9.6',
      dueDate: '2026-12-13',
    });
    const addedTodo = next.find((g) => g.id === todo1.group.id)!.todoItems![0];
    expect(addedTodo.text).toBe('Finish v1.9.6');
    expect(addedTodo.completed).toBe(false);

    next = await toggleTodoInDesktopGroup(todo1.group.id, addedTodo.id);
    expect(next.find((g) => g.id === todo1.group.id)!.todoItems![0].completed).toBe(true);

    next = await deleteTodoFromDesktopGroup(todo1.group.id, addedTodo.id);
    expect(next.find((g) => g.id === todo1.group.id)!.todoItems!.length).toBe(0);

    // Update weather config
    const weatherUpdated = await updateWeatherConfigInDesktopGroup(weather1.group.id, {
      mode: 'manual',
      city: 'Ankara',
      country: 'Turkey',
      latitude: 39.93,
      longitude: 32.85,
      unit: 'f',
    });
    expect(weatherUpdated.find((g) => g.id === weather1.group.id)?.weatherConfig).toMatchObject({
      mode: 'manual',
      city: 'Ankara',
      unit: 'f',
    });

    // Context menu submenu flags
    expect(
      buildContextMenuCommand(
        { isPackaged: true, execPath: 'C:\\App\\Kapsul.exe', appPath: '' },
        '--new-todo-group'
      )
    ).toBe('"C:\\App\\Kapsul.exe" --new-todo-group');
    expect(
      buildContextMenuCommand(
        { isPackaged: true, execPath: 'C:\\App\\Kapsul.exe', appPath: '' },
        '--new-weather-group'
      )
    ).toBe('"C:\\App\\Kapsul.exe" --new-weather-group');
  });

  it('creates, applies, exports/imports, and deletes Custom Desktop Group Profiles', async () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const g1 = await createDesktopGroup({ title: 'Coding', matchGroups: ['dev'], workArea: wa, lang: 'en' });
    const g2 = await createDesktopGroup({ kind: 'todo', workArea: wa, lang: 'en' });
    const slots = buildGroupProfileSlotsFromGroups([g1.group, g2.group], wa);
    expect(slots.length).toBe(2);

    const saved = await saveNamedGroupProfile({ name: 'Focus Mode', groups: slots });
    expect(saved.profiles.length).toBe(1);
    expect((await listSavedGroupProfiles())[0].name).toBe('Focus Mode');

    // Portable backup includes custom group profiles
    const backup = buildPortableBackup(await loadUserData(), '1.9.6');
    expect(backup.savedGroupProfiles?.length).toBe(1);
    const parsed = parseAndValidateBackup(JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.savedGroupProfiles?.[0].name).toBe('Focus Mode');
    }

    // Apply custom profile recreates its groups
    const applied = await applyDesktopGroupProfile({
      profile: saved.profile,
      workArea: wa,
      lang: 'en',
      autoPopulateDesktop: false,
    });
    expect(applied.groups.length).toBe(2);
    expect(applied.groups.some((g) => g.title === 'Coding')).toBe(true);
    expect(applied.groups.some((g) => g.kind === 'todo')).toBe(true);

    const afterDel = await deleteNamedGroupProfile(saved.profile.id);
    expect(afterDel.length).toBe(0);
  });

  it('extracts startup command arguments, source detail, and distinguishes unknown impact', () => {
    expect(
      extractCommandArguments('"C:\\Program Files\\App\\app.exe" --minimized --silent', 'C:\\Program Files\\App\\app.exe')
    ).toBe('--minimized --silent');
    expect(extractCommandArguments('"C:\\App\\app.exe"', 'C:\\App\\app.exe')).toBe('');
    expect(getStartupSourceDetail('hkcu-run')).toContain('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run');
    expect(estimateStartupImpact('Docker Desktop', 'C:\\Docker\\Docker.exe')).toBe('high');
    expect(estimateStartupImpact('CustomInternalToolXYZ', 'D:\\Tools\\custom.exe')).toBe('unknown');
  });

  it('supports DE, ES, FR, PT languages with complete locale bundles and backup round-trip', async () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['tr', 'en', 'de', 'es', 'fr', 'pt']);
    expect(isSupportedLanguage('de')).toBe(true);
    expect(isSupportedLanguage('es')).toBe(true);
    expect(isSupportedLanguage('fr')).toBe(true);
    expect(isSupportedLanguage('pt')).toBe(true);
    expect(isSupportedLanguage('xx')).toBe(false);

    const bundles = [DE_LOCALE, ES_LOCALE, FR_LOCALE, PT_LOCALE];
    const baseKeys = Object.keys(DE_LOCALE.strings).sort();
    expect(baseKeys.length).toBeGreaterThan(450);
    for (const bundle of bundles) {
      expect(Object.keys(bundle.strings).sort()).toEqual(baseKeys);
      for (const k of baseKeys) {
        expect((bundle.strings as Record<string, string>)[k].trim().length).toBeGreaterThan(0);
      }
      expect(Object.keys(bundle.categories).length).toBe(9);
      expect(Object.keys(bundle.junkCategories).length).toBe(14);
      expect(Object.keys(bundle.zonePatterns).length).toBe(5);
    }

    expect(formatUptimeText(5400, 'de')).toBe('1 Std. 30 Min.');
    expect(formatUptimeText(5400, 'es')).toBe('1h 30 min');
    expect(getSystemIconLabel('recycle-bin', 'de')).toBe('Papierkorb');
    expect(getSystemIconLabel('recycle-bin', 'fr')).toBe('Corbeille');
    expect(getSystemIconLabel('recycle-bin', 'es')).toBe('Papelera de reciclaje');
    expect(getSystemIconLabel('recycle-bin', 'pt')).toBe('Lixeira');

    for (const lang of ['de', 'es', 'fr', 'pt'] as const) {
      await updateAppSettings({ language: lang });
      const backup = buildPortableBackup(await loadUserData(), '1.9.6');
      expect(backup.settings.language).toBe(lang);
      const parsed = parseAndValidateBackup(JSON.stringify(backup));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.payload.settings.language).toBe(lang);
      }
    }
  });

  it('parses Windows wallpaper RGB colors, TranscodedImageCache UTF-16LE paths, and fit styles', () => {
    expect(parseWindowsRgbToHex('0 120 215')).toBe('#0078d7');
    expect(parseWindowsRgbToHex('0 0 0')).toBe('#000000');
    expect(parseWindowsRgbToHex('invalid')).toBeNull();

    const header = Buffer.alloc(24, 0);
    const pathBuf = Buffer.from('C:\\Wallpapers\\mountain.png\0\0', 'utf16le');
    const hex = Buffer.concat([header, pathBuf]).toString('hex');
    expect(decodeTranscodedImageCacheHex(hex)).toBe('C:\\Wallpapers\\mountain.png');

    expect(mapWallpaperStyleToObjectFit('10', '0')).toBe('cover');
    expect(mapWallpaperStyleToObjectFit('6', '0')).toBe('contain');
    expect(mapWallpaperStyleToObjectFit('2', '0')).toBe('fill');
    expect(mapWallpaperStyleToObjectFit('0', '0')).toBe('none');
    expect(mapWallpaperStyleToObjectFit('10', '1')).toBe('none');
  });

  it('accurately separates Windows system utilities, drivers, SDKs, and system UWP packages from everyday apps', () => {
    const mk = (
      overrides: Partial<import('../shared/types').InstalledApp>
    ): import('../shared/types').InstalledApp => ({
      id: 'app-id',
      name: 'Sample App',
      publisher: 'Vendor',
      version: '1.0',
      category: 'other',
      categoryAuto: 'other',
      categoryOverridden: false,
      sources: ['registry'],
      launchTarget: '',
      launchType: 'exe',
      isGame: false,
      isFavorite: false,
      systemCriticalLevel: 'none',
      ...overrides,
    });

    // Trailing-slash-free System32 / SysWOW64 installLocation & Start Menu system folders
    expect(isSystemComponentApp(mk({ name: 'dfrgui', installLocation: 'C:\\WINDOWS\\system32', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'LiveCaptions', installLocation: 'C:\\WINDOWS\\system32', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'RecoveryDrive', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Administrative Tools\\RecoveryDrive.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Steps Recorder', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Accessories\\Steps Recorder.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Windows PowerShell ISE 5.1', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Windows PowerShell\\Windows PowerShell ISE 5.1.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'GPUView', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Windows Kits\\Windows Performance Toolkit\\GPUView.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'x64 Native Tools Command Prompt for VS', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Visual Studio 2026\\Visual Studio Tools\\VC\\x64 Native Tools Command Prompt for VS.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Developer PowerShell for VS' }))).toBe(true);

    // Hardware drivers, SDKs, runtimes, anti-cheat
    expect(isSystemComponentApp(mk({ name: 'NVIDIA Graphics Driver 621.24', publisher: 'NVIDIA Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'NVIDIA HD Audio Driver 1.4.6.6', publisher: 'NVIDIA Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Realtek Audio Driver', publisher: 'Realtek Semiconductor Corp.' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Microsoft .NET SDK 9.0.305 (x64)', publisher: 'Microsoft Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Microsoft SQL Server 2025 LocalDB', publisher: 'Microsoft Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'IIS 10.0 Express', publisher: 'Microsoft Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Visual Studio Derleme Araçları 2026', publisher: 'Microsoft Corporation' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Denuvo Anti-Cheat' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'PunkBuster Services' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'WSL', installLocation: 'C:\\Program Files\\WSL' }))).toBe(true);

    // Language-independent UWP system packages
    expect(isSystemComponentApp(mk({ name: 'Windows Yedekleme', launchType: 'uwp', launchTarget: 'MicrosoftWindows.Client.CBS_cw5n1h2txyewy!WindowsBackup' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Game Bar', launchType: 'uwp', launchTarget: 'Microsoft.XboxGamingOverlay_8wekyb3d8bbwe!App' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Realtek Audio Console', launchType: 'uwp', launchTarget: 'RealtekSemiconductorCorp.RealtekAudioControl_dt26b99r8h8gj!App' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'DTS Audio Processing', launchType: 'uwp', launchTarget: 'DTSInc.DTSAudioProcessing_t5j2fzbtdg37r!App' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Intel® Grafikleri Kontrol Merkezi', launchType: 'uwp', launchTarget: 'AppUp.IntelGraphicsExperience_8j3eq9eme6ctt!App' }))).toBe(true);

    // Everyday user apps must remain visible (no false positives)
    expect(isSystemComponentApp(mk({ name: 'NVIDIA App 11.0.9.585', publisher: 'NVIDIA Corporation' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Visual Studio Community 2026', publisher: 'Microsoft Corporation' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Google Chrome', publisher: 'Google LLC' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Discord', publisher: 'Discord Inc.' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Node.js', publisher: 'Node.js Foundation', launchTarget: 'C:\\Program Files\\nodejs\\node.exe' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'PostgreSQL 18', publisher: 'PostgreSQL Global Development Group' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'ChatGPT', launchType: 'uwp', launchTarget: 'OpenAI.Codex_2p2nqsd0c76g0!App' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'MSI Center', launchType: 'uwp', launchTarget: '9426MICRO-STARINTERNATION.MSICenter_kzh8wxbdkxb8p!App' }))).toBe(false);
  });

  it('resolves Windows taskbar AUMID/relaunch identity and verifies hybrid DIB+PNG build/icon.ico', async () => {
    expect(resolveWindowsAumid(true)).toBe('com.kapsul.desk');
    expect(resolveWindowsAumid(false)).toBe('com.kapsul.desk.dev');
    expect(buildRelaunchCommand(true, 'C:\\Program Files\\Kapsul\\Kapsul.exe')).toBe(
      '"C:\\Program Files\\Kapsul\\Kapsul.exe"'
    );
    expect(buildRelaunchCommand(false, 'C:\\dev\\electron.exe', 'C:\\dev\\kapsul')).toBe(
      '"C:\\dev\\electron.exe" "C:\\dev\\kapsul"'
    );

    const icoBuf = await fs.readFile(path.resolve(__dirname, '..', 'build', 'icon.ico'));
    const count = icoBuf.readUInt16LE(4);
    expect(count).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < count; i++) {
      const entryOffset = 6 + i * 16;
      const width = icoBuf[entryOffset] === 0 ? 256 : icoBuf[entryOffset];
      const dataOffset = icoBuf.readUInt32LE(entryOffset + 12);
      const magic = icoBuf.readUInt32LE(dataOffset);
      if (width === 256) {
        // PNG signature 0x89 0x50 0x4E 0x47 -> LE 0x474E5089
        expect(magic).toBe(0x474e5089);
      } else {
        // BITMAPINFOHEADER biSize = 40 (0x00000028)
        expect(magic).toBe(40);
      }
    }
  });

  it('destroys active updater write stream safely without uncaught ERR_STREAM_DESTROYED', async () => {
    const { createWriteStream } = await import('node:fs');
    const tmpFile = path.join(os.tmpdir(), `kapsul-updater-abort-race-${Date.now()}.part`);
    const outStream = createWriteStream(tmpFile);
    const errors: Error[] = [];
    outStream.on('error', (err) => errors.push(err));

    // Queue multiple writes then immediately abort/destroy while fs.write callbacks are in flight
    const chunk = Buffer.alloc(64 * 1024, 0xab);
    outStream.write(chunk);
    outStream.write(chunk);
    await safelyDestroyWriteStream(outStream);

    // Give Node.js libuv callbacks a tick to flush; must not throw uncaught exception
    await new Promise((r) => setTimeout(r, 40));
    expect(outStream.destroyed).toBe(true);
    await fs.rm(tmpFile, { force: true });
    await expect(fs.access(tmpFile)).rejects.toThrow();
  });

  it('preserves pinned/collapsed/blur/weather state and exact manual item placements across custom profile save, backup, and apply', async () => {
    const wa = { x: 0, y: 0, width: 1536, height: 816 };
    const fakeDesk = path.join(tmpRoot, 'custom-prof-desk');
    await fs.mkdir(fakeDesk, { recursive: true });
    await fs.writeFile(path.join(fakeDesk, 'AlphaNote.txt'), 'a', 'utf-8');
    await fs.writeFile(path.join(fakeDesk, '.env'), 'SECRET=1', 'utf-8');
    await fs.writeFile(path.join(fakeDesk, 'MyCustomApp.lnk'), 'lnk', 'utf-8');
    await fs.writeFile(path.join(fakeDesk, 'desktop.ini'), 'ignore', 'utf-8');

    const g1 = await createDesktopGroup({
      title: 'Sabit Projeler',
      matchGroups: ['documents'],
      blurEnabled: false,
      workArea: wa,
      lang: 'tr',
    });
    const g2 = await createDesktopGroup({
      title: 'Araçlar',
      matchGroups: [],
      workArea: wa,
      lang: 'tr',
    });
    const gw = await createDesktopGroup({ kind: 'weather', workArea: wa, lang: 'tr' });
    await updateWeatherConfigInDesktopGroup(gw.group.id, {
      mode: 'manual',
      city: 'Istanbul',
      country: 'Turkey',
      latitude: 41.01,
      longitude: 28.97,
      unit: 'f',
    });
    await updateDesktopGroupProps(g1.group.id, { locked: true, collapsed: true }, wa);
    await addItemsToDesktopGroup(g1.group.id, [path.join(fakeDesk, 'MyCustomApp.lnk')], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
      expandOnAdd: false,
    });
    await addItemsToDesktopGroup(
      g2.group.id,
      [path.join(fakeDesk, 'AlphaNote.txt'), path.join(fakeDesk, '.env')],
      {
        userDesktopOverride: fakeDesk,
        publicDesktopOverride: '',
      }
    );
    await addSystemIconsToDesktopGroup(g1.group.id, ['recycle-bin'], {
      lang: 'tr',
      hideOnDesktop: false,
      expandOnAdd: false,
    });

    const currentGroups = (await loadUserData()).desktopGroups;
    const slots = buildGroupProfileSlotsFromGroups(currentGroups, wa);
    const saved = await saveNamedGroupProfile({ name: 'Çalışma Düzenim', groups: slots });

    // Backup round-trip must preserve locked, collapsed, blurEnabled, weatherConfig, and pinnedItemKeys
    const backup = buildPortableBackup(await loadUserData(), '1.9.11');
    const parsed = parseAndValidateBackup(JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const impSlots = parsed.payload.savedGroupProfiles?.[0].groups ?? [];
      const impG1 = impSlots.find((s) => s.title === 'Sabit Projeler')!;
      const impGw = impSlots.find((s) => s.kind === 'weather')!;
      expect(impG1.locked).toBe(true);
      expect(impG1.collapsed).toBe(true);
      expect(impG1.blurEnabled).toBe(false);
      expect(impG1.pinnedItemKeys).toContain('mycustomapp.lnk');
      expect(impG1.pinnedItemKeys).toContain('system:recycle-bin');
      expect(impGw.weatherConfig?.city).toBe('Istanbul');
      expect(impGw.weatherConfig?.unit).toBe('f');
    }

    // Activate custom profile -> ZERO icons remain outside groups & pinned/collapsed/blur/weather states survive
    const applied = await applyDesktopGroupProfile({
      profile: saved.profile,
      workArea: wa,
      lang: 'tr',
      autoPopulateDesktop: true,
      userDesktopOverride: fakeDesk,
      systemIconsOverride: ['recycle-bin'],
    });

    const remainingOnDesk = (await fs.readdir(fakeDesk)).filter((n) => n !== 'desktop.ini');
    expect(remainingOnDesk).toEqual([]);
    expect(applied.populatedCount).toBe(4);

    const restoredG1 = applied.groups.find((g) => g.title === 'Sabit Projeler')!;
    const restoredG2 = applied.groups.find((g) => g.title === 'Araçlar')!;
    const restoredGw = applied.groups.find((g) => g.kind === 'weather')!;
    expect(restoredG1.locked).toBe(true);
    expect(restoredG1.collapsed).toBe(true);
    expect(restoredG1.blurEnabled).toBe(false);
    expect(restoredG1.items.map((i) => buildDesktopItemProfileKey(i))).toContain('mycustomapp.lnk');
    expect(restoredG1.items.map((i) => buildDesktopItemProfileKey(i))).toContain('system:recycle-bin');
    expect(restoredG2.locked).toBe(false);
    expect(restoredG2.items.map((i) => buildDesktopItemProfileKey(i))).toContain('.env');
    expect(restoredGw.weatherConfig?.city).toBe('Istanbul');
    expect(restoredGw.weatherConfig?.unit).toBe('f');
  });

  it('preserves unlocked private vault groups during profile switches, quotes elevated PS paths with spaces, and supports ref-counted watcher suspend', async () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const fakeDesk = path.join(tmpRoot, 'priv-prof-desk');
    await fs.mkdir(fakeDesk, { recursive: true });
    await fs.writeFile(path.join(fakeDesk, 'secret.txt'), 'top-secret', 'utf-8');

    // Create a private group (auto-unlocked upon creation) and put secret.txt inside
    const priv = await createDesktopGroup({
      title: 'Özel Kasa',
      password: 'mypwd',
      workArea: wa,
      lang: 'tr',
    });
    await addItemsToDesktopGroup(priv.group.id, [path.join(fakeDesk, 'secret.txt')], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
    });

    // Also put a brand-new desktop file with the SAME name (secret.txt) on Desktop
    await fs.writeFile(path.join(fakeDesk, 'secret.txt'), 'public-copy', 'utf-8');
    await fs.writeFile(path.join(fakeDesk, 'GameLauncher.url'), 'URL=steam://rungameid/570', 'utf-8');

    const prof = await saveNamedGroupProfile({
      name: 'Oyun Profili',
      groups: [
        {
          title: 'Oyunlar',
          kind: 'files',
          color: '#6b8cae',
          bgOpacity: 0.72,
          locked: true,
          xPct: 2,
          yPct: 4,
          wPct: 30,
          hPct: 40,
          matchGroups: [],
        },
      ],
    });

    const applied = await applyDesktopGroupProfile({
      profile: prof.profile,
      workArea: wa,
      lang: 'tr',
      autoPopulateDesktop: true,
      userDesktopOverride: fakeDesk,
      systemIconsOverride: [],
    });

    // Unlocked private group must survive untouched AND brand-new desktop files (even same filename!) must be captured
    expect(applied.groups.some((g) => g.id === priv.group.id && g.passwordProtected)).toBe(true);
    const gamesGrp = applied.groups.find((g) => g.title === 'Oyunlar')!;
    expect(gamesGrp.locked).toBe(true);
    expect(gamesGrp.items.length).toBe(2);
    expect((await fs.readdir(fakeDesk)).length).toBe(0);

    // Elevated PowerShell command must quote script paths containing spaces and apostrophes safely
    const cmd = buildElevatedPowerShellCommand("C:\\Users\\Suleyman O'Ibis\\AppData\\Roaming\\kapsul.ps1");
    expect(cmd).toContain('-File "C:\\Users\\Suleyman O\'\'Ibis\\AppData\\Roaming\\kapsul.ps1"');

    // Ref-counted desktopAutoWatcher suspend/resume
    expect(desktopAutoWatcher.isSuspended()).toBe(false);
    desktopAutoWatcher.suspend();
    desktopAutoWatcher.suspend();
    expect(desktopAutoWatcher.isSuspended()).toBe(true);
    await desktopAutoWatcher.resume();
    expect(desktopAutoWatcher.isSuspended()).toBe(true);
    await desktopAutoWatcher.resume();
    expect(desktopAutoWatcher.isSuspended()).toBe(false);
  });

  it('sanitizes, resolves, and sorts Desktop Group appearance settings accurately (v1.9.14)', () => {
    expect(resolveGroupAppearance(undefined)).toEqual(DEFAULT_GROUP_APPEARANCE);

    const sanitized = sanitizeGroupAppearancePatch({
      surfaceTheme: 'light',
      blurStrength: 999,
      cornerRadius: -5,
      borderStyle: 'accent',
      shadowStyle: 'deep',
      headerStyle: 'auto-hide',
      titleAlign: 'center',
      headerIcon: 'gamepad',
      showItemCount: false,
      viewMode: 'list',
      iconSize: 'lg',
      labelLines: 1,
      sortOrder: 'type',
    });
    expect(sanitized).toEqual({
      surfaceTheme: 'light',
      blurStrength: 32,
      cornerRadius: 0,
      borderStyle: 'accent',
      shadowStyle: 'deep',
      headerStyle: 'auto-hide',
      titleAlign: 'center',
      headerIcon: 'gamepad',
      showItemCount: false,
      viewMode: 'list',
      iconSize: 'lg',
      labelLines: 1,
      sortOrder: 'type',
    });

    // Reject invalid enum values gracefully
    const invalid = sanitizeGroupAppearancePatch({
      surfaceTheme: 'neon' as unknown as 'dark',
      borderStyle: 'rainbow' as unknown as 'subtle',
      labelLines: 9 as unknown as 2,
      sortOrder: 'random' as unknown as 'manual',
    });
    expect(invalid).toEqual({});

    // All built-in style presets resolve cleanly
    expect(DESKTOP_GROUP_STYLE_PRESETS.length).toBeGreaterThanOrEqual(5);

    const sampleItems = [
      {
        id: '1',
        name: 'Zeta.txt',
        currentPath: 'C:\\a\\Zeta.txt',
        originalPath: 'C:\\a\\Zeta.txt',
        storageMode: 'vaulted' as const,
        isDirectory: false,
        extension: '.txt',
        addedAt: '2026-01-01T10:00:00.000Z',
      },
      {
        id: '2',
        name: 'AlphaDir',
        currentPath: 'C:\\a\\AlphaDir',
        originalPath: 'C:\\a\\AlphaDir',
        storageMode: 'vaulted' as const,
        isDirectory: true,
        extension: '',
        addedAt: '2026-01-02T10:00:00.000Z',
      },
      {
        id: '3',
        name: 'BetaApp.lnk',
        currentPath: 'C:\\a\\BetaApp.lnk',
        originalPath: 'C:\\a\\BetaApp.lnk',
        storageMode: 'vaulted' as const,
        isDirectory: false,
        extension: '.lnk',
        addedAt: '2026-01-03T10:00:00.000Z',
      },
    ];

    expect(sortDesktopGroupItems(sampleItems, 'manual').map((i) => i.id)).toEqual(['1', '2', '3']);
    expect(sortDesktopGroupItems(sampleItems, 'name-asc', 'en-US').map((i) => i.id)).toEqual([
      '2',
      '3',
      '1',
    ]);
    expect(sortDesktopGroupItems(sampleItems, 'name-desc', 'en-US').map((i) => i.id)).toEqual([
      '2',
      '1',
      '3',
    ]);
    expect(sortDesktopGroupItems(sampleItems, 'type', 'en-US').map((i) => i.id)).toEqual([
      '2',
      '3',
      '1',
    ]);
    expect(sortDesktopGroupItems(sampleItems, 'recent', 'en-US').map((i) => i.id)).toEqual([
      '3',
      '2',
      '1',
    ]);
  });

  it('persists group appearance customizations, applies style to all groups with undo, and round-trips through profiles & backup (v1.9.14)', async () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const { group: g1 } = await createDesktopGroup({
      title: 'Tasarım',
      color: '#5f9a82',
      workArea: wa,
      lang: 'tr',
    });
    const { group: g2 } = await createDesktopGroup({
      title: 'Oyunlar',
      color: '#c49a5c',
      headerIcon: 'gamepad',
      workArea: wa,
      lang: 'tr',
    });

    await updateDesktopGroupProps(g1.id, {
      surfaceTheme: 'tinted',
      bgOpacity: 0.65,
      blurEnabled: true,
      blurStrength: 26,
      cornerRadius: 18,
      borderStyle: 'accent',
      shadowStyle: 'deep',
      headerStyle: 'minimal',
      titleAlign: 'center',
      headerIcon: 'star',
      showItemCount: false,
      viewMode: 'list',
      iconSize: 'lg',
      labelLines: 1,
      sortOrder: 'name-asc',
    });

    // Apply style from g1 to all groups -> g2 gets surface/layout style while keeping its own title, color & headerIcon
    const appliedAll = await applyDesktopGroupStyleToAll(g1.id);
    expect(appliedAll.updatedCount).toBe(1);
    const g2Styled = appliedAll.groups.find((g) => g.id === g2.id)!;
    expect(g2Styled.title).toBe('Oyunlar');
    expect(g2Styled.color).toBe('#c49a5c');
    expect(g2Styled.headerIcon).toBe('gamepad');
    expect(g2Styled.surfaceTheme).toBe('tinted');
    expect(g2Styled.cornerRadius).toBe(18);
    expect(g2Styled.blurStrength).toBe(26);
    expect(g2Styled.borderStyle).toBe('accent');
    expect(g2Styled.shadowStyle).toBe('deep');
    expect(g2Styled.headerStyle).toBe('minimal');
    expect(g2Styled.titleAlign).toBe('center');
    expect(g2Styled.showItemCount).toBe(false);
    expect(g2Styled.viewMode).toBe('list');
    expect(g2Styled.iconSize).toBe('lg');
    expect(g2Styled.sortOrder).toBe('name-asc');

    // Undo batch restore reverts g2 cleanly
    const restored = await restoreDesktopGroupStylesBatch(appliedAll.previousByGroupId);
    const g2Reverted = restored.find((g) => g.id === g2.id)!;
    expect(g2Reverted.surfaceTheme).toBe('dark');
    expect(g2Reverted.cornerRadius).toBe(12);
    expect(g2Reverted.viewMode).toBe('grid');

    // Save custom profile -> export portable JSON backup -> import -> apply profile -> verify appearance preserved
    const slots = buildGroupProfileSlotsFromGroups(restored, wa);
    const savedProf = await saveNamedGroupProfile({ name: 'Stil Testi', groups: slots });
    const exported = buildPortableBackup(await loadUserData(), '1.9.14');
    const validated = parseAndValidateBackup(JSON.stringify(exported));
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const importedSlot0 = validated.payload.savedGroupProfiles[0].groups[0];
    expect(importedSlot0.surfaceTheme).toBe('tinted');
    expect(importedSlot0.cornerRadius).toBe(18);
    expect(importedSlot0.blurStrength).toBe(26);
    expect(importedSlot0.headerIcon).toBe('star');
    expect(importedSlot0.viewMode).toBe('list');
    expect(importedSlot0.sortOrder).toBe('name-asc');

    const appliedProf = await applyDesktopGroupProfile({
      profile: savedProf.profile,
      workArea: wa,
      lang: 'tr',
      autoPopulateDesktop: false,
    });
    const reappliedG1 = appliedProf.groups.find((g) => g.title === 'Tasarım')!;
    expect(reappliedG1.surfaceTheme).toBe('tinted');
    expect(reappliedG1.cornerRadius).toBe(18);
    expect(reappliedG1.blurStrength).toBe(26);
    expect(reappliedG1.borderStyle).toBe('accent');
    expect(reappliedG1.headerStyle).toBe('minimal');
    expect(reappliedG1.titleAlign).toBe('center');
    expect(reappliedG1.headerIcon).toBe('star');
    expect(reappliedG1.showItemCount).toBe(false);
    expect(reappliedG1.viewMode).toBe('list');
    expect(reappliedG1.iconSize).toBe('lg');
    expect(reappliedG1.labelLines).toBe(1);
    expect(reappliedG1.sortOrder).toBe('name-asc');
  });

  it('switches a sorted Desktop Group back to manual sortOrder when user drags to reorder an item (v1.9.14)', async () => {
    const fakeDesk = path.join(tmpRoot, 'sort-reorder-desk');
    await fs.mkdir(fakeDesk, { recursive: true });
    const fA = path.join(fakeDesk, 'A.txt');
    const fB = path.join(fakeDesk, 'B.txt');
    await fs.writeFile(fA, 'a', 'utf-8');
    await fs.writeFile(fB, 'b', 'utf-8');

    const { group } = await createDesktopGroup({
      title: 'Sıralı',
      sortOrder: 'name-asc',
      workArea: { x: 0, y: 0, width: 1920, height: 1032 },
      lang: 'tr',
    });
    const added = await addItemsToDesktopGroup(group.id, [fA, fB], {
      userDesktopOverride: fakeDesk,
    });
    const grp = added.groups.find((g) => g.id === group.id)!;
    expect(grp.sortOrder).toBe('name-asc');

    const afterMove = await moveItemBetweenDesktopGroups({
      fromGroupId: group.id,
      toGroupId: group.id,
      itemId: grp.items[1].id,
      targetIndex: 0,
    });
    const movedGrp = afterMove.find((g) => g.id === group.id)!;
    expect(movedGrp.sortOrder).toBe('manual');
  });

  it('enforces declarative cleaner registry allowlist, whitelist globs, regex/nregex discovery, truncate, shred, JSON/INI prune, SQLite VACUUM, and custom JSON rules', async () => {
    // 1. Registry allowlist (default-deny)
    expect(isProtectedRegistryPath('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU')).toBe(false);
    expect(isProtectedRegistryPath('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\TypedPaths')).toBe(false);
    expect(isProtectedRegistryPath('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')).toBe(true);
    expect(isProtectedRegistryPath('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run')).toBe(true);

    // 2. Whitelist matcher (exact, prefix, wildcards)
    const wl = ['C:\\Users\\Demo\\keep.log', 'C:\\Users\\Demo\\ProtectedDir', '*\\important-*.tmp'];
    expect(matchesWhitelist('C:\\Users\\Demo\\keep.log', wl)).toBe(true);
    expect(matchesWhitelist('C:\\Users\\Demo\\ProtectedDir\\sub\\file.dat', wl)).toBe(true);
    expect(matchesWhitelist('D:\\Temp\\important-session.tmp', wl)).toBe(true);
    expect(matchesWhitelist('D:\\Temp\\junk-cache.tmp', wl)).toBe(false);

    // 3. Declarative discovery with regex/nregex + truncate + shred + JSON/INI prune
    const sandbox = path.join(tmpRoot, 'declarative-cleaner-test');
    await fs.mkdir(sandbox, { recursive: true });
    const logFile = path.join(sandbox, 'app.log');
    const keepFile = path.join(sandbox, 'keep.log');
    const shredFile = path.join(sandbox, 'secret-cache.bin');
    const jsonFile = path.join(sandbox, 'prefs.json');
    const iniFile = path.join(sandbox, 'history.ini');

    await fs.writeFile(logFile, 'A'.repeat(2048), 'utf-8');
    await fs.writeFile(keepFile, 'B'.repeat(512), 'utf-8');
    await fs.writeFile(shredFile, 'TOP_SECRET_DATA_12345'.repeat(200), 'utf-8');
    await fs.writeFile(
      jsonFile,
      JSON.stringify({ user: 'alice', telemetry: { events: [1, 2, 3] }, recent: ['a', 'b'] }, null, 2),
      'utf-8'
    );
    await fs.writeFile(
      iniFile,
      '; header comment\r\n[General]\r\ntheme=dark\r\n[RecentFiles]\r\nfile1=secret.doc\r\nfile2=notes.txt\r\n[Window]\r\nwidth=1200\r\n',
      'utf-8'
    );

    const discovered = await discoverActionCommands('windows-logs', {
      search: 'walk.files',
      command: 'truncate',
      paths: [sandbox],
      regex: /\.log$/i,
      nregex: /^keep\.log$/i,
    });
    expect(discovered.commands.map((c) => c.name)).toEqual(['app.log']);

    // Truncate preserves file existence with 0 bytes
    const truncRes = await executeTruncateFile(logFile);
    expect(truncRes.ok).toBe(true);
    expect(truncRes.freedBytes).toBe(2048);
    expect((await fs.stat(logFile)).size).toBe(0);

    // Shred overwrites + obfuscates + deletes file completely
    const shredRes = await executeShredFile(shredFile);
    expect(shredRes.ok).toBe(true);
    expect(shredRes.freedBytes).toBeGreaterThan(2000);
    await expect(fs.access(shredFile)).rejects.toThrow();

    // JSON selective prune removes only target keys, preserves sibling user data
    const jsonPreview = await inspectJsonPrune(jsonFile, ['telemetry.events', 'recent']);
    expect(jsonPreview.hasMatches).toBe(true);
    expect(jsonPreview.matchedKeys).toEqual(['telemetry.events', 'recent']);
    const jsonExec = await executeJsonPrune(jsonFile, ['telemetry.events', 'recent']);
    expect(jsonExec.ok).toBe(true);
    const updatedJson = JSON.parse(await fs.readFile(jsonFile, 'utf-8')) as Record<string, unknown>;
    expect(updatedJson.user).toBe('alice');
    expect('recent' in updatedJson).toBe(false);
    expect((updatedJson.telemetry as Record<string, unknown>).events).toBeUndefined();

    // INI selective prune removes entire [RecentFiles] section while keeping [General] & [Window]
    const iniSample = pruneIniContent('[A]\nk1=1\nk2=2\n[B]\nx=9\n', 'A', 'k1');
    expect(iniSample.changed).toBe(true);
    expect(iniSample.content).toContain('k2=2');
    expect(iniSample.content).not.toContain('k1=1');

    const iniPreview = await inspectIniPrune(iniFile, 'RecentFiles');
    expect(iniPreview.hasMatches).toBe(true);
    const iniExec = await executeIniPrune(iniFile, 'RecentFiles');
    expect(iniExec.ok).toBe(true);
    const updatedIni = await fs.readFile(iniFile, 'utf-8');
    expect(updatedIni).toContain('theme=dark');
    expect(updatedIni).toContain('width=1200');
    expect(updatedIni).not.toContain('secret.doc');

    // 4. Real SQLite 3 header inspection + lossless VACUUM via native node:sqlite
    const dbPath = path.join(sandbox, 'browser-history.sqlite');
    const sqliteMod = await import('node:sqlite');
    const db = new sqliteMod.DatabaseSync(dbPath);
    db.exec('CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, payload TEXT);');
    const insert = db.prepare('INSERT INTO urls (url, payload) VALUES (?, ?)');
    const bigPayload = 'X'.repeat(2048);
    for (let i = 0; i < 60; i++) {
      insert.run(`https://example.com/${i}`, bigPayload);
    }
    // Keep 5 rows, delete 55 rows to create real free pages
    db.exec('DELETE FROM urls WHERE id > 5;');
    db.close();

    const sqPreview = await inspectSqliteFreeSpace(dbPath);
    expect(sqPreview.isValidSqlite).toBe(true);
    expect(sqPreview.freelistPages).toBeGreaterThan(0);
    expect(sqPreview.reclaimableBytes).toBeGreaterThan(4096);

    const vacRes = await executeSqliteVacuum(dbPath);
    expect(vacRes.ok).toBe(true);
    expect(vacRes.freedBytes).toBeGreaterThan(4096);

    // Verify all 5 surviving rows remain intact after VACUUM
    const dbCheck = new sqliteMod.DatabaseSync(dbPath, { readOnly: true });
    const countRow = dbCheck.prepare('SELECT COUNT(*) as cnt FROM urls').get() as { cnt: number };
    dbCheck.close();
    expect(countRow.cnt).toBe(5);

    // 5. Custom JSON cleaner loader blocks protected paths and loads safe rules
    const customDir = path.join(sandbox, 'custom-cleaners');
    await fs.mkdir(customDir, { recursive: true });
    await fs.writeFile(
      path.join(customDir, 'user-rules.json'),
      JSON.stringify([
        { targetCategoryId: 'app-caches', label: 'MyCustomApp', search: 'walk.files', command: 'delete', path: sandbox, regex: '\\.bak$' },
        { targetCategoryId: 'app-caches', label: 'BlockedSystem', search: 'walk.files', command: 'delete', path: 'C:\\Windows\\System32' },
      ]),
      'utf-8'
    );
    const customLoaded = await loadCustomCleanerRules(customDir);
    expect(customLoaded.loadedCount).toBe(1);
    expect(customLoaded.byCategory.get('app-caches')?.[0].label).toBe('MyCustomApp');

    // 6. End-to-end Preview -> Execute pipeline with whitelist & shred mode
    const disposable = path.join(sandbox, 'disposable.tmp');
    const whitelisted = path.join(sandbox, 'whitelisted.tmp');
    await fs.writeFile(disposable, 'DELETE_ME_BYTES', 'utf-8');
    await fs.writeFile(whitelisted, 'KEEP_ME_BYTES', 'utf-8');

    const scan = await previewAllCleaners({
      whitelistPatterns: [whitelisted],
      definitionsOverride: [
        {
          id: 'user-temp',
          group: 'standard',
          title: 'Test Temp',
          description: 'Test',
          risk: 'safe',
          defaultSelected: true,
          actions: [{ search: 'walk.files', command: 'delete', paths: [sandbox], regex: /\.tmp$/i }],
        },
      ],
    });
    expect(scan.totalFiles).toBe(1);
    expect(scan.categories[0].sampleFiles[0].name).toBe('disposable.tmp');

    const cleanRes = await executeCleanerSelection({
      categoryIds: ['user-temp'],
      mode: 'shred',
      whitelistPatterns: [whitelisted],
      trashItemFn: async () => {},
    });
    expect(cleanRes.cleanedFiles).toBe(1);
    expect(cleanRes.shreddedFiles).toBe(1);
    expect(cleanRes.freedBytes).toBeGreaterThan(0);
    await expect(fs.access(disposable)).rejects.toThrow();
    expect(await fs.readFile(whitelisted, 'utf-8')).toBe('KEEP_ME_BYTES');
  });

  it('stress-tests Cleaner safety: permanent/shred/trash modes, exclusions, cancellation, no temp leaks, and symlink/junction guards', async () => {
    const sandbox = path.join(tmpRoot, 'cleaner-intensive');
    await fs.mkdir(sandbox, { recursive: true });

    // 1. Multiple files + excludedPaths + whitelist glob + permanent mode + cache pruning
    const f1 = path.join(sandbox, 'cache-1.tmp');
    const f2 = path.join(sandbox, 'cache-2.tmp');
    const fExcl = path.join(sandbox, 'keep-excluded.tmp');
    const fWl = path.join(sandbox, 'vip-keep.tmp');
    const zeroLog = path.join(sandbox, 'empty.log');
    await fs.writeFile(f1, '1111111111', 'utf-8');
    await fs.writeFile(f2, '2222222222', 'utf-8');
    await fs.writeFile(fExcl, 'EXCLUDED', 'utf-8');
    await fs.writeFile(fWl, 'WHITELISTED', 'utf-8');
    await fs.writeFile(zeroLog, '', 'utf-8');

    // Truncate discovery must skip 0-byte log files
    const truncDisc = await discoverActionCommands('windows-logs', {
      search: 'walk.files',
      command: 'truncate',
      paths: [sandbox],
      regex: /\.log$/i,
    });
    expect(truncDisc.commands.length).toBe(0);

    // Preview with whitelist filters out fWl
    const preview = await previewAllCleaners({
      whitelistPatterns: ['*\\vip-*.tmp'],
      definitionsOverride: [
        {
          id: 'user-temp',
          group: 'standard',
          title: 'Temp',
          description: 'Temp',
          risk: 'safe',
          defaultSelected: true,
          actions: [{ search: 'walk.files', command: 'delete', paths: [sandbox], regex: /\.tmp$/i }],
        },
      ],
    });
    expect(preview.totalFiles).toBe(3);

    // Execute permanent mode excluding fExcl
    const permRes = await executeCleanerSelection({
      categoryIds: ['user-temp'],
      mode: 'permanent',
      excludedPaths: [fExcl],
      whitelistPatterns: ['*\\vip-*.tmp'],
      trashItemFn: async () => {},
    });
    expect(permRes.cleanedFiles).toBe(2);
    expect(permRes.skippedFiles).toBe(1);
    expect(permRes.failedFiles).toBe(0);
    await expect(fs.access(f1)).rejects.toThrow();
    await expect(fs.access(f2)).rejects.toThrow();
    expect(await fs.readFile(fExcl, 'utf-8')).toBe('EXCLUDED');
    expect(await fs.readFile(fWl, 'utf-8')).toBe('WHITELISTED');

    // Re-running without rescanning must not re-delete already-pruned items; excluded item still skipped
    const secondRun = await executeCleanerSelection({
      categoryIds: ['user-temp'],
      mode: 'permanent',
      excludedPaths: [fExcl],
      trashItemFn: async () => {},
    });
    expect(secondRun.cleanedFiles).toBe(0);
    expect(await fs.readFile(fExcl, 'utf-8')).toBe('EXCLUDED');

    // 2. JSON & INI prune handle invalid/non-object input cleanly without leaving .tmp files
    const badJson = path.join(sandbox, 'broken.json');
    await fs.writeFile(badJson, '{not valid json', 'utf-8');
    const badJsonRes = await executeJsonPrune(badJson, ['a.b']);
    expect(badJsonRes.ok).toBe(false);
    const dirAfterBadJson = await fs.readdir(sandbox);
    expect(dirAfterBadJson.some((n) => n.includes('.kapsul-'))).toBe(false);

    // 3. Junction/directory symlink is NEVER followed by walk.files or walk.all
    const protectedExternal = path.join(tmpRoot, 'external-important');
    await fs.mkdir(protectedExternal, { recursive: true });
    const vitalFile = path.join(protectedExternal, 'vital.tmp');
    await fs.writeFile(vitalFile, 'DO_NOT_TOUCH', 'utf-8');
    const junctionDir = path.join(sandbox, 'linked-outside');
    let junctionCreated = false;
    try {
      await fs.symlink(protectedExternal, junctionDir, 'junction');
      junctionCreated = true;
    } catch {
      // skip if OS forbids junction creation
    }
    if (junctionCreated) {
      const walkRes = await discoverActionCommands('user-temp', {
        search: 'walk.files',
        command: 'delete',
        paths: [sandbox],
        regex: /\.tmp$/i,
      });
      expect(walkRes.commands.some((c) => c.path.toLowerCase().includes('vital.tmp'))).toBe(false);
      // executeTruncateFile / executeJsonPrune / executeIniPrune also reject symlinked directories
      const truncLink = await executeTruncateFile(junctionDir);
      expect(truncLink.ok).toBe(false);
      expect(await fs.readFile(vitalFile, 'utf-8')).toBe('DO_NOT_TOUCH');
    }

    // 4. Cancellation via cancelCleanerWorker during progress callback stops cleanly
    const cancelDir = path.join(tmpRoot, 'cleaner-cancel');
    await fs.mkdir(cancelDir, { recursive: true });
    for (let i = 0; i < 12; i++) {
      await fs.writeFile(path.join(cancelDir, `item-${i}.log`), 'LOGDATA'.repeat(20), 'utf-8');
    }
    await previewAllCleaners({
      definitionsOverride: [
        {
          id: 'windows-logs',
          group: 'standard',
          title: 'Logs',
          description: 'Logs',
          risk: 'safe',
          defaultSelected: true,
          actions: [{ search: 'walk.files', command: 'truncate', paths: [cancelDir], regex: /\.log$/i }],
        },
      ],
    });
    const cancelRes = await executeCleanerSelection({
      categoryIds: ['windows-logs'],
      mode: 'permanent',
      trashItemFn: async () => {},
      onProgress: () => {
        cancelJunkClean();
      },
    });
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.cleanedFiles).toBeLessThan(12);
  });

  it('stress-tests Vault lifecycle, collision-safe restore, locked-vault protection, and Undo/Redo round-trips', async () => {
    resetUnlockedDesktopGroups();
    const fakeDesk = path.join(tmpRoot, 'vault-desk');
    const extDir = path.join(tmpRoot, 'vault-external');
    await fs.mkdir(fakeDesk, { recursive: true });
    await fs.mkdir(extDir, { recursive: true });

    const deskFileA = path.join(fakeDesk, 'contract.pdf');
    const deskFolder = path.join(fakeDesk, 'ProjectDir');
    const extFile = path.join(extDir, 'readme.txt');
    await fs.writeFile(deskFileA, 'ORIGINAL_CONTRACT', 'utf-8');
    await fs.mkdir(deskFolder, { recursive: true });
    await fs.writeFile(path.join(deskFolder, 'main.ts'), 'export const x = 1;', 'utf-8');
    await fs.writeFile(extFile, 'EXTERNAL_REF', 'utf-8');

    const wa = { x: 0, y: 0, width: 1920, height: 1032 };
    const g1 = (await createDesktopGroup({ title: 'Work', workArea: wa, lang: 'en', cornerRadius: 18 })).group;
    const g2 = (await createDesktopGroup({ title: 'Archive', workArea: wa, lang: 'en' })).group;

    // 1. Add Desktop items (moved into vault) + external item (kept in-place as reference)
    const addRes = await addItemsToDesktopGroup(g1.id, [deskFileA, deskFolder, extFile], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
    });
    expect(addRes.addedCount).toBe(3);
    expect(addRes.addedItems.length).toBe(3);
    await expect(fs.access(deskFileA)).rejects.toThrow();
    await expect(fs.access(deskFolder)).rejects.toThrow();
    expect(await fs.readFile(extFile, 'utf-8')).toBe('EXTERNAL_REF');

    const vaultedFileItem = addRes.addedItems.find((i) => i.name === 'contract.pdf')!;
    const vaultedDirItem = addRes.addedItems.find((i) => i.name === 'ProjectDir')!;
    const refItem = addRes.addedItems.find((i) => i.name === 'readme.txt')!;
    expect(vaultedFileItem.storageMode).toBe('vaulted');
    expect(vaultedDirItem.storageMode).toBe('vaulted');
    expect(refItem.storageMode).toBe('reference');
    expect(await fs.readFile(vaultedFileItem.currentPath, 'utf-8')).toBe('ORIGINAL_CONTRACT');

    // 2. Collision-safe restore: place a NEW contract.pdf on Desktop, then remove vaulted item
    await fs.writeFile(deskFileA, 'BRAND_NEW_CONTRACT', 'utf-8');
    const remRes = await removeItemFromDesktopGroup(g1.id, vaultedFileItem.id);
    expect(remRes.restoredToDesktop).toBe(true);
    expect(remRes.restoredPath).toBe(path.join(fakeDesk, 'contract (1).pdf'));
    expect(remRes.removedItem?.id).toBe(vaultedFileItem.id);
    // Neither file is overwritten!
    expect(await fs.readFile(deskFileA, 'utf-8')).toBe('BRAND_NEW_CONTRACT');
    expect(await fs.readFile(remRes.restoredPath!, 'utf-8')).toBe('ORIGINAL_CONTRACT');

    // 3. Cross-group vault move physically relocates folder from vault/<g1> to vault/<g2>
    const afterCrossMove = await moveItemBetweenDesktopGroups({
      fromGroupId: g1.id,
      toGroupId: g2.id,
      itemId: vaultedDirItem.id,
      targetIndex: 0,
    });
    const movedDirItem = afterCrossMove.find((g) => g.id === g2.id)!.items.find((i) => i.id === vaultedDirItem.id)!;
    expect(movedDirItem.currentPath.toLowerCase()).toContain(g2.id.toLowerCase());
    expect(await fs.readFile(path.join(movedDirItem.currentPath, 'main.ts'), 'utf-8')).toBe('export const x = 1;');

    // 4. Delete g2 -> restores ProjectDir to Desktop, returns deletedGroup snapshot -> Undo snapshot restores g2 & re-vaults ProjectDir!
    const delRes = await deleteDesktopGroup(g2.id, { lang: 'en' });
    expect(delRes.restoredCount).toBe(1);
    expect(delRes.failedCount).toBe(0);
    expect(delRes.deletedGroup?.id).toBe(g2.id);
    expect(delRes.restoredEntries[0].restoredPath).toBe(deskFolder);
    expect(await fs.readFile(path.join(deskFolder, 'main.ts'), 'utf-8')).toBe('export const x = 1;');

    await restoreDeletedDesktopGroupSnapshot(delRes.deletedGroup!);
    const reVaulted = await addItemsToDesktopGroup(g2.id, [delRes.restoredEntries[0].restoredPath!], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
    });
    expect(reVaulted.addedCount).toBe(1);
    await expect(fs.access(deskFolder)).rejects.toThrow();

    // 5. Locked private group resists add, remove, move, delete, and restoreAll
    const secretGrp = (
      await createDesktopGroup({
        title: 'Locked Box',
        password: 'vault-pass',
        workArea: wa,
        lang: 'en',
      })
    ).group;
    const secretFile = path.join(fakeDesk, 'secret.txt');
    await fs.writeFile(secretFile, 'SECRET_BODY', 'utf-8');
    const secAdded = await addItemsToDesktopGroup(secretGrp.id, [secretFile], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
    });
    const secItem = secAdded.addedItems[0];
    await lockDesktopGroup(secretGrp.id);

    const lockedAdd = await addItemsToDesktopGroup(secretGrp.id, [deskFileA], {
      userDesktopOverride: fakeDesk,
      publicDesktopOverride: '',
    });
    expect(lockedAdd.addedCount).toBe(0);
    const lockedRem = await removeItemFromDesktopGroup(secretGrp.id, secItem.id);
    expect(lockedRem.restoredToDesktop).toBe(false);
    await expect(deleteDesktopGroup(secretGrp.id, { lang: 'en' })).rejects.toThrow();

    // restoreAll(clearGroups: true) restores unlocked groups (g1 & g2) while preserving locked group untouched
    const restAll = await restoreAllVaultedDesktopItems({ clearGroups: true });
    expect(restAll.groups.map((g) => g.id)).toEqual([secretGrp.id]);
    expect(restAll.clearedGroups.length).toBe(2);
    expect(await fs.readFile(path.join(deskFolder, 'main.ts'), 'utf-8')).toBe('export const x = 1;');
    expect(await fs.readFile(secItem.currentPath, 'utf-8')).toBe('SECRET_BODY');
  });

  it('stress-tests Folder Organizer, cyclic/chained Subfolder renames, directory collisions, and consistent Undo/Redo', async () => {
    const root = path.join(tmpRoot, 'folder-undo-intensive');
    const nested = path.join(root, 'incoming');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(root, 'report.pdf'), 'OLD_REPORT', 'utf-8');
    await fs.writeFile(path.join(nested, 'photo.jpg'), 'JPG_BYTES', 'utf-8');
    await fs.writeFile(path.join(nested, 'archive.zip'), 'ZIP_BYTES', 'utf-8');

    // 1. Nested organize -> Undo -> Redo -> Undo cleans empty bucket directories every cycle
    const plan = await buildFolderPlan(root, {
      mode: 'smart-category',
      includeSubfolders: true,
      prefixNumbers: false,
      groupRareExtensions: false,
    });
    expect(plan.moves.length).toBe(3);

    const applied = await applyPlannedMoves({
      kind: 'folder',
      label: 'Organize Nested',
      rootPath: root,
      moves: plan.moves,
    });
    expect(applied.movedCount).toBe(3);
    expect(applied.failedCount).toBe(0);

    // Create a brand-new colliding report.pdf at root BEFORE undoing!
    await fs.writeFile(path.join(root, 'report.pdf'), 'BRAND_NEW_REPORT', 'utf-8');

    const undo1 = await undoHistoryTransaction(applied.transactionId);
    expect(undo1.restoredCount).toBe(3);
    expect(undo1.failedCount).toBe(0);
    expect(undo1.removedDirs).toBeGreaterThanOrEqual(3);
    // New report.pdf untouched; original restored to report (1).pdf
    expect(await fs.readFile(path.join(root, 'report.pdf'), 'utf-8')).toBe('BRAND_NEW_REPORT');
    expect(await fs.readFile(path.join(root, 'report (1).pdf'), 'utf-8')).toBe('OLD_REPORT');
    expect(await fs.readFile(path.join(nested, 'photo.jpg'), 'utf-8')).toBe('JPG_BYTES');

    // Redo must move report (1).pdf (NOT user's BRAND_NEW_REPORT in report.pdf!)
    const redo1 = await redoHistoryTransaction(applied.transactionId);
    expect(redo1.reappliedCount).toBe(3);
    expect(await fs.readFile(path.join(root, 'report.pdf'), 'utf-8')).toBe('BRAND_NEW_REPORT');
    expect(await fs.readFile(path.join(root, 'Belgeler', 'report.pdf'), 'utf-8')).toBe('OLD_REPORT');

    // 2. Directory with dot in name ('v1.2') keeps intact extensionless name on Undo collision -> 'v1.2 (1)'
    const dirTestRoot = path.join(tmpRoot, 'dir-collision');
    const dotDir = path.join(dirTestRoot, 'v1.2');
    const destBucket = path.join(dirTestRoot, 'Moved');
    await fs.mkdir(dotDir, { recursive: true });
    await fs.writeFile(path.join(dotDir, 'data.txt'), 'ORIG_DIR', 'utf-8');
    await fs.mkdir(destBucket, { recursive: true });

    const mvDir = await moveSubfoldersToDestination({
      parentDir: dirTestRoot,
      sourcePaths: [dotDir],
      destinationDir: destBucket,
    });
    expect(mvDir.movedCount).toBe(1);
    // Create a conflicting v1.2 directory at original location
    await fs.mkdir(dotDir, { recursive: true });
    await fs.writeFile(path.join(dotDir, 'new.txt'), 'NEW_DIR', 'utf-8');

    const undoDir = await undoHistoryTransaction(mvDir.transactionId);
    expect(undoDir.restoredCount).toBe(1);
    expect(await fs.readFile(path.join(dirTestRoot, 'v1.2 (1)', 'data.txt'), 'utf-8')).toBe('ORIG_DIR');
    expect(await fs.readFile(path.join(dotDir, 'new.txt'), 'utf-8')).toBe('NEW_DIR');

    // 3. Cyclic & chained Subfolder bulk rename -> Undo -> Redo round-trip (ZERO '(1)' corruption!)
    const cycRoot = path.join(tmpRoot, 'cyclic-subfolders');
    const dAlpha = path.join(cycRoot, 'Alpha');
    const dBeta = path.join(cycRoot, 'Beta');
    const d01 = path.join(cycRoot, '01_Part');
    const d02 = path.join(cycRoot, '02_Part');
    await fs.mkdir(dAlpha, { recursive: true });
    await fs.mkdir(dBeta, { recursive: true });
    await fs.mkdir(d01, { recursive: true });
    await fs.mkdir(d02, { recursive: true });
    await fs.writeFile(path.join(dAlpha, 'tag.txt'), 'ALPHA', 'utf-8');
    await fs.writeFile(path.join(dBeta, 'tag.txt'), 'BETA', 'utf-8');
    await fs.writeFile(path.join(d01, 'tag.txt'), 'ONE', 'utf-8');
    await fs.writeFile(path.join(d02, 'tag.txt'), 'TWO', 'utf-8');

    const cycRes = await renameSubfoldersBatch({
      parentDir: cycRoot,
      items: [
        { fullPath: dAlpha, newName: 'Beta' },
        { fullPath: dBeta, newName: 'Alpha' },
        { fullPath: d01, newName: '02_Part' },
        { fullPath: d02, newName: '03_Part' },
      ],
    });
    expect(cycRes.renamedCount).toBe(4);
    expect(cycRes.failedCount).toBe(0);
    expect(await fs.readFile(path.join(cycRoot, 'Beta', 'tag.txt'), 'utf-8')).toBe('ALPHA');
    expect(await fs.readFile(path.join(cycRoot, 'Alpha', 'tag.txt'), 'utf-8')).toBe('BETA');
    expect(await fs.readFile(path.join(cycRoot, '02_Part', 'tag.txt'), 'utf-8')).toBe('ONE');
    expect(await fs.readFile(path.join(cycRoot, '03_Part', 'tag.txt'), 'utf-8')).toBe('TWO');

    const cycUndo = await undoHistoryTransaction(cycRes.transactionId);
    expect(cycUndo.restoredCount).toBe(4);
    expect(cycUndo.failedCount).toBe(0);
    expect(await fs.readFile(path.join(cycRoot, 'Alpha', 'tag.txt'), 'utf-8')).toBe('ALPHA');
    expect(await fs.readFile(path.join(cycRoot, 'Beta', 'tag.txt'), 'utf-8')).toBe('BETA');
    expect(await fs.readFile(path.join(cycRoot, '01_Part', 'tag.txt'), 'utf-8')).toBe('ONE');
    expect(await fs.readFile(path.join(cycRoot, '02_Part', 'tag.txt'), 'utf-8')).toBe('TWO');

    const cycRedo = await redoHistoryTransaction(cycRes.transactionId);
    expect(cycRedo.reappliedCount).toBe(4);
    expect(cycRedo.failedCount).toBe(0);
    expect(await fs.readFile(path.join(cycRoot, 'Beta', 'tag.txt'), 'utf-8')).toBe('ALPHA');
    expect(await fs.readFile(path.join(cycRoot, 'Alpha', 'tag.txt'), 'utf-8')).toBe('BETA');
    expect(await fs.readFile(path.join(cycRoot, '02_Part', 'tag.txt'), 'utf-8')).toBe('ONE');
    expect(await fs.readFile(path.join(cycRoot, '03_Part', 'tag.txt'), 'utf-8')).toBe('TWO');

    // 4. Failed Undo (when moved file disappeared externally) must NOT flip tx.undone to true
    const goneRoot = path.join(tmpRoot, 'gone-undo');
    await fs.mkdir(goneRoot, { recursive: true });
    const goneFile = path.join(goneRoot, 'ephemeral.txt');
    await fs.writeFile(goneFile, 'TEMP', 'utf-8');
    const gonePlan = await buildFolderPlan(goneRoot, {
      mode: 'smart-category',
      includeSubfolders: false,
      prefixNumbers: false,
      groupRareExtensions: false,
    });
    const goneApply = await applyPlannedMoves({
      kind: 'folder',
      label: 'Gone Test',
      rootPath: goneRoot,
      moves: gonePlan.moves,
    });
    await fs.unlink(path.join(goneRoot, 'Belgeler', 'ephemeral.txt'));
    const goneUndo = await undoHistoryTransaction(goneApply.transactionId);
    expect(goneUndo.restoredCount).toBe(0);
    expect(goneUndo.failedCount).toBe(1);
    const txAfterFail = (await loadUserData()).history.find((h) => h.id === goneApply.transactionId)!;
    expect(txAfterFail.undone).toBe(false);

    // 5. UsageTracker adaptive background intervals & storageService UTF-8 BOM resilience
    usageTracker.setMode('background');
    expect(usageTracker.getCurrentIntervalMs()).toBe(45_000);
    usageTracker.setMode('window');
    expect(usageTracker.getCurrentIntervalMs()).toBe(20_000);
    usageTracker.boostActiveMode(10_000);
    expect(usageTracker.getCurrentIntervalMs()).toBe(10_000);
    usageTracker.setMode('background');
    expect(usageTracker.getCurrentIntervalMs()).toBe(45_000);

    const bomDir = path.join(tmpRoot, 'bom-state');
    await fs.mkdir(bomDir, { recursive: true });
    await fs.writeFile(
      path.join(bomDir, 'state.json'),
      `\uFEFF${JSON.stringify({ settings: { minimizeToTray: true } })}`,
      'utf-8'
    );
    setDataDir(bomDir);
    expect((await loadUserData()).settings.minimizeToTray).toBe(true);
  });
});
