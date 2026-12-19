import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  isProtectedPath,
  isSafeRegexPattern,
  matchesWhitelist,
} from '../electron/services/cleaner/cleanerSafety';
import {
  executeIniPrune,
  executeJsonPrune,
} from '../electron/services/cleaner/cleanerActions';
import { loadCustomCleanerRules } from '../electron/services/cleaner/cleanerDefinitions';
import { matchesCustomFolderRule } from '../electron/services/folderOrganizer';
import { applyPlannedMoves, undoHistoryTransaction } from '../electron/services/moveExecutor';
import {
  DEFAULT_SETTINGS,
  loadUserData,
  saveUserData,
  setDataDir,
  updateAppSettings,
} from '../electron/services/storageService';
import {
  createDesktopGroup,
  updateWeatherConfigInDesktopGroup,
} from '../electron/services/desktopGroupManager';
import {
  clearWeatherCaches,
  fetchWeatherForConfig,
} from '../electron/services/weatherService';
import {
  AppUpdaterService,
  MICROSOFT_STORE_WEB_URL,
} from '../electron/services/appUpdater';

/** Simple deterministic Mulberry32 PRNG so fuzz tests are reproducible across CI runs. */
function makePrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEnospcError(): NodeJS.ErrnoException {
  const err = new Error('ENOSPC: no space left on device, write') as NodeJS.ErrnoException;
  err.code = 'ENOSPC';
  return err;
}

function makeExdevError(): NodeJS.ErrnoException {
  const err = new Error('EXDEV: cross-device link not permitted') as NodeJS.ErrnoException;
  err.code = 'EXDEV';
  return err;
}

async function holdExclusiveWindowsFileLock(filePath: string): Promise<{ release: () => Promise<void> }> {
  const script = `
$fs = [System.IO.File]::Open($env:KAPSUL_LOCK_TARGET, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
[Console]::Out.WriteLine('LOCKED')
[Console]::Out.Flush()
[void][Console]::In.ReadLine()
$fs.Close()
`;
  const child: ChildProcess = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, KAPSUL_LOCK_TARGET: filePath },
    }
  );

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out acquiring Windows file lock')), 8000);
    let buf = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf-8');
      if (buf.includes('LOCKED')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', (code) => {
      if (!buf.includes('LOCKED')) {
        clearTimeout(timer);
        reject(new Error(`Lock helper exited early with code ${code}`));
      }
    });
  });

  return {
    release: async () => {
      await new Promise<void>((resolve) => {
        const killTimer = setTimeout(() => {
          try {
            child.kill();
          } catch {
            // ignore
          }
          resolve();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(killTimer);
          resolve();
        });
        try {
          child.stdin?.write('\n');
          child.stdin?.end();
        } catch {
          child.kill();
        }
      });
    },
  };
}

