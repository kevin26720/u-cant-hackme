'use client';

import { useState } from 'react';
import { ArrowRight, Lock, type LucideIcon } from 'lucide-react';
import type { SkillNode as SkillNodeType } from './types';
import { skillTreeTheme, withAlpha, dim, lockedTint } from '@/lib/skill-tree-theme';

// 'start' has no artwork counterpart — it's a functional "you are here"
// marker, not a concept icon, so it keeps the plain Lucide arrow.
const ICONS: Record<string, LucideIcon> = {
  start: ArrowRight,
};

// Every other node icon renders this PNG from public/ instead of a flat
// Lucide glyph — each filename describes the artwork it points to. The full
// set (12 concepts) is spread across data.ts's nodes for real variety
// instead of the original 6 Lucide glyphs repeating on almost every node.
export const ICON_IMAGES: Record<string, string> = {
  shield: '/escudo.png',
  eye: '/ojo.png',
  heart: '/corazon.png',
  lock: '/candado.png',
  flag: '/bandera.png',
  skull: '/calavera.png',
  key: '/candadoLLave.png',
  gem: '/gema.png',
  chain: '/cadena.png',
  node: '/nodo.png',
  bulb: '/bombilla.png',
  question: '/interrogacion.png',
};

const BASE_SIZE = 64;
const FINAL_SIZE = 96;
// Status tokens layered on top of the branch colors — amber for "almost
// there", red reserved for the tree's actual high-stakes moments (final
// bosses, hard blocks) instead of being spent on ordinary nodes.
const WARNING = '#f59e0b';
const DANGER = '#ef4444';

