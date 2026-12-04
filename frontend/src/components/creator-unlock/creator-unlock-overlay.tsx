'use client';

import { useEffect, useRef } from 'react';
import { useCelebrationSlot } from '@/lib/celebration-gate';

const GOLD = '#FDB813';
const GREEN = '#9BE801';

/** Pointy-top hexagon around (60,60), radius 52. */
const HEX = 'M60 8 L105 34 L105 86 L60 112 L15 86 L15 34 Z';
const HEX_LENGTH = 312;

/**
 * "Subida de retos desbloqueada": shown once, when the player reaches 300 points or their third solved
 * challenge. A hexagonal "Creador" badge is drawn stroke by stroke, fills with light and gets a single
 * shine, under a congratulation for their consistency. Holds a celebration slot while open, so it never
 * overlaps the "reto completado" / chest animations (see CreatorUnlockHost). With "menos animaciones" the
 * finished badge is shown still.
 */
export function CreatorUnlockOverlay({
  points,
  solved,
  onClose,
  onUpload,
}: {
  points: number;
  solved: number;
  onClose: () => void;
  /** Goes to the upload form ("subir reto"). */
  onUpload: () => void;
}) {
  useCelebrationSlot();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    buttonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="subida de retos desbloqueada"
      className="cc-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4 font-terminal"
      style={{ background: 'rgba(6, 10, 22, 0.86)' }}
      onClick={onClose}
    >
      <div className="relative flex w-full max-w-md flex-col items-center text-center" onClick={(e) => e.stopPropagation()}>
        <p className="cc-line text-[11px]" style={{ color: GREEN, animationDelay: '200ms' }}>
          <span aria-hidden="true">&gt; </span>permisos de creador concedidos
        </p>

        <div className="relative mt-4 flex h-44 w-44 items-center justify-center">
          {/* Two rings spread out once from the badge. */}
          {[0, 1].map((i) => (
            <span
              key={i}
              aria-hidden="true"
              className="cu-ring absolute inset-6 rounded-full"
              style={{ border: `1.5px solid ${GOLD}`, animationDelay: `${1500 + i * 350}ms` }}
            />
          ))}
          <span
            aria-hidden="true"
            className="cu-glow absolute inset-4 rounded-full"
            style={{ background: `radial-gradient(circle, ${GOLD}55, transparent 68%)` }}
          />

          <svg viewBox="0 0 120 120" className="cu-badge relative h-40 w-40 overflow-hidden" role="img" aria-label="distintivo Creador">
            <defs>
              <clipPath id="cu-hex-clip">
                <path d={HEX} />
              </clipPath>
              <linearGradient id="cu-shine" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#fff" stopOpacity="0" />
                <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={HEX} className="cu-hex-fill" fill="#0C1222" />
            <path
              d={HEX}
              className="cu-hex-draw"
              fill="none"
              stroke={GOLD}
              strokeWidth="4"
              strokeLinejoin="round"
              style={{ strokeDasharray: HEX_LENGTH, ['--cu-len' as string]: HEX_LENGTH }}
            />
            {/* Upload arrow: the thing this badge unlocks. */}
            <g className="cu-mark" fill="none" stroke={GREEN} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M60 78 V44" />
              <path d="M46 56 L60 42 L74 56" />
              <path d="M44 84 H76" />
            </g>
            <g clipPath="url(#cu-hex-clip)">
              <rect className="cu-shine" x="-60" y="0" width="50" height="120" fill="url(#cu-shine)" transform="skewX(-18)" />
            </g>
          </svg>
        </div>

        <p
          className="cc-title mt-2 text-xs font-bold uppercase tracking-[0.35em]"
          style={{ color: GOLD, animationDelay: '1700ms, 4000ms' }}
        >
          creador
        </p>
        <h2 className="cc-fade-up mt-2 text-xl font-bold text-white sm:text-2xl" style={{ animationDelay: '1900ms' }}>
          ¡subida de retos desbloqueada!
        </h2>
        <p className="cc-fade-up mt-2 max-w-sm text-xs leading-relaxed" style={{ color: '#C9D1D9', animationDelay: '2100ms' }}>
          Felicidades: tu constancia en la plataforma lo hizo posible. Como agradecimiento recibes el distintivo de{' '}
          <span className="font-semibold" style={{ color: GOLD }}>Creador</span>: ya puedes compartir tus propios retos con la comunidad.
        </p>
        <p className="cc-fade-up mt-2 text-[11px] tabular-nums" style={{ color: '#7B8194', animationDelay: '2300ms' }}>
          {points} pts · {solved} {solved === 1 ? 'reto resuelto' : 'retos resueltos'}
        </p>

        <div className="cc-fade-up mt-5 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: '2500ms' }}>
          <button
            ref={buttonRef}
            type="button"
            onClick={onUpload}
            className="rounded-full px-5 py-1.5 text-xs font-bold"
            style={{ background: GREEN, color: '#0C1222' }}
          >
            subir mi primer reto
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-5 py-1.5 text-xs font-bold"
            style={{ border: `1.5px solid ${GREEN}`, color: GREEN }}
          >
            ahora no
          </button>
        </div>
      </div>
    </div>
  );
}
