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

// Fluid font sizes. The <main> of /recompensas runs under `zoom` (0.5 on desktop, Phase 9C), so every size here is twice
// what is seen. Until Phase 19 the 36 / 24 px ones were the frame's artboard sizes (7.5 / 5.5 px on screen at 1366 wide);
// they are now 18 / 13 px there (22 / 17 px at 1920).
export const TEXT_64 = 'text-[clamp(26px,3.33vw,64px)] leading-tight';
export const TEXT_36 = 'text-[clamp(36px,2.3vw,50px)] leading-tight';
export const TEXT_24 = 'text-[clamp(26px,1.75vw,34px)] leading-tight';
/** The points balance: the number the player came to see, so it is the biggest text after the page title. */
export const TEXT_POINTS = 'text-[clamp(40px,2.5vw,56px)] leading-tight';
/** Small captions (the category under an extra challenge). */
export const TEXT_CAPTION = 'text-[clamp(22px,1.4vw,28px)] leading-none';

export type LootboxKind = 'common' | 'special';

export interface LootboxDef {
  kind: LootboxKind;
  label: string;
  imageUrl: string;
  /** Points needed for one "CANJEAR". */
  redeemCost: number;
}

export const LOOTBOXES: LootboxDef[] = [
  { kind: 'common', label: 'Caja misteriosa común', imageUrl: '/recompensas/lootbox-comun.png', redeemCost: 300 },
  { kind: 'special', label: 'Caja misteriosa especial', imageUrl: '/recompensas/lootbox-especial.png', redeemCost: 500 },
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
