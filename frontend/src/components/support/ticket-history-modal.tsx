'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useNotices } from '@/lib/notices.store';
import { formatDateTime, statusLabel } from './ticket-format';
import { TICKET_CATEGORIES, ticketCode, type MyTicket } from './ticket-model';
import { fetchMyTicket, fetchMyTickets, fetchUnreadTickets, markTicketSeen } from './ticket-service';

const ACCENT = '#9BE801';
const PANEL = '#0C1222';
const BUBBLE = '#1B2440';
const RED = '#C8102E';

const statusColor = (s: MyTicket['status']) => (s === 'closed' ? RED : ACCENT);

function StatusChip({ status }: { status: MyTicket['status'] }) {
  const color = statusColor(status);
  return (
    <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color, border: `1px solid ${color}80`, background: `${color}22` }}>
      {statusLabel(status)}
    </span>
  );
}

/**
 * The player's ticket history: the list of what they sent (state, subject, date, a "nueva respuesta" marker)
 * and, one level in, a ticket's conversation: their description, the administrators' public answers with
 * their pictures. Internal notes are never part of what the server sends here.
 *
 * Opening a ticket marks its answers as read, and the sidebar's red "!" on AJUSTES is recomputed from the
 * server's count right after, so it goes away once nothing is left unread.
 */
export function TicketHistoryModal({ onClose }: { onClose: () => void }) {
  const [tickets, setTickets] = useState<MyTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<MyTicket | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchMyTickets()
      .then((list) => {
        setTickets(list);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudieron cargar tus tickets.'));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (open) setOpen(null);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  async function openTicket(t: MyTicket) {
    setOpening(t.id);
    setError(null);
    try {
      const full = await fetchMyTicket(t.id);
      setOpen(full);
      if (full.unread) {
        // The answers are on screen now: record it, then let the sidebar recount from the server.
        await markTicketSeen(full.id);
        setTickets((cur) => cur && cur.map((x) => (x.id === full.id ? { ...x, unread: false } : x)));
        setOpen({ ...full, unread: false });
        useNotices.getState().setTicketReplies(await fetchUnreadTickets());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el ticket.');
    } finally {
      setOpening(null);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Historial de tickets"
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl p-6 font-terminal text-white shadow-2xl"
        style={{ background: PANEL, border: '1px solid #1d2742', boxShadow: '0 0 40px rgba(155,232,1,0.12)' }}
      >
        <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-4 top-4 text-white/50 hover:text-white">
          <X size={20} />
        </button>

        {open ? (
          <>
            <button
              type="button"
              onClick={() => setOpen(null)}
              className="mb-3 flex w-fit items-center gap-1.5 text-xs lowercase text-white/60 hover:text-white"
            >
              <ArrowLeft size={14} /> volver al historial
            </button>
            <div className="flex flex-wrap items-center gap-3 pr-8">
              <h2 className="text-2xl font-bold" style={{ color: ACCENT }}>
                Ticket {ticketCode(open.number)}
              </h2>
              <StatusChip status={open.status} />
            </div>
            <p className="mt-1 break-words text-lg font-semibold">{open.subject}</p>
            <p className="mt-0.5 text-[11px] lowercase text-white/50">
              {open.module}
              {open.refLabel ? ` · ${open.refLabel}` : ''} ·{' '}
              {TICKET_CATEGORIES[open.module]?.find((c) => c.id === open.category)?.label ?? open.category}
            </p>

            <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1" aria-label="Conversación del ticket">
              <div>
                <p className="text-sm font-semibold">
                  Tú <span className="text-[10px] font-normal text-white/40">{formatDateTime(open.createdAt)}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-relaxed" style={{ background: BUBBLE }}>
                  {open.description}
                </p>
              </div>
              {open.replies.length === 0 ? (
                <p className="py-4 text-center text-xs lowercase text-white/50">
                  {open.status === 'closed' ? 'este ticket se cerró sin respuestas.' : 'todavía no hay respuesta: el equipo lo está revisando.'}
                </p>
              ) : (
                open.replies.map((m) => (
                  <div key={m.id}>
                    <p className="text-right text-sm font-semibold" style={{ color: ACCENT }}>
                      {m.author} <span className="text-[10px] font-normal text-white/40">{formatDateTime(m.createdAt)}</span>
                    </p>
                    <div className="mt-1 rounded-2xl px-4 py-3 text-sm leading-relaxed" style={{ background: '#2A3558' }}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      {m.hasImage && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={api.tickets.imageUrl(open.id, m.id)}
                          alt="Imagen adjunta por el administrador"
                          className="mt-2 max-h-64 max-w-full rounded-lg"
                        />
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <>
            <h2 className="pr-8 text-2xl font-bold" style={{ color: ACCENT, textShadow: '0 0 14px rgba(155,232,1,0.35)' }}>
              Historial de tickets
            </h2>
            <p className="mt-1 text-xs lowercase text-white/50">lo que has reportado y lo que el equipo te respondió.</p>

            {error && (
              <p role="alert" className="mt-3 text-xs text-red-400">
                {error}{' '}
                <button type="button" onClick={load} className="underline">
                  reintentar
                </button>
              </p>
            )}

            <div className="mt-4 min-h-[120px] flex-1 space-y-2 overflow-y-auto pr-1">
              {tickets === null && !error ? (
                <Loader2 className="mx-auto mt-8 animate-spin text-white/60" size={22} />
              ) : tickets && tickets.length === 0 ? (
                <p className="py-10 text-center text-xs lowercase text-white/50">todavía no has enviado ningún ticket.</p>
              ) : (
                tickets?.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void openTicket(t)}
                    disabled={opening === t.id}
                    aria-label={`Abrir ticket ${ticketCode(t.number)}: ${t.subject}${t.unread ? ' (respuesta nueva)' : ''}`}
                    className="flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:border-[#9BE801] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] disabled:cursor-wait"
                    style={{ background: BUBBLE, borderColor: t.unread ? ACCENT : '#2A3350' }}
                  >
                    <span className="w-10 shrink-0 text-sm font-bold text-white/70">{ticketCode(t.number)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{t.subject}</span>
                      <span className="block text-[11px] text-white/45">
                        {formatDateTime(t.createdAt)} · {t.replyCount === 0 ? 'sin respuestas' : `${t.replyCount} ${t.replyCount === 1 ? 'respuesta' : 'respuestas'}`}
                      </span>
                    </span>
                    {t.unread && (
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: RED }}>
                        nueva
                      </span>
                    )}
                    {opening === t.id ? <Loader2 size={14} className="animate-spin" /> : <StatusChip status={t.status} />}
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
