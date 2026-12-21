'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import {
  ACCESS_REPORT_KINDS,
  DESCRIPTION_MAX,
  isContactKind,
  toPayload,
  validateAccessReport,
  type AccessReportErrors,
  type AccessReportKind,
  type AccessReportProvider,
} from '@/lib/access-reports';

const ACCENT = '#9BE801';
const BASE = '#0C1222';
const PANEL = '#222B42';
const INPUT = '#56617C';
const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';

const FIELD =
  'w-full rounded-lg border border-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus-visible:border-[#9BE801] focus-visible:ring-1 focus-visible:ring-[#9BE801]';
const LABEL = 'mb-1 block text-xs font-bold uppercase tracking-wide text-white/70';

/**
 * Login-problem report, filed WITHOUT a session (from the "an account with your e-mail already exists" notice
 * and from the forgot-password page). Same dark dialog as the "reportar" form. The report is typed
 * (`AccessReportInput`), carries its `kind` and the affected e-mail, and goes to POST /auth/access-reports; only
 * administrators read it (/admin/accesos).
 *
 * The same dialog serves the «Contáctanos» form (kind `contact`, opened from the landing and the documentation): it
 * does not ask for an affected account, the contact e-mail is required, the phone is optional and the message is
 * the reason for writing. It is stored as one more row of the same table, so administrators attend it in the same
 * module, marked «Contacto».
 *
 * When the opener already knows the affected e-mail (the one the provider gave) it is shown and locked; when it
 * does not (forgot-password) the person types it.
 */
export function AccessReportModal({
  kind,
  affectedEmail = '',
  provider,
  onClose,
}: {
  kind: AccessReportKind;
  affectedEmail?: string;
  provider?: AccessReportProvider;
  onClose: () => void;
}) {
  const uid = useId();
  const meta = ACCESS_REPORT_KINDS[kind];
  const contact = isContactKind(kind);
  const locked = affectedEmail !== '';
  const [email, setEmail] = useState(affectedEmail);
  const [description, setDescription] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [errors, setErrors] = useState<AccessReportErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const firstRef = useRef<HTMLTextAreaElement>(null);
  const firstMailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (firstMailRef.current ?? firstRef.current)?.focus();
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    const input = { kind, affectedEmail: email, provider, description, contactEmail, contactPhone };
    const found = validateAccessReport(input);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setSending(true);
    try {
      const res = await api.auth.reportAccessProblem(toPayload(input));
      setSent(contact ? 'Recibimos tu mensaje. El equipo te responderá por el correo que dejaste.' : res.message);
    } catch (err) {
      setFailure(err instanceof ApiError ? err.message : contact ? 'No se pudo enviar el mensaje. Inténtalo de nuevo.' : 'No se pudo enviar el reporte. Inténtalo de nuevo.');
    } finally {
      setSending(false);
    }
  }

  const descBlock = (
    <div>
      <label htmlFor={`${uid}-desc`} className={LABEL}>
        {contact ? 'Motivo de tu mensaje' : 'Cuéntanos qué pasó'}
      </label>
      <textarea
        ref={contact ? undefined : firstRef}
        id={`${uid}-desc`}
        value={description}
        maxLength={DESCRIPTION_MAX}
        onChange={(e) => setDescription(e.target.value)}
        rows={4}
        placeholder={contact ? 'Cuéntanos tu consulta o el problema que tienes. No incluyas contraseñas.' : 'Yo no creé esa cuenta / perdí mi código… No incluyas contraseñas.'}
        className={`${FIELD} resize-none`}
        style={{ background: INPUT }}
      />
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="min-h-[1em]">
          {errors.description && <p role="alert" className="text-xs text-red-300">{errors.description}</p>}
        </div>
        <span className="shrink-0 text-xs text-white/50" data-testid="access-report-counter">
          {description.length}/{DESCRIPTION_MAX}
        </span>
      </div>
    </div>
  );

  const contactBlock = (
    <fieldset className="space-y-3 rounded-lg border p-3" style={{ borderColor: '#2A3350' }}>
      <legend className="px-1 text-xs font-bold uppercase tracking-wide text-white/70">¿Cómo te contactamos?</legend>
      <p className="text-xs text-white/50">
        {contact ? 'El correo es obligatorio; el teléfono es opcional.' : 'Deja al menos un correo o un teléfono alternativo (no el de la cuenta afectada si no lo controlas).'}
      </p>
      <div>
        <label htmlFor={`${uid}-cmail`} className={LABEL}>
          Correo de contacto{contact ? ' (obligatorio)' : ''}
        </label>
        <input
          ref={firstMailRef}
          id={`${uid}-cmail`}
          type="email"
          autoComplete="email"
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          placeholder="otro-correo@ejemplo.com"
          className={FIELD}
          style={{ background: INPUT }}
        />
        {errors.contactEmail && <p role="alert" className="mt-1 text-xs text-red-300">{errors.contactEmail}</p>}
      </div>
      <div>
        <label htmlFor={`${uid}-phone`} className={LABEL}>
          Teléfono de contacto{contact ? ' (opcional)' : ''}
        </label>
        <input
          id={`${uid}-phone`}
          type="tel"
          autoComplete="tel"
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          placeholder="+593 99 123 4567"
          className={FIELD}
          style={{ background: INPUT }}
        />
        {errors.contactPhone && <p role="alert" className="mt-1 text-xs text-red-300">{errors.contactPhone}</p>}
      </div>
      {errors.contact && <p role="alert" className="text-xs text-red-300">{errors.contact}</p>}
    </fieldset>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6 text-left"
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
          {sent ? (contact ? 'Mensaje enviado' : 'Reporte enviado') : meta.title}
        </h2>

        {sent ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3 rounded-lg border p-3 text-xs leading-relaxed text-white/80" style={{ background: PANEL, borderColor: '#2A3350' }}>
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
              <p>{sent}</p>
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
          <form onSubmit={submit} noValidate className="mt-3 space-y-4">
            <p className="text-xs leading-relaxed text-white/70">{meta.intro}</p>

            {!contact && (
              <div>
                <label htmlFor={`${uid}-affected`} className={LABEL}>
                  Correo de la cuenta
                </label>
                <input
                  id={`${uid}-affected`}
                  type="email"
                  value={email}
                  readOnly={locked}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="El correo con el que intentas entrar"
                  className={`${FIELD} ${locked ? 'cursor-not-allowed opacity-70' : ''}`}
                  style={{ background: INPUT }}
                />
                {errors.affectedEmail && <p role="alert" className="mt-1 text-xs text-red-300">{errors.affectedEmail}</p>}
              </div>
            )}

            {contact ? (
              <>
                {contactBlock}
                {descBlock}
              </>
            ) : (
              <>
                {descBlock}
                {contactBlock}
              </>
            )}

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
                {sending ? 'Enviando…' : contact ? 'Enviar mensaje' : 'Enviar a soporte'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
