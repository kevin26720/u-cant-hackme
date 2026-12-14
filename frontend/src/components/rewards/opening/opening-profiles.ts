import type { LootboxKind } from '../rewards-data';
import type { OpeningProfile } from './opening-types';

/**
 * The two openings. Common: a short, clean "decrypt" in the chest's cyan (≈2 s). Special: gold, longer
 * charge (≈3.2 s), orbiting rings, a harder shake, a double burst and a rotating crown of rays behind the
 * reward. Everything the overlay needs to tell them apart is data here, so a new chest kind is one entry.
 */
export const OPENING_PROFILES: Record<LootboxKind, OpeningProfile> = {
  common: {
    kind: 'common',
    accent: '#00ABDD',
    chargeLine: 'descifrando caja…',
    revealTitle: 'caja abierta',
    chargeMs: 2000,
    burstParticles: 16,
    rings: 0,
    rays: false,
    shakeClass: 'co-shake',
  },
  special: {
    kind: 'special',
    accent: '#FDB813',
    chargeLine: 'rompiendo el cifrado especial…',
    revealTitle: '¡caja especial abierta!',
    chargeMs: 3200,
    burstParticles: 30,
    rings: 3,
    rays: true,
    shakeClass: 'co-shake-hard',
  },
};
