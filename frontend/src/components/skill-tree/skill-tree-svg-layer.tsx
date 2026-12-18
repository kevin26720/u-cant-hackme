import type { SkillEdge, SkillNode, TrunkLine } from './types';
import { skillTreeTheme } from '@/lib/skill-tree-theme';
import edgePaths from './edge-paths.json';
import { EXTRA_COLOR, MAP_SPREAD_X, MAP_SPREAD_Y } from './data';
import { useReducedMotionPref } from '@/lib/reduced-motion';

/** Catmull-Rom → cubic-Bezier spline through a real point sequence — the
 *  traced edges were joined with straight `L` segments between simplified
 *  points, which reads as a faceted polyline (visible little kinks at each
 *  point) rather than a smooth curve. This runs a smooth spline through
 *  the exact same points instead of connecting them with straight lines —
 *  no new geometry, no reshaping, just a smoother join between the real
 *  traced points. */
function smoothPath(points: number[][]): string {
  if (points.length < 3) {
    return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  }
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

/** Gentle arc between two nodes — a straight line reads as circuitry, a
 *  slight bow reads as a hand-drawn branch. Only used for `web`, which has
 *  no traced reference to follow. */
function curvedPath(ax: number, ay: number, bx: number, by: number): string {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy) || 1;
  const bow = Math.min(dist * 0.18, 40);
  const cx = mx - (dy / dist) * bow;
  const cy = my + (dx / dist) * bow;
  return `M ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
}

/** A shared trunk splitting into several branches, as one tapered organic
 *  shape instead of N straight spokes meeting at a sharp point. Every
 *  branch's cubic Bézier shares the same first control point — straight
 *  up from the trunk base, by a fixed pixel length — so they all leave
 *  the base going the same direction and only diverge further along,
 *  reading as one trunk forking rather than a star of separate lines.
 *  Width tapers from `baseWidth` at the trunk to `tipWidth` at the node,
 *  built as a filled polygon (SVG has no native variable-width stroke). */
function organicBranchPath(
  x0: number, y0: number, x1: number, y1: number,
  baseWidth: number, tipWidth: number,
): string {
  const STEM_LEN = 150;
  const dy = y1 - y0;
  const p0 = { x: x0, y: y0 };
  const p1 = { x: x0, y: y0 + Math.sign(dy || -1) * STEM_LEN };
  const p2 = { x: x1, y: y0 + dy * 0.55 };
  const p3 = { x: x1, y: y1 };

  const bezier = (t: number) => {
    const mt = 1 - t;
    return {
      x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x,
      y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y,
    };
  };
  const tangent = (t: number) => {
    const mt = 1 - t;
    return {
      x: 3 * mt ** 2 * (p1.x - p0.x) + 6 * mt * t * (p2.x - p1.x) + 3 * t ** 2 * (p3.x - p2.x),
      y: 3 * mt ** 2 * (p1.y - p0.y) + 6 * mt * t * (p2.y - p1.y) + 3 * t ** 2 * (p3.y - p2.y),
    };
  };

  const STEPS = 20;
  const left: { x: number; y: number }[] = [];
  const right: { x: number; y: number }[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const pt = bezier(t);
    const tan = tangent(t);
    const len = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / len;
    const ny = tan.x / len;
    const half = (baseWidth + (tipWidth - baseWidth) * t) / 2;
    left.push({ x: pt.x + nx * half, y: pt.y + ny * half });
    right.push({ x: pt.x - nx * half, y: pt.y - ny * half });
  }

  const toLine = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ');
  return `M ${toLine(left)} L ${toLine(right.reverse())} Z`;
}

/** Same tapered-polygon idea as organicBranchPath, but along a dead-straight
 *  line instead of a bezier — cripto's root sits almost directly above the
 *  trunk point, so the curve's control-point offset put a visible little
 *  kink in what should just read as a straight spoke. */
function straightBranchPath(
  x0: number, y0: number, x1: number, y1: number,
  baseWidth: number, tipWidth: number,
): string {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const halfBase = baseWidth / 2;
  const halfTip = tipWidth / 2;
  return [
    `M ${(x0 + nx * halfBase).toFixed(1)} ${(y0 + ny * halfBase).toFixed(1)}`,
    `L ${(x1 + nx * halfTip).toFixed(1)} ${(y1 + ny * halfTip).toFixed(1)}`,
    `L ${(x1 - nx * halfTip).toFixed(1)} ${(y1 - ny * halfTip).toFixed(1)}`,
    `L ${(x0 - nx * halfBase).toFixed(1)} ${(y0 - ny * halfBase).toFixed(1)}`,
    'Z',
  ].join(' ');
}

// All three branches are traced from public/arbol3.png now (see
// scripts/extract-edges-final.py — a direction-continuation walk through
// the skeletonized connector strokes, not a guessed curve). Every branch's
// node coordinates in data.ts were authored with this exact transform
// (×0.635, then +15 / +20), so the traced points need the same transform
// to land under the nodes.
// MAP_SPREAD_X / MAP_SPREAD_Y (data.ts) spread the whole layout per axis; the traced points get the same
// factors, so they still land under the nodes.
const MASK_SCALE_X = 0.635 * MAP_SPREAD_X;
const MASK_SCALE_Y = 0.635 * MAP_SPREAD_Y;
const MASK_OFFSET_X = 15 * MAP_SPREAD_X;
const MASK_OFFSET_Y = 20 * MAP_SPREAD_Y;

/** Real traced polyline for an edge, or null if the pair has no entry in
 *  edge-paths.json. The extractor stored each edge under whichever
 *  (from, to) order it happened to trace in, which doesn't necessarily
 *  match data.ts's prerequisite→node direction — 47 of the 54 edges here
 *  turned out reversed, silently falling back to a plain bow instead of
 *  the real traced curve. Checking both key orders (and reversing the
 *  points when the reverse matched, so the unlock-draw animation still
 *  runs prerequisite → node) fixes that without re-extracting anything. */
function tracedPath(fromId: string, toId: string): string | null {
  const rawFrom = fromId.split('-').pop();
  const rawTo = toId.split('-').pop();
  const forward = (edgePaths as Record<string, number[][]>)[`${rawFrom}-${rawTo}`];
  const reversed = (edgePaths as Record<string, number[][]>)[`${rawTo}-${rawFrom}`];
  const points = forward ?? (reversed ? [...reversed].reverse() : undefined);
  if (!points || points.length < 2) return null;
  const scaled = points.map(([x, y]) => [x * MASK_SCALE_X + MASK_OFFSET_X, y * MASK_SCALE_Y + MASK_OFFSET_Y]);
  return smoothPath(scaled);
}

export function SkillTreeSvgLayer({
  nodes,
  edges,
  trunkLines,
  width,
  height,
}: {
  nodes: SkillNode[];
  edges: SkillEdge[];
  trunkLines: TrunkLine[];
  width: number;
  height: number;
}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // "Menos animaciones" (account or OS, Phase 9B): no light travels along the branches.
  const reduced = useReducedMotionPref();

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="pointer-events-none absolute inset-0"
      style={{ overflow: 'visible' }}
      aria-hidden="true"
    >
      {/* The shared trunk — each spoke tinted with the color of the
          branch it leads to, fading from neutral gray at the shared base
          up to that branch's full color near its root. Rendered as one
          organic, tapered fork (see organicBranchPath) instead of
          straight spokes meeting at a sharp point: every branch shares
          the same initial direction off the trunk base, so it reads as
          one trunk splitting, not three separate lines. */}
      <defs>
        {trunkLines.map((t, i) => (
          <linearGradient key={`trunk-grad-${i}`} id={`trunk-grad-${i}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={skillTreeTheme.trunk} stopOpacity={0.35} />
            <stop offset="100%" stopColor={t.color} stopOpacity={0.85} />
          </linearGradient>
        ))}
        {/* Soft blur behind the fiber-optic pulse dots — the bright core
            circle stays unfiltered (crisp), this is just the halo around it. */}
        <filter id="st-fiber-glow" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      {trunkLines.map((t, i) => (
        <path
          key={`trunk-${i}`}
          d={
            t.branch === 'cripto'
              ? straightBranchPath(t.x1, t.y1, t.x2, t.y2, 16, 5)
              : organicBranchPath(t.x1, t.y1, t.x2, t.y2, 16, 5)
          }
          fill={`url(#trunk-grad-${i})`}
          stroke="none"
        />
      ))}
      {/* The joint where the trunk forks — a small knot so the three
          tapered shapes visually merge into one base instead of showing
          a seam where they meet. */}
      {trunkLines[0] && (
        <circle cx={trunkLines[0].x1} cy={trunkLines[0].y1} r={9} fill={skillTreeTheme.trunk} opacity={0.5} />
      )}

      {edges.map((edge, i) => {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to) return null;

        // "Lit": the path has actually been travelled — the source is
        // solved and the target isn't locked behind it.
        const lit = from.status === 'completed' && to.status !== 'locked';
        // "Flowing": light also leaves every open node (available or solved) along its branch, so a new
        // player with nothing solved yet still sees the tree alive. Since Phase 8H `lit` alone needs a
        // solved source, and with no progress that left the whole tree without any pulse.
        const flowing = from.status !== 'locked';
        // A connector leading to an extra challenge is neon orange, lit or not, so the secret
        // branches read apart from the branch colours.
        const toExtra = !!to.isExtra;
        const path = tracedPath(edge.from, edge.to) ?? curvedPath(from.x, from.y, to.x, to.y);
        const approxLength = Math.hypot(to.x - from.x, to.y - from.y) * 1.2 + 40;
        const pathId = `st-edge-path-${edge.from}-${edge.to}`;
        // Spread pulses across a handful of stagger slots (not one per
        // edge) and vary the travel time a bit too, so a cluster of lit
        // edges doesn't all flash in lockstep.
        const beginOffset = ((i * 0.37) % 1.6).toFixed(2);
        const dur = (2 + ((i * 0.53) % 1.2)).toFixed(2);

        return (
          <g key={`${edge.from}->${edge.to}`}>
            <path
              id={pathId}
              d={path}
              fill="none"
              stroke={toExtra ? EXTRA_COLOR : lit ? from.color : skillTreeTheme.trunk}
              strokeWidth={lit ? 3 : 2}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={lit ? undefined : '2 6'}
              opacity={lit ? 0.95 : toExtra ? 0.85 : 0.5}
              className={lit ? 'st-edge-draw' : undefined}
              style={
                lit
                  ? ({
                      '--st-edge-length': approxLength,
                      strokeDasharray: approxLength,
                    } as React.CSSProperties)
                  : undefined
              }
            />
            {/* Fiber-optic light pulse — a soft-glow halo plus a bright
                core dot, both riding the exact same traced path via
                animateMotion, so it reads as light actually travelling
                the fiber rather than a generic loading spinner. Only on
                edges that leave an open node — a connector out of a locked
                node has nothing flowing through it yet. Not rendered at all with "menos animaciones". */}
            {flowing && !reduced && (
              <>
                <circle r={5} fill={toExtra ? EXTRA_COLOR : from.color} filter="url(#st-fiber-glow)" opacity={0.8}>
                  <animateMotion dur={`${dur}s`} begin={`${beginOffset}s`} repeatCount="indefinite">
                    <mpath href={`#${pathId}`} />
                  </animateMotion>
                </circle>
                <circle r={2.2} fill="#ffffff">
                  <animateMotion dur={`${dur}s`} begin={`${beginOffset}s`} repeatCount="indefinite">
                    <mpath href={`#${pathId}`} />
                  </animateMotion>
                </circle>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
