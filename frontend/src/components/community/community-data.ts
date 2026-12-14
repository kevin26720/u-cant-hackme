import type { CSSProperties } from 'react';

export const COMMUNITY_ASSETS = {
  addImageIcon: '/comunidad/icono-imagen.svg',
} as const;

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
