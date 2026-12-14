/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useCelebrationSlot } from '@/lib/celebration-gate';
import { useReducedMotionPref } from '@/lib/reduced-motion';
import { LOOTBOXES, MONO_BOLD, type LootboxKind } from '../rewards-data';
import { OPENING_PROFILES } from './opening-profiles';
import { RewardBody, rewardTypeLabel } from './opening-rewards';
import type { OpeningProfile, OpeningReward } from './opening-types';

const GREEN = '#9BE801';

/**
 * Full-screen opening of one or several chests of the same kind. For each reward it plays a charge
 * (the chest drops, shakes harder and harder while a "descifrando" bar fills) and then the reveal (flash,
 * particle burst, the reward card popping in). Click anywhere during the charge to skip to the reveal.
 * "Abrir todos" passes several rewards: they come one after the other ("2 de 5"), with "saltar todo".
 *
 * The look of each chest lives in opening-profiles.ts and the look of each reward in opening-rewards.tsx,
 * so this component knows neither the chests' list nor the rewards' kinds. With "menos animaciones" (account
 * setting or OS) there is no charge: it opens straight on the revealed reward, nothing moves.
 */
export function CrateOpeningOverlay({
  kind,
  rewards,
  onClose,
}: {
  kind: LootboxKind;
  rewards: OpeningReward[];
  onClose: () => void;
}) {
  useCelebrationSlot();
  const profile = OPENING_PROFILES[kind];
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (rewards.length === 0) return null;
  const last = index + 1 >= rewards.length;
  return (
    // Keyed per reward: each chest of a batch restarts its own charge.
    <OpeningStep
      key={index}
      profile={profile}
      reward={rewards[index]}
      position={rewards.length > 1 ? `${index + 1} de ${rewards.length}` : null}
      last={last}
      onNext={() => (last ? onClose() : setIndex(index + 1))}
      onSkipAll={onClose}
    />
  );
}

