import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeTurkishSearch } from '../src/utils/format';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../src/components/MarkdownNotes';
import {
  computeGroupSurfaceVisuals,
  DEFAULT_GROUP_APPEARANCE,
  DESKTOP_GROUP_STYLE_PRESETS,
  isNeutralGroupColor,
  resolveGroupAppearance,
  sanitizeGroupAppearancePatch,
  sortDesktopGroupItems,
} from '../shared/groupAppearance';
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
import { hasHealthSuggestions, isSystemComponentApp, matchAppToUsage } from '../shared/appHelpers';
import { DE_LOCALE } from '../src/i18n/locales/de';
import { ES_LOCALE } from '../src/i18n/locales/es';
import { FR_LOCALE } from '../src/i18n/locales/fr';
import { PT_LOCALE } from '../src/i18n/locales/pt';
import {
  isSupportedLanguage,
  SUPPORTED_LANGUAGES,
  type AppUsageSummary,
  type DesktopGroupWindow,
  type InstalledApp,
  type PcHealthSummary,
} from '../shared/types';

describe('Shared & Frontend Core Regression Suite', () => {
  it('normalizes Turkish characters safely for case-insensitive search', () => {
    expect(normalizeTurkishSearch('İSTANBUL Şehir Işık')).toBe('istanbul şehir ışık');
    expect(normalizeTurkishSearch('KAPSÜL')).toBe('kapsül');
  });

  it('prevents desktop group overlap, cascades stacked collapsed groups on expand, respects screen bounds, and snaps to 24px grid', () => {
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
      makeGroup('g2', 40, 40 + LAYOUT_HEADER_HEIGHT + 6, 320, 260, true),
      makeGroup('g3', 40, 82 + LAYOUT_HEADER_HEIGHT + 6, 320, 240, true),
    ];

    const expanded1 = resolveDesktopGroupReflow(
      stacked.map((g) => (g.id === 'g1' ? { ...g, collapsed: false } : g)),
      bounds,
      'g1'
    );
    assertZeroOverlapAndInBounds(expanded1, bounds);
    expect(expanded1[0].y).toBe(40);
    expect(expanded1[1].y).toBe(40 + 280 + 6);
    expect(expanded1[2].y).toBe(326 + LAYOUT_HEADER_HEIGHT + 6);

    const collapsedBack = resolveDesktopGroupReflow(
      expanded1.map((g) => (g.id === 'g1' ? { ...g, collapsed: true } : g)),
      bounds,
      'g1'
    );
    assertZeroOverlapAndInBounds(collapsedBack, bounds);
    expect(collapsedBack[0].y).toBe(40);
    expect(collapsedBack[1].y).toBe(82);
    expect(collapsedBack[2].y).toBe(124);

    // 2. Bottom screen boundary recovery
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
    expect(expandedBottom[2].y + LAYOUT_HEADER_HEIGHT).toBeLessThanOrEqual(bounds.height - LAYOUT_EDGE_MARGIN);
    expect(expandedBottom[0].y).toBeLessThan(820);

    const restoredBottom = resolveDesktopGroupReflow(
      expandedBottom.map((g) => (g.id === 'b1' ? { ...g, collapsed: true } : g)),
      bounds,
      'b1'
    );
    expect(restoredBottom[0].y).toBe(820);
    expect(restoredBottom[1].y).toBe(862);
    expect(restoredBottom[2].y).toBe(904);

    // 3. Extreme vertical overflow relocates cleanly
    const smallScreen = { width: 1366, height: 760 };
    const tallStack = [
      makeGroup('t1', 30, 30, 300, 260, false),
      makeGroup('t2', 30, 80, 300, 260, false),
      makeGroup('t3', 30, 130, 300, 260, false),
      makeGroup('t4', 30, 180, 300, 260, false),
    ];
    const resolvedTall = resolveDesktopGroupReflow(tallStack, smallScreen, 't1');
    assertZeroOverlapAndInBounds(resolvedTall, smallScreen);

    // 4. Live drag collision prevention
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

    // 5. Resize prevents horizontal overlap & pushes vertical neighbor
    const resizeSet = [
      makeGroup('r1', 40, 40, 300, 200, false),
      makeGroup('r2', 360, 40, 300, 200, false),
      makeGroup('r3', 40, 250, 300, 180, true),
    ];
    const resized = resolveGroupResize(resizeSet, 'r1', 460, 340, bounds, { gridSnap: false });
    expect(resized.width).toBeLessThanOrEqual(360 - LAYOUT_MIN_GAP - 40);
    assertZeroOverlapAndInBounds(resized.groups, bounds);
    expect(resized.groups.find((g) => g.id === 'r3')!.y).toBeGreaterThanOrEqual(40 + 340 + LAYOUT_MIN_GAP);

    // 6. Non-overlapping spawn coordinates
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

    // 7. 24px grid snapping
    expect(snapCoordinateToGrid(55)).toBe(LAYOUT_EDGE_MARGIN + 2 * LAYOUT_GRID_SIZE);
    expect(snapSizeToGrid(315, 220)).toBe(312);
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

  it('parses Markdown release notes blocks and blocks unsafe javascript: links', () => {
    const sample = [
      '## Kapsül v2.0.0-alpha',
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
    expect(blocks[0]).toEqual({ type: 'heading', level: 2, text: 'Kapsül v2.0.0-alpha' });
    expect(blocks[1]).toEqual({ type: 'heading', level: 3, text: 'Yenilikler (TR)' });
    expect(blocks[2].type === 'ul' ? blocks[2].items.length : 0).toBe(3);

    expect(parseInlineMarkdown('**24px Izgara:** `Alt` tuşu')).toEqual([
      { type: 'bold', value: '24px Izgara:' },
      { type: 'text', value: ' ' },
      { type: 'code', value: 'Alt' },
      { type: 'text', value: ' tuşu' },
    ]);

    expect(parseInlineMarkdown('[GitHub](https://github.com/suleymanibis/kapsul-desk)')).toEqual([
      { type: 'link', label: 'GitHub', url: 'https://github.com/suleymanibis/kapsul-desk' },
    ]);

    expect(parseInlineMarkdown('[XSS](javascript:alert(1))')).toEqual([{ type: 'text', value: 'XSS' }]);

    // ReDoS regression guard: unclosed markdown link with thousands of chars must complete in linear time
    const startedAt = performance.now();
    const evil = `[link](${'a'.repeat(5000)} `;
    expect(parseInlineMarkdown(evil)).toEqual([{ type: 'text', value: evil }]);
    expect(performance.now() - startedAt).toBeLessThan(250);
  });

  it('separates Windows system utilities, drivers, SDKs, and system UWP packages from everyday apps', () => {
    const mk = (overrides: Partial<InstalledApp>): InstalledApp => ({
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

    // Built-in system tools & System32 utilities
    expect(isSystemComponentApp(mk({ name: 'Administrative Tools', launchTarget: 'C:\\Windows\\System32\\control.exe' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Character Map', launchTarget: 'C:\\Windows\\System32\\charmap.exe' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Settings', launchTarget: 'ms-settings:' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Karakter Eşlem', launchTarget: '' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'dfrgui', installLocation: 'C:\\WINDOWS\\system32', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'LiveCaptions', installLocation: 'C:\\WINDOWS\\system32', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'RecoveryDrive', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Administrative Tools\\RecoveryDrive.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Steps Recorder', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Accessories\\Steps Recorder.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Windows PowerShell ISE 5.1', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Windows PowerShell\\Windows PowerShell ISE 5.1.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'GPUView', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Windows Kits\\Windows Performance Toolkit\\GPUView.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'x64 Native Tools Command Prompt for VS', launchTarget: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Visual Studio 2026\\Visual Studio Tools\\VC\\x64 Native Tools Command Prompt for VS.lnk', launchType: 'lnk' }))).toBe(true);
    expect(isSystemComponentApp(mk({ name: 'Developer PowerShell for VS' }))).toBe(true);

    // Drivers, SDKs, runtimes, anti-cheat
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

    // Everyday user apps must remain visible
    expect(isSystemComponentApp(mk({ name: 'Visual Studio Code', launchTarget: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Spotify', launchTarget: 'C:\\Users\\Dev\\AppData\\Roaming\\Spotify\\Spotify.exe' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'NVIDIA App 11.0.9.585', publisher: 'NVIDIA Corporation' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Visual Studio Community 2026', publisher: 'Microsoft Corporation' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Google Chrome', publisher: 'Google LLC' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Discord', publisher: 'Discord Inc.' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'Node.js', publisher: 'Node.js Foundation', launchTarget: 'C:\\Program Files\\nodejs\\node.exe' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'PostgreSQL 18', publisher: 'PostgreSQL Global Development Group' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'ChatGPT', launchType: 'uwp', launchTarget: 'OpenAI.Codex_2p2nqsd0c76g0!App' }))).toBe(false);
    expect(isSystemComponentApp(mk({ name: 'MSI Center', launchType: 'uwp', launchTarget: '9426MICRO-STARINTERNATION.MSICenter_kzh8wxbdkxb8p!App' }))).toBe(false);

    // Real usage matching + health suggestion helper
    const usageItems: AppUsageSummary[] = [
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
    expect(
      matchAppToUsage(
        mk({
          name: 'Visual Studio Code',
          launchTarget: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
          installLocation: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code',
        }),
        usageItems
      )?.key
    ).toBe('visual-studio-code');
    expect(
      matchAppToUsage(
        mk({
          name: 'Microsoft Visual Studio Code (User)',
          launchTarget: 'C:\\Users\\Dev\\Start Menu\\VSCode.lnk',
          iconPath: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe,0',
        }),
        usageItems
      )?.key
    ).toBe('visual-studio-code');
    expect(
      matchAppToUsage(
        mk({ id: 'untracked', name: 'Blender', launchTarget: 'C:\\Blender\\blender.exe', installLocation: 'C:\\Blender' }),
        usageItems
      )
    ).toBeNull();

    const emptySummary: PcHealthSummary = {
      status: 'good',
      unusedHeavyApps: [],
      unusedHeavyTotalBytes: 0,
      highImpactStartupApps: [],
      pendingJunkBytes: 0,
      pendingJunkFiles: 0,
      lastJunkCleanedAt: null,
      computedAt: '2026-12-12T10:00:00.000Z',
    };
    expect(hasHealthSuggestions(emptySummary)).toBe(false);
    expect(hasHealthSuggestions({ ...emptySummary, pendingJunkBytes: 600 * 1024 * 1024 })).toBe(true);
  });

  it('sanitizes, resolves, and sorts Desktop Group appearance settings accurately', () => {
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

    const invalid = sanitizeGroupAppearancePatch({
      surfaceTheme: 'neon' as unknown as 'dark',
      borderStyle: 'rainbow' as unknown as 'subtle',
      labelLines: 9 as unknown as 2,
      sortOrder: 'random' as unknown as 'manual',
    });
    expect(invalid).toEqual({});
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
    expect(sortDesktopGroupItems(sampleItems, 'name-asc', 'en-US').map((i) => i.id)).toEqual(['2', '3', '1']);
    expect(sortDesktopGroupItems(sampleItems, 'name-desc', 'en-US').map((i) => i.id)).toEqual(['2', '1', '3']);
    expect(sortDesktopGroupItems(sampleItems, 'type', 'en-US').map((i) => i.id)).toEqual(['2', '3', '1']);
    expect(sortDesktopGroupItems(sampleItems, 'recent', 'en-US').map((i) => i.id)).toEqual(['3', '2', '1']);
  });

  it('keeps all 6 locale bundles complete and aligned', () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['tr', 'en', 'de', 'es', 'fr', 'pt']);
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(isSupportedLanguage(lang)).toBe(true);
    }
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
      // Microsoft Store Policy 10.2.5: Store update description must never advertise GitHub Releases
      expect(bundle.strings.secUpdatesDescStore.toLowerCase()).not.toContain('github');
    }
  });

  it('verifies hybrid DIB+PNG src-tauri/icons/icon.ico and Tauri v2 / CI packaging metadata', async () => {
    const repoRoot = path.resolve(__dirname, '..');
    const icoBuf = await fs.readFile(path.join(repoRoot, 'src-tauri', 'icons', 'icon.ico'));
    const count = icoBuf.readUInt16LE(4);
    expect(count).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < count; i++) {
      const entryOffset = 6 + i * 16;
      const width = icoBuf[entryOffset] === 0 ? 256 : icoBuf[entryOffset];
      const dataOffset = icoBuf.readUInt32LE(entryOffset + 12);
      const magic = icoBuf.readUInt32LE(dataOffset);
      if (width === 256) {
        expect(magic).toBe(0x474e5089); // PNG header
      } else {
        expect(magic).toBe(40); // BITMAPINFOHEADER
      }
    }

    const tauriConf = JSON.parse(
      await fs.readFile(path.join(repoRoot, 'src-tauri', 'tauri.conf.json'), 'utf-8')
    ) as {
      version: string;
      identifier: string;
      app?: { security?: { csp?: string | null } };
      bundle?: {
        windows?: {
          webviewInstallMode?: { type?: string };
          nsis?: { displayLanguageSelector?: boolean; languages?: string[] };
        };
      };
    };
    const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, 'package.json'), 'utf-8')) as {
      version: string;
      devDependencies?: Record<string, string>;
    };
    const cargoToml = await fs.readFile(path.join(repoRoot, 'Cargo.toml'), 'utf-8');
    const cargoVerMatch = cargoToml.match(/\[workspace\.package\][\s\S]*?version\s*=\s*"([^"]+)"/);

    expect(tauriConf.identifier).toBe('com.kapsul.desk');
    expect(tauriConf.version).toBe(pkg.version);
    expect(cargoVerMatch?.[1]).toBe(pkg.version);
    expect(tauriConf.app?.security?.csp).toContain("script-src 'self'");
    expect(tauriConf.bundle?.windows?.webviewInstallMode?.type).toBe('downloadBootstrapper');

    const cap = JSON.parse(
      await fs.readFile(path.join(repoRoot, 'src-tauri', 'capabilities', 'default.json'), 'utf-8')
    ) as { permissions?: string[] };
    expect(cap.permissions).toContain('core:window:allow-start-dragging');
    expect(tauriConf.bundle?.windows?.nsis?.displayLanguageSelector).toBe(true);
    expect(tauriConf.bundle?.windows?.nsis?.languages).toEqual([
      'English',
      'Turkish',
      'German',
      'Spanish',
      'French',
      'PortugueseBR',
    ]);
    expect(pkg.devDependencies?.electron).toBeUndefined();
    expect(pkg.devDependencies?.['electron-builder']).toBeUndefined();

    const ciYaml = await fs.readFile(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf-8');
    expect(ciYaml).toMatch(/runs-on:\s*windows-latest/);
    expect(ciYaml).toContain('npm test');
    expect(ciYaml).toContain('cargo clippy');
    expect(ciYaml).toContain('cargo test');
    expect(ciYaml).not.toContain('dist-electron');
  });

  it('computes cohesive group surface visuals for neutral, dark, light, and full-tinted colors', () => {
    expect(isNeutralGroupColor('#e4e4e7')).toBe(true);
    expect(isNeutralGroupColor('#41c8ff')).toBe(false);

    const neutralDark = computeGroupSurfaceVisuals('#e4e4e7', 0.72, DEFAULT_GROUP_APPEARANCE);
    expect(neutralDark.isNeutralColor).toBe(true);
    expect(neutralDark.useLightForegroundTheme).toBe(false);
    expect(neutralDark.nonBlurBg).toContain('rgba(10, 11, 14');

    const cyanDark = computeGroupSurfaceVisuals('#41c8ff', 0.72, DEFAULT_GROUP_APPEARANCE);
    expect(cyanDark.isNeutralColor).toBe(false);
    expect(cyanDark.headerBarBg).toContain('65, 200, 255');
    expect(cyanDark.nonBlurBg).toContain('linear-gradient');
    expect(cyanDark.blurTintBg).toContain('linear-gradient');
    expect(cyanDark.borderColor).toContain('65, 200, 255');
    expect(cyanDark.useLightForegroundTheme).toBe(false);

    const cyanLight = computeGroupSurfaceVisuals('#41c8ff', 0.72, {
      ...DEFAULT_GROUP_APPEARANCE,
      surfaceTheme: 'light',
    });
    expect(cyanLight.useLightForegroundTheme).toBe(true);
    expect(cyanLight.headerBarBg).toContain('65, 200, 255');
    expect(cyanLight.nonBlurBg).toContain('linear-gradient');

    const brightYellowTinted = computeGroupSurfaceVisuals('#fde047', 0.85, {
      ...DEFAULT_GROUP_APPEARANCE,
      surfaceTheme: 'tinted',
    });
    expect(brightYellowTinted.useLightForegroundTheme).toBe(true);
  });

  it('derives strictly monotonic 4-part APPX versions for stable and prerelease builds', async () => {
    const { deriveAppx4PartVersion } = await import('../scripts/store-publish.mjs');
    expect(deriveAppx4PartVersion('2.1.2')).toBe('2.1.2.0');
    expect(deriveAppx4PartVersion('v2.1.2-alpha.1')).toBe('2.1.1.9001');
    expect(deriveAppx4PartVersion('2.1.0-beta.2')).toBe('2.0.999.9102');
    expect(deriveAppx4PartVersion('2.1.2-rc.1')).toBe('2.1.1.9201');
    expect(deriveAppx4PartVersion('2.1.2.0')).toBe('2.1.2.0');
  });
});
