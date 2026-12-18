import type { CSSProperties } from 'react';

export const COMMUNITY_ASSETS = {
  addImageIcon: '/foro/icono-imagen.svg',
} as const;

export const COMMUNITY_COLORS = {
  panel: '#222B42',
  input: '#56617C',
  muted: '#959BAD',
  gold: '#FDB813',
  accent: '#9BE801',
  shadow: '#0147AD',
} as const;

// ── Scaling ────────────────────────────────────────────────────────────────
// The frame is laid out on a 1920px artboard whose content column is 1614px
// wide. Dimensions are shares of the container's own width (`cqw`); `min`
// floors keep text and avatars usable when the column gets narrow.
const DESIGN_WIDTH = 1614;
/** The <main> of /foro runs under `zoom` (0.5 on desktop, Phase 9C) and is now the full content width (it used to be a
 *  centred box), so the container is wider than the artboard's column: every length is 0.75 of the artboard's share
 *  (24 px on the artboard ≈ 19 px on screen at 1920), boxes and text alike, so their proportions are kept. */
const SCALE = 0.75;

/** Artboard pixels → container-relative length. */
export const cq = (px: number) => `${(((px * SCALE) / DESIGN_WIDTH) * 100).toFixed(3)}cqw`;

/** Length that never drops below `min` px. */
export const sz = (px: number, min: number) => `max(${min}px, ${cq(px)})`;

/** Fluid font size: the container-relative size, never below 24 px css = 12 px on screen (nor twice `min`: under the
 *  0.5 zoom what is written is twice what is seen), capped at 1.7× the design size. (Before Phase 18 it was capped at
 *  1.15×, i.e. 6–14 px on screen, next to boxes that grew freely.) */
export const fs = (px: number, min: number) => `clamp(${Math.max(min * 2, 24)}px, ${cq(px)}, ${Math.round(px * 1.7)}px)`;

export const MONO_BOLD: CSSProperties = {
  fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
  fontWeight: 700,
};
