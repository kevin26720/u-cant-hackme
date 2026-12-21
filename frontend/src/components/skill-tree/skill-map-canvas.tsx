'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { TransformWrapper, TransformComponent, type ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { BranchInfo, SkillNode, SkillEdge, TrunkLine } from './types';
import { SkillTreeSvgLayer } from './skill-tree-svg-layer';
import { SkillNodeView } from './skill-node';
import { CANVAS_WIDTH, CANVAS_HEIGHT, TRUNK_POINT } from './data';

// Uniform breathing room around the tree's real bounding box, in canvas
// units — not the raw pixel canvas size, which has a lot of empty margin
// the actual nodes never use.
const FIT_PADDING = 50;
const MIN_FIT_SCALE = 0.15;
const MAX_FIT_SCALE = 1.2;
// The initial/default view starts noticeably more zoomed-in than "whole
// tree fits" — that fit scale is still the zoom-out floor (minScale), so
// scrolling out still reaches the full map, but landing on the screen (or
// deselecting a node) no longer dumps you on a tiny, hard-to-read overview.
const INITIAL_ZOOM_BOOST = 1.8;

/** The tree's real extent — every node's disc (plus its label, which hangs
 *  below it) and every trunk line endpoint — not the fixed CANVAS_WIDTH /
 *  CANVAS_HEIGHT, which is oversized so branches don't collide and has
 *  uneven empty space around the actual content. */
