use std::collections::HashSet;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use crate::types::{UndoRedoActionResult, UndoRedoDirection, UndoRedoStatus};

pub const MAX_UNDO_STACK_SIZE: usize = 50;

pub type BoxFutureResult = Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'static>>;
pub type UndoRedoCallback = Arc<dyn Fn() -> BoxFutureResult + Send + Sync + 'static>;

#[derive(Clone)]
pub struct UndoRedoOperation {
    pub id: String,
    pub label: String,
    pub undo: UndoRedoCallback,
    pub redo: UndoRedoCallback,
}

struct StackState {
    undo_stack: Vec<UndoRedoOperation>,
    redo_stack: Vec<UndoRedoOperation>,
    busy: bool,
}

/// Global Undo/Redo stack matching `electron/services/undoRedoManager.ts`.
pub struct UndoRedoManager {
    state: Mutex<StackState>,
}

impl Default for UndoRedoManager {
    fn default() -> Self {
        Self::new()
    }
}

impl UndoRedoManager {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(StackState {
                undo_stack: Vec::new(),
                redo_stack: Vec::new(),
                busy: false,
            }),
        }
    }

    pub fn push(&self, op: UndoRedoOperation) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.undo_stack.push(op);
        if s.undo_stack.len() > MAX_UNDO_STACK_SIZE {
            s.undo_stack.remove(0);
        }
        s.redo_stack.clear();
    }

    pub fn seed_undo(&self, ops: Vec<UndoRedoOperation>) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let existing: HashSet<String> = s.undo_stack.iter().map(|o| o.id.clone()).collect();
        let mut combined: Vec<UndoRedoOperation> = ops
            .into_iter()
            .filter(|o| !existing.contains(&o.id))
            .collect();
        combined.append(&mut s.undo_stack);
        if combined.len() > MAX_UNDO_STACK_SIZE {
            let drain_count = combined.len() - MAX_UNDO_STACK_SIZE;
            combined.drain(0..drain_count);
        }
        s.undo_stack = combined;
    }

    pub fn sync_history_manual_undo(&self, transaction_id: &str, op: UndoRedoOperation) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.undo_stack.retain(|o| o.id != transaction_id);
        s.redo_stack.retain(|o| o.id != transaction_id);
        s.redo_stack.push(op);
        if s.redo_stack.len() > MAX_UNDO_STACK_SIZE {
            s.redo_stack.remove(0);
        }
    }

    pub fn sync_history_manual_redo(&self, transaction_id: &str, op: UndoRedoOperation) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.redo_stack.retain(|o| o.id != transaction_id);
        s.undo_stack.retain(|o| o.id != transaction_id);
        s.undo_stack.push(op);
        if s.undo_stack.len() > MAX_UNDO_STACK_SIZE {
            s.undo_stack.remove(0);
        }
    }

    pub fn get_status(&self) -> UndoRedoStatus {
        let s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        status_from_state(&s)
    }

    pub fn clear(&self) {
        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.undo_stack.clear();
        s.redo_stack.clear();
    }

    pub async fn undo(&self) -> UndoRedoActionResult {
        let op = {
            let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if s.busy {
                return UndoRedoActionResult {
                    ok: false,
                    direction: UndoRedoDirection::Undo,
                    label: None,
                    error: Some("İşlem devam ediyor.".into()),
                    status: status_from_state(&s),
                };
            }
            let Some(op) = s.undo_stack.pop() else {
                return UndoRedoActionResult {
                    ok: false,
                    direction: UndoRedoDirection::Undo,
                    label: None,
                    error: None,
                    status: status_from_state(&s),
                };
            };
            s.busy = true;
            op
        };

        let result = (op.undo)().await;

        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.busy = false;
        match result {
            Ok(()) => {
                let label = op.label.clone();
                s.redo_stack.push(op);
                if s.redo_stack.len() > MAX_UNDO_STACK_SIZE {
                    s.redo_stack.remove(0);
                }
                UndoRedoActionResult {
                    ok: true,
                    direction: UndoRedoDirection::Undo,
                    label: Some(label),
                    error: None,
                    status: status_from_state(&s),
                }
            }
            Err(err) => UndoRedoActionResult {
                ok: false,
                direction: UndoRedoDirection::Undo,
                label: Some(op.label),
                error: Some(err),
                status: status_from_state(&s),
            },
        }
    }

    pub async fn redo(&self) -> UndoRedoActionResult {
        let op = {
            let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if s.busy {
                return UndoRedoActionResult {
                    ok: false,
                    direction: UndoRedoDirection::Redo,
                    label: None,
                    error: Some("İşlem devam ediyor.".into()),
                    status: status_from_state(&s),
                };
            }
            let Some(op) = s.redo_stack.pop() else {
                return UndoRedoActionResult {
                    ok: false,
                    direction: UndoRedoDirection::Redo,
                    label: None,
                    error: None,
                    status: status_from_state(&s),
                };
            };
            s.busy = true;
            op
        };

        let result = (op.redo)().await;

        let mut s = self.state.lock().unwrap_or_else(|e| e.into_inner());
        s.busy = false;
        match result {
            Ok(()) => {
                let label = op.label.clone();
                s.undo_stack.push(op);
                if s.undo_stack.len() > MAX_UNDO_STACK_SIZE {
                    s.undo_stack.remove(0);
                }
                UndoRedoActionResult {
                    ok: true,
                    direction: UndoRedoDirection::Redo,
                    label: Some(label),
                    error: None,
                    status: status_from_state(&s),
                }
            }
            Err(err) => UndoRedoActionResult {
                ok: false,
                direction: UndoRedoDirection::Redo,
                label: Some(op.label),
                error: Some(err),
                status: status_from_state(&s),
            },
        }
    }
}

