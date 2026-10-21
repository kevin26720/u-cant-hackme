import type { CSSProperties } from 'react';

export interface PostComment {
  id: number;
  author: string;
  body: string;
  avatarUrl?: string;
}

export interface PostReactions {
  ok: number;
  meh: number;
  laugh: number;
  shares: number;
}

export interface CommunityPost {
  id: number;
  author: string;
  title: string;
  body: string;
  avatarUrl?: string;
  /** Badge pinned to the avatar's bottom-right corner (optional). */
  medalUrl?: string;
  reactions: PostReactions;
  comments?: PostComment[];
}

export interface CommunityUser {
  id: number;
  name: string;
  postsCount: number;
  avatarUrl?: string;
}

const LOREM =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.';

export const COMMUNITY_ASSETS = {
  postAvatars: ['/comunidad/avatar-post-1.png', '/comunidad/avatar-post-2.png'],
  miniAvatar: '/comunidad/avatar-mini.png',
  medal: '/comunidad/medalla.png',
  addImageIcon: '/comunidad/icono-imagen.svg',
  shareIcon: '/comunidad/icono-compartir.svg',
} as const;

// ── Mock data ──────────────────────────────────────────────────────────────
// One example of each, just enough to show the layout. The screen renders
// every list with `.map()`, so wiring the backend means replacing these three
// arrays with the API responses (same shapes) — no JSX changes.

export const mockPosts: CommunityPost[] = [
  {
    id: 1,
    author: 'KREIGHNER',
    title: 'BUG FOUND',
    body: LOREM,
    medalUrl: COMMUNITY_ASSETS.medal,
    reactions: { ok: 50, meh: 50, laugh: 50, shares: 50 },
    // A single sample reply, to show the nested/indented comment layout.
    comments: [{ id: 1, author: 'Kreighner', body: LOREM }],
  },
];

export const mockFeaturedUsers: CommunityUser[] = [
  { id: 1, name: 'Kreighner', postsCount: 20 },
  { id: 2, name: 'Kreighner', postsCount: 20 },
];

export const mockModerators: CommunityUser[] = [
  { id: 1, name: 'Kreighner', postsCount: 0 },
  { id: 2, name: 'Kreighner', postsCount: 0 },
];

export const COMMUNITY_COLORS = {
  panel: '#222B42',
  input: '#56617C',
  muted: '#686B76',
  gold: '#FDB813',
  accent: '#9BE801',
  shadow: '#0147AD',
} as const;

// ── Scaling ────────────────────────────────────────────────────────────────
// The frame is laid out on a 1920px artboard whose content column is 1614px
// wide. Dimensions are shares of the container's own width (`cqw`); `min`
// floors keep text and avatars usable when the column gets narrow.
const DESIGN_WIDTH = 1614;

/** Artboard pixels → container-relative length. */
export const cq = (px: number) => `${((px / DESIGN_WIDTH) * 100).toFixed(3)}cqw`;

/** Length that never drops below `min` px. */
export const sz = (px: number, min: number) => `max(${min}px, ${cq(px)})`;

/** Fluid font size: scales with the container, floored at `min`, capped at 1.15× the design size. */
export const fs = (px: number, min: number) => `clamp(${min}px, ${cq(px)}, ${Math.round(px * 1.15)}px)`;

export const MONO_BOLD: CSSProperties = {
  fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
  fontWeight: 700,
};
