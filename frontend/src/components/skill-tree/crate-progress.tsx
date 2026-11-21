'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { CrateStatus, CrateType } from '@/lib/types';
import { CRATE_LABELS, crateGoals } from '@/lib/crate-progress';

const CRATE_COLORS: Record<CrateType, string> = { bronze: '#CD7F32', silver: '#C0C7D1', elite: '#C9A227' };

/**
 * "Cuenta para tu próximo cofre" (Phase 9B, owner's request): a points bar towards the next crates.
 * Better crates cost more (bronze 1, silver 2, elite 3 crates), so each quality has its own mark. The
 * player's points fill the bar; the points this challenge would add show lighter on top.
 */
export function CrateProgress({ reward, solved }: { reward: number; solved: boolean }) {
  const [status, setStatus] = useState<CrateStatus | null>(null);

  useEffect(() => {
    let alive = true;
    api.labs.crateStatus().then((s) => alive && setStatus(s)).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!status) return null;
  const goals = crateGoals(status);
  const points = status.totalPoints;
  const gain = solved ? 0 : reward;
  const max = Math.max(...goals.map((g) => g.target), points + gain, 1);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const next = goals.find((g) => !g.ready);

  return (
    <div className="mt-2 w-full space-y-1.5" data-testid="crate-progress">
      <div
        className="relative h-2 w-full overflow-visible rounded-full"
        style={{ background: '#2A3350' }}
        role="progressbar"
        aria-label="puntos para tu próximo cofre"
        aria-valuemin={0}
        aria-valuemax={next?.target ?? points}
        aria-valuenow={points}
      >
        {gain > 0 && (
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: pct(points + gain), background: 'rgba(155,232,1,0.35)' }}
            data-testid="crate-progress-gain"
          />
        )}
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(points), background: '#9BE801' }} />
        {goals.map((g) => (
          <span
            key={g.type}
            aria-hidden="true"
            className="absolute -top-1 h-4 w-[3px] -translate-x-1/2 rounded"
            style={{ left: pct(g.target), background: CRATE_COLORS[g.type] }}
          />
        ))}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]" style={{ color: '#7B8194' }}>
        {goals.map((g) => (
          <span key={g.type} data-testid={`crate-goal-${g.type}`}>
            <span style={{ color: CRATE_COLORS[g.type] }}>{CRATE_LABELS[g.type]}</span>{' '}
            {g.ready ? 'listo para abrir' : `a ${g.target} pts`}
          </span>
        ))}
      </p>
      <p className="text-[11px]" style={{ color: '#7B8194' }}>
        tienes {points} pts{gain > 0 ? `; con este reto, ${points + gain}` : ''}.
      </p>
    </div>
  );
}
