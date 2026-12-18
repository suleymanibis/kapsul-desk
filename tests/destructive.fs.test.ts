import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  isProtectedPath,
  isProtectedRegistryPath,
  isSafeRegexPattern,
  matchesWhitelist,
} from '../electron/services/cleaner/cleanerSafety';
import {
  discoverActionCommands,
  executeIniPrune,
  executeJsonPrune,
  executeShredFile,
  executeSqliteVacuum,
  executeTruncateFile,
} from '../electron/services/cleaner/cleanerActions';
import { buildCleanerDefinitions, loadCustomCleanerRules } from '../electron/services/cleaner/cleanerDefinitions';
import { executeCleanerSelection, previewAllCleaners } from '../electron/services/cleaner/cleanerWorker';
import { buildFolderPlan, matchesCustomFolderRule } from '../electron/services/folderOrganizer';
import { applyPlannedMoves, undoHistoryTransaction } from '../electron/services/moveExecutor';
import { listSubfolders } from '../electron/services/subfolderManager';
import { setDataDir, loadUserData } from '../electron/services/storageService';
import { buildDiagnosticsReport, redactSensitiveText } from '../electron/services/diagnosticsService';

/**
 * Holds a real Windows exclusive OS file lock (FileShare.None) in a child PowerShell process
 * until `release()` is called, so tests exercise authentic EBUSY / sharing-violation errors.
 */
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

