'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import type { VpnStatus } from './use-vpn-connection';

const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';
const ACCENT = '#9BE801';
const BASE = '#0C1222';

/**
 * Floating OpenVPN connection dialog. Not in the Figma frames — built from
 * the same tokens as the rest of the screen (dark navy panel, #2A3350 edge,
 * neon-green primary action, monospace labels).
 *
 * The cluster only listens on TCP 1194 (HAProxy needs TCP for its stick
 * table), so there is no protocol choice — the profile is always TCP.
 */
export function VpnModal({
  open,
  onClose,
  onDownload,
  downloading,
  downloaded = false,
  status = 'disconnected',
  tunnelIp = null,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onDownload: () => void;
  downloading: boolean;
  /** The profile was already saved: the steps open by themselves and the modal waits for the tunnel. */
  downloaded?: boolean;
  status?: VpnStatus;
  tunnelIp?: string | null;
  error: string | null;
}) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [showHowTo, setShowHowTo] = useState(false);
  const connected = status === 'connected';

  // Once the certificate is saved the next step is connecting, so the instructions open by themselves.
  useEffect(() => {
    if (downloaded) setShowHowTo(true);
  }, [downloaded]);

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
            El acceso a los laboratorios usa <strong className="text-white">OpenVPN</strong> sobre{' '}
            <strong className="text-white">TCP</strong>. Descarga tu perfil personal y conéctate con tu
            cliente OpenVPN antes de atacar el reto.
          </p>
        </div>

        {(downloaded || connected) && (
          <div
            role="status"
            aria-live="polite"
            data-testid="vpn-progress"
            className="mt-4 flex items-start gap-3 rounded-lg border p-3 text-xs leading-relaxed"
            style={{ background: connected ? 'rgba(155,232,1,0.08)' : '#222B42', borderColor: connected ? 'rgba(155,232,1,0.5)' : '#2A3350', color: '#fff' }}
          >
            {connected ? (
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
            ) : (
              <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin" style={{ color: ACCENT }} aria-hidden="true" />
            )}
            <p>
              {connected ? (
                <>
                  <strong style={{ color: ACCENT }}>Conectado.</strong> Tu túnel está activo{tunnelIp ? <> (IP: {tunnelIp})</> : null}; ya puedes iniciar el reto.
                </>
              ) : (
                <>
                  <strong style={{ color: ACCENT }}>Certificado descargado.</strong> Ahora conéctate con tu cliente OpenVPN (pasos abajo); este aviso
                  cambia solo cuando detectemos tu túnel.
                </>
              )}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </p>
        )}

        <button
          ref={primaryRef}
          type="button"
          onClick={onDownload}
          disabled={downloading}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-60"
          style={{ background: ACCENT, color: BASE }}
        >
          {downloading ? (
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <Download size={16} strokeWidth={2.5} aria-hidden="true" />
          )}
          {downloading ? 'Generando certificado…' : downloaded ? 'Descargar de nuevo' : 'Descargar Certificado'}
        </button>

        <button
          type="button"
          onClick={() => setShowHowTo((v) => !v)}
          aria-expanded={showHowTo}
          className="mt-3 w-full rounded-full border py-2.5 text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
          style={{ borderColor: 'rgba(155,232,1,0.6)', color: ACCENT }}
        >
          ¿Cómo conectarse?
        </button>

        {showHowTo && (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-white/80">
            <li>Descarga tu certificado (archivo <code className="text-white">.ovpn</code>).</li>
            <li>
              Linux/macOS: <code className="text-white">sudo openvpn --config uchm.ovpn</code>
            </li>
            <li>Windows: importa el archivo en OpenVPN Connect o OpenVPN GUI y conéctate.</li>
            <li>Con la VPN conectada, inicia el reto: su laboratorio queda accesible por el túnel.</li>
          </ol>
        )}

        <a
          href="/documentation#vpn"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex items-center justify-center gap-1.5 text-xs text-white/70 underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        >
          Ver la guía de conexión completa
          <ExternalLink size={12} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
