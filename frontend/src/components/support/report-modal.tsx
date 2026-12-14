'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import {
  DESCRIPTION_MAX,
  SUBJECT_MAX,
  TICKET_CATEGORIES,
  ticketCode,
  validateTicket,
  type MyTicket,
  type TicketContext,
  type TicketErrors,
} from './ticket-model';
import { submitTicket } from './ticket-service';

const ACCENT = '#9BE801';
const BASE = '#0C1222';
const PANEL = '#222B42';
const INPUT = '#56617C';
const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';

const FIELD =
  'w-full rounded-lg border border-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus-visible:border-[#9BE801] focus-visible:ring-1 focus-visible:ring-[#9BE801]';

/**
 * The report form: a dark dialog with the neon-green accents of the platform (same shell as the VPN modal).
 * It is rendered in `document.body`, so the zoom of the scaled screens never shrinks it. Incident type,
 * subject and description are validated before sending; the origin (area + challenge/event) travels with
 * the ticket and is shown, not editable.
 */
export function ReportModal({ context, onClose }: { context: TicketContext; onClose: () => void }) {
  const uid = useId();
  const categories = TICKET_CATEGORIES[context.module];
  const [category, setCategory] = useState(categories[0].id);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<TicketErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<MyTicket | null>(null);
  const firstRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    const found = validateTicket({ category, subject, description }, context.module);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setSending(true);
    try {
      setSent(await submitTicket({ context, category, subject, description }));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'No se pudo enviar el reporte.');
    } finally {
      setSending(false);
    }
  }

  const origin = context.refLabel ? `${context.moduleLabel} · ${context.refLabel}` : context.moduleLabel;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6"
        style={{ background: BASE, borderColor: 'rgba(155,232,1,0.35)', boxShadow: '0 0 24px rgba(155,232,1,0.15), 0 4px 4px #0147AD', fontFamily: MONO }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 rounded-full p-1.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        >
          <X size={16} />
        </button>

        <h2 id={`${uid}-title`} className="pr-8 text-lg font-bold leading-snug" style={{ color: ACCENT }}>
          {sent ? 'Reporte enviado' : 'Reportar un problema'}
        </h2>

        {sent ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3 rounded-lg border p-3 text-xs leading-relaxed text-white/80" style={{ background: PANEL, borderColor: '#2A3350' }}>
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
              <p>
                Recibimos tu reporte. Tu ticket es el <strong className="text-white">{ticketCode(sent.number)}</strong>; el
                equipo lo revisará lo antes posible.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-full py-2.5 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{ background: ACCENT, color: BASE }}
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-4 space-y-4">
            <p className="rounded-lg border px-3 py-2 text-xs text-white/70" style={{ background: PANEL, borderColor: '#2A3350' }}>
              Origen: <strong className="text-white">{origin}</strong>
            </p>

            <div>
              <label htmlFor={`${uid}-cat`} className="mb-1 block text-xs font-bold uppercase tracking-wide text-white/70">
                Tipo de incidencia
              </label>
              <select
                ref={firstRef}
                id={`${uid}-cat`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={FIELD}
                style={{ background: INPUT }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id} style={{ background: BASE }}>
                    {c.label}
                  </option>
                ))}
              </select>
              {errors.category && <p role="alert" className="mt-1 text-xs text-red-300">{errors.category}</p>}
            </div>

            <div>
              <label htmlFor={`${uid}-subject`} className="mb-1 block text-xs font-bold uppercase tracking-wide text-white/70">
                Asunto
              </label>
              <input
                id={`${uid}-subject`}
                value={subject}
                maxLength={SUBJECT_MAX}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Resume el problema en una frase"
                className={FIELD}
                style={{ background: INPUT }}
              />
              {errors.subject && <p role="alert" className="mt-1 text-xs text-red-300">{errors.subject}</p>}
            </div>

            <div>
              <label htmlFor={`${uid}-desc`} className="mb-1 block text-xs font-bold uppercase tracking-wide text-white/70">
                Descripción
              </label>
              <textarea
                id={`${uid}-desc`}
                value={description}
                maxLength={DESCRIPTION_MAX}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                placeholder="¿Qué pasó? ¿Qué esperabas que pasara? No incluyas contraseñas ni flags."
                className={`${FIELD} resize-none`}
                style={{ background: INPUT }}
              />
              <div className="mt-1 flex items-start justify-between gap-3">
                <div className="min-h-[1em]">
                  {errors.description && <p role="alert" className="text-xs text-red-300">{errors.description}</p>}
                </div>
                <span className="shrink-0 text-xs text-white/50" data-testid="report-counter">
                  {description.length}/{DESCRIPTION_MAX}
                </span>
              </div>
            </div>

            {failure && (
              <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                {failure}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border px-5 py-2 text-sm font-bold text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                style={{ borderColor: '#2A3350' }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={sending}
                className="flex items-center gap-2 rounded-full px-5 py-2 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-60"
                style={{ background: ACCENT, color: BASE }}
              >
                {sending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {sending ? 'Enviando…' : 'Enviar reporte'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
