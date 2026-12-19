import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ApplyPlanResult, HistoryTransaction, PlannedMove, RedoResult, UndoResult } from '../../shared/types';
import { appendHistoryTransaction, loadUserData, updateHistoryTransactionState } from './storageService';
import { isProtectedPath } from './cleaner/cleanerSafety';

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function resolveCollisionPath(
  targetDir: string,
  fileName: string,
  isDirectory = false
): Promise<string> {
  const parsed = isDirectory ? { name: fileName, ext: '' } : path.parse(fileName);
  let candidate = path.join(targetDir, fileName);
  let counter = 1;
  while (await pathExists(candidate)) {
    candidate = path.join(targetDir, `${parsed.name} (${counter})${parsed.ext}`);
    counter++;
  }
  return candidate;
}

async function safeMove(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV') {
      try {
        await fs.cp(from, to, { recursive: true, verbatimSymlinks: true });
      } catch (cpErr) {
        // Roll back partial destination copy on ENOSPC or mid-copy I/O failure
        await fs.rm(to, { recursive: true, force: true }).catch(() => {});
        throw cpErr;
      }
      try {
        await fs.rm(from, { recursive: true, force: true });
      } catch (rmErr) {
        // Source could not be removed (e.g. locked) -> clean up duplicate destination copy
        await fs.rm(to, { recursive: true, force: true }).catch(() => {});
        throw rmErr;
      }
    } else {
      throw err;
    }
  }
}

