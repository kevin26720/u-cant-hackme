import type { CSSProperties } from 'react';

/** Figma "JetBrains Mono Bold" — every text node in the Recompensas frame. */
export const MONO_BOLD: CSSProperties = {
  fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
  fontWeight: 700,
};

export const REWARD_COLORS = {
  panel: '#222B42',
  base: '#0C1222',
  cyan: '#00ABDD',
  gold: '#FDB813',
  accent: '#9BE801',
} as const;

// Fluid versions of the frame's 1920px-artboard font sizes.
export const TEXT_64 = 'text-[clamp(26px,3.33vw,64px)] leading-tight';
export const TEXT_36 = 'text-[clamp(15px,1.875vw,36px)] leading-tight';
export const TEXT_24 = 'text-[clamp(11px,1.25vw,24px)] leading-tight';

export type LootboxKind = 'common' | 'special';

export interface LootboxDef {
  kind: LootboxKind;
  label: string;
  imageUrl: string;
  /** Points needed for one "CANJEAR". */
  redeemCost: number;
}

export const LOOTBOXES: LootboxDef[] = [
  { kind: 'common', label: 'Caja misteriosa común', imageUrl: '/recompensas/lootbox-comun.png', redeemCost: 1000 },
  { kind: 'special', label: 'Caja misteriosa especial', imageUrl: '/recompensas/lootbox-especial.png', redeemCost: 5000 },
];

// ── Inventory. RETOS EXTRAS is real (use-extra-challenges.ts). The cosmetics (estandartes, insignias,
// avatares, apodos) come from the catalog in cosmetics-catalog.ts: nobody starts with any, except the
// default "Pantera" nickname and the Creador badge (see inventory.ts). ──

/** One extra challenge the player owns, built from its map node (see extra-challenge-reward in
 *  rewards-screen.tsx). */
export interface ExtraChallengeReward {
  id: string;
  title: string;
  /** Branch of the challenge (forense / cripto / web). */
  category: string;
  /** Same node portrait the /mapa skill tree uses for this challenge. */
  image: string;
  /** Branch colour. */
  color: string;
}

export interface BannerReward {
  id: string;
  imageUrl: string;
}

export interface RoundReward {
  id: string;
  imageUrl: string;
  label: string;
  sublabel?: string;
}

export interface NicknameReward {
  id: string;
  label: string;
}

/** How many slots each inventory section lays out (filled + empty). */
export const SLOT_COUNTS = {
  /** The tree has 8 extra challenges: two full rows of four. */
  extraChallenges: 8,
  banners: 3,
  badges: 5,
  avatars: 5,
  nicknames: 12,
} as const;
