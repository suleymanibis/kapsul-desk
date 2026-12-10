import type { UndoRedoActionResult, UndoRedoStatus } from '../../shared/types';

export interface UndoRedoOperation {
  id: string;
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

const MAX_STACK_SIZE = 50;

export class UndoRedoManager {
  private undoStack: UndoRedoOperation[] = [];
  private redoStack: UndoRedoOperation[] = [];
  private busy = false;

  push(op: UndoRedoOperation): void {
    this.undoStack.push(op);
    if (this.undoStack.length > MAX_STACK_SIZE) {
      this.undoStack.shift();
    }
    // Any new action invalidates the forward redo branch (standard exact Undo/Redo semantics)
    this.redoStack = [];
  }

  /**
   * Seeds an undoable operation at the bottom of the stack (used on boot for persisted file history)
   * without discarding any in-session operations.
   */
  seedUndo(ops: UndoRedoOperation[]): void {
    const existingIds = new Set(this.undoStack.map((o) => o.id));
    const fresh = ops.filter((o) => !existingIds.has(o.id));
    this.undoStack = [...fresh, ...this.undoStack].slice(-MAX_STACK_SIZE);
  }

  /**
   * Marks an already-executed manual history undo/redo in the stack so Ctrl+Z / Ctrl+Y stays in sync.
   */
  syncHistoryManualUndo(transactionId: string, op: UndoRedoOperation): void {
    const idx = this.undoStack.findIndex((o) => o.id === transactionId);
    if (idx >= 0) {
      this.undoStack.splice(idx, 1);
    }
    this.redoStack = this.redoStack.filter((o) => o.id !== transactionId);
    this.redoStack.push(op);
    if (this.redoStack.length > MAX_STACK_SIZE) {
      this.redoStack.shift();
    }
  }

  syncHistoryManualRedo(transactionId: string, op: UndoRedoOperation): void {
    const idx = this.redoStack.findIndex((o) => o.id === transactionId);
    if (idx >= 0) {
      this.redoStack.splice(idx, 1);
    }
    this.undoStack = this.undoStack.filter((o) => o.id !== transactionId);
    this.undoStack.push(op);
    if (this.undoStack.length > MAX_STACK_SIZE) {
      this.undoStack.shift();
    }
  }

  getStatus(): UndoRedoStatus {
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      nextUndoLabel:
        this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1].label : null,
      nextRedoLabel:
        this.redoStack.length > 0 ? this.redoStack[this.redoStack.length - 1].label : null,
    };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  async undo(): Promise<UndoRedoActionResult> {
    if (this.busy) {
      return { ok: false, direction: 'undo', error: 'İşlem devam ediyor.', status: this.getStatus() };
    }
    const op = this.undoStack.pop();
    if (!op) {
      return { ok: false, direction: 'undo', status: this.getStatus() };
    }
    this.busy = true;
    try {
      await op.undo();
      this.redoStack.push(op);
      if (this.redoStack.length > MAX_STACK_SIZE) {
        this.redoStack.shift();
      }
      return { ok: true, direction: 'undo', label: op.label, status: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        direction: 'undo',
        label: op.label,
        error: err instanceof Error ? err.message : String(err),
        status: this.getStatus(),
      };
    } finally {
      this.busy = false;
    }
  }

  async redo(): Promise<UndoRedoActionResult> {
    if (this.busy) {
      return { ok: false, direction: 'redo', error: 'İşlem devam ediyor.', status: this.getStatus() };
    }
    const op = this.redoStack.pop();
    if (!op) {
      return { ok: false, direction: 'redo', status: this.getStatus() };
    }
    this.busy = true;
    try {
      await op.redo();
      this.undoStack.push(op);
      if (this.undoStack.length > MAX_STACK_SIZE) {
        this.undoStack.shift();
      }
      return { ok: true, direction: 'redo', label: op.label, status: this.getStatus() };
    } catch (err) {
      return {
        ok: false,
        direction: 'redo',
        label: op.label,
        error: err instanceof Error ? err.message : String(err),
        status: this.getStatus(),
      };
    } finally {
      this.busy = false;
    }
  }
}

export const undoRedoManager = new UndoRedoManager();