export async function applyPlannedMoves(params: {
  kind: 'desktop' | 'folder';
  label: string;
  rootPath: string;
  moves: PlannedMove[];
}): Promise<ApplyPlanResult> {
  const activeMoves = params.moves.filter((m) => m.enabled);
  const transactionId = `tx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const executedMoves: Array<{ from: string; to: string }> = [];
  const createdDirsSet = new Set<string>();
  const errors: Array<{ path: string; message: string }> = [];

  for (const move of activeMoves) {
    try {
      if (isProtectedPath(move.sourcePath) || isProtectedPath(move.targetDir)) {
        errors.push({ path: move.sourcePath, message: 'Korumalı sistem yolu atlandı.' });
        continue;
      }

      let srcStat;
      try {
        srcStat = await fs.lstat(move.sourcePath);
      } catch {
        errors.push({ path: move.sourcePath, message: 'Kaynak dosya bulunamadı.' });
        continue;
      }
      if (srcStat.isSymbolicLink()) {
        errors.push({ path: move.sourcePath, message: 'Sembolik bağ/junction güvenlik nedeniyle atlandı.' });
        continue;
      }

      // Ensure target directory hierarchy and track newly created directories
      const rel = path.relative(params.rootPath, move.targetDir);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        const segments = rel.split(path.sep).filter(Boolean);
        let cur = params.rootPath;
        for (const seg of segments) {
          cur = path.join(cur, seg);
          if (!(await pathExists(cur))) {
            await fs.mkdir(cur, { recursive: true });
            createdDirsSet.add(cur);
          }
        }
      } else if (!(await pathExists(move.targetDir))) {
        await fs.mkdir(move.targetDir, { recursive: true });
        createdDirsSet.add(move.targetDir);
      }

      const finalTarget = await resolveCollisionPath(move.targetDir, move.fileName, Boolean(move.isDirectory));
      await safeMove(move.sourcePath, finalTarget);
      executedMoves.push({ from: move.sourcePath, to: finalTarget });
    } catch (err) {
      errors.push({
        path: move.sourcePath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (executedMoves.length > 0) {
    const tx: HistoryTransaction = {
      id: transactionId,
      kind: params.kind,
      label: params.label,
      rootPath: params.rootPath,
      createdAt: new Date().toISOString(),
      undone: false,
      moves: executedMoves,
      // Store deepest dirs first for clean removal on undo
      createdDirs: Array.from(createdDirsSet).sort((a, b) => b.length - a.length),
    };
    try {
      await appendHistoryTransaction(tx);
    } catch (persistErr) {
      // Failed to persist transaction log (e.g. full disk / ENOSPC): roll back moved files so no unrecoverable state remains
      for (let i = executedMoves.length - 1; i >= 0; i--) {
        const mv = executedMoves[i];
        await safeMove(mv.to, mv.from).catch(() => {});
      }
      for (const dir of tx.createdDirs) {
        try {
          const entries = await fs.readdir(dir);
          if (entries.length === 0) await fs.rmdir(dir);
        } catch {
          // ignore
        }
      }
      throw persistErr;
    }
  }

  return {
    transactionId,
    movedCount: executedMoves.length,
    failedCount: errors.length,
    errors,
  };
}

async function isPathDirectory(p: string): Promise<boolean> {
  try {
    const st = await fs.lstat(p);
    return st.isDirectory();
  } catch {
    return false;
  }
}

interface BatchStepItem {
  index: number;
  src: string;
  dst: string;
  isDirectory: boolean;
  tempPath?: string;
}

/**
 * Executes a reversible batch of path moves with 2-phase temp staging so cyclic (A<->B),
 * chained (01->02, 02->03), and case-only renames succeed without collision corruption.
 */
async function executeReversibleBatchMoves(
  steps: Array<{ index: number; src: string; dst: string }>,
  tempTag: string
): Promise<{
  succeeded: Map<number, string>;
  errors: Array<{ path: string; message: string }>;
}> {
  const succeeded = new Map<number, string>();
  const errors: Array<{ path: string; message: string }> = [];

  const existingSteps: BatchStepItem[] = [];
  for (const step of steps) {
    if (!(await pathExists(step.src))) {
      // Idempotent recovery: if a previous undo/redo was interrupted mid-batch (crash/power loss/lock)
      // and this item is already at its destination, count it as already recovered rather than failing.
      if (tempTag === 'undo' && (await pathExists(step.dst))) {
        succeeded.set(step.index, step.dst);
        continue;
      }
      errors.push({
        path: step.src,
        message:
          tempTag === 'undo'
            ? 'Taşınan dosya artık mevcut değil.'
            : 'Kaynak dosya artık mevcut değil.',
      });
      continue;
    }
    existingSteps.push({
      ...step,
      isDirectory: await isPathDirectory(step.src),
    });
  }

  const srcLowerSet = new Set(existingSteps.map((s) => path.resolve(s.src).toLowerCase()));
  const dstLowerSet = new Set(existingSteps.map((s) => path.resolve(s.dst).toLowerCase()));

  // Phase 1: stage case-only or chained/cyclic overlapping moves to unique temp siblings
  const staged: BatchStepItem[] = [];
  for (const step of existingSteps) {
    const srcLower = path.resolve(step.src).toLowerCase();
    const dstLower = path.resolve(step.dst).toLowerCase();
    const isCaseOnly = srcLower === dstLower;
    const isOverlapping =
      (isCaseOnly && step.src !== step.dst) ||
      (!isCaseOnly && (srcLowerSet.has(dstLower) || dstLowerSet.has(srcLower)));

    if (isOverlapping) {
      const tempPath = path.join(
        path.dirname(step.src),
        `.kapsul-${tempTag}-${crypto.randomBytes(4).toString('hex')}`
      );
      try {
        await fs.rename(step.src, tempPath);
        step.tempPath = tempPath;
        staged.push(step);
      } catch (err) {
        errors.push({
          path: step.src,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      staged.push(step);
    }
  }

  // Phase 2: move each item to its exact target (or collision-safe sibling if occupied by an unrelated file)
  for (const step of staged) {
    const actualSrc = step.tempPath || step.src;
    try {
      const targetDir = path.dirname(step.dst);
      await fs.mkdir(targetDir, { recursive: true });
      const targetName = path.basename(step.dst);
      const isCaseOnly = path.resolve(step.src).toLowerCase() === path.resolve(step.dst).toLowerCase();

      if (isCaseOnly && step.src === step.dst) {
        succeeded.set(step.index, step.dst);
        continue;
      }

      const finalTarget =
        !isCaseOnly && (await pathExists(step.dst))
          ? await resolveCollisionPath(targetDir, targetName, step.isDirectory)
          : step.dst;

      await safeMove(actualSrc, finalTarget);
      succeeded.set(step.index, finalTarget);
    } catch (err) {
      if (step.tempPath) {
        await fs.rename(step.tempPath, step.src).catch(() => {});
      }
      errors.push({
        path: step.src,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { succeeded, errors };
}

export async function undoHistoryTransaction(transactionId: string): Promise<UndoResult> {
  const data = await loadUserData();
  const tx = data.history.find((h) => h.id === transactionId);
  if (!tx) {
    throw new Error('Geri alınacak işlem kaydı bulunamadı.');
  }
  if (tx.undone) {
    throw new Error('Bu işlem zaten geri alınmış.');
  }

  const steps: Array<{ index: number; src: string; dst: string }> = [];
  for (let i = tx.moves.length - 1; i >= 0; i--) {
    steps.push({ index: i, src: tx.moves[i].to, dst: tx.moves[i].from });
  }

  const { succeeded, errors } = await executeReversibleBatchMoves(steps, 'undo');
  const restoredCount = succeeded.size;
  let removedDirs = 0;

  // Keep transaction moves aligned with any collision-adjusted restore path so Redo tracks the exact file
  const updatedMoves = tx.moves.map((m, idx) => {
    const actualFrom = succeeded.get(idx);
    return actualFrom ? { from: actualFrom, to: m.to } : m;
  });

  // Clean up created directories if they are now empty
  const sortedDirs = [...tx.createdDirs].sort((a, b) => b.length - a.length);
  for (const dir of sortedDirs) {
    try {
      const entries = await fs.readdir(dir);
      if (entries.length === 0) {
        await fs.rmdir(dir);
        removedDirs++;
      }
    } catch {
      // ignore non-empty or already removed
    }
  }

  // Only mark transaction as fully undone when zero errors remain;
  // partial failure (e.g. locked file or ENOSPC) leaves tx.undone = false so retry can recover remaining items.
  if (errors.length === 0 && (restoredCount > 0 || tx.moves.length === 0)) {
    await updateHistoryTransactionState(transactionId, true, updatedMoves);
  } else if (restoredCount > 0) {
    await updateHistoryTransactionState(transactionId, false, updatedMoves);
  }

  return {
    transactionId,
    restoredCount,
    failedCount: errors.length,
    removedDirs,
    errors,
  };
}

export async function redoHistoryTransaction(transactionId: string): Promise<RedoResult> {
  const data = await loadUserData();
  const tx = data.history.find((h) => h.id === transactionId);
  if (!tx) {
    throw new Error('Yinelenecek işlem kaydı bulunamadı.');
  }
  if (!tx.undone) {
    throw new Error('Bu işlem zaten uygulanmış durumda.');
  }

  const steps = tx.moves.map((m, index) => ({ index, src: m.from, dst: m.to }));
  const { succeeded, errors } = await executeReversibleBatchMoves(steps, 'redo');
  const reappliedCount = succeeded.size;

  const updatedMoves = tx.moves.map((m, idx) => {
    const actualTo = succeeded.get(idx);
    return actualTo ? { from: m.from, to: actualTo } : m;
  });

  if (reappliedCount > 0 || tx.moves.length === 0) {
    await updateHistoryTransactionState(transactionId, false, updatedMoves);
  }

  return {
    transactionId,
    reappliedCount,
    failedCount: errors.length,
    errors,
  };
}
