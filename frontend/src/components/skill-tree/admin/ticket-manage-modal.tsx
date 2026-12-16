'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Loader2, Send, X } from 'lucide-react';
import { api } from '@/lib/api';
import {
  ANSWER_IMAGE_MAX,
  ANSWER_MAX,
  TICKET_CATEGORIES,
  ticketCode,
  type TicketDetail,
  type TicketPriority,
  type TicketStatus,
} from '@/components/support/ticket-model';
import type { User } from '@/lib/types';
import { TicketNotesModal } from './ticket-notes-modal';
import {
  formatDateTime,
  PrioritySelect,
  StatusCards,
  TICKET_BLUE,
  TICKET_GREEN,
  TICKET_YELLOW,
} from './ticket-parts';

const PANEL = '#0A0F1C';
const BUBBLE = '#515A7C';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

type Admin = Pick<User, 'id' | 'email' | 'nickname'>;

/** What the table must learn from a change made inside the modal. */
export type TicketPatch = Partial<{ status: TicketStatus; priority: TicketPriority; assigneeId: string | null; assignee: string | null; notesCount: number; updatedAt: string }>;

const adminName = (a: Admin) => a.nickname || a.email;

/**
 * Management of one ticket: header with the number and the subject, state, the three actions (assign, notes,
 * close/reopen), and the resolution chat: the player's description, the admins' answers (an answer may carry a
 * picture; only admins can attach one) and the composer. A yellow dot under the last bubble flags internal notes.
 */
