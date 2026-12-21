/**
 * JS-side mirror of the `--st-*` custom properties in globals.css. Kept in
 * sync by hand — SVG `stroke`/`fill` attributes need real color values, not
 * `var(--st-accent)`, so this is the one place both the CSS and the
 * SVG-drawing code read from.
 *
 * Dark cyberpunk base (GitHub-dark-ish). Each branch carries its own neon
 * accent color (see `BRANCH_INFO` in data.ts, mirroring --forense-base /
 * --web-base / --cripto-base) instead of one single accent — `accent` here
 * is just the default/fallback. `trunk` is a mid gray (not black) so the
 * shared trunk lines stay visible against the near-black background.
 */
export const skillTreeTheme = {
  bgBase: '#0B1220',
  bgPanel: '#101a2e',
  border: '#1b2019',
  accent: '#6dff3c',
  accentDim: '#2f6e1c',
  textPrimary: '#e5e5e5',
  textSecondary: '#9AA3B2',
  // Etiquetas de nodos bloqueados: apagadas a propósito (el estado bloqueado se comunica también con el candado).
  textDim: '#6b7280',
  locked: '#3a3f45',
  lockedDim: '#23272c',
  trunk: '#5a6472',
  // Status tokens — mirror --st-color-warning / --st-color-critical.
  warning: '#f59e0b',
  critical: '#ef4444',
} as const;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/** `#6dff3c` + 0.35 → `rgba(109,255,60,0.35)` — for per-node-color glows. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Darkens a category color toward black by `factor` (0-1), the same math
 *  `filter: brightness(factor)` would do — used for the "available" node
 *  state: same hue as its branch, just dimmer, no glow. */
export function dim(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const c = (v: number) => Math.round(v * factor);
  return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
}

/** Locked-node fill: blue-gray (not a flat neutral gray, to stay in the
 *  same cool family as --bg-base) tinted a few percent toward the node's
 *  own branch color, so "locked forense" and "locked cripto" read as
 *  different (barely) instead of one identical gray for every category.
 *  Pushed close to white — the earlier darker gray disappeared against
 *  the dark canvas, and locked nodes still need to read clearly. */
export function lockedTint(hex: string, pct = 0.07): string {
  const [gr, gg, gb] = hexToRgb('#a8b0bd');
  const [r, g, b] = hexToRgb(hex);
  const mix = (base: number, accent: number) => Math.round(base * (1 - pct) + accent * pct);
  return `rgb(${mix(gr, r)}, ${mix(gg, g)}, ${mix(gb, b)})`;
}
