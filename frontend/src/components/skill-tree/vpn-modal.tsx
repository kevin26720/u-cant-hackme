'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';
import type { VpnProtocol } from './use-vpn-connection';

const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';
const ACCENT = '#9BE801';
const BASE = '#0C1222';
const VPN_PROTOCOLS: VpnProtocol[] = ['UDP', 'TCP'];

/**
 * Floating OpenVPN connection dialog. Not in the Figma frames — built from
 * the same tokens as the rest of the screen (dark navy panel, #2A3350 edge,
 * neon-green primary action, monospace labels).
 *
 * The server accepts OpenVPN over UDP or TCP; the picker only chooses which
 * profile gets requested (no server picker). "¿Cómo conectarse?" is layout
 * only for now.
 */
export function VpnModal({
  open,
  onClose,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  onDownload: (protocol: VpnProtocol) => void;
}) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [protocol, setProtocol] = useState<VpnProtocol>('UDP');

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vpn-modal-title"
        className="relative w-full max-w-md rounded-2xl border p-6"
        style={{
          background: BASE,
          borderColor: 'rgba(155,232,1,0.35)',
          boxShadow: '0 0 24px rgba(155,232,1,0.15), 0 4px 4px #0147AD',
          fontFamily: MONO,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 rounded-full p-1.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        >
          <X size={16} />
        </button>

        <h2 id="vpn-modal-title" className="pr-8 text-lg font-bold leading-snug" style={{ color: ACCENT }}>
          Conexión al Laboratorio (OpenVPN)
        </h2>

        <div
          className="mt-4 flex items-start gap-3 rounded-lg border p-3 text-xs leading-relaxed text-white/80"
          style={{ background: '#222B42', borderColor: '#2A3350' }}
        >
          <ShieldCheck size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
          <p>
            El acceso a los laboratorios usa <strong className="text-white">OpenVPN</strong>. Elige el
            protocolo de conexión: <strong className="text-white">UDP</strong> o{' '}
            <strong className="text-white">TCP</strong>.
          </p>
        </div>

        <fieldset className="mt-5 min-w-0">
          <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-white/60">Protocolo</legend>
          <div className="grid grid-cols-2 gap-3">
            {VPN_PROTOCOLS.map((p) => {
              const selected = protocol === p;
              return (
                <label
                  key={p}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm font-bold transition-colors focus-within:ring-2 focus-within:ring-[#9BE801]"
                  style={{
                    background: '#222B42',
                    borderColor: selected ? ACCENT : '#2A3350',
                    color: selected ? '#fff' : '#9CA3AF',
                  }}
                >
                  <input
                    type="radio"
                    name="vpn-protocol"
                    value={p}
                    checked={selected}
                    onChange={() => setProtocol(p)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2"
                    style={{ borderColor: selected ? ACCENT : '#686B76' }}
                  >
                    {selected && (
                      <span className="h-2 w-2 rounded-full" style={{ background: ACCENT, boxShadow: '0 0 6px rgba(155,232,1,0.8)' }} />
                    )}
                  </span>
                  {p}
                </label>
              );
            })}
          </div>
        </fieldset>

        <button
          ref={primaryRef}
          type="button"
          onClick={() => onDownload(protocol)}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          style={{ background: ACCENT, color: BASE }}
        >
          <Download size={16} strokeWidth={2.5} aria-hidden="true" />
          Descargar Certificado
        </button>

        {/* Layout only — the how-to destination isn't defined yet. */}
        <button
          type="button"
          className="mt-3 w-full rounded-full border py-2.5 text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
          style={{ borderColor: 'rgba(155,232,1,0.6)', color: ACCENT }}
        >
          ¿Cómo conectarse?
        </button>
      </div>
    </div>
  );
}
