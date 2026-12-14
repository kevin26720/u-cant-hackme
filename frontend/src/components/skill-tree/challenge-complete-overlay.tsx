/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useReducedMotionPref } from '@/lib/reduced-motion';
import { useCelebrationSlot } from '@/lib/celebration-gate';
import { LOOTBOXES } from '@/components/rewards/rewards-data';
import type { CrateType } from '@/lib/types';
import { toFlagToken } from './data';

/** What a correct flag produced: the points THIS submission credited (the full award the first time, only
 *  the improvement on a replay) and, only when it reached the full points, the mystery chest earned. */
export interface Celebration {
  title: string;
  points: number;
  chest?: CrateType;
}

const GREEN = '#9BE801';
const CYAN = '#00ABDD';
const GOLD = '#FDB813';

/** Pause on the "completed" terminal before the chest takes over (case B). */
const CHEST_AFTER_MS = 4300;
const COUNT_START_MS = 1500;
const COUNT_MS = 900;
const BURST_PARTICLES = 14;

/** 0 → target, easing out; jumps straight to the target with reduced motion. */
export function useCountUp(target: number, delayMs: number, durationMs: number, instant: boolean): number {
  const [value, setValue] = useState(instant ? target : 0);
  useEffect(() => {
    if (instant || target <= 0) {
      setValue(target);
      return;
    }
    let raf = 0;
    const timer = setTimeout(() => {
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min((now - t0) / durationMs, 1);
        setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [target, delayMs, durationMs, instant]);
  return value;
}

/**
 * Shown when a flag is correct, instead of a line of text.
 *  1. "reto completado": a small terminal that verifies the flag line by line, a glitch-in
 *     "RETO COMPLETADO" title and the points of this solve counting up. Always.
 *  2. Only when the solve earned a mystery chest (no hints used): the same chest artwork as /recompensas
 *     drops in with a glow and a burst of particles. It follows the terminal by itself (or on click).
 * With "menos animaciones" (account or OS) nothing moves: the same content shows still and the points are
 * final at once.
 */
export function ChallengeCompleteOverlay({ celebration, onClose }: { celebration: Celebration; onClose: () => void }) {
  const reduced = useReducedMotionPref();
  // Other celebrations (the creator unlock) wait until this whole sequence is closed.
  useCelebrationSlot();
  const [stage, setStage] = useState<'complete' | 'chest'>('complete');
  const { chest } = celebration;
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Case B: the chest follows the "completed" terminal on its own.
  useEffect(() => {
    if (!chest || stage !== 'complete') return;
    const timer = setTimeout(() => setStage('chest'), reduced ? 3000 : CHEST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [chest, stage, reduced]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    buttonRef.current?.focus();
  }, [stage]);

  const points = useCountUp(celebration.points, COUNT_START_MS, COUNT_MS, reduced);
  const box = chest ? LOOTBOXES.find((b) => b.kind === chest) : undefined;
  const accent = chest === 'special' ? GOLD : CYAN;

  const advance = () => (chest && stage === 'complete' ? setStage('chest') : onClose());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={stage === 'chest' ? 'cofre misterioso obtenido' : 'reto completado'}
      className="cc-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 font-terminal"
      style={{ background: 'rgba(6, 10, 22, 0.82)' }}
      onClick={advance}
    >
      {stage === 'complete' ? (
        <div
          key="complete"
          className="cc-window relative w-full max-w-md overflow-hidden border"
          style={{ background: '#05080F', borderColor: GREEN, boxShadow: `0 0 34px ${GREEN}40` }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* A single scan line passes over the window once. */}
          <span
            aria-hidden="true"
            className="cc-scan pointer-events-none absolute inset-x-0 top-0 h-1/3"
            style={{ background: `linear-gradient(transparent, ${GREEN}1F, transparent)` }}
          />

          <div className="flex items-center gap-2 px-3 py-2.5" style={{ background: '#3A3D4A' }} aria-hidden="true">
            <span className="h-3 w-3 rounded-full" style={{ background: '#FF5F57' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#FEBC2E' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#28C840' }} />
            <span className="ml-2 text-[11px]" style={{ color: '#9CA3AF' }}>verificador de flags</span>
          </div>

          <div className="p-5 text-xs leading-relaxed" style={{ color: '#C9D1D9' }}>
            <p className="cc-line" style={{ animationDelay: '250ms' }}>
              <span style={{ color: GREEN }}>$ </span>verificar --reto {toFlagToken(celebration.title)}
            </p>
            <p className="cc-line" style={{ animationDelay: '750ms', color: '#7B8194' }}>&gt; comparando hash de la flag…</p>
            <p className="cc-line" style={{ animationDelay: '1150ms', color: GREEN }}>&gt; flag válida ✔ acceso concedido</p>

            <p
              className="cc-title mt-5 text-center text-2xl font-bold uppercase tracking-[0.12em] sm:text-3xl"
              style={{ color: GREEN, textShadow: `0 0 18px ${GREEN}8C`, animationDelay: '1400ms, 2100ms' }}
            >
              reto completado
            </p>
            <p className="mt-1 text-center text-[11px]" style={{ color: '#9CA3AF' }}>{celebration.title}</p>

            <p
              className="cc-points mt-5 text-center text-4xl font-bold tabular-nums text-white"
              style={{ animationDelay: '1500ms' }}
              aria-label={`${celebration.points} puntos obtenidos`}
            >
              <span style={{ color: GREEN }}>+</span>
              {points}
              <span className="ml-2 text-base font-semibold" style={{ color: GREEN }}>pts</span>
            </p>
            {celebration.points <= 0 ? (
              <p className="mt-1 text-center text-[11px]" style={{ color: '#7B8194' }}>sin puntos nuevos: ya tenías el máximo posible</p>
            ) : (
              !chest && (
                <p className="mt-1 text-center text-[11px]" style={{ color: '#7B8194' }}>
                  solo cuentan los puntos que superan lo que ya tenías
                </p>
              )
            )}

            <button
              ref={buttonRef}
              type="button"
              onClick={advance}
              className="cc-fade-up mx-auto mt-5 block rounded-full px-6 py-1.5 text-xs font-bold"
              style={{ background: GREEN, color: '#0C1222', animationDelay: '2400ms' }}
            >
              {chest ? 'continuar' : 'cerrar'}
            </button>
          </div>
        </div>
      ) : (
        <div key="chest" className="relative flex w-full max-w-sm flex-col items-center text-center" onClick={(e) => e.stopPropagation()}>
          <div className="relative flex w-full items-center justify-center">
            {/* Glow behind the chest, and a one-off burst of bits when it lands. */}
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
            ¡cofre misterioso {chest === 'special' ? 'especial' : 'común'}!
          </p>
          <p className="cc-fade-up mt-1 max-w-xs text-xs" style={{ color: '#9CA3AF', animationDelay: '1100ms' }}>
            resolviste el reto sin pistas: ya está en tu inventario, ábrelo en recompensas.
          </p>
          <button
            ref={buttonRef}
            type="button"
            onClick={onClose}
            className="cc-fade-up mt-4 rounded-full px-6 py-1.5 text-xs font-bold"
            style={{ background: GREEN, color: '#0C1222', animationDelay: '1300ms' }}
          >
            genial
          </button>
        </div>
      )}
    </div>
  );
}