export function SkillNodeView({
  node,
  selected,
  nearlyUnlocked = false,
  dimmed = false,
  onClick,
}: {
  node: SkillNodeType;
  selected: boolean;
  /** Locked, but only one prerequisite away — gets the amber warning
   *  treatment instead of the flat locked gray. */
  nearlyUnlocked?: boolean;
  /** Doesn't match the active search/filter — faded instead of hidden, so
   *  the map's overall shape (and the edges leading to it) stay legible. */
  dimmed?: boolean;
  onClick: (node: SkillNodeType) => void;
}) {
  const [shaking, setShaking] = useState(false);
  // Root portraits (node.image) and concept-icon artwork (heart/lock/etc.)
  // both get the exact same "no circle, just the transparent PNG" fingerprint
  // treatment — only the plain functional 'start' arrow still falls back to
  // a Lucide glyph, since it has no artwork counterpart.
  const displayImage = node.image ?? ICON_IMAGES[node.icon];
  const Icon = ICONS[node.icon] ?? ArrowRight;
  // Traced branches carry their own size (from the reference mask's circle
  // radius); hand-authored ones fall back to the old fixed sizes.
  const size = node.size ?? (node.isFinal ? FINAL_SIZE : BASE_SIZE);
  const iconSize = Math.round(size * 0.375);
  const color = node.color;

  const locked = node.status === 'locked';
  const completed = node.status === 'completed';
  // The branch's entry point (arrow icon) reads as the "you are here" node
  // on the map — it outranks even a completed node's glow.
  const isCurrent = node.icon === 'start';

  // Ring/icon color per state: full brand color when completed or current,
  // dimmed toward black (not desaturated) while merely available, amber
  // when locked-but-almost-there, tinted blue-gray for the rest of the
  // locked nodes — never one flat gray for every category.
  const ringColor = locked
    ? nearlyUnlocked ? WARNING : lockedTint(color)
    : completed || isCurrent ? color : dim(color, 0.65);
  // Reachable final/boss nodes get the danger treatment on their icon —
  // still ringed in the branch's own color (still that category's fight),
  // but the icon itself flags it as the high-stakes one. A locked node
  // being clicked flashes the same red on its lock, independent of that.
  const iconColor = shaking ? DANGER : node.isFinal && !locked ? DANGER : ringColor;
  const glowColor = node.isFinal ? DANGER : color;
  // Any unlocked node breathes gently forever, via .st-node-pulse — reads
  // as "alive" instead of a static UI icon, like an active node on a game
  // skill tree. isCurrent gets its own stronger pulse instead; locked
  // nodes stay dormant (nearlyUnlocked gets a static amber hint, not a
  // full pulse — it hasn't "woken up" yet).
  const pulsing = !locked && !isCurrent;
  const glow = isCurrent || pulsing
    ? undefined // handled by the animated pulse box-shadow instead
    : nearlyUnlocked
      ? `0 0 10px ${withAlpha(WARNING, 0.45)}`
      : undefined; // locked: no glow, per the design brief

  const handleClick = () => {
    if (locked) {
      setShaking(true);
      setTimeout(() => setShaking(false), 340);
    }
    onClick(node);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={locked ? `${node.title} — bloqueado` : node.title}
      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 transition-opacity duration-300 focus-visible:outline-none ${shaking ? 'shake-err' : ''}`}
      style={{ left: node.x, top: node.y, width: size + 40, opacity: dimmed ? 0.15 : 1 }}
    >
      {/* Exactly one animation class — a CSS class's `animation` shorthand
          fully replaces any earlier one on the same element rather than
          combining, so stacking e.g. st-node-unlock with a pulse class
          would silently kill whichever one loses the cascade. */}
      <div
        className={`relative flex items-center justify-center rounded-full ${displayImage ? '' : isCurrent ? 'st-node-current-pulse' : pulsing ? 'st-node-pulse' : ''}`}
        style={{
          width: size,
          height: size,
          // Image nodes skip the flat fill/ring entirely — no circle at
          // all, just the artwork itself floating with its own
          // transparency, per the "sin el círculo" correction. Everything
          // else still gets the flat fill, no decorative gradients, per
          // the design brief.
          background: displayImage ? 'transparent' : locked ? skillTreeTheme.lockedDim : skillTreeTheme.bgPanel,
          border: displayImage ? 'none' : `${node.isFinal ? 3 : 2}px solid ${ringColor}`,
          opacity: locked ? 0.85 : 1,
          // The camera itself zooms in on the selected node now (see
          // skill-map-canvas's zoom-to-node effect) — scaling the disc up
          // *too* fought that animation and looked glitchy, so selection
          // is conveyed by the glow ring alone.
          boxShadow: displayImage ? undefined : selected && !locked ? `0 0 18px ${withAlpha(color, 0.5)}` : glow,
          ['--st-node-glow' as string]: withAlpha(glowColor, 0.75),
          // Image nodes have no ring to light up, so boxShadow above never
          // applies to them — a selected one used to look identical to an
          // unselected one (only the tiny label text below changed color).
          // drop-shadow follows the artwork's own alpha silhouette instead
          // of boxing it in a square glow, plus a slight scale-up.
          transform: displayImage && selected && !locked ? 'scale(1.18)' : undefined,
          transition: displayImage ? 'transform 200ms ease' : undefined,
          filter:
            displayImage && selected && !locked
              ? `drop-shadow(0 0 6px ${withAlpha(color, 0.95)}) drop-shadow(0 0 16px ${withAlpha(color, 0.6)})`
              : undefined,
        }}
      >
        {displayImage ? (
          // Just the artwork — no circle behind it, no clipping, its own
          // transparent background shows through. Same treatment for the
          // branch-root portraits and the concept icons alike.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={displayImage}
            alt=""
            aria-hidden="true"
            className="h-full w-full select-none object-contain"
            style={{ opacity: locked ? 0.4 : 1 }}
          />
        ) : (
          <Icon size={iconSize} strokeWidth={1.75} color={iconColor} />
        )}

        {/* Root marker — small arrow badge, bottom-left of the disc. */}
        {node.isRoot && (
          <span
            className="absolute grid place-items-center rounded-full"
            style={{
              left: -6, bottom: -6, width: 22, height: 22,
              background: color, border: `1px solid ${skillTreeTheme.bgBase}`,
            }}
            aria-hidden="true"
          >
            <ArrowRight size={13} strokeWidth={2.5} color={skillTreeTheme.bgBase} />
          </span>
        )}

        {/* Lock badge — top-right of the disc. */}
        {locked && (
          <span
            className="absolute grid place-items-center rounded-full"
            style={{
              right: -4, top: -4, width: node.isFinal ? 26 : 20, height: node.isFinal ? 26 : 20,
              background: skillTreeTheme.bgBase, border: `1px solid ${skillTreeTheme.locked}`,
            }}
            aria-hidden="true"
          >
            <Lock size={node.isFinal ? 14 : 11} strokeWidth={2.2} color={shaking ? DANGER : skillTreeTheme.textSecondary} />
          </span>
        )}

        {/* Progress chip — fixed top-right corner (same convention as the
            lock badge, which it never overlaps with since a node is never
            both locked and mid-progress) instead of floating under the
            disc, where it crowded the title label and read as loose
            debug text rather than a real UI chip. */}
        {!locked && node.progress && (
          <span
            className="absolute grid place-items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
            style={{
              right: -8, top: -8,
              background: skillTreeTheme.bgBase,
              border: `1.5px solid ${color}`,
              color,
            }}
          >
            {node.progress.current}/{node.progress.total}
          </span>
        )}
      </div>

      {/* Light gray on the dark canvas for active/available nodes, a dimmer
          gray for locked ones — never a color the branch itself owns,
          except when the node is selected. */}
      {/* The whole map sits inside a pan-zoom container that's usually
          scaled down to ~0.3-0.5x (to fit all 45 nodes at once) — a
          computed *rendered* size check confirmed the old text-[11px] was
          hitting the screen at under 3px tall, effectively unreadable no
          matter how it looked in isolated markup. Sized much larger in
          canvas-space so it survives that scale-down at a legible size. */}
      <span
        className="max-w-[150px] truncate text-center text-[16px] font-medium normal-case leading-tight tracking-normal"
        style={{ color: locked ? skillTreeTheme.textSecondary : selected ? color : skillTreeTheme.textPrimary }}
      >
        {node.title}
      </span>
    </button>
  );
}