function OpeningStep({
  profile,
  reward,
  position,
  last,
  onNext,
  onSkipAll,
}: {
  profile: OpeningProfile;
  reward: OpeningReward;
  position: string | null;
  last: boolean;
  onNext: () => void;
  onSkipAll: () => void;
}) {
  const reduced = useReducedMotionPref();
  const [revealed, setRevealed] = useState(reduced);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const box = LOOTBOXES.find((b) => b.kind === profile.kind);
  const accent = profile.accent;
  const special = profile.kind === 'special';
  const shown = revealed || reduced;

  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => setRevealed(true), profile.chargeMs);
    return () => clearTimeout(timer);
  }, [shown, profile.chargeMs]);

  useEffect(() => {
    if (shown) buttonRef.current?.focus();
  }, [shown]);

  const title = `${rewardTypeLabel(reward.type)}`;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={shown ? `${title}: ${reward.title}` : 'abriendo caja'}
      className="cc-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 font-terminal"
      style={{ background: special ? 'rgba(8, 6, 2, 0.88)' : 'rgba(6, 10, 22, 0.84)' }}
      onClick={() => (shown ? onNext() : setRevealed(true))}
    >
      <div className="relative flex w-full max-w-sm flex-col items-center text-center" onClick={(e) => e.stopPropagation()}>
        {position && (
          <p className="mb-2 text-xs uppercase tracking-[0.18em]" style={{ color: '#9CA3AF' }}>
            caja {position}
          </p>
        )}

        <div className="relative flex h-72 w-full items-center justify-center" onClick={() => !shown && setRevealed(true)}>
          {/* Glow behind everything: charges up while closed, settles when open. */}
          <span
            aria-hidden="true"
            className={`${shown ? 'cc-chest-glow' : 'co-glow-charge'} absolute h-64 w-64 rounded-full`}
            style={{
              background: `radial-gradient(circle, ${accent}${special ? '8C' : '66'}, transparent 68%)`,
              animationDuration: shown ? undefined : `${profile.chargeMs}ms`,
            }}
          />

          {!shown && (
            <>
              {Array.from({ length: profile.rings }, (_, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="co-ring absolute h-40 w-40 rounded-full border-2"
                  style={{ borderColor: accent, animationDelay: `${i * 420}ms` }}
                />
              ))}
              <div className="co-chest-in relative z-10 w-64 max-w-[80%]">
                <img
                  src={box?.imageUrl}
                  alt=""
                  aria-hidden="true"
                  className={`${profile.shakeClass} w-full`}
                  style={{ animationDuration: `${profile.chargeMs - 500}ms`, filter: `drop-shadow(0 0 16px ${accent}99)` }}
                />
              </div>
            </>
          )}

          {shown && (
            <>
              {profile.rays && (
                <span
                  aria-hidden="true"
                  className="co-rays pointer-events-none absolute h-[26rem] w-[26rem] rounded-full"
                  style={{
                    background: `repeating-conic-gradient(from 0deg, ${accent}40 0deg 7deg, transparent 7deg 22deg)`,
                    WebkitMaskImage: 'radial-gradient(circle, #000 18%, transparent 68%)',
                    maskImage: 'radial-gradient(circle, #000 18%, transparent 68%)',
                  }}
                />
              )}
              <span aria-hidden="true" className="co-flash pointer-events-none fixed inset-0" style={{ background: special ? '#FFF3C4' : '#E6FBFF' }} />
              {Array.from({ length: profile.burstParticles }, (_, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="cc-burst absolute h-1.5 w-1.5"
                  style={{
                    background: i % 3 === 0 ? GREEN : i % 3 === 1 ? accent : '#fff',
                    animationDelay: '60ms',
                    ['--a' as string]: `${(360 / profile.burstParticles) * i}deg`,
                    // The special chest throws a second, wider ring of particles.
                    ['--d' as string]: `${(special && i % 2 ? 190 : 120) + (i % 4) * 22}px`,
                  }}
                />
              ))}
              <div
                className="co-reward-in relative z-10 flex w-64 flex-col items-center border px-4 py-5"
                style={{
                  background: '#0C1222',
                  borderColor: accent,
                  boxShadow: `0 0 ${special ? 38 : 24}px ${accent}${special ? '99' : '66'}`,
                }}
              >
                {special && (
                  <span aria-hidden="true" className="co-shine pointer-events-none absolute inset-y-0 -left-16 w-10" style={{ background: `linear-gradient(90deg, transparent, ${accent}55, transparent)` }} />
                )}
                <p className="mb-2 text-[11px] uppercase tracking-[0.16em]" style={{ ...MONO_BOLD, color: accent }}>
                  {title}
                </p>
                <RewardBody reward={reward} fallbackColor={accent} />
              </div>
            </>
          )}
        </div>

        {shown ? (
          <>
            <p
              className="cc-title text-xl font-bold uppercase tracking-[0.1em]"
              style={{ color: accent, textShadow: `0 0 16px ${accent}8C`, animationDelay: '150ms, 700ms' }}
            >
              {profile.revealTitle}
            </p>
            <p role="status" className="cc-fade-up mt-1 max-w-xs text-xs" style={{ color: '#9CA3AF', animationDelay: '500ms' }}>
              {reward.note ?? 'ya está en tu inventario.'}
            </p>
            <div className="cc-fade-up mt-4 flex items-center gap-3" style={{ animationDelay: '700ms' }}>
              <button
                ref={buttonRef}
                type="button"
                onClick={onNext}
                className="rounded-full px-6 py-1.5 text-xs font-bold"
                style={{ background: GREEN, color: '#0C1222' }}
              >
                {last ? 'genial' : 'siguiente'}
              </button>
              {!last && (
                <button type="button" onClick={onSkipAll} className="text-xs underline" style={{ color: '#9CA3AF' }}>
                  saltar todo
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="w-full max-w-[16rem]" aria-live="polite">
            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: '#2A3350' }} aria-hidden="true">
              <div
                className="co-bar h-full rounded-full"
                style={{ background: accent, animationDuration: `${profile.chargeMs}ms`, boxShadow: `0 0 10px ${accent}` }}
              />
            </div>
            <p className="mt-2 text-xs" style={{ color: accent }}>
              <span style={{ color: GREEN }}>$ </span>
              {profile.chargeLine}
              <span className="term-cursor ml-0.5" aria-hidden="true">▌</span>
            </p>
            <p className="mt-1 text-[11px]" style={{ color: '#7B8194' }}>toca para saltar</p>
          </div>
        )}
      </div>
    </div>
  );
}
