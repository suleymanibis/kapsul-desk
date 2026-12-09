import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Info, Loader2 } from 'lucide-react';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  variant?: 'primary' | 'danger' | 'warning';
  busy?: boolean;
  confirmDisabled?: boolean;
  confirmIcon?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  variant = 'primary',
  busy = false,
  confirmDisabled = false,
  confirmIcon,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();

  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const busyRef = useRef(busy);
  const onCancelRef = useRef(onCancel);
  const variantRef = useRef(variant);
  busyRef.current = busy;
  onCancelRef.current = onCancel;
  variantRef.current = variant;

  // Store previously focused element, move focus into modal on open, and restore on close.
  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = requestAnimationFrame(() => {
      if (variantRef.current === 'primary' && confirmBtnRef.current && !confirmBtnRef.current.disabled) {
        confirmBtnRef.current.focus();
      } else if (cancelBtnRef.current && !cancelBtnRef.current.disabled) {
        cancelBtnRef.current.focus();
      } else {
        dialogRef.current?.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!busyRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCancelRef.current();
        }
        return;
      }

      if (e.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!active || active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        requestAnimationFrame(() => {
          if (prev.isConnected) prev.focus();
        });
      }
    };
  }, [open]);

  if (!open) return null;

  const iconColor =
    variant === 'danger'
      ? 'var(--status-danger)'
      : variant === 'warning'
        ? 'var(--status-warn)'
        : 'var(--accent-primary)';

  const confirmBtnClass =
    variant === 'danger'
      ? 'btn btn-danger'
      : variant === 'primary'
        ? 'btn btn-primary'
        : 'btn';

  const warningBtnStyle =
    variant === 'warning'
      ? {
          background: 'var(--status-warn-dim)',
          borderColor: 'var(--status-warn-border)',
          color: 'var(--status-warn-ink)',
        }
      : undefined;

  return createPortal(
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ outline: 'none' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span
            aria-hidden="true"
            style={{
              width: 30,
              height: 30,
              borderRadius: 'var(--radius-sm)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              background:
                variant === 'danger'
                  ? 'var(--status-danger-dim)'
                  : variant === 'warning'
                    ? 'var(--status-warn-dim)'
                    : 'var(--accent-primary-dim)',
              border: `1px solid ${
                variant === 'danger'
                  ? 'var(--status-danger-border)'
                  : variant === 'warning'
                    ? 'var(--status-warn-border)'
                    : 'var(--accent-primary-border)'
              }`,
              color: iconColor,
            }}
          >
            {variant === 'primary' ? <Info size={16} /> : <AlertTriangle size={16} />}
          </span>
          <h3 id={titleId} style={{ margin: 0 }}>
            {title}
          </h3>
        </div>

        {description && (
          <div
            id={descriptionId}
            style={{
              margin: '0 0 14px',
              color: 'var(--ink-secondary)',
              fontSize: 13,
              lineHeight: 1.55,
            }}
          >
            {description}
          </div>
        )}

        {children && <div style={{ marginBottom: 16 }}>{children}</div>}

        <div className="modal-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className={confirmBtnClass}
            style={warningBtnStyle}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {busy ? <Loader2 size={14} className="spin" /> : confirmIcon}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