describe('Destructive Modules — Real Filesystem Safety Suite', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kapsul-destructive-'));
    const dataDir = path.join(tmpRoot, '_state');
    await fs.mkdir(dataDir, { recursive: true });
    setDataDir(dataDir);
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  });

  it('blocks protected paths including Windows extended-length prefixes, trailing dots/spaces, and null bytes', async () => {
    const home = os.homedir();
    const usersRoot = path.dirname(home);

    expect(isProtectedPath('')).toBe(true);
    expect(isProtectedPath('   ')).toBe(true);
    expect(isProtectedPath('C:\\Temp\\bad\0file.txt')).toBe(true);
    expect(isProtectedPath('C:\\')).toBe(true);
    expect(isProtectedPath(home)).toBe(true);
    expect(isProtectedPath(usersRoot)).toBe(true);
    expect(isProtectedPath('C:\\Windows')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\System32\\cmd.exe')).toBe(true);
    expect(isProtectedPath('\\\\?\\C:\\Windows\\System32\\cmd.exe')).toBe(true);
    expect(isProtectedPath('\\\\.\\C:\\Windows\\System32\\drivers\\etc\\hosts')).toBe(true);
    expect(isProtectedPath('C:\\Windows\\System32. \\')).toBe(true);
    expect(isProtectedPath('C:\\Program Files\\SomeApp\\app.exe')).toBe(true);
    expect(isProtectedPath('D:\\Repo\\.git\\config')).toBe(true);

    // Safe temp path inside sandbox is allowed
    expect(isProtectedPath(path.join(tmpRoot, 'safe.tmp'))).toBe(false);

    // Direct action executors also enforce protected path checks
    expect((await executeShredFile('\\\\?\\C:\\Windows\\System32\\cmd.exe')).ok).toBe(false);
    expect((await executeTruncateFile('C:\\Windows\\explorer.exe')).ok).toBe(false);
    expect((await executeJsonPrune('C:\\Windows\\System32\\config.json', ['a'])).ok).toBe(false);
    expect((await executeIniPrune('C:\\Windows\\win.ini', 'fonts')).ok).toBe(false);
    expect((await executeSqliteVacuum('C:\\Windows\\System32\\test.sqlite')).ok).toBe(false);

    // moveExecutor refuses protected source or protected targetDir
    const safeFile = path.join(tmpRoot, 'normal.txt');
    await fs.writeFile(safeFile, 'hello', 'utf-8');
    const badMove = await applyPlannedMoves({
      kind: 'folder',
      label: 'Protected Guard Test',
      rootPath: tmpRoot,
      moves: [
        {
          id: 'm1',
          sourcePath: safeFile,
          targetDir: '\\\\?\\C:\\Windows\\System32',
          targetPath: '\\\\?\\C:\\Windows\\System32\\normal.txt',
          fileName: 'normal.txt',
          bucket: 'System32',
          sizeBytes: 5,
          isDirectory: false,
          reason: 'test',
          enabled: true,
        },
      ],
    });
    expect(badMove.movedCount).toBe(0);
    expect(badMove.failedCount).toBe(1);
    expect(await fs.readFile(safeFile, 'utf-8')).toBe('hello');

    // Registry allowlist blocks HKLM, traversal, and non-MRU HKCU keys
    expect(isProtectedRegistryPath('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run')).toBe(true);
    expect(isProtectedRegistryPath('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU\\..\\..\\Run')).toBe(true);
    expect(isProtectedRegistryPath('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU')).toBe(false);
  });

  it('never follows or mutates targets behind Windows junctions and symlinks across Cleaner, Folder Organizer, Subfolders, and MoveExecutor', async () => {
    const sandbox = path.join(tmpRoot, 'sandbox');
    const external = path.join(tmpRoot, 'external-secret');
    await fs.mkdir(sandbox, { recursive: true });
    await fs.mkdir(external, { recursive: true });

    const externalFile = path.join(external, 'precious.tmp');
    const externalDoc = path.join(external, 'precious.pdf');
    await fs.writeFile(externalFile, 'DO_NOT_DELETE', 'utf-8');
    await fs.writeFile(externalDoc, 'PDF_CONTENT', 'utf-8');

    const localFile = path.join(sandbox, 'local.tmp');
    await fs.writeFile(localFile, 'LOCAL_JUNK', 'utf-8');

    // Create a real Windows directory junction (does not require admin on Windows 10/11)
    const junctionPath = path.join(sandbox, 'ext-junction');
    await fs.symlink(external, junctionPath, 'junction');

    // 1. Cleaner discovery: walk.files, walk.all, glob (with junction as root), empty-dirs
    const walkDisc = await discoverActionCommands('user-temp', {
      search: 'walk.files',
      command: 'delete',
      paths: [sandbox],
      regex: /\.tmp$/i,
    });
    expect(walkDisc.commands.map((c) => c.name)).toEqual(['local.tmp']);

    const globOnJunctionRoot = await discoverActionCommands('user-temp', {
      search: 'glob',
      command: 'delete',
      paths: [junctionPath],
      globPattern: '*.tmp',
    });
    expect(globOnJunctionRoot.commands.length).toBe(0);

    const walkOnJunctionRoot = await discoverActionCommands('user-temp', {
      search: 'walk.files',
      command: 'delete',
      paths: [junctionPath],
    });
    expect(walkOnJunctionRoot.commands.length).toBe(0);

    const emptyDirDisc = await discoverActionCommands('empty-folders', {
      search: 'empty-dirs',
      command: 'delete',
      paths: [sandbox, junctionPath],
    });
    expect(emptyDirDisc.commands.some((c) => c.path.toLowerCase().includes('ext-junction'))).toBe(false);

    // Direct shred/truncate/json-prune on junction is refused
    expect((await executeShredFile(junctionPath)).ok).toBe(false);
    expect((await executeTruncateFile(junctionPath)).ok).toBe(false);
    expect((await executeJsonPrune(junctionPath, ['a'])).ok).toBe(false);

    // 2. Folder Organizer with includeSubfolders: true skips junction completely
    const plan = await buildFolderPlan(sandbox, {
      mode: 'smart-category',
      includeSubfolders: true,
      prefixNumbers: false,
      groupRareExtensions: false,
    });
    expect(plan.moves.some((m) => m.fileName === 'precious.pdf' || m.fileName === 'precious.tmp')).toBe(false);

    // 3. Subfolder Manager never lists junctions
    const subs = await listSubfolders(sandbox);
    expect(subs.some((s) => s.name === 'ext-junction')).toBe(false);

    // 4. MoveExecutor refuses moving a junction directly
    const moveJunction = await applyPlannedMoves({
      kind: 'folder',
      label: 'Junction Move Guard',
      rootPath: sandbox,
      moves: [
        {
          id: 'jm1',
          sourcePath: junctionPath,
          targetDir: path.join(sandbox, 'Moved'),
          targetPath: path.join(sandbox, 'Moved', 'ext-junction'),
          fileName: 'ext-junction',
          bucket: 'Moved',
          sizeBytes: 0,
          isDirectory: true,
          reason: 'test',
          enabled: true,
        },
      ],
    });
    expect(moveJunction.movedCount).toBe(0);
    expect(moveJunction.failedCount).toBe(1);

    // External target remains completely untouched
    expect(await fs.readFile(externalFile, 'utf-8')).toBe('DO_NOT_DELETE');
    expect(await fs.readFile(externalDoc, 'utf-8')).toBe('PDF_CONTENT');

    // Clean up junction before afterEach so rm doesn't trip
    await fs.unlink(junctionPath).catch(() => {});
  });

  it('handles locked files gracefully in Cleaner (permanent + shred + truncate) and MoveExecutor without crashing or leaking temps', async () => {
    const sandbox = path.join(tmpRoot, 'locked-sandbox');
    await fs.mkdir(sandbox, { recursive: true });

    const lockedFile = path.join(sandbox, 'in-use.tmp');
    const freeFile = path.join(sandbox, 'free.tmp');
    await fs.writeFile(lockedFile, 'LOCKED_CONTENT_1234', 'utf-8');
    await fs.writeFile(freeFile, 'FREE_CONTENT_5678', 'utf-8');

    const lock = await holdExclusiveWindowsFileLock(lockedFile);
    try {
      // 1. Cleaner preview + permanent execution: deletes freeFile, reports lockedFile cleanly
      await previewAllCleaners({
        definitionsOverride: [
          {
            id: 'user-temp',
            group: 'standard',
            title: 'Locked Test',
            description: 'Locked Test',
            risk: 'safe',
            defaultSelected: true,
            actions: [{ search: 'walk.files', command: 'delete', paths: [sandbox], regex: /\.tmp$/i }],
          },
        ],
      });

      const permRes = await executeCleanerSelection({
        categoryIds: ['user-temp'],
        mode: 'permanent',
        trashItemFn: async () => {},
      });
      expect(permRes.cleanedFiles).toBe(1);
      expect(permRes.failedFiles).toBe(1);
      expect(permRes.errors.length).toBe(1);
      await expect(fs.access(freeFile)).rejects.toThrow();

      // 2. Shred & truncate on locked file fail cleanly with zero leftover .kshred/.tmp artifacts
      const shredRes = await executeShredFile(lockedFile);
      expect(shredRes.ok).toBe(false);
      expect(shredRes.error).toBeTruthy();

      const truncRes = await executeTruncateFile(lockedFile);
      expect(truncRes.ok).toBe(false);

      // 3. MoveExecutor on locked file + unlocked sibling: unlocked moves, locked reports error cleanly
      const movable = path.join(sandbox, 'movable.txt');
      await fs.writeFile(movable, 'MOVABLE', 'utf-8');
      const moveRes = await applyPlannedMoves({
        kind: 'folder',
        label: 'Locked Move Test',
        rootPath: sandbox,
        moves: [
          {
            id: 'mv-locked',
            sourcePath: lockedFile,
            targetDir: path.join(sandbox, 'Dest'),
            targetPath: path.join(sandbox, 'Dest', 'in-use.tmp'),
            fileName: 'in-use.tmp',
            bucket: 'Dest',
            sizeBytes: 19,
            isDirectory: false,
            reason: 'test',
            enabled: true,
          },
          {
            id: 'mv-free',
            sourcePath: movable,
            targetDir: path.join(sandbox, 'Dest'),
            targetPath: path.join(sandbox, 'Dest', 'movable.txt'),
            fileName: 'movable.txt',
            bucket: 'Dest',
            sizeBytes: 7,
            isDirectory: false,
            reason: 'test',
            enabled: true,
          },
        ],
      });
      expect(moveRes.movedCount).toBe(1);
      expect(moveRes.failedCount).toBe(1);

      // Undo restores movable file cleanly
      const undoRes = await undoHistoryTransaction(moveRes.transactionId);
      expect(undoRes.restoredCount).toBe(1);
      expect(await fs.readFile(movable, 'utf-8')).toBe('MOVABLE');

      const leftoverFiles = await fs.readdir(sandbox);
      expect(leftoverFiles.some((f) => f.includes('.kshred-') || f.includes('.kapsul-'))).toBe(false);
    } finally {
      await lock.release();
    }

    // After releasing the lock, content of lockedFile is still intact
    expect(await fs.readFile(lockedFile, 'utf-8')).toBe('LOCKED_CONTENT_1234');
  });

  it('handles very long paths (>260 chars) safely without crashing or corrupting sibling files', async () => {
    const base = path.join(tmpRoot, 'longpath-root');
    await fs.mkdir(base, { recursive: true });
    const sibling = path.join(base, 'normal-sibling.tmp');
    await fs.writeFile(sibling, 'NORMAL', 'utf-8');

    // Create a nested path exceeding 260 characters using extended-length prefix when needed
    const seg = 'segment_' + 'x'.repeat(45);
    const deepSegments = [seg, seg, seg, seg, seg];
    const deepDir = path.join(base, ...deepSegments);
    const extendedDeepDir = `\\\\?\\${deepDir}`;
    expect(deepDir.length).toBeGreaterThan(260);

    let deepCreated = false;
    try {
      await fs.mkdir(extendedDeepDir, { recursive: true });
      await fs.writeFile(path.join(extendedDeepDir, 'deep-file.tmp'), 'DEEP_DATA', 'utf-8');
      deepCreated = true;
    } catch {
      // Some Windows policies restrict >260 char creation without LongPathsEnabled
    }

    // Discovery and planning must never throw regardless of OS long-path policy
    const disc = await discoverActionCommands('user-temp', {
      search: 'walk.files',
      command: 'delete',
      paths: [base],
      maxDepth: 6,
    });
    expect(disc.commands.some((c) => c.name === 'normal-sibling.tmp')).toBe(true);

    const plan = await buildFolderPlan(base, {
      mode: 'by-extension',
      includeSubfolders: true,
      prefixNumbers: false,
      groupRareExtensions: false,
    });
    expect(plan.moves.some((m) => m.fileName === 'normal-sibling.tmp')).toBe(true);

    // MoveExecutor gracefully reports errors on uncreatable >260 target paths without aborting normal moves
    const tooLongBucket = 'B'.repeat(230);
    const moveRes = await applyPlannedMoves({
      kind: 'folder',
      label: 'Long Path Resilience',
      rootPath: base,
      moves: [
        {
          id: 'lp-1',
          sourcePath: sibling,
          targetDir: path.join(base, tooLongBucket, tooLongBucket),
          targetPath: path.join(base, tooLongBucket, tooLongBucket, 'normal-sibling.tmp'),
          fileName: 'normal-sibling.tmp',
          bucket: tooLongBucket,
          sizeBytes: 6,
          isDirectory: false,
          reason: 'test',
          enabled: true,
        },
      ],
    });
    // Either succeeds (if LongPathsEnabled=1) or fails gracefully while preserving source file
    if (moveRes.failedCount > 0) {
      expect(await fs.readFile(sibling, 'utf-8')).toBe('NORMAL');
    } else {
      expect(moveRes.movedCount).toBe(1);
    }

    if (deepCreated) {
      await fs.rm(extendedDeepDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('rejects malformed, ReDoS, traversal, and prototype-pollution custom glob/regex/JSON rules safely', async () => {
    // 1. ReDoS & invalid regex validation
    expect(isSafeRegexPattern('\\.log$')).toBe(true);
    expect(isSafeRegexPattern('^(invoice|receipt)_\\d{4}\\.pdf$')).toBe(true);
    expect(isSafeRegexPattern('(a+)+$')).toBe(false);
    expect(isSafeRegexPattern('([a-zA-Z]+)*$')).toBe(false);
    expect(isSafeRegexPattern('(.+)+b')).toBe(false);
    expect(isSafeRegexPattern('a++')).toBe(false);
    expect(isSafeRegexPattern('(a)\\1+')).toBe(false);
    expect(isSafeRegexPattern('[unclosed')).toBe(false);
    expect(isSafeRegexPattern('a'.repeat(200))).toBe(false);

    // 2. Folder organizer custom rules with adversarial inputs never hang or throw
    const sampleFile = { name: 'a'.repeat(40) + '!', ext: 'txt', sizeBytes: 1024, mtimeMs: Date.now() };
    const startMs = Date.now();
    expect(
      matchesCustomFolderRule(sampleFile, {
        id: 'redos',
        enabled: true,
        folderName: '../../../Windows',
        extensions: [],
        namePattern: '/^(a+)+$/',
      })
    ).toBe(false);
    expect(
      matchesCustomFolderRule(sampleFile, {
        id: 'invalid-flags',
        enabled: true,
        folderName: 'CON',
        extensions: [],
        namePattern: '/a+/g',
      })
    ).toBe(false);
    expect(
      matchesCustomFolderRule(sampleFile, {
        id: 'wild-glob',
        enabled: true,
        folderName: 'Safe',
        extensions: [],
        namePattern: '*********a*********!',
      })
    ).toBe(true);
    expect(Date.now() - startMs).toBeLessThan(250);

    // Bucket name sanitization in buildFolderPlan blocks traversal & Windows reserved device names
    const ruleDir = path.join(tmpRoot, 'rule-sandbox');
    await fs.mkdir(ruleDir, { recursive: true });
    await fs.writeFile(path.join(ruleDir, 'doc.pdf'), 'PDF', 'utf-8');
    const rulePlan = await buildFolderPlan(ruleDir, {
      mode: 'custom-rules',
      includeSubfolders: false,
      prefixNumbers: false,
      groupRareExtensions: false,
      customRules: [
        { id: 'r1', enabled: true, folderName: 'CON', extensions: ['pdf'] },
      ],
    });
    expect(rulePlan.moves[0].bucket).toBe('Kural_1');

    // 3. Whitelist handles excessive stars, null bytes, and overly long patterns safely
    expect(matchesWhitelist('C:\\Temp\\foo.log', ['C:\\Temp\\*****foo*.log'])).toBe(true);
    expect(matchesWhitelist('C:\\Temp\\foo.log', ['\0bad', '*'.repeat(300)])).toBe(false);

    // 4. Custom JSON cleaner rule loader rejects malformed/unsafe rules while keeping valid ones
    const customDir = path.join(tmpRoot, 'custom-json-rules');
    await fs.mkdir(customDir, { recursive: true });
    await fs.writeFile(path.join(customDir, 'broken.json'), '{ invalid json !!!', 'utf-8');
    await fs.writeFile(path.join(customDir, 'primitive.json'), '"just-a-string"', 'utf-8');
    await fs.writeFile(
      path.join(customDir, 'mixed.json'),
      JSON.stringify([
        // Unsafe: unknown env var
        { label: 'UnknownEnv', search: 'walk.files', command: 'delete', path: '%NONEXISTENT_VAR_999%\\cache' },
        // Unsafe: relative path
        { label: 'RelativePath', search: 'walk.files', command: 'delete', path: 'relative\\folder' },
        // Unsafe: extended-length protected path
        { label: 'ExtendedSys32', search: 'walk.files', command: 'delete', path: '\\\\?\\C:\\Windows\\System32' },
        // Unsafe: ReDoS regex
        { label: 'ReDoSRule', search: 'walk.files', command: 'delete', path: ruleDir, regex: '(a+)+$' },
        // Unsafe: invalid regex
        { label: 'BadRegex', search: 'walk.files', command: 'delete', path: ruleDir, regex: '[unclosed' },
        // Unsafe: path traversal inside globPattern
        { label: 'BadGlob', search: 'glob', command: 'delete', path: ruleDir, globPattern: '..\\*.txt' },
        // Safe valid rule with prototype-pollution key filtered out
        {
          targetCategoryId: 'app-caches',
          label: 'ValidJsonPrune',
          search: 'file',
          command: 'json-prune',
          path: path.join(ruleDir, 'prefs.json'),
          jsonKeys: ['__proto__.polluted', 'constructor.prototype.x', 'recentFiles'],
        },
      ]),
      'utf-8'
    );

    const loaded = await loadCustomCleanerRules(customDir);
    expect(loaded.loadedCount).toBe(1);
    const loadedRule = loaded.byCategory.get('app-caches')?.[0];
    expect(loadedRule?.label).toBe('ValidJsonPrune');
    expect(loadedRule?.jsonKeys).toEqual(['recentFiles']);

    // 5. executeJsonPrune refuses prototype-pollution keys directly
    const jsonTarget = path.join(ruleDir, 'prefs.json');
    await fs.writeFile(jsonTarget, JSON.stringify({ keep: 1, recentFiles: ['x'] }), 'utf-8');
    const protoRes = await executeJsonPrune(jsonTarget, ['__proto__.polluted', 'constructor']);
    expect(protoRes.ok).toBe(true);
    expect(protoRes.freedBytes).toBe(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // 6. SQLite VACUUM definition is in advanced group and disabled by default
    const { definitions } = await buildCleanerDefinitions();
    const vacuumDef = definitions.find((d) => d.id === 'sqlite-vacuum');
    expect(vacuumDef).toBeDefined();
    expect(vacuumDef?.group).toBe('advanced');
    expect(vacuumDef?.defaultSelected).toBe(false);
  });

  it('builds privacy-safe diagnostics report with display DPI info and zero PII leakage', async () => {
    const userData = await loadUserData();
    userData.desktopGroups = [
      {
        id: 'priv-1',
        title: 'Secret Vault',
        kind: 'files',
        x: 100,
        y: 100,
        width: 300,
        height: 240,
        color: '#111111',
        opacity: 0.9,
        blurEnabled: true,
        collapsed: false,
        locked: false,
        passwordProtected: true,
        passwordHash: 'deadbeef:supersecrethash',
        recoveryKeyHash: 'cafebabe:supersecretrecovery',
        items: [],
      },
    ];

    const report = buildDiagnosticsReport({
      appVersion: '1.9.17',
      packaged: true,
      userData,
      updateState: null,
      displays: [
        { primary: true, width: 2560, height: 1440, workAreaWidth: 2560, workAreaHeight: 1392, scaleFactor: 1.25, rotation: 0 },
        { primary: false, width: 1920, height: 1080, workAreaWidth: 1920, workAreaHeight: 1040, scaleFactor: 1.0, rotation: 0 },
      ],
    });

    const serialized = JSON.stringify(report);
    expect(report.displays.length).toBe(2);
    expect(report.displays[0].scaleFactor).toBe(1.25);
    expect(report.counts.privateGroups).toBe(1);
    expect(serialized).not.toContain('supersecrethash');
    expect(serialized).not.toContain('supersecretrecovery');
    expect(serialized).not.toContain(os.homedir());

    const redacted = redactSensitiveText(`Failed at ${path.join(os.homedir(), 'Desktop', 'file.txt')}`);
    expect(redacted).not.toContain(os.homedir());
    expect(redacted).toContain('<USERPROFILE>');
  });
});
