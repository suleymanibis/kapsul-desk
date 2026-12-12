import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ApplyPlanResult, HistoryTransaction, PlannedMove, RedoResult, UndoResult } from '../../shared/types';
import { appendHistoryTransaction, loadUserData, markHistoryRedone, markHistoryUndone } from './storageService';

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
      await fs.cp(from, to, { recursive: true });
      await fs.rm(from, { recursive: true, force: true });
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

      if (!(await pathExists(move.sourcePath))) {
        errors.push({ path: move.sourcePath, message: 'Kaynak dosya bulunamadı.' });
        continue;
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
    await appendHistoryTransaction(tx);
  }

  return {
    transactionId,
    movedCount: executedMoves.length,
    failedCount: errors.length,
    errors,
  };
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

  let restoredCount = 0;
  let removedDirs = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (let i = tx.moves.length - 1; i >= 0; i--) {
    const item = tx.moves[i];
    try {
      if (!(await pathExists(item.to))) {
        errors.push({ path: item.to, message: 'Taşınan dosya artık mevcut değil.' });
        continue;
      }
      const origDir = path.dirname(item.from);
      await fs.mkdir(origDir, { recursive: true });
      const origName = path.basename(item.from);
      const isCaseOnlyRestore = item.from.toLowerCase() === item.to.toLowerCase();

      if (isCaseOnlyRestore) {
        if (item.from !== item.to) {
          const tempHop = path.join(origDir, `.kapsul-undo-${crypto.randomBytes(4).toString('hex')}`);
          await fs.rename(item.to, tempHop);
          await fs.rename(tempHop, item.from);
        }
      } else {
        const restoreTarget = (await pathExists(item.from))
          ? await resolveCollisionPath(origDir, origName)
          : item.from;
        await safeMove(item.to, restoreTarget);
      }
      restoredCount++;
    } catch (err) {
      errors.push({
        path: item.to,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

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

  await markHistoryUndone(transactionId);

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

  let reappliedCount = 0;
  const errors: Array<{ path: string; message: string }> = [];

  for (let i = 0; i < tx.moves.length; i++) {
    const item = tx.moves[i];
    try {
      if (!(await pathExists(item.from))) {
        errors.push({ path: item.from, message: 'Kaynak dosya artık mevcut değil.' });
        continue;
      }
      const targetDir = path.dirname(item.to);
      await fs.mkdir(targetDir, { recursive: true });
      const targetName = path.basename(item.to);
      const isCaseOnlyRename = item.from.toLowerCase() === item.to.toLowerCase();

      if (isCaseOnlyRename) {
        if (item.from !== item.to) {
          const tempHop = path.join(targetDir, `.kapsul-redo-${crypto.randomBytes(4).toString('hex')}`);
          await fs.rename(item.from, tempHop);
          await fs.rename(tempHop, item.to);
        }
      } else {
        const finalTarget = (await pathExists(item.to))
          ? await resolveCollisionPath(targetDir, targetName)
          : item.to;
        await safeMove(item.from, finalTarget);
      }
      reappliedCount++;
    } catch (err) {
      errors.push({
        path: item.from,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await markHistoryRedone(transactionId);

  return {
    transactionId,
    reappliedCount,
    failedCount: errors.length,
    errors,
  };
}
