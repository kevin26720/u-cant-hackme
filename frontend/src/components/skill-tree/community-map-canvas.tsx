'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TransformWrapper, TransformComponent, type ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import type { SkillNode } from './types';
import { SkillNodeView } from './skill-node';
import { layoutCommunity } from './community-layout';

const FIT_PADDING = 24;
const MIN_FIT_SCALE = 0.15;
const MAX_FIT_SCALE = 1.2;

/**
 * The community challenges as a map of independent nodes: same pan/zoom canvas, node look and
 * zoom-to-selection as the official map, but with no edges, trunk or branches (they have no sequence),
 * laid out by category — forense left, cripto centre, web right — without overlaps (community-layout.ts).
 * The selected node gets slow orbiting dots instead of light along a branch.
 */
export function CommunityMapCanvas({
  nodes,
  selectedId,
  onSelect,
  highlightedIds = null,
  emptyText,
  noMatchText,
}: {
  nodes: SkillNode[];
  selectedId: string | null;
  onSelect: (node: SkillNode) => void;
  /** From the search/filter bar: null = no filter; otherwise every node NOT in the set is dimmed. The
   *  positions never change with the filter, only the opacity. */
  highlightedIds?: Set<string> | null;
  emptyText?: string;
  /** Shown when a filter is active and no node matches it. */
  noMatchText?: string;
}) {
  const layout = useMemo(() => layoutCommunity(nodes), [nodes]);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const [minScale, setMinScale] = useState(MIN_FIT_SCALE);

  // Whole canvas centred in the available space (every zone visible, so the left/centre/right order shows).
  const fit = useCallback(
    (animationTime = 0) => {
      const el = wrapperRef.current;
      if (!el || !transformRef.current) return;
      const { width, height } = el.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      const scale = Math.min(
        Math.max(
          Math.min((width - FIT_PADDING * 2) / layout.width, (height - FIT_PADDING * 2) / layout.height),
          MIN_FIT_SCALE,
        ),
        MAX_FIT_SCALE,
      );
      transformRef.current.setTransform((width - layout.width * scale) / 2, (height - layout.height * scale) / 2, scale, animationTime);
      setMinScale(scale);
    },
    [layout.width, layout.height],
  );

  useEffect(() => {
    fit();
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  // Picking a node zooms in on it, like the official map; clearing the selection eases back out.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !transformRef.current) return;
    if (!selectedId) {
      fit(450);
      return;
    }
    const node = layout.nodes.find((n) => n.id === selectedId);
    if (!node) return;
    const { width, height } = el.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const targetScale = Math.min(Math.max(minScale * 2.2, 0.7), 1.5);
    transformRef.current.setTransform(width / 2 - node.x * targetScale, height / 2 - node.y * targetScale, targetScale, 450);
    // Only when the selection changes, not on every resize (same as the official map).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden">
      <TransformWrapper
        ref={transformRef}
        minScale={minScale}
        maxScale={2}
        initialScale={minScale}
        limitToBounds
        doubleClick={{ disabled: true }}
        smooth={false}
        wheel={{ step: 0.08 }}
        panning={{ velocityDisabled: true }}
      >
        <TransformComponent
          wrapperStyle={{ width: '100%', height: '100%' }}
          contentStyle={{ width: layout.width, height: layout.height }}
        >
          <div className="relative" style={{ width: layout.width, height: layout.height }}>
            {/* Zone titles — same label style as the branch labels of the official map. */}
            {layout.zones.map((z) => (
              <span
                key={z.branch}
                className="absolute -translate-x-1/2 whitespace-nowrap text-sm font-semibold lowercase tracking-[0.2em]"
                style={{ left: z.x + z.width / 2, top: 18, color: z.color }}
              >
                {z.label}
              </span>
            ))}
            {/* Faint dividers between the three categories. */}
            {layout.zones.slice(1).map((z) => (
              <span
                key={`divider-${z.branch}`}
                aria-hidden="true"
                className="absolute"
                style={{ left: z.x, top: 56, bottom: 16, width: 1, background: 'var(--st-border)', opacity: 0.6 }}
              />
            ))}

            {layout.nodes.map((node) => (
              <SkillNodeView
                key={node.id}
                node={node}
                selected={node.id === selectedId}
                orbit
                dimmed={highlightedIds != null && !highlightedIds.has(node.id)}
                onClick={onSelect}
              />
            ))}
          </div>
        </TransformComponent>
      </TransformWrapper>

      {((nodes.length === 0 && emptyText) || (nodes.length > 0 && highlightedIds?.size === 0 && noMatchText)) && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 p-6 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          {nodes.length === 0 ? emptyText : noMatchText}
        </p>
      )}
    </div>
  );
}
