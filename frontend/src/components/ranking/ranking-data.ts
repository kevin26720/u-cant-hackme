import type { CSSProperties } from 'react';

/** One leaderboard entry. This is the shape the backend should return — the
 *  screen only ever reads `mockRanking`, so wiring it up later means swapping
 *  that array for the API response (see `RankingScreen`). */
export interface RankingPlayer {
  id: number;
  name: string;
  alias: string;
  points: number;
  /** 1-based position. */
  rank: number;
  /** Optional per-player artwork; falls back to the default avatar. */
  avatarUrl?: string;
}

/** Leaderboard places shown on screen (podium + list). */
export const RANKING_SIZE = 10;

// Mock data: only the Top 1 is filled in. Places 2–10 are left out on purpose
// — the screen renders an empty slot for every missing place, so the real
// backend response (any number of entries, up to RANKING_SIZE) drops straight in.
export const mockRanking: RankingPlayer[] = [
  { id: 1, name: 'KREIGHNER', alias: 'PANTERA', points: 5000, rank: 1 },
];

export const RANKING_ASSETS = {
  rowBackground: '/ranking/fondo-fila.png',
  avatarPodium: '/ranking/avatar-podio.png',
  avatarFeatured: '/ranking/avatar-fila-grande.png',
  avatarRow: '/ranking/avatar-fila.png',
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
