'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, StickyNote, X } from 'lucide-react';
import { api } from '@/lib/api';
import { NOTE_MAX, type TicketNote } from '@/components/support/ticket-model';
import { formatDateTime, TICKET_YELLOW } from './ticket-parts';

/**
 * Internal notes of a ticket: read the admins' notes and add one. Players never get them: the endpoints that
 * return or create notes live under /admin and the player's own routes do not include them.
 */
export function TicketNotesModal({
  ticketId,
  notes,
  onAdded,
  onClose,
}: {
  ticketId: string;
  notes: TicketNote[];
  onAdded: (n: TicketNote) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    areaRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  async function add() {
    const body = text.trim();
    if (!body || sending) return;
    if (body.length > NOTE_MAX) return setError(`La nota supera el máximo de ${NOTE_MAX} caracteres.`);
    setSending(true);
    setError(null);
    try {
      onAdded(await api.admin.tickets.addNote(ticketId, body));
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la nota.');
    } finally {
      setSending(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notas internas"
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl p-5 font-terminal shadow-2xl"
        style={{ background: '#0C1222', border: `1px solid ${TICKET_YELLOW}` }}
      >
        <div className="flex items-center gap-2">
          <StickyNote size={18} style={{ color: TICKET_YELLOW }} />
          <h3 className="text-base font-bold text-white">Notas internas</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar notas" className="ml-auto text-white/60 hover:text-white">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-[11px] lowercase text-white/50">solo las ven los administradores; el usuario nunca.</p>

        <div className="mt-3 min-h-[80px] flex-1 space-y-2 overflow-y-auto pr-1">
          {notes.length === 0 ? (
            <p className="py-6 text-center text-xs lowercase text-white/50">todavía no hay anotaciones.</p>
          ) : (
            notes.map((n) => (
              <div key={n.id} className="rounded-lg p-3 text-sm text-[#1b1400]" style={{ background: TICKET_YELLOW }}>
                <p className="whitespace-pre-wrap break-words">{n.body}</p>
                <p className="mt-1 text-[10px] font-semibold opacity-70">
                  {n.author} · {formatDateTime(n.createdAt)}
                </p>
              </div>
            ))
          )}
        </div>

        <label htmlFor="ticket-note" className="mt-3 text-xs italic text-white/70">
          Anotación
        </label>
        <textarea
          id="ticket-note"
          ref={areaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          maxLength={NOTE_MAX}
          placeholder="Escribe una nota para los demás administradores…"
          className="mt-1 resize-none rounded-lg p-2 text-sm text-[#1b1400] placeholder:text-[#1b1400]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          style={{ background: TICKET_YELLOW }}
        />
        {error && (
          <p role="alert" className="mt-1 text-xs text-red-400">
            {error}
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-white/40">
            {text.length}/{NOTE_MAX}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white/80 hover:text-white">
              Cerrar
            </button>
            <button
              type="button"
              onClick={() => void add()}
              disabled={sending || !text.trim()}
              className="flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold text-[#1b1400] disabled:opacity-50"
              style={{ background: TICKET_YELLOW }}
            >
              {sending && <Loader2 size={12} className="animate-spin" />}
              Agregar nota
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