export function TicketManageModal({
  ticketId,
  onPatch,
  onClose,
}: {
  ticketId: string;
  onPatch: (id: string, patch: TicketPatch) => void;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [admins, setAdmins] = useState<Admin[] | null>(null);
  const [text, setText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.admin.tickets
      .get(ticketId)
      .then((d) => {
        setDetail(d);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'No se pudo cargar el ticket'));
  }, [ticketId]);

  useEffect(load, [load]);

  useEffect(() => {
    if (notesOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, notesOpen]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView?.({ block: 'nearest' });
  }, [detail?.messages.length]);

  async function run(action: () => Promise<unknown>, patch?: TicketPatch, fallback = 'No se pudo completar la acción.') {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (patch) onPatch(ticketId, { ...patch, updatedAt: new Date().toISOString() });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const closed = detail?.status === 'closed';

  async function openAssign() {
    setAssignOpen((v) => !v);
    if (admins) return;
    try {
      const all = await api.admin.users();
      setAdmins(all.filter((u) => (u.role === 'admin' || u.role === 'moderador') && u.is_active));
    } catch {
      setError('No se pudo cargar la lista de administradores.');
    }
  }

  function pickImage(file: File | undefined) {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError('Formato de imagen no permitido: usa PNG, JPG o WEBP.');
    if (file.size > ANSWER_IMAGE_MAX) return setError('La imagen supera el máximo de 2 MB.');
    setError(null);
    setImage(file);
  }

  async function send() {
    const body = text.trim();
    if (!detail || !body || busy) return;
    if (body.length > ANSWER_MAX) return setError(`La respuesta supera el máximo de ${ANSWER_MAX} caracteres.`);
    await run(
      async () => {
        await api.admin.tickets.reply(detail.id, body, image);
        setText('');
        setImage(null);
        if (fileRef.current) fileRef.current.value = '';
      },
      undefined,
      'No se pudo enviar la respuesta.',
    );
    onPatch(ticketId, { updatedAt: new Date().toISOString() });
  }

  const lastBubble = detail ? (detail.messages.length ? `m-${detail.messages[detail.messages.length - 1].id}` : 'user') : '';
  const noteDot = (key: string) =>
    detail && detail.notes.length > 0 && key === lastBubble ? (
      <button
        type="button"
        onClick={() => setNotesOpen(true)}
        aria-label={`Hay ${detail.notes.length} notas internas: abrirlas`}
        title="Hay notas internas"
        className="absolute bottom-2 left-2 h-4 w-4 rounded-full ring-white focus-visible:outline-none focus-visible:ring-2"
        style={{ background: TICKET_YELLOW }}
      />
    ) : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Gestión del ticket"
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl p-5 font-terminal shadow-2xl sm:p-6"
        style={{ background: PANEL, border: '1px solid #1d2742' }}
      >
        <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 text-white/50 hover:text-white">
          <X size={18} />
        </button>

        {!detail ? (
          <div className="py-16 text-center text-xs lowercase text-white/60">
            {loadError ? (
              <>
                <p role="alert" className="text-red-400">{loadError}</p>
                <button type="button" onClick={load} className="mt-3 rounded-full border border-white/20 px-4 py-1.5 font-semibold text-white/80">
                  reintentar
                </button>
              </>
            ) : (
              <Loader2 className="mx-auto animate-spin" size={20} />
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
              <h3 className="text-3xl font-bold" style={{ color: TICKET_GREEN, textShadow: '0 0 14px rgba(155,232,1,0.45)' }}>
                Ticket {ticketCode(detail.number)}
              </h3>
              <div className="relative flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openAssign()}
                  aria-expanded={assignOpen}
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-[#06121c]"
                  style={{ background: '#03A9DC' }}
                >
                  Asignar a
                </button>
                <button
                  type="button"
                  onClick={() => setNotesOpen(true)}
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-[#1b1400]"
                  style={{ background: TICKET_YELLOW }}
                >
                  Ver notas{detail.notes.length > 0 ? ` (${detail.notes.length})` : ''}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api.admin.tickets.setStatus(detail.id, closed ? 'open' : 'closed'),
                      { status: closed ? 'open' : 'closed' },
                    )
                  }
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  style={{ background: TICKET_BLUE }}
                >
                  {closed ? 'Reabrir ticket' : 'Cerrar ticket'}
                </button>

                {assignOpen && (
                  <div
                    role="listbox"
                    aria-label="Asignar ticket a"
                    className="absolute right-0 top-full z-10 mt-1 max-h-56 w-60 overflow-y-auto rounded-lg border p-1 text-sm shadow-xl"
                    style={{ background: '#0C1222', borderColor: '#2A3350' }}
                  >
                    {!admins ? (
                      <Loader2 size={14} className="m-2 animate-spin text-white/60" />
                    ) : (
                      <>
                        <button
                          type="button"
                          role="option"
                          aria-selected={!detail.assigneeId}
                          onClick={() => {
                            setAssignOpen(false);
                            void run(() => api.admin.tickets.assign(detail.id, ''), { assigneeId: null, assignee: null });
                          }}
                          className="block w-full rounded px-3 py-1.5 text-left text-white/60 hover:bg-white/10"
                        >
                          sin asignar
                        </button>
                        {admins.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            role="option"
                            aria-selected={detail.assigneeId === a.id}
                            onClick={() => {
                              setAssignOpen(false);
                              void run(() => api.admin.tickets.assign(detail.id, a.id), { assigneeId: a.id, assignee: adminName(a) });
                            }}
                            className="block w-full truncate rounded px-3 py-1.5 text-left text-white hover:bg-white/10"
                            style={detail.assigneeId === a.id ? { color: TICKET_GREEN } : undefined}
                          >
                            {adminName(a)}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <h4 className="mt-2 break-words text-xl font-semibold text-white">Asunto: {detail.subject}</h4>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white">
              <span className="flex items-center gap-2">
                Estado: <StatusCards status={detail.status} />
              </span>
              <span className="text-xs lowercase text-white/50">a cargo: {detail.assignee ?? 'sin asignar'}</span>
            </div>

            {error && (
              <p role="alert" className="mt-2 text-xs text-red-400">
                {error}
              </p>
            )}

            <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pr-2" aria-label="Conversación">
              {/* The player's description */}
              <div>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <p className="text-sm font-semibold text-white">
                    {detail.requester}{' '}
                    <span className="text-[10px] font-normal text-white/40">
                      {formatDateTime(detail.createdAt)} | tickets del usuario: {detail.requesterTickets}
                    </span>
                  </p>
                  <label className="flex items-center gap-2 text-xs text-white/50">
                    Prioridad:
                    <PrioritySelect
                      label="Prioridad del ticket"
                      value={detail.priority}
                      disabled={busy}
                      onChange={(p) => void run(() => api.admin.tickets.setPriority(detail.id, p), { priority: p })}
                    />
                  </label>
                </div>
                <div className="relative mt-1 rounded-2xl px-4 py-3 pb-7 text-sm leading-relaxed text-white" style={{ background: BUBBLE }}>
                  <p className="mb-2 text-[11px] lowercase text-white/60">
                    origen: {detail.module}
                    {detail.refLabel ? ` · ${detail.refLabel}` : ''} ·{' '}
                    {TICKET_CATEGORIES[detail.module]?.find((c) => c.id === detail.category)?.label ?? detail.category}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{detail.description}</p>
                  {noteDot('user')}
                </div>
              </div>

              {/* The admins' answers */}
              {detail.messages.map((m) => (
                <div key={m.id}>
                  <p className="text-right text-sm font-semibold" style={{ color: TICKET_GREEN }}>
                    {m.author} <span className="text-[10px] font-normal text-white/40">{formatDateTime(m.createdAt)}</span>
                  </p>
                  <div className="relative mt-1 rounded-2xl px-4 py-3 pb-7 text-sm leading-relaxed text-white" style={{ background: BUBBLE }}>
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    {m.hasImage && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={api.admin.tickets.imageUrl(detail.id, m.id)}
                        alt="Imagen adjunta a la respuesta"
                        className="mt-2 max-h-56 max-w-full rounded-lg"
                      />
                    )}
                    {noteDot(`m-${m.id}`)}
                  </div>
                </div>
              ))}
              <div ref={chatEnd} />
            </div>

            {/* Composer */}
            <div className="mt-3">
              <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  aria-label="Elegir imagen"
                  onChange={(e) => pickImage(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={closed}
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 text-white/60 hover:text-white disabled:opacity-40"
                >
                  <ImagePlus size={16} style={{ color: TICKET_GREEN }} /> Insertar imagen
                </button>
                {image && (
                  <span className="flex items-center gap-1 text-white/80">
                    {image.name}
                    <button
                      type="button"
                      aria-label="Quitar imagen"
                      onClick={() => {
                        setImage(null);
                        if (fileRef.current) fileRef.current.value = '';
                      }}
                      className="text-white/50 hover:text-white"
                    >
                      <X size={12} />
                    </button>
                  </span>
                )}
                <button type="button" onClick={() => setNotesOpen(true)} className="font-semibold hover:underline" style={{ color: TICKET_YELLOW }}>
                  Agregar nota
                </button>
              </div>
              <div className="relative">
                <textarea
                  aria-label="Respuesta al usuario"
                  value={text}
                  disabled={closed || busy}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={ANSWER_MAX}
                  rows={3}
                  placeholder={closed ? 'El ticket está cerrado: reábrelo para responder.' : 'Escribe la respuesta para el usuario…'}
                  className="w-full resize-none rounded-2xl px-4 py-3 pr-12 text-sm text-white placeholder:text-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
                  style={{ background: BUBBLE }}
                />
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={closed || busy || !text.trim()}
                  aria-label="Enviar respuesta"
                  className="absolute bottom-3 right-3 disabled:opacity-40"
                  style={{ color: TICKET_GREEN }}
                >
                  {busy ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {notesOpen && detail && (
        <TicketNotesModal
          ticketId={detail.id}
          notes={detail.notes}
          onClose={() => setNotesOpen(false)}
          onAdded={(n) => {
            setDetail({ ...detail, notes: [...detail.notes, n] });
            onPatch(detail.id, { notesCount: detail.notes.length + 1 });
          }}
        />
      )}
    </div>,
    document.body,
  );
}
