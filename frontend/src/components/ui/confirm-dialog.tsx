'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';

const DANGER = '#ef4444';
const ACCENT = '#9BE801';

/**
 * A warning modal that replaces the browser's `window.confirm`: dark panel in the platform's look, a red
 * accent for destructive actions, Cancel + confirm buttons. While `busy` both buttons (and Escape / clicking
 * outside) are disabled and the confirm one shows a spinner, so a second click cannot send the action twice.
 * Cancel has the focus when it opens, so an accidental Enter never confirms a destructive action.
 * `tone="accent"` swaps the red for the platform's lime for actions that cost something but destroy nothing (spending points).
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  busy = false,
  tone = 'danger',
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  tone?: 'danger' | 'accent';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const main = tone === 'accent' ? ACCENT : DANGER;
  const rgb = tone === 'accent' ? '155,232,1' : '239,68,68';

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        aria-busy={busy}
        className="w-full max-w-md rounded-lg border p-6 font-terminal shadow-2xl"
        style={{ background: '#0C1222', borderColor: `rgba(${rgb},0.55)`, boxShadow: `0 0 28px rgba(${rgb},0.15)` }}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md" style={{ background: `rgba(${rgb},0.15)`, color: main }}>
            <AlertTriangle size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="confirm-title" className="text-base font-bold text-white">
              {title}
            </h2>
            <div id="confirm-body" className="mt-2 text-sm leading-relaxed text-white/75">
              {children}
            </div>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded border border-white/25 px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="flex items-center gap-2 rounded px-4 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-70"
            style={{ background: main, color: tone === 'accent' ? '#0C1222' : '#fff' }}
          >
            {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
