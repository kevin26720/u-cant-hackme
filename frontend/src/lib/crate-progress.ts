import type { CrateStatus, CrateType } from './types';

/**
 * Points a player needs to have earned `n` crates. Mirrors `labs.earnedBoxes` in the backend
 * (backend/internal/labs/labs.go, Phase 9A): <200 → 0, 200 → 1, 500 → 2, 900 → 3, 1400 → 4, then one
 * more every 600 points. Keep both in step.
 */
export function pointsForCrates(n: number): number {
  if (n <= 0) return 0;
  const steps = [200, 500, 900, 1400];
  if (n <= steps.length) return steps[n - 1];
  return 1400 + 600 * (n - 4);
}

export const CRATE_LABELS: Record<CrateType, string> = { bronze: 'bronce', silver: 'plata', elite: 'élite' };
export const CRATE_ORDER: CrateType[] = ['bronze', 'silver', 'elite'];

export interface CrateGoal {
  type: CrateType;
  /** Crates this quality costs. */
  cost: number;
  /** Points at which the player can open one (already there when `ready`). */
  target: number;
  ready: boolean;
}

/**
 * For each crate quality, the total points at which the player can open one: a crate costs `cost`
 * available crates (bronze 1, silver 2, elite 3), and available = earned + bonus credits − spent.
 */
export function crateGoals(status: CrateStatus): CrateGoal[] {
  return CRATE_ORDER.map((type) => {
    const cost = status.crateCosts?.[type] ?? { bronze: 1, silver: 2, elite: 3 }[type];
    const ready = status.availableBoxes >= cost;
    const earnedNeeded = cost + status.spentBoxes - status.bonusCredits;
    return { type, cost, ready, target: ready ? status.totalPoints : pointsForCrates(earnedNeeded) };
  });
}
