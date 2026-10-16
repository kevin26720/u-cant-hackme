import type { CSSProperties } from 'react';
import { BRANCH_INFO } from '@/components/skill-tree/data';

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

// Initial mock state for the screen.
export const INITIAL_POINTS = 2450;
export const INITIAL_COMMON_BOXES = 3;
export const INITIAL_SPECIAL_BOXES = 1;

// ── Inventory mock data: ONE example per category, the rest are empty slots. ──

export interface ExtraChallengeReward {
  id: string;
  title: string;
  category: string;
  /** Same node portrait the /mapa skill tree uses for this challenge. */
  image: string;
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

export const EXTRA_CHALLENGES: ExtraChallengeReward[] = [
  { id: 'xc-1', title: 'Reconocimiento', category: 'web', image: '/web.png', color: BRANCH_INFO.web.color },
];
export const BANNERS: BannerReward[] = [{ id: 'bn-1', imageUrl: '/recompensas/estandarte.png' }];
export const BADGES: RoundReward[] = [
  { id: 'bd-1', imageUrl: '/recompensas/insignia-top1.png', label: 'TOP 1', sublabel: 'ENERO 2026' },
];
export const AVATARS: RoundReward[] = [{ id: 'av-1', imageUrl: '/recompensas/avatar-1.png', label: 'Hacker' }];
export const NICKNAMES: NicknameReward[] = [{ id: 'nk-1', label: 'PANTERA' }];

/** How many slots each inventory section lays out (filled + empty). */
export const SLOT_COUNTS = {
  extraChallenges: 10,
  banners: 3,
  badges: 5,
  avatars: 5,
  nicknames: 12,
} as const;