describe('Adversarial Fuzz, Rollback, Privacy Consent & Store Policy Suite', () => {
  let tmpRoot: string;
  let stateDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-adv-'));
    stateDir = path.join(tmpRoot, '_state');
    await fs.mkdir(stateDir, { recursive: true });
    setDataDir(stateDir);
    clearWeatherCaches();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  it('fuzz-tests malformed glob, regex, and JSON rules with randomized inputs without hanging, throwing, or polluting prototypes', async () => {
    const rand = makePrng(0x20261918);
    const regexTokens = [
      '(', ')', '[', ']', '{', '}', '*', '+', '?', '\\', '.', '^', '$', '|',
      'a', '0', '1', '\\1', '\\d', '.*', '.+', '(a+)+', '([a-z]+)*', '\0', '🚀', '/',
    ];
    const globTokens = [
      '*', '?', '**', '***', '../', '..\\', '\\\\?\\', 'C:\\Windows\\', '\0',
      'foo', 'bar.tmp', '[a-z]', '(', ')', 'CON', 'NUL', '🔥', ' ',
    ];

    const sampleFile = {
      name: 'a'.repeat(32) + '_invoice_2026.pdf',
      ext: 'pdf',
      sizeBytes: 2048,
      mtimeMs: Date.now(),
    };

    const startMs = Date.now();
    for (let i = 0; i < 250; i++) {
      // Build random malformed regex pattern
      const rLen = 1 + Math.floor(rand() * 24);
      let rawRegex = '';
      for (let j = 0; j < rLen; j++) {
        rawRegex += regexTokens[Math.floor(rand() * regexTokens.length)];
      }
      const safe = isSafeRegexPattern(rawRegex);
      expect(typeof safe).toBe('boolean');

      // Exercise custom folder rule matcher with both /regex/ and glob styles
      const regexWrapped = `/${rawRegex}/${rand() > 0.7 ? 'gi' : ''}`;
      const rMatch = matchesCustomFolderRule(sampleFile, {
        id: `fuzz-r-${i}`,
        enabled: true,
        folderName: 'FuzzBucket',
        extensions: [],
        namePattern: regexWrapped,
      });
      expect(typeof rMatch).toBe('boolean');

      // Build random malformed glob pattern
      const gLen = 1 + Math.floor(rand() * 20);
      let rawGlob = '';
      for (let j = 0; j < gLen; j++) {
        rawGlob += globTokens[Math.floor(rand() * globTokens.length)];
      }
      const gMatch = matchesCustomFolderRule(sampleFile, {
        id: `fuzz-g-${i}`,
        enabled: true,
        folderName: 'FuzzGlob',
        extensions: [],
        namePattern: rawGlob,
      });
      expect(typeof gMatch).toBe('boolean');

      const wlMatch = matchesWhitelist('C:\\Temp\\sample_file.log', [rawGlob]);
      expect(typeof wlMatch).toBe('boolean');
    }
    // Total fuzz execution across 250 adversarial patterns must stay well under 1s (no ReDoS)
    expect(Date.now() - startMs).toBeLessThan(1500);

    // Fuzz malformed / adversarial JSON cleaner rule files
    const jsonDir = path.join(tmpRoot, 'fuzz-json');
    await fs.mkdir(jsonDir, { recursive: true });
    const malformedPayloads = [
      '',
      '   ',
      '{',
      '[{"path": ',
      'null',
      '12345',
      'true',
      '"hello"',
      '{"__proto__":{"polluted":true}}',
      JSON.stringify([
        null,
        42,
        'str',
        { search: 'walk.files', command: 'delete', path: 'C:\\Windows\\win.ini' },
        { search: 'walk.files', command: 'delete', path: 'C:\\Windows\\System32\\..\\win.ini' },
        { search: 'file', command: 'json-prune', path: path.join(tmpRoot, 'x.json'), jsonKeys: ['__proto__.x', 'constructor.prototype.y', 123] },
        { search: 'glob', command: 'delete', path: tmpRoot, globPattern: '*'.repeat(400) },
        { search: 'walk.files', command: 'delete', path: tmpRoot, regex: '(a+)+$' },
        { search: 'unknown', command: 'delete', path: tmpRoot },
      ]),
    ];

    for (let i = 0; i < malformedPayloads.length; i++) {
      await fs.writeFile(path.join(jsonDir, `fuzz-${i}.json`), malformedPayloads[i], 'utf-8');
    }
    const loaded = await loadCustomCleanerRules(jsonDir);
    expect(loaded.loadedCount).toBe(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Verify default-deny C:\Windows protection blocks win.ini and root files, while allowing inside Temp\
    expect(isProtectedPath('C:\\Windows\\win.ini')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\regedit.exe')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\Temp')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\Temp\\old-cache.tmp')).toBe(false);
    expect(isProtectedPath('C:\\Windows\\Logs\\CBS\\CBS.log')).toBe(false);
  });

  it('recovers partial move/undo state cleanly after locked-file interruption and simulated mid-batch power loss', async () => {
    const sandbox = path.join(tmpRoot, 'rollback-lock');
    await fs.mkdir(sandbox, { recursive: true });

    const f1 = path.join(sandbox, 'one.txt');
    const f2 = path.join(sandbox, 'two.txt');
    const f3 = path.join(sandbox, 'three.txt');
    await fs.writeFile(f1, 'CONTENT_ONE', 'utf-8');
    await fs.writeFile(f2, 'CONTENT_TWO', 'utf-8');
    await fs.writeFile(f3, 'CONTENT_THREE', 'utf-8');

    const destDir = path.join(sandbox, 'Sorted');
    const applied = await applyPlannedMoves({
      kind: 'folder',
      label: 'Partial Lock Rollback Test',
      rootPath: sandbox,
      moves: [f1, f2, f3].map((src, idx) => ({
        id: `m-${idx}`,
        sourcePath: src,
        targetDir: destDir,
        targetPath: path.join(destDir, path.basename(src)),
        fileName: path.basename(src),
        bucket: 'Sorted',
        sizeBytes: 12,
        isDirectory: false,
        reason: 'test',
        enabled: true,
      })),
    });
    expect(applied.movedCount).toBe(3);

    // 1. Lock file #2 at destination to simulate mid-undo interruption by an open process
    const movedF2 = path.join(destDir, 'two.txt');
    const lock = await holdExclusiveWindowsFileLock(movedF2);
    try {
      const partialUndo = await undoHistoryTransaction(applied.transactionId);
      expect(partialUndo.restoredCount).toBe(2);
      expect(partialUndo.failedCount).toBe(1);

      // Partial failure must keep tx.undone = false so recovery retry is possible
      const txMid = (await loadUserData()).history.find((h) => h.id === applied.transactionId)!;
      expect(txMid.undone).toBe(false);
      expect(await fs.readFile(f1, 'utf-8')).toBe('CONTENT_ONE');
      expect(await fs.readFile(f3, 'utf-8')).toBe('CONTENT_THREE');
      // Locked file still sits untouched at destination (cannot be opened for read while FileShare.None is held)
      expect((await fs.stat(movedF2)).isFile()).toBe(true);
    } finally {
      await lock.release();
    }

    // 2. Retry undo after lock release: idempotently skips already-restored files #1 & #3 and finishes #2
    const retryUndo = await undoHistoryTransaction(applied.transactionId);
    expect(retryUndo.failedCount).toBe(0);
    expect(retryUndo.restoredCount).toBe(3);
    const txDone = (await loadUserData()).history.find((h) => h.id === applied.transactionId)!;
    expect(txDone.undone).toBe(true);
    expect(await fs.readFile(f1, 'utf-8')).toBe('CONTENT_ONE');
    expect(await fs.readFile(f2, 'utf-8')).toBe('CONTENT_TWO');
    expect(await fs.readFile(f3, 'utf-8')).toBe('CONTENT_THREE');
    await expect(fs.access(destDir)).rejects.toThrow();

    // 3. Simulated power loss mid-undo: leave an orphaned state.*.tmp file and half-moved files on disk
    await fs.writeFile(path.join(stateDir, 'state.deadbeef.tmp'), '{"corrupt":', 'utf-8');
    const powerSandbox = path.join(tmpRoot, 'power-loss');
    await fs.mkdir(powerSandbox, { recursive: true });
    const p1 = path.join(powerSandbox, 'a.txt');
    const p2 = path.join(powerSandbox, 'b.txt');
    await fs.writeFile(p1, 'ALPHA', 'utf-8');
    await fs.writeFile(p2, 'BETA', 'utf-8');

    const pDest = path.join(powerSandbox, 'Docs');
    const pApply = await applyPlannedMoves({
      kind: 'folder',
      label: 'Power Loss Test',
      rootPath: powerSandbox,
      moves: [p1, p2].map((src, idx) => ({
        id: `p-${idx}`,
        sourcePath: src,
        targetDir: pDest,
        targetPath: path.join(pDest, path.basename(src)),
        fileName: path.basename(src),
        bucket: 'Docs',
        sizeBytes: 5,
        isDirectory: false,
        reason: 'test',
        enabled: true,
      })),
    });

    // Simulate power loss after p1 moved back to original location before state.json was updated
    await fs.rename(path.join(pDest, 'a.txt'), p1);
    const recovered = await undoHistoryTransaction(pApply.transactionId);
    expect(recovered.failedCount).toBe(0);
    expect(recovered.restoredCount).toBe(2);
    expect(await fs.readFile(p1, 'utf-8')).toBe('ALPHA');
    expect(await fs.readFile(p2, 'utf-8')).toBe('BETA');
    await expect(fs.access(pDest)).rejects.toThrow();
  });

  it('rolls back partial state on full-disk (ENOSPC) failures across state persistence, moveExecutor, and cleaner pruners', async () => {
    // 1. ENOSPC during saveUserData leaves previous state.json intact and cleans temp file
    await updateAppSettings({ language: 'de' });
    const origWriteFile = fs.writeFile.bind(fs);

    const writeSpy1 = vi.spyOn(fs, 'writeFile').mockImplementation(async (file, data, opts) => {
      if (typeof file === 'string' && file.includes('state.') && file.endsWith('.tmp')) {
        throw makeEnospcError();
      }
      return origWriteFile(file, data, opts);
    });
    const current = await loadUserData();
    await expect(saveUserData({ ...current, settings: { ...current.settings, language: 'fr' } })).rejects.toThrow(/ENOSPC/);
    writeSpy1.mockRestore();

    expect((await loadUserData()).settings.language).toBe('de');
    const stateFiles = await fs.readdir(stateDir);
    expect(stateFiles.some((f) => f.endsWith('.tmp'))).toBe(false);

    // 2. ENOSPC when applyPlannedMoves persists history rolls back ALL moved files & empty target dirs
    const diskBox = path.join(tmpRoot, 'enospc-move');
    await fs.mkdir(diskBox, { recursive: true });
    const mFile = path.join(diskBox, 'report.txt');
    await fs.writeFile(mFile, 'IMPORTANT_REPORT', 'utf-8');
    const mDest = path.join(diskBox, 'Archive');

    const writeSpy2 = vi.spyOn(fs, 'writeFile').mockImplementation(async (file, data, opts) => {
      if (typeof file === 'string' && file.includes('state.') && file.endsWith('.tmp')) {
        throw makeEnospcError();
      }
      return origWriteFile(file, data, opts);
    });

    await expect(
      applyPlannedMoves({
        kind: 'folder',
        label: 'ENOSPC Rollback Move',
        rootPath: diskBox,
        moves: [
          {
            id: 'enospc-1',
            sourcePath: mFile,
            targetDir: mDest,
            targetPath: path.join(mDest, 'report.txt'),
            fileName: 'report.txt',
            bucket: 'Archive',
            sizeBytes: 16,
            isDirectory: false,
            reason: 'test',
            enabled: true,
          },
        ],
      })
    ).rejects.toThrow(/ENOSPC/);
    writeSpy2.mockRestore();

    expect(await fs.readFile(mFile, 'utf-8')).toBe('IMPORTANT_REPORT');
    await expect(fs.access(mDest)).rejects.toThrow();

    // 3. ENOSPC during EXDEV cross-device fallback copy cleans up partial target file
    const exdevBox = path.join(tmpRoot, 'exdev-enospc');
    await fs.mkdir(exdevBox, { recursive: true });
    const srcEx = path.join(exdevBox, 'big.bin');
    await fs.writeFile(srcEx, 'FULL_PAYLOAD_DATA', 'utf-8');
    const dstExDir = path.join(exdevBox, 'OtherVol');

    const renameSpy = vi.spyOn(fs, 'rename').mockRejectedValueOnce(makeExdevError());
    const cpSpy = vi.spyOn(fs, 'cp').mockImplementationOnce(async (_src, dest) => {
      if (typeof dest === 'string') {
        await origWriteFile(dest, 'PARTIAL_', 'utf-8');
      }
      throw makeEnospcError();
    });

    const exRes = await applyPlannedMoves({
      kind: 'folder',
      label: 'EXDEV ENOSPC Test',
      rootPath: exdevBox,
      moves: [
        {
          id: 'ex-1',
          sourcePath: srcEx,
          targetDir: dstExDir,
          targetPath: path.join(dstExDir, 'big.bin'),
          fileName: 'big.bin',
          bucket: 'OtherVol',
          sizeBytes: 17,
          isDirectory: false,
          reason: 'test',
          enabled: true,
        },
      ],
    });
    renameSpy.mockRestore();
    cpSpy.mockRestore();

    expect(exRes.movedCount).toBe(0);
    expect(exRes.failedCount).toBe(1);
    expect(await fs.readFile(srcEx, 'utf-8')).toBe('FULL_PAYLOAD_DATA');
    await expect(fs.access(path.join(dstExDir, 'big.bin'))).rejects.toThrow();

    // 4. ENOSPC during executeJsonPrune and executeIniPrune leaves originals intact with zero .tmp leaks
    const pruneBox = path.join(tmpRoot, 'enospc-prune');
    await fs.mkdir(pruneBox, { recursive: true });
    const jsonFile = path.join(pruneBox, 'prefs.json');
    const iniFile = path.join(pruneBox, 'app.ini');
    const origJson = JSON.stringify({ keep: 'yes', recent: ['a', 'b'] });
    const origIni = '[General]\nkeep=1\n[Recent]\nfile1=a\n';
    await fs.writeFile(jsonFile, origJson, 'utf-8');
    await fs.writeFile(iniFile, origIni, 'utf-8');

    const writeSpy3 = vi.spyOn(fs, 'writeFile').mockRejectedValue(makeEnospcError());
    const jRes = await executeJsonPrune(jsonFile, ['recent']);
    const iRes = await executeIniPrune(iniFile, 'Recent');
    writeSpy3.mockRestore();

    expect(jRes.ok).toBe(false);
    expect(iRes.ok).toBe(false);
    expect(await fs.readFile(jsonFile, 'utf-8')).toBe(origJson);
    expect(await fs.readFile(iniFile, 'utf-8')).toBe(origIni);
    const pruneEntries = await fs.readdir(pruneBox);
    expect(pruneEntries.some((f) => f.endsWith('.tmp'))).toBe(false);
  });

  it('defaults weather to manual city selection and blocks IP geolocation without explicit user consent', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Newly created weather group defaults to manual mode with autoLocationConsent = false
    const created = await createDesktopGroup({
      kind: 'weather',
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      lang: 'en',
    });
    expect(created.group.weatherConfig?.mode).toBe('manual');
    expect(created.group.weatherConfig?.autoLocationConsent).toBe(false);

    // Manual mode with empty city must NOT leak IP to ipwho.is / geojs.io
    await expect(
      fetchWeatherForConfig({ mode: 'manual', city: '', unit: 'c' }, { lang: 'en' })
    ).rejects.toThrow(/city/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Auto mode without explicit consent must be blocked with zero network requests
    await expect(
      fetchWeatherForConfig({ mode: 'auto', autoLocationConsent: false, city: '', unit: 'c' }, { lang: 'en' })
    ).rejects.toThrow(/consent/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    // updateWeatherConfigInDesktopGroup refuses mode:'auto' without autoLocationConsent:true
    const denied = await updateWeatherConfigInDesktopGroup(created.group.id, { mode: 'auto' });
    const deniedCfg = denied.find((g) => g.id === created.group.id)?.weatherConfig;
    expect(deniedCfg?.mode).toBe('manual');
    expect(deniedCfg?.autoLocationConsent).toBe(false);

    // Explicit consent enables auto mode, and switching back to manual revokes consent
    const approved = await updateWeatherConfigInDesktopGroup(created.group.id, {
      mode: 'auto',
      autoLocationConsent: true,
    });
    expect(approved.find((g) => g.id === created.group.id)?.weatherConfig).toMatchObject({
      mode: 'auto',
      autoLocationConsent: true,
    });

    const reverted = await updateWeatherConfigInDesktopGroup(created.group.id, {
      mode: 'manual',
      city: 'Berlin',
      latitude: 52.52,
      longitude: 13.405,
    });
    expect(reverted.find((g) => g.id === created.group.id)?.weatherConfig).toMatchObject({
      mode: 'manual',
      autoLocationConsent: false,
      city: 'Berlin',
    });
  });

  it('enforces zero-telemetry first-run defaults, English wizard default, and Microsoft Store Policy 10.2.5 notify-only updater', async () => {
    // 1. Fresh install defaults: English language, autoCheckUpdates OFF, updateCheckPrompted OFF
    expect(DEFAULT_SETTINGS.language).toBe('en');
    expect(DEFAULT_SETTINGS.autoCheckUpdates).toBe(false);
    expect(DEFAULT_SETTINGS.updateCheckPrompted).toBe(false);

    const freshData = await loadUserData();
    expect(freshData.settings.language).toBe('en');
    expect(freshData.settings.autoCheckUpdates).toBe(false);
    expect(freshData.settings.updateCheckPrompted).toBe(false);

    // Existing user migration: completed onboarding without updateCheckPrompted field is treated as already prompted
    await fs.writeFile(
      path.join(stateDir, 'state.json'),
      JSON.stringify({ settings: { language: 'tr', autoCheckUpdates: true, onboardingCompleted: true } }),
      'utf-8'
    );
    const migrated = await loadUserData();
    expect(migrated.settings.language).toBe('tr');
    expect(migrated.settings.autoCheckUpdates).toBe(true);
    expect(migrated.settings.updateCheckPrompted).toBe(true);

    // 2. Microsoft Store Policy 10.2.5: notify-only, never download/install, never advertise GitHub fallback when Store catalog unreachable
    const server = http.createServer((req, res) => {
      if (req.url === '/github-latest') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            tag_name: 'v2.0.0',
            name: 'Kapsul v2.0.0',
            body: 'Release notes',
            html_url: 'https://github.com/suleymanibis/kapsul-desk/releases/tag/v2.0.0',
            assets: [
              {
                name: 'Kapsul-Setup-2.0.0.exe',
                browser_download_url: 'https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.0/Kapsul-Setup-2.0.0.exe',
                size: 50_000_000,
              },
            ],
          })
        );
        return;
      }
      if (req.url === '/store-down') {
        res.writeHead(503);
        res.end('Unavailable');
        return;
      }
      if (req.url === '/store-live') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            Products: [
              {
                LastModifiedDate: '2026-12-19T00:00:00Z',
                DisplaySkuAvailabilities: [
                  {
                    Sku: {
                      Properties: {
                        Packages: [{ PackageFullName: 'SuleymanIbis.Kapsl_2.0.0.0_x64__g56vcdrqkbqn8' }],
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
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const storeSvc = new AppUpdaterService();
      storeSvc.init({
        currentVersion: '1.9.18',
        skippedVersion: null,
        installModeOverride: 'store',
        onQuitForInstall: () => {},
      });

      // Store catalog unreachable must NOT fall back to advertising GitHub release as available
      const silentDown = await storeSvc.checkForUpdates({
        silent: true,
        apiUrl: `http://127.0.0.1:${port}/github-latest`,
        storeCatalogUrl: `http://127.0.0.1:${port}/store-down`,
      });
      expect(silentDown.status).toBe('idle');
      expect(silentDown.release).toBeNull();

      // Store catalog live -> notify-only with MICROSOFT_STORE_WEB_URL and zero downloadable asset
      const live = await storeSvc.checkForUpdates({
        silent: false,
        apiUrl: `http://127.0.0.1:${port}/github-latest`,
        storeCatalogUrl: `http://127.0.0.1:${port}/store-live`,
      });
      expect(live.status).toBe('available');
      expect(live.release?.downloadUrl).toBeNull();
      expect(live.release?.assetName).toBeNull();
      expect(live.release?.releaseUrl).toBe(MICROSOFT_STORE_WEB_URL);

      // downloadUpdate and installUpdate are strictly blocked in Store mode
      const dlRes = await storeSvc.downloadUpdate();
      expect(dlRes.status).toBe('available');
      expect(dlRes.downloadedPath).toBeNull();
      const instRes = await storeSvc.installUpdate();
      expect(instRes.ok).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 3. Verify CI runs on windows-latest and NSIS installer configures English-default 6-language selector
    const repoRoot = path.resolve(__dirname, '..');
    const ciYaml = await fs.readFile(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf-8');
    expect(ciYaml).toMatch(/runs-on:\s*windows-latest/);
    expect(ciYaml).toContain('npm test');

    const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, 'package.json'), 'utf-8')) as {
      build?: { nsis?: { displayLanguageSelector?: boolean; installerLanguages?: string[]; include?: string } };
    };
    // displayLanguageSelector must stay unset/false so electron-builder does not emit an unguarded
    // second MUI_LANGDLL_DISPLAY on UAC elevation; build/installer.nsh displays it once on the outer instance.
    expect(pkg.build?.nsis?.displayLanguageSelector).not.toBe(true);
    expect(pkg.build?.nsis?.installerLanguages).toEqual(['en_US', 'tr_TR', 'de_DE', 'es_ES', 'fr_FR', 'pt_BR']);
    expect(pkg.build?.nsis?.include).toBe('build/installer.nsh');

    const nsh = await fs.readFile(path.join(repoRoot, 'build', 'installer.nsh'), 'utf-8');
    expect(nsh).toContain('StrCpy $LANGUAGE ${LANG_ENGLISH}');
    expect(nsh).toContain('${UAC_IsInnerInstance}');
    expect(nsh).toContain('MUI_LANGDLL_DISPLAY');
  });

  it('resumes interrupted downloads via HTTP Range (terminated) and recovers from transient HTTP 404 via metadata refresh', async () => {
    const cryptoMod = await import('node:crypto');
    // Build a deterministic fake MZ payload (128 KB)
    const payload = Buffer.alloc(128 * 1024, 0x41);
    payload[0] = 0x4d; // 'M'
    payload[1] = 0x5a; // 'Z'
    const expectedSha = cryptoMod.createHash('sha256').update(payload).digest('hex');

    let dropAttempts = 0;
    let rangeHeaderSeen: string | null = null;
    let notFoundAttempts = 0;

    const server = http.createServer((req, res) => {
      if (req.url === '/drop-then-resume.exe') {
        dropAttempts++;
        const range = typeof req.headers.range === 'string' ? req.headers.range : null;
        if (dropAttempts === 1) {
          // Send first 32 KB then abruptly drop TCP socket to trigger `terminated`
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(payload.length),
          });
          res.write(payload.subarray(0, 32 * 1024), () => {
            res.socket?.destroy();
          });
          return;
        }
        rangeHeaderSeen = range;
        const m = range ? /^bytes=(\d+)-$/i.exec(range) : null;
        const start = m ? Number(m[1]) : 0;
        const slice = payload.subarray(start);
        res.writeHead(start > 0 ? 206 : 200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(slice.length),
          ...(start > 0
            ? { 'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}` }
            : {}),
        });
        res.end(slice);
        return;
      }

      if (req.url === '/stale-404.exe') {
        notFoundAttempts++;
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      if (req.url === '/fresh-after-404.exe') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(payload.length),
        });
        res.end(payload);
        return;
      }

      if (req.url === '/github-refresh') {
        const addr = server.address();
        const p = typeof addr === 'object' && addr ? addr.port : 0;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            tag_name: 'v9.9.9',
            name: 'Kapsul v9.9.9',
            body: 'Fresh notes',
            assets: [
              {
                name: 'Kapsul-Setup-9.9.9-fresh.exe',
                browser_download_url: `http://127.0.0.1:${p}/fresh-after-404.exe`,
                size: payload.length,
              },
            ],
          })
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const createdFiles: string[] = [];
    try {
      // 1. Mid-stream TCP drop (`terminated`) -> resumes via Range and verifies SHA-256
      const svc1 = new AppUpdaterService();
      svc1.init({
        currentVersion: '1.9.18',
        skippedVersion: null,
        installModeOverride: 'installer',
        onQuitForInstall: () => {},
      });
      (svc1 as unknown as { state: Record<string, unknown> }).state.status = 'available';
      (svc1 as unknown as { state: Record<string, unknown> }).state.release = {
        version: '9.9.8',
        tagName: 'v9.9.8',
        name: 'Kapsul v9.9.8',
        notes: '',
        publishedAt: new Date().toISOString(),
        releaseUrl: 'https://github.com/suleymanibis/kapsul-desk/releases/tag/v9.9.8',
        assetName: `Kapsul-Setup-9.9.8-${Date.now()}.exe`,
        downloadUrl: `http://127.0.0.1:${port}/drop-then-resume.exe`,
        assetSize: payload.length,
        expectedSha256: expectedSha,
        installMode: 'installer',
      };

      const res1 = await svc1.downloadUpdate({ retryDelaysMs: [20, 20], allowLocalTestUrl: true });
      if (res1.downloadedPath) createdFiles.push(res1.downloadedPath);
      expect(res1.status).toBe('downloaded');
      expect(res1.verifiedSha256).toBe(true);
      expect(dropAttempts).toBe(2);
      expect(rangeHeaderSeen).toBe(`bytes=${32 * 1024}-`);

      // 2. Transient HTTP 404 -> refreshes GitHub release metadata & downloads fresh URL
      const svc2 = new AppUpdaterService();
      svc2.init({
        currentVersion: '1.9.18',
        skippedVersion: null,
        installModeOverride: 'installer',
        onQuitForInstall: () => {},
      });
      (svc2 as unknown as { state: Record<string, unknown> }).state.status = 'available';
      (svc2 as unknown as { state: Record<string, unknown> }).state.release = {
        version: '9.9.9',
        tagName: 'v9.9.9',
        name: 'Kapsul v9.9.9',
        notes: '',
        publishedAt: new Date().toISOString(),
        releaseUrl: 'https://github.com/suleymanibis/kapsul-desk/releases/tag/v9.9.9',
        assetName: `Kapsul-Setup-9.9.9-stale-${Date.now()}.exe`,
        downloadUrl: `http://127.0.0.1:${port}/stale-404.exe`,
        assetSize: payload.length,
        expectedSha256: expectedSha,
        installMode: 'installer',
      };

      const res2 = await svc2.downloadUpdate({
        retryDelaysMs: [20, 20],
        refreshApiUrl: `http://127.0.0.1:${port}/github-refresh`,
        allowLocalTestUrl: true,
      });
      if (res2.downloadedPath) createdFiles.push(res2.downloadedPath);
      expect(res2.status).toBe('downloaded');
      expect(res2.verifiedSha256).toBe(true);
      expect(notFoundAttempts).toBe(1);
    } finally {
      for (const f of createdFiles) {
        await fs.rm(f, { force: true }).catch(() => {});
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