function computeContentBounds(nodes: SkillNode[], trunkLines: TrunkLine[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const grow = (x: number, y: number, margin = 0) => {
    minX = Math.min(minX, x - margin);
    maxX = Math.max(maxX, x + margin);
    minY = Math.min(minY, y - margin);
    maxY = Math.max(maxY, y + margin);
  };

  nodes.forEach((n) => {
    const radius = (n.size ?? 64) / 2;
    // Extra margin below for the title label under each node, and a
    // little on every other side for the root/lock/progress badges.
    grow(n.x, n.y - radius - 12, radius + 12);
    grow(n.x, n.y + radius + 20, radius + 12);
  });
  trunkLines.forEach((t) => {
    grow(t.x1, t.y1);
    grow(t.x2, t.y2);
  });

  if (!Number.isFinite(minX)) {
    // No nodes yet (shouldn't happen, but don't divide by zero) — fall
    // back to the full canvas.
    return { minX: 0, minY: 0, maxX: CANVAS_WIDTH, maxY: CANVAS_HEIGHT };
  }
  return { minX, minY, maxX, maxY };
}

export function SkillMapCanvas({
  nodes,
  edges,
  trunkLines,
  branches,
  selectedId,
  onSelect,
  highlightedIds = null,
}: {
  nodes: SkillNode[];
  edges: SkillEdge[];
  trunkLines: TrunkLine[];
  branches: BranchInfo[];
  selectedId: string | null;
  onSelect: (node: SkillNode) => void;
  /** From the search/filter bar — null means no active filter (everything
   *  full-opacity); otherwise every node id NOT in the set renders dimmed. */
  highlightedIds?: Set<string> | null;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  // The "whole map visible" scale, recomputed alongside fitToContent — used
  // as the zoom-out floor so scrolling out can never go past the fitted
  // view (which would just expose empty canvas margin and let the content
  // drift away from center).
  const [minScale, setMinScale] = useState(MIN_FIT_SCALE);

  // Centers the tree's real bounding box in whatever space the wrapper
  // currently has — called on mount, whenever the wrapper resizes, and
  // whenever the node/trunk-line layout itself changes, so the tree never
  // ends up pinned to a corner or spilling past the visible edges.
  const fitToContent = useCallback((animationTime = 0) => {
    const el = wrapperRef.current;
    if (!el || !transformRef.current) return;
    const { width, height } = el.getBoundingClientRect();
    if (width === 0 || height === 0) return;

    const { minX, minY, maxX, maxY } = computeContentBounds(nodes, trunkLines);
    const contentWidth = Math.max(maxX - minX, 1);
    const contentHeight = Math.max(maxY - minY, 1);

    const fitScale = Math.min(
      Math.max(
        Math.min((width - FIT_PADDING * 2) / contentWidth, (height - FIT_PADDING * 2) / contentHeight),
        MIN_FIT_SCALE,
      ),
      MAX_FIT_SCALE,
    );
    const initialScale = Math.min(fitScale * INITIAL_ZOOM_BOOST, MAX_FIT_SCALE);

    // The boosted default view is anchored on the trunk (where every
    // branch starts) instead of the bounding box's geometric center —
    // centering on the whole tree pushed the trunk/roots off the bottom
    // edge once zoomed in, landing squarely on upper-tier nodes instead of
    // "here's where you start, here's where each branch goes".
    const initialX = width / 2 - TRUNK_POINT.x * initialScale;
    const initialY = height * 0.78 - TRUNK_POINT.y * initialScale;
    transformRef.current.setTransform(initialX, initialY, initialScale, animationTime);
    // The zoom-out floor stays the true "whole tree" fit scale — only the
    // *default* view is boosted, so zooming all the way out still reaches
    // the complete map instead of getting stuck cropped.
    setMinScale(fitScale);
  }, [nodes, trunkLines]);

  // "Ver todo": eases out to the whole tree, centered (the zoom-out floor), for anyone lost after panning or zooming in.
  const showWholeTree = useCallback(() => {
    const el = wrapperRef.current;
    if (!el || !transformRef.current) return;
    const { width, height } = el.getBoundingClientRect();
    const { minX, minY, maxX, maxY } = computeContentBounds(nodes, trunkLines);
    const scale = minScale;
    const x = width / 2 - ((minX + maxX) / 2) * scale;
    const y = height / 2 - ((minY + maxY) / 2) * scale;
    transformRef.current.setTransform(x, y, scale, 350);
  }, [nodes, trunkLines, minScale]);

  useEffect(() => {
    fitToContent();
    const el = wrapperRef.current;
    if (!el) return;
    // Re-center on container resize (sidebar toggle, window resize,
    // orientation change) — not just once on mount.
    const observer = new ResizeObserver(() => fitToContent());
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitToContent]);

  // Picking a node punches in on it — a quick animated zoom to center it,
  // like a mission console locking onto a target — instead of leaving the
  // view exactly where it was. Clearing the selection eases back out to
  // the whole-map view.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !transformRef.current) return;
    if (!selectedId) {
      fitToContent(450);
      return;
    }
    const node = nodes.find((n) => n.id === selectedId);
    if (!node) return;
    const { width, height } = el.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const targetScale = Math.min(Math.max(minScale * 2.6, 0.7), 1.7);
    const x = width / 2 - node.x * targetScale;
    const y = height / 2 - node.y * targetScale;
    transformRef.current.setTransform(x, y, targetScale, 450);
    // Intentionally excludes fitToContent/minScale from deps — this
    // should only re-run when the *selection* changes, not every time the
    // fit scale is recomputed (e.g. on resize), which would yank the view
    // back to the selected node instead of leaving the user's pan/zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden">
      <TransformWrapper
        ref={transformRef}
        // Zoom/pan are back on, but bounded: `minScale` is the live
        // fit-to-content scale, so zooming out can never go past "the
        // whole map, centered" — and `limitToBounds` stops panning from
        // dragging the content past its own edges once zoomed in.
        minScale={minScale}
        maxScale={2}
        initialScale={minScale}
        limitToBounds
        doubleClick={{ disabled: true }}
        // The library's default `smooth` mode multiplies `step` by the
        // wheel event's raw deltaY — great for a trackpad's tiny deltas,
        // but a physical mouse wheel fires deltaY ~100 per notch, so even
        // a small step exploded into a huge jump (scale 0.3 -> 1.8 in one
        // notch). Turning smooth off makes each notch move by exactly
        // `step`, independent of the device's delta magnitude.
        smooth={false}
        wheel={{ step: 0.08 }}
        // Without this, the library applies flick-style momentum to *any*
        // release, even a near-zero-distance accidental jitter mid-click —
        // the view kept gliding a little further on its own afterward,
        // reading as "it thinks I wanted to drag" for what was meant to be
        // a plain click.
        panning={{ velocityDisabled: true }}
      >
        <TransformComponent
          wrapperStyle={{ width: '100%', height: '100%' }}
          contentStyle={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}
        >
          <div className="relative" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}>
            {/* The raw traced mask (public/arbol2.png) is a build-time
                reference only, never shown to users — SkillTreeSvgLayer
                draws real, styled paths using the curve points extracted
                from it (see scripts/extract-edge-paths.py). */}
            <SkillTreeSvgLayer
              nodes={nodes}
              edges={edges}
              trunkLines={trunkLines}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
            />
            {nodes.map((node) => {
              // "Casi desbloqueado" — locked, but one solve away: solving
              // any one prerequisite opens it (Phase 8H), so it is nearly
              // unlocked when some prerequisite is already playable. Gets
              // the amber warning treatment instead of the flat locked gray.
              const nearlyUnlocked = node.status === 'locked' && node.prerequisiteIds.some((id) => {
                const p = nodes.find((n) => n.id === id);
                return p?.status === 'available';
              });
              return (
                <SkillNodeView
                  key={node.id}
                  node={node}
                  selected={node.id === selectedId}
                  nearlyUnlocked={nearlyUnlocked}
                  dimmed={highlightedIds != null && !highlightedIds.has(node.id)}
                  onClick={onSelect}
                />
              );
            })}

            {/* One label per branch, near its root — like the reference's
                "SURVIVAL"/"MOBILITY" labels anchoring each sub-tree.
                Offset from the root's own size (+ its title label, which
                sits right under the disc) instead of one fixed number —
                a fixed +46 put this label right on top of the root's own
                title text for big/final-sized roots. */}
            {branches.map((b) => {
              const root = nodes.find((n) => n.branch === b.id && n.isRoot);
              if (!root) return null;
              const rootSize = root.size ?? (root.isFinal ? 96 : 64);
              return (
                <span
                  key={b.id}
                  className="absolute -translate-x-1/2 whitespace-nowrap text-xs font-semibold lowercase tracking-[0.15em]"
                  style={{ left: root.x, top: root.y + rootSize / 2 + 30, color: b.color }}
                >
                  {b.label}
                </span>
              );
            })}
          </div>
        </TransformComponent>
      </TransformWrapper>

      {/* Zoom controls + a hint: the map pans and zooms, but nothing on screen used to say so. */}
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2 font-terminal">
        <div className="flex overflow-hidden rounded border" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-panel)' }}>
          <button
            type="button"
            aria-label="Acercar el mapa"
            onClick={() => transformRef.current?.zoomIn(0.4, 250)}
            className="p-2 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ color: 'var(--st-text-primary)' }}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Alejar el mapa"
            onClick={() => transformRef.current?.zoomOut(0.4, 250)}
            className="border-l p-2 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ color: 'var(--st-text-primary)', borderColor: 'var(--st-border)' }}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Ver todo el mapa"
            onClick={showWholeTree}
            className="flex items-center gap-1.5 border-l px-2.5 py-2 text-xs lowercase transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ color: 'var(--st-text-primary)', borderColor: 'var(--st-border)' }}
          >
            <Maximize2 size={13} aria-hidden="true" />
            ver todo
          </button>
        </div>
        <p className="pointer-events-none hidden text-xs lowercase md:block" style={{ color: 'var(--st-text-secondary)' }}>
          arrastra para mover · rueda para ampliar
        </p>
      </div>
    </div>
  );
}
