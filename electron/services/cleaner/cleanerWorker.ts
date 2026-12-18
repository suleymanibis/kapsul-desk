import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  JunkActionCommandKind,
  JunkCategoryId,
  JunkCategoryScan,
  JunkCleanResult,
  JunkFileEntry,
  JunkScanResult,
} from '../../../shared/types';
import type {
  CleanerCategoryPreview,
  CleanerCommandItem,
  CleanerExecutionOptions,
  CleanerRuleDefinition,
} from './cleanerTypes';
import {
  batchTrashPathsWin32,
  discoverActionCommands,
  executeEmptyRecycleBin,
  executeIniPrune,
  executeJsonPrune,
  executeShredFile,
  executeSqliteVacuum,
  executeTruncateFile,
  executeWinregDelete,
  scanRecycleBinInfo,
  scheduleDeleteOnRebootWin32,
} from './cleanerActions';
import { buildCleanerDefinitions } from './cleanerDefinitions';
import {
  detectRunningProcesses,
  isProtectedPath,
  isProtectedRegistryPath,
  isSafeSteamRedistPath,
  matchesWhitelist,
} from './cleanerSafety';

export const CLEANER_ENGINE_VERSION = '2.0-declarative';

let lastPreviewMap = new Map<JunkCategoryId, CleanerCategoryPreview>();
let cancelRequested = false;
let isExecutionActive = false;

export function cancelCleanerWorker(): void {
  cancelRequested = true;
}

export function isCleanerWorkerBusy(): boolean {
  return isExecutionActive;
}

function toJunkFileEntry(cmd: CleanerCommandItem): JunkFileEntry {
  return {
    path: cmd.path,
    name: cmd.name,
    sizeBytes: cmd.sizeBytes,
    modifiedAt: cmd.modifiedAt,
    isDirectory: cmd.isDirectory,
    command: cmd.command,
    detail: cmd.detail,
  };
}

function buildCategoryScan(preview: CleanerCategoryPreview): JunkCategoryScan {
  return {
    id: preview.definition.id,
    group: preview.definition.group,
    title: preview.definition.title,
    description: preview.definition.description,
    risk: preview.definition.risk,
    defaultSelected: preview.definition.defaultSelected,
    fileCount: preview.fileCount,
    totalSizeBytes: preview.totalSizeBytes,
    sampleFiles: preview.sampleFiles,
    allPaths: preview.commands.slice(0, 200).map((c) => c.path),
    breakdown: preview.breakdown.length > 0 ? preview.breakdown : undefined,
    accessNote: preview.accessDenied
      ? 'Bazı sistem dosyaları yönetici izni gerektirebilir.'
      : undefined,
    runningApps: preview.runningApps.length > 0 ? preview.runningApps : undefined,
    engineCommands: preview.engineCommands,
  };
}

/**
 * Evaluates a single declarative CleanerRuleDefinition in Preview (Dry-Run) mode.
 */
async function previewSingleCleaner(
  def: CleanerRuleDefinition,
  runningProcesses: Set<string>,
  whitelistPatterns?: string[]
): Promise<CleanerCategoryPreview> {
  const runningApps: string[] = [];
  if (def.runningProcesses) {
    for (const proc of def.runningProcesses) {
      if (runningProcesses.has(proc.exe.toLowerCase())) {
        runningApps.push(proc.displayName);
      }
    }
  }

  // Special case: Recycle Bin uses Shell COM preview
  if (def.id === 'recycle-bin') {
    const rb = await scanRecycleBinInfo();
    const samples: JunkFileEntry[] = rb.samples.map((s) => ({
      name: s.name,
      path: s.path,
      sizeBytes: s.sizeBytes,
      modifiedAt: s.modifiedAt,
      command: 'empty-recycle-bin',
    }));
    return {
      definition: def,
      commands: [],
      sampleFiles: samples,
      fileCount: rb.count,
      totalSizeBytes: rb.totalSizeBytes,
      accessDenied: false,
      runningApps,
      breakdown: [],
      engineCommands: ['empty-recycle-bin'],
    };
  }

  const actionResults = await Promise.all(
    def.actions.map((action) => discoverActionCommands(def.id, action))
  );

  const accessDenied = actionResults.some((r) => r.accessDenied);
  const dedup = new Map<string, CleanerCommandItem>();
  for (const res of actionResults) {
    for (const cmd of res.commands) {
      if (cmd.command !== 'winreg-delete' && matchesWhitelist(cmd.path, whitelistPatterns)) {
        continue;
      }
      if (!dedup.has(cmd.id)) {
        dedup.set(cmd.id, cmd);
      }
    }
  }

  const commands = Array.from(dedup.values());
  const sorted = [...commands].sort((a, b) => b.sizeBytes - a.sizeBytes);

  // Build sub-breakdown chips from action labels
  const labelAgg = new Map<string, { sizeBytes: number; fileCount: number }>();
  const commandKinds = new Set<JunkActionCommandKind>();
  for (const cmd of commands) {
    commandKinds.add(cmd.command);
    if (cmd.label) {
      const cur = labelAgg.get(cmd.label) ?? { sizeBytes: 0, fileCount: 0 };
      cur.sizeBytes += cmd.sizeBytes;
      cur.fileCount += 1;
      labelAgg.set(cmd.label, cur);
    }
  }
  const breakdown = Array.from(labelAgg.entries())
    .map(([label, stats]) => ({ label, ...stats }))
    .filter((b) => b.fileCount > 0)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  const engineCommands =
    commandKinds.size > 0
      ? Array.from(commandKinds)
      : Array.from(new Set(def.actions.map((a) => a.command)));

  return {
    definition: def,
    commands,
    sampleFiles: sorted.slice(0, 150).map(toJunkFileEntry),
    fileCount: commands.length,
    totalSizeBytes: commands.reduce((sum, c) => sum + c.sizeBytes, 0),
    accessDenied,
    runningApps,
    breakdown,
    engineCommands,
  };
}

