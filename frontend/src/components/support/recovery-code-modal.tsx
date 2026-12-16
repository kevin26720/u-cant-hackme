'use client';

import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, KeyRound } from 'lucide-react';

const ACCENT = '#9BE801';
const BASE = '#0C1222';
const PANEL = '#222B42';
const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';

/** Plain-text file the person can keep (the code is shown only once). */
export function recoveryCodeFile(code: string, email?: string): string {
  return [
    'U CAN\'T HACK ME — código de recuperación',
    email ? `Cuenta: ${email}` : '',
    `Código: ${code}`,
    '',
    'Sirve UNA sola vez para restablecer tu contraseña en /forgot-password.',
    'Al usarlo se genera uno nuevo. Guárdalo en un lugar seguro y no lo compartas.',
    '',
  ]
    .filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''))
    .join('\n');
}

/**
 * Shows a recovery code ONCE. The platform sends no e-mail, so this code is the way back into the account if
 * the password is forgotten: it is made hard to dismiss by accident (error prevention) — the button that closes
 * it stays off until the person confirms they saved it. Copy and download are offered.
 */
export function RecoveryCodeModal({
  code,
  email,
  title = 'Guarda tu código de recuperación',
  intro = 'Es la única forma de recuperar tu contraseña si la olvidas: la plataforma no envía correos. Se muestra una sola vez.',
  doneLabel = 'Continuar',
  onDone,
}: {
  code: string;
  email?: string;
  title?: string;
  intro?: string;
  doneLabel?: string;
  onDone: () => void;
}) {
  const uid = useId();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Escape is swallowed on purpose: closing this by accident would lose the code for good.
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && e.stopPropagation();
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the code is selectable on screen */
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([recoveryCodeFile(code, email)], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codigo-de-recuperacion.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        aria-describedby={`${uid}-intro`}
        className="w-full max-w-lg rounded-2xl border p-6 text-left"
        style={{ background: BASE, borderColor: 'rgba(155,232,1,0.35)', boxShadow: '0 0 24px rgba(155,232,1,0.15), 0 4px 4px #0147AD', fontFamily: MONO }}
      >
        <div className="flex items-center gap-2" style={{ color: ACCENT }}>
          <KeyRound size={20} aria-hidden="true" />
          <h2 id={`${uid}-title`} className="text-lg font-bold leading-snug">{title}</h2>
        </div>
        <p id={`${uid}-intro`} className="mt-3 text-xs leading-relaxed text-white/70">{intro}</p>

        <p
          data-testid="recovery-code"
          className="mt-4 select-all break-all rounded-lg border px-4 py-4 text-center text-2xl font-bold tracking-widest text-white"
          style={{ background: PANEL, borderColor: '#2A3350' }}
        >
          {code}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void copy()}
            className="flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ borderColor: '#2A3350' }}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button
            type="button"
            onClick={download}
            className="flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ borderColor: '#2A3350' }}
          >
            <Download size={14} aria-hidden="true" />
            Descargar .txt
          </button>
        </div>

        <label className="mt-5 flex cursor-pointer items-start gap-3 text-xs text-white/80">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#9BE801]"
          />
          Ya guardé mi código en un lugar seguro.
        </label>

        <button
          type="button"
          disabled={!saved}
          onClick={onDone}
          className="mt-5 w-full rounded-full py-2.5 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: ACCENT, color: BASE }}
        >
          {doneLabel}
        </button>
      </div>
    </div>,
    document.body,
  );
}