fn status_from_state(s: &StackState) -> UndoRedoStatus {
    UndoRedoStatus {
        can_undo: !s.undo_stack.is_empty(),
        can_redo: !s.redo_stack.is_empty(),
        next_undo_label: s.undo_stack.last().map(|o| o.label.clone()),
        next_redo_label: s.redo_stack.last().map(|o| o.label.clone()),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicI32, Ordering};

    use super::*;

    fn counter_op(id: &str, label: &str, counter: Arc<AtomicI32>) -> UndoRedoOperation {
        let c1 = counter.clone();
        let c2 = counter;
        UndoRedoOperation {
            id: id.into(),
            label: label.into(),
            undo: Arc::new(move || {
                let c = c1.clone();
                Box::pin(async move {
                    c.fetch_sub(1, Ordering::SeqCst);
                    Ok(())
                })
            }),
            redo: Arc::new(move || {
                let c = c2.clone();
                Box::pin(async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Ok(())
                })
            }),
        }
    }

    #[tokio::test]
    async fn push_undo_redo_and_branch_invalidation() {
        let mgr = UndoRedoManager::new();
        let counter = Arc::new(AtomicI32::new(2));

        mgr.push(counter_op("1", "First", counter.clone()));
        mgr.push(counter_op("2", "Second", counter.clone()));

        assert_eq!(mgr.get_status().next_undo_label.as_deref(), Some("Second"));
        let r1 = mgr.undo().await;
        assert!(r1.ok);
        assert_eq!(counter.load(Ordering::SeqCst), 1);
        assert_eq!(r1.status.next_redo_label.as_deref(), Some("Second"));

        let r2 = mgr.redo().await;
        assert!(r2.ok);
        assert_eq!(counter.load(Ordering::SeqCst), 2);

        // Undo then push a new action -> redo branch must clear
        assert!(mgr.undo().await.ok);
        assert!(mgr.get_status().can_redo);
        mgr.push(counter_op("3", "Third", counter.clone()));
        assert!(!mgr.get_status().can_redo);
        assert_eq!(mgr.get_status().next_undo_label.as_deref(), Some("Third"));
    }

    #[tokio::test]
    async fn enforces_max_stack_size_of_50() {
        let mgr = UndoRedoManager::new();
        let counter = Arc::new(AtomicI32::new(0));
        for i in 0..60 {
            mgr.push(counter_op(&format!("id-{i}"), &format!("Op {i}"), counter.clone()));
        }
        let mut count = 0;
        while mgr.undo().await.ok {
            count += 1;
        }
        assert_eq!(count, MAX_UNDO_STACK_SIZE);
    }
}