/**
 * Worker Preview (Dry-Run) Phase:
 * Discovers all target commands across all declarative cleaners without mutating disk/registry.
 */
export async function previewAllCleaners(options?: {
  whitelistPatterns?: string[];
  definitionsOverride?: CleanerRuleDefinition[];
}): Promise<JunkScanResult> {
  const started = Date.now();
  const [{ definitions, customRulesLoaded }, runningProcs] = await Promise.all([
    options?.definitionsOverride
      ? Promise.resolve({ definitions: options.definitionsOverride, customRulesLoaded: 0 })
      : buildCleanerDefinitions(),
    detectRunningProcesses(),
  ]);

  const previews = await Promise.all(
    definitions.map((def) => previewSingleCleaner(def, runningProcs, options?.whitelistPatterns))
  );

  lastPreviewMap = new Map(previews.map((p) => [p.definition.id, p]));
  const categories = previews.map(buildCategoryScan);

  return {
    categories,
    totalReclaimableBytes: categories.reduce((sum, c) => sum + c.totalSizeBytes, 0),
    totalFiles: categories.reduce((sum, c) => sum + c.fileCount, 0),
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    engineVersion: CLEANER_ENGINE_VERSION,
    customRulesLoaded,
  };
}

/**
 * Worker Execute Phase:
 * Runs concrete Command items with safety validation, whitelist checks, progress telemetry,
 * cancellation, Shred/Permanent/RecycleBin deletion, SQLite VACUUM, Truncate, JSON/INI pruning,
 * Winreg deletion, and optional MoveFileExW reboot scheduling.
 */
