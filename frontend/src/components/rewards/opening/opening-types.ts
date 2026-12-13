import type { LootboxKind } from '../rewards-data';

/**
 * What a chest gave, in the shape the opening animation understands. The animation never looks at the
 * API: whatever opens a chest (today the labs endpoint, later cosmetics with their own odds) maps its
 * result to one of these and the overlay shows it. `type` picks the presenter in opening-rewards.tsx;
 * a type without a presenter falls back to the generic card, so a new reward kind needs no change to
 * the animation itself.
 */
export interface OpeningReward {
  /** Stable id of the thing obtained (a lab template, a cosmetic id…). */
  id: string;
  /** Kind of reward: 'extra-challenge' today; 'banner' | 'avatar' | 'nickname' | 'badge'… later. */
  type: string;
  title: string;
  /** Second line: the category of a challenge, the rarity of a cosmetic… */
  subtitle?: string;
  /** Artwork (a node portrait, a cosmetic preview). Optional: the presenter has a fallback. */
  image?: string;
  /** Accent colour of the reward itself (a branch colour); falls back to the chest's. */
  color?: string;
  /** Free text under the card ("ya está en tu inventario…"). */
  note?: string;
}

/** How one kind of chest opens: its colours, its timing and how much show it puts on. */
export interface OpeningProfile {
  kind: LootboxKind;
  /** Colour of the chest's glow, rings and burst. */
  accent: string;
  /** Terminal line shown while the chest charges. */
  chargeLine: string;
  /** Headline when the reward appears. */
  revealTitle: string;
  /** How long the chest charges before the reveal (ms). */
  chargeMs: number;
  /** Particles of the reveal burst, and how many concentric rays/rings the charge shows. */
  burstParticles: number;
  rings: number;
  /** The special chest also turns a light-ray crown behind the reward. */
  rays: boolean;
  /** CSS class of the chest's charge shake (calm for common, violent for special). */
  shakeClass: string;
}
