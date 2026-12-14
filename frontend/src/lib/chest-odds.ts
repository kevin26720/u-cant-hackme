import type { ChallengeLevel } from '@/components/skill-tree/types';

/** The two mystery chests that exist in the platform. */
export type ChestKind = 'comun' | 'especial';

/**
 * Chance (0-1) of each chest when a challenge is solved with its full points, by difficulty.
 * "especial" is always 1 - "comun". Rule set by the owner; keep it in step with the backend when it
 * grants the chest.
 */
export const CHEST_ODDS: Record<ChallengeLevel, Record<ChestKind, number>> = {
  'básico': { comun: 0.95, especial: 0.05 },
  intermedio: { comun: 0.75, especial: 0.25 },
  avanzado: { comun: 0.6, especial: 0.4 },
  experto: { comun: 0.25, especial: 0.75 },
};

/** Draws the chest for a level. `rand` is injectable (tests); defaults to Math.random. */
export function rollChest(level: ChallengeLevel, rand: () => number = Math.random): ChestKind {
  return rand() < CHEST_ODDS[level].comun ? 'comun' : 'especial';
}