export async function executeCleanerSelection(
  params: CleanerExecutionOptions
): Promise<JunkCleanResult> {
  if (isExecutionActive) {
    throw new Error('Temizlik işlemi zaten devam ediyor.');
  }
  isExecutionActive = true;
  cancelRequested = false;

  const startedAt = Date.now();
  const excludedSet = new Set(
    (params.excludedPaths ?? []).map((p) =>
      p.toLowerCase().startsWith('hkcu\\') ? p.trim().toLowerCase() : path.resolve(p).toLowerCase()
    )
  );

  try {
    let totalFiles = 0;
    for (const catId of params.categoryIds) {
      const preview = lastPreviewMap.get(catId);
      if (!preview) continue;
      if (catId === 'recycle-bin') {
        totalFiles += preview.fileCount;
      } else {
        totalFiles += preview.commands.filter((c) => {
          const normKey =
            c.command === 'winreg-delete'
              ? c.path.trim().toLowerCase()
              : path.resolve(c.path).toLowerCase();
          return !excludedSet.has(normKey);
        }).length;
      }
    }

    let processedFiles = 0;
    let cleanedFiles = 0;
    let skippedFiles = 0;
    let failedFiles = 0;
    let freedBytes = 0;
    let shreddedFiles = 0;
    let vacuumedDbs = 0;
    let truncatedFiles = 0;
    let registryCleaned = 0;
    let structuredPruned = 0;
    const lockedFilesForReboot: string[] = [];
    const errors: Array<{ path: string; message: string }> = [];
    let lastEmitAt = 0;

    const pushError = (targetPath: string, message: string) => {
      if (errors.length < 30) {
        errors.push({ path: targetPath, message });
      }
    };

    const emitProgress = (
      activeCategoryId: JunkCategoryId,
      activeCommand: JunkActionCommandKind,
      currentFile: string,
      force = false
    ) => {
      if (!params.onProgress) return;
      const now = Date.now();
      if (!force && now - lastEmitAt < 90) return;
      lastEmitAt = now;
      const elapsedMs = Math.max(1, now - startedAt);
      const percent =
        totalFiles > 0 ? Math.min(100, Math.round((processedFiles / totalFiles) * 100)) : 100;
      params.onProgress({
        activeCategoryId,
        activeCommand,
        processedFiles,
        totalFiles,
        percent,
        cleanedFiles,
        skippedFiles,
        freedBytes,
        currentFile,
        elapsedMs,
        rateFilesPerSec: Math.round((processedFiles / elapsedMs) * 1000),
      });
    };

    for (const catId of params.categoryIds) {
      if (cancelRequested) break;
      const preview = lastPreviewMap.get(catId);
      if (!preview) continue;

      if (catId === 'recycle-bin') {
        emitProgress(catId, 'empty-recycle-bin', 'Recycle Bin', true);
        if (preview.fileCount > 0) {
          const res = await executeEmptyRecycleBin();
          if (res.ok) {
            cleanedFiles += preview.fileCount;
            freedBytes += preview.totalSizeBytes;
            lastPreviewMap.set(catId, {
              ...preview,
              fileCount: 0,
              totalSizeBytes: 0,
              sampleFiles: [],
            });
          } else {
            failedFiles += preview.fileCount;
            pushError('Recycle Bin', res.error || 'Failed to empty Recycle Bin');
          }
          processedFiles += preview.fileCount;
          emitProgress(catId, 'empty-recycle-bin', 'Recycle Bin', true);
        }
        continue;
      }

      // Filter commands through exclusions, whitelist, and safety guardrails
      const safeDeleteCommands: CleanerCommandItem[] = [];
      const specializedCommands: CleanerCommandItem[] = [];

      for (const cmd of preview.commands) {
        const normKey =
          cmd.command === 'winreg-delete'
            ? cmd.path.trim().toLowerCase()
            : path.resolve(cmd.path).toLowerCase();

        if (excludedSet.has(normKey)) {
          skippedFiles++;
          continue;
        }

        if (cmd.command === 'winreg-delete') {
          if (isProtectedRegistryPath(cmd.regPath || cmd.path)) {
            skippedFiles++;
            processedFiles++;
            pushError(cmd.path, 'Korumalı kayıt defteri yolu atlandı.');
            continue;
          }
          specializedCommands.push(cmd);
          continue;
        }

        if (matchesWhitelist(cmd.path, params.whitelistPatterns)) {
          skippedFiles++;
          processedFiles++;
          continue;
        }

        const allowedRedist =
          Boolean(cmd.allowSafeSteamRedist) && isSafeSteamRedistPath(cmd.path);
        if (isProtectedPath(cmd.path) && !allowedRedist) {
          skippedFiles++;
          processedFiles++;
          pushError(cmd.path, 'Korumalı sistem yolu atlandı.');
          continue;
        }

        if (cmd.command === 'delete') {
          safeDeleteCommands.push(cmd);
        } else {
          specializedCommands.push(cmd);
        }
      }

      const completedIds = new Set<string>();

      // A) Execute Specialized Commands (VACUUM, Truncate, JSON/INI prune, Winreg)
      for (const cmd of specializedCommands) {
        if (cancelRequested) break;
        emitProgress(catId, cmd.command, cmd.name);

        if (cmd.command === 'sqlite-vacuum') {
          const res = await executeSqliteVacuum(cmd.path);
          if (res.ok) {
            cleanedFiles++;
            vacuumedDbs++;
            freedBytes += res.freedBytes;
            completedIds.add(cmd.id);
          } else if (res.skippedReason) {
            skippedFiles++;
          } else {
            failedFiles++;
            pushError(cmd.path, res.error || 'SQLite VACUUM failed');
          }
        } else if (cmd.command === 'truncate') {
          const res = await executeTruncateFile(cmd.path);
          if (res.ok) {
            cleanedFiles++;
            truncatedFiles++;
            freedBytes += res.freedBytes;
            completedIds.add(cmd.id);
          } else if (res.skipped) {
            skippedFiles++;
          } else {
            failedFiles++;
            pushError(cmd.path, res.error || 'Truncate failed');
          }
        } else if (cmd.command === 'json-prune' && cmd.jsonKeys) {
          const res = await executeJsonPrune(cmd.path, cmd.jsonKeys);
          if (res.ok) {
            cleanedFiles++;
            structuredPruned++;
            freedBytes += res.freedBytes;
            completedIds.add(cmd.id);
          } else {
            failedFiles++;
            pushError(cmd.path, res.error || 'JSON prune failed');
          }
        } else if (cmd.command === 'ini-prune' && cmd.iniSection) {
          const res = await executeIniPrune(cmd.path, cmd.iniSection, cmd.iniKey);
          if (res.ok) {
            cleanedFiles++;
            structuredPruned++;
            freedBytes += res.freedBytes;
            completedIds.add(cmd.id);
          } else {
            failedFiles++;
            pushError(cmd.path, res.error || 'INI prune failed');
          }
        } else if (cmd.command === 'winreg-delete') {
          const res = await executeWinregDelete(cmd.regPath || cmd.path, cmd.regValueName);
          if (res.ok) {
            cleanedFiles++;
            registryCleaned++;
            freedBytes += cmd.sizeBytes;
            completedIds.add(cmd.id);
          } else {
            failedFiles++;
            pushError(cmd.path, res.error || 'Registry cleanup failed');
          }
        }

        processedFiles++;
        emitProgress(catId, cmd.command, cmd.name);
      }

      // B) Execute File/Directory Delete Commands (trash | permanent | shred)
      if (safeDeleteCommands.length > 0 && !cancelRequested) {
        if (params.mode === 'shred') {
          // Concurrent 8-way secure overwrite shredder (balanced I/O)
          const CONCURRENCY = 8;
          let cursor = 0;
          const worker = async () => {
            while (cursor < safeDeleteCommands.length && !cancelRequested) {
              const item = safeDeleteCommands[cursor++];
              const res = await executeShredFile(item.path);
              if (res.ok) {
                cleanedFiles++;
                shreddedFiles++;
                freedBytes += res.freedBytes;
                completedIds.add(item.id);
              } else if (res.skipped) {
                skippedFiles++;
              } else {
                failedFiles++;
                if (params.deferLockedToReboot && !item.isDirectory) {
                  lockedFilesForReboot.push(item.path);
                }
                pushError(item.path, res.error || 'Shred failed');
              }
              processedFiles++;
              emitProgress(catId, 'delete', item.name);
            }
          };
          await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, safeDeleteCommands.length) }, () => worker())
          );
          emitProgress(catId, 'delete', safeDeleteCommands[safeDeleteCommands.length - 1]?.name || '', true);
        } else if (params.mode === 'permanent') {
          // High-throughput 48-way concurrent permanent unlink
          const CONCURRENCY = 48;
          let cursor = 0;
          const worker = async () => {
            while (cursor < safeDeleteCommands.length && !cancelRequested) {
              const item = safeDeleteCommands[cursor++];
              try {
                const st = await fs.lstat(item.path);
                if (st.isSymbolicLink()) {
                  skippedFiles++;
                  processedFiles++;
                  emitProgress(catId, 'delete', item.name);
                  continue;
                }
                if (item.isDirectory) {
                  await fs.rmdir(item.path);
                } else {
                  await fs.unlink(item.path);
                }
                cleanedFiles++;
                freedBytes += item.sizeBytes;
                completedIds.add(item.id);
              } catch (err) {
                const code = (err as NodeJS.ErrnoException)?.code;
                if (code === 'ENOENT') {
                  skippedFiles++;
                } else {
                  failedFiles++;
                  if (params.deferLockedToReboot && !item.isDirectory && (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')) {
                    lockedFilesForReboot.push(item.path);
                  }
                  pushError(item.path, err instanceof Error ? err.message : String(err));
                }
              }
              processedFiles++;
              emitProgress(catId, 'delete', item.name);
            }
          };
          await Promise.all(
            Array.from({ length: Math.min(CONCURRENCY, safeDeleteCommands.length) }, () => worker())
          );
          emitProgress(catId, 'delete', safeDeleteCommands[safeDeleteCommands.length - 1]?.name || '', true);
        } else {
          // Fast batched Win32 Recycle Bin deletion (200 files/call + fallback)
          const BATCH_SIZE = 200;
          for (let i = 0; i < safeDeleteCommands.length && !cancelRequested; i += BATCH_SIZE) {
            const rawChunk = safeDeleteCommands.slice(i, i + BATCH_SIZE);
            const chunk: CleanerCommandItem[] = [];
            for (const item of rawChunk) {
              try {
                const st = await fs.lstat(item.path);
                if (st.isSymbolicLink()) {
                  skippedFiles++;
                  processedFiles++;
                  continue;
                }
                if (item.isDirectory) {
                  const contents = await fs.readdir(item.path);
                  if (contents.length > 0) {
                    skippedFiles++;
                    processedFiles++;
                    continue;
                  }
                }
              } catch {
                skippedFiles++;
                processedFiles++;
                continue;
              }
              chunk.push(item);
            }
            if (chunk.length === 0) continue;
            emitProgress(catId, 'delete', chunk[0].name, true);

            const batchOk = await batchTrashPathsWin32(chunk.map((c) => c.path));
            if (batchOk) {
              await Promise.all(
                chunk.map(async (item) => {
                  try {
                    await fs.access(item.path);
                    failedFiles++;
                    if (params.deferLockedToReboot && !item.isDirectory) {
                      lockedFilesForReboot.push(item.path);
                    }
                    pushError(item.path, 'Dosya kullanımda veya kilitli.');
                  } catch {
                    cleanedFiles++;
                    freedBytes += item.sizeBytes;
                    completedIds.add(item.id);
                  }
                  processedFiles++;
                })
              );
            } else {
              let idx = 0;
              const fallbackWorker = async () => {
                while (idx < chunk.length && !cancelRequested) {
                  const item = chunk[idx++];
                  try {
                    await params.trashItemFn(item.path);
                    cleanedFiles++;
                    freedBytes += item.sizeBytes;
                    completedIds.add(item.id);
                  } catch (err) {
                    const code = (err as NodeJS.ErrnoException)?.code;
                    if (code === 'ENOENT') {
                      skippedFiles++;
                    } else {
                      failedFiles++;
                      if (
                        params.deferLockedToReboot &&
                        !item.isDirectory &&
                        (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
                      ) {
                        lockedFilesForReboot.push(item.path);
                      }
                      pushError(item.path, err instanceof Error ? err.message : String(err));
                    }
                  }
                  processedFiles++;
                  emitProgress(catId, 'delete', item.name);
                }
              };
              await Promise.all(
                Array.from({ length: Math.min(8, chunk.length) }, () => fallbackWorker())
              );
            }
            emitProgress(catId, 'delete', chunk[chunk.length - 1]?.name || '', true);
          }
        }
      }

      // Refresh cached preview for remaining uncleaned commands
      if (completedIds.size > 0) {
        const remaining = preview.commands.filter((c) => !completedIds.has(c.id));
        const sortedRem = [...remaining].sort((a, b) => b.sizeBytes - a.sizeBytes);
        lastPreviewMap.set(catId, {
          ...preview,
          commands: remaining,
          sampleFiles: sortedRem.slice(0, 150).map(toJunkFileEntry),
          fileCount: remaining.length,
          totalSizeBytes: remaining.reduce((sum, c) => sum + c.sizeBytes, 0),
        });
      }
    }

    let deferredToReboot = 0;
    if (params.deferLockedToReboot && lockedFilesForReboot.length > 0 && !cancelRequested) {
      deferredToReboot = await scheduleDeleteOnRebootWin32(lockedFilesForReboot);
    }

    return {
      cleanedFiles,
      skippedFiles,
      failedFiles,
      freedBytes,
      mode: params.mode,
      cancelled: cancelRequested,
      durationMs: Date.now() - startedAt,
      errors,
      shreddedFiles: shreddedFiles > 0 ? shreddedFiles : undefined,
      vacuumedDbs: vacuumedDbs > 0 ? vacuumedDbs : undefined,
      truncatedFiles: truncatedFiles > 0 ? truncatedFiles : undefined,
      registryCleaned: registryCleaned > 0 ? registryCleaned : undefined,
      structuredPruned: structuredPruned > 0 ? structuredPruned : undefined,
      deferredToReboot: deferredToReboot > 0 ? deferredToReboot : undefined,
    };
  } finally {
    isExecutionActive = false;
  }
}
