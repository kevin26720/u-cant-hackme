/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useReducedMotionPref } from '@/lib/reduced-motion';
import { useCelebrationSlot } from '@/lib/celebration-gate';
import { LOOTBOXES } from '@/components/rewards/rewards-data';
import { useCountUp } from '@/components/skill-tree/challenge-complete-overlay';
import type { CrateType } from '@/lib/types';

const GREEN = '#9BE801';
const CYAN = '#00ABDD';
const GOLD = '#FDB813';

/** Pause on the "completed" terminal before the first chest drops (same timing as a solved challenge). */
const CHEST_AFTER_MS = 4300;
const COUNT_START_MS = 1500;
const COUNT_MS = 900;
const BURST_PARTICLES = 14;

/**
 * Shown once, when the player collects the last reward of an event: the "completed" terminal of a solved
 * challenge (same `cc-*` styles) with the points the event paid, then each chest it gave drops in, one
 * after the other, with the same artwork and burst as a chest won on the map. Mystery rewards were
 * rolled by the server, so the chests shown here are the real ones. With "menos animaciones" nothing moves.
 */
export function EventCompleteOverlay({
  title,
  points,
  chests,
  onClose,
}: {
  title: string;
  points: number;
  chests: CrateType[];
  onClose: () => void;
}) {
  const reduced = useReducedMotionPref();
  useCelebrationSlot();
  // 'complete' is the terminal; a number is the chest being shown.
  const [stage, setStage] = useState<'complete' | number>('complete');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const shown = useCountUp(points, COUNT_START_MS, COUNT_MS, reduced);

  useEffect(() => {
    if (stage !== 'complete' || chests.length === 0) return;
    const timer = setTimeout(() => setStage(0), reduced ? 3000 : CHEST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [stage, chests.length, reduced]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    buttonRef.current?.focus();
  }, [stage]);

  const next = () => {
    if (stage === 'complete') return chests.length > 0 ? setStage(0) : onClose();
    return stage + 1 < chests.length ? setStage(stage + 1) : onClose();
  };

  const kind = typeof stage === 'number' ? chests[stage] : undefined;
  const box = kind ? LOOTBOXES.find((b) => b.kind === kind) : undefined;
  const accent = kind === 'special' ? GOLD : CYAN;
  const last = typeof stage === 'number' && stage + 1 >= chests.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={kind ? 'cofre del evento obtenido' : 'evento completado'}
      className="cc-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 font-terminal"
      style={{ background: 'rgba(6, 10, 22, 0.82)' }}
      onClick={next}
    >
      {stage === 'complete' ? (
        <div
          key="complete"
          className="cc-window relative w-full max-w-md overflow-hidden border"
          style={{ background: '#05080F', borderColor: GREEN, boxShadow: `0 0 34px ${GREEN}40` }}
          onClick={(e) => e.stopPropagation()}
        >
          <span
            aria-hidden="true"
            className="cc-scan pointer-events-none absolute inset-x-0 top-0 h-1/3"
            style={{ background: `linear-gradient(transparent, ${GREEN}1F, transparent)` }}
          />
          <div className="flex items-center gap-2 px-3 py-2.5" style={{ background: '#3A3D4A' }} aria-hidden="true">
            <span className="h-3 w-3 rounded-full" style={{ background: '#FF5F57' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#FEBC2E' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#28C840' }} />
            <span className="ml-2 text-[11px]" style={{ color: '#9CA3AF' }}>verificador de eventos</span>
          </div>
          <div className="p-5 text-xs leading-relaxed" style={{ color: '#C9D1D9' }}>
            <p className="cc-line" style={{ animationDelay: '250ms' }}>
              <span style={{ color: GREEN }}>$ </span>verificar --evento {title.toLowerCase().replace(/\s+/g, '_')}
            </p>
            <p className="cc-line" style={{ animationDelay: '750ms', color: '#7B8194' }}>&gt; comprobando las 3 tareas…</p>
            <p className="cc-line" style={{ animationDelay: '1150ms', color: GREEN }}>&gt; tareas completas ✔ recompensas recogidas</p>
            <p
              className="cc-title mt-5 text-center text-2xl font-bold uppercase tracking-[0.12em] sm:text-3xl"
              style={{ color: GREEN, textShadow: `0 0 18px ${GREEN}8C`, animationDelay: '1400ms, 2100ms' }}
            >
              evento completado
            </p>
            <p className="mt-1 text-center text-[11px]" style={{ color: '#9CA3AF' }}>{title}</p>
            <p
              className="cc-points mt-5 text-center text-4xl font-bold tabular-nums text-white"
              style={{ animationDelay: '1500ms' }}
              aria-label={`${points} puntos obtenidos`}
            >
              <span style={{ color: GREEN }}>+</span>
              {shown}
              <span className="ml-2 text-base font-semibold" style={{ color: GREEN }}>pts</span>
            </p>
            <button
              ref={buttonRef}
              type="button"
              onClick={next}
              className="cc-fade-up mx-auto mt-5 block rounded-full px-6 py-1.5 text-xs font-bold"
              style={{ background: GREEN, color: '#0C1222', animationDelay: '2400ms' }}
            >
              {chests.length > 0 ? 'continuar' : 'cerrar'}
            </button>
          </div>
        </div>
      ) : (
        <div key={`chest-${stage}`} className="relative flex w-full max-w-sm flex-col items-center text-center" onClick={(e) => e.stopPropagation()}>
          <div className="relative flex w-full items-center justify-center">
            <span
              aria-hidden="true"
              className="cc-chest-glow absolute h-56 w-56 rounded-full"
              style={{ background: `radial-gradient(circle, ${accent}73, transparent 68%)` }}
            />
            {Array.from({ length: BURST_PARTICLES }, (_, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="cc-burst absolute h-1.5 w-1.5"
                style={{
                  background: i % 3 === 0 ? GREEN : i % 3 === 1 ? accent : '#fff',
                  animationDelay: '550ms',
                  ['--a' as string]: `${(360 / BURST_PARTICLES) * i}deg`,
                  ['--d' as string]: `${110 + (i % 4) * 22}px`,
                }}
              />
            ))}
            {box && <img src={box.imageUrl} alt={box.label} className="cc-chest relative w-60 max-w-[70%]" />}
          </div>
          <p className="cc-fade-up mt-4 text-xl font-bold uppercase tracking-[0.1em]" style={{ color: accent, animationDelay: '900ms' }}>
            ¡cofre {kind === 'special' ? 'especial' : 'común'}!
          </p>
          <p className="cc-fade-up mt-1 max-w-xs text-xs" style={{ color: '#9CA3AF', animationDelay: '1100ms' }}>
            {chests.length > 1 ? `cofre ${(stage as number) + 1} de ${chests.length} del evento: ` : 'del evento: '}
            Ya está en tu inventario, ábrelo en recompensas.
          </p>
          <button
            ref={buttonRef}
            type="button"
            onClick={next}
            className="cc-fade-up mt-4 rounded-full px-6 py-1.5 text-xs font-bold"
            style={{ background: GREEN, color: '#0C1222', animationDelay: '1300ms' }}
          >
            {last ? 'genial' : 'siguiente'}
          </button>
        </div>
      )}
    </div>
  );
}
