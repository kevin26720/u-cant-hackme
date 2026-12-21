import type { CSSProperties } from 'react';

/** One leaderboard entry, built from GET /ranking (see ranking-model.ts). */
export interface RankingPlayer {
  id: string;
  /** Public nickname, uppercased as the design shows it. */
  name: string;
  /** Equipped apodo ("PANTERA"); absent when the player wears none: nothing is drawn under the name. */
  alias?: string;
  /** Points earned this month (the ranking is monthly). */
  points: number;
  /** 1-based position. */
  rank: number;
  /** What to print instead of the number when the exact place is unknown ("100+": further down than the board reads). */
  rankLabel?: string;
  /** Equipped avatar artwork; without one the green circle with the initial is shown. */
  avatarUrl?: string;
  /** Equipped estandarte, drawn as the card's background; without one the card keeps its plain dark fill. */
  bannerUrl?: string;
}

/** Leaderboard places shown on screen (podium + list). */
export const RANKING_SIZE = 10;

/** Places read from the server: enough to tell a player outside the top 10 where they stand. */
export const RANKING_FETCH_SIZE = 100;

export const RANKING_ASSETS = {
  medals: {
    1: '/ranking/medalla-oro.png',
    2: '/ranking/medalla-plata.png',
    3: '/ranking/medalla-bronce.png',
  },
} as const;

export const RANKING_COLORS = {
  base: '#0C1222',
  glow: '#00ABDD',
  /** Frame border of every row in the Figma file. */
  gold: '#FDB813',
  silver: '#C9D1E0',
  bronze: '#CD7F32',
} as const;

/** Border colour per podium place; everyone below keeps the design's yellow. */
export function placeColor(rank: number): string {
  if (rank === 1) return RANKING_COLORS.gold;
  if (rank === 2) return RANKING_COLORS.silver;
  if (rank === 3) return RANKING_COLORS.bronze;
  return RANKING_COLORS.gold;
}

// ── Scaling ────────────────────────────────────────────────────────────────
// The frame is laid out on a 1920px artboard; the content column is 1630px
// wide there. Every dimension is expressed as a share of the container's own
// width (`cqw`), so the whole block scales with the screen. Fonts get a floor
// so they stay legible when it shrinks.
const DESIGN_WIDTH = 1630;

/** Artboard pixels → container-relative length. */
export const cq = (px: number) => `${((px / DESIGN_WIDTH) * 100).toFixed(3)}cqw`;

/** Artboard font size → clamped fluid size. */
export const fs = (px: number) => `clamp(${Math.max(9, Math.round(px * 0.34))}px, ${cq(px)}, ${Math.round(px * 1.15)}px)`;

export const INTER_BLACK: CSSProperties = { fontFamily: 'var(--font-inter), system-ui, sans-serif', fontWeight: 900 };
export const INTER_ITALIC: CSSProperties = { fontFamily: 'var(--font-inter), system-ui, sans-serif', fontStyle: 'italic' };
export const MONO_BOLD: CSSProperties = { fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace', fontWeight: 700 };
