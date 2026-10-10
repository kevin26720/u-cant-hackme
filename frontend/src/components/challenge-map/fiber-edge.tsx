'use client';

import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

export interface FiberEdgeData extends Record<string, unknown> {
  /** route already cleared — carries bright, fast pulses */
  lit?: boolean;
  /** route reachable but not yet cleared — carries a faint, slow pulse */
  live?: boolean;
  /** seconds per pulse traversal; longer edges are given more time */
  dur?: number;
}

/**
 * Connection that carries light along itself like a fibre-optic run. The base
 * stroke is the static route; the travelling dots are `animateMotion` bound to
 * the very same path string, so the light always tracks the curve exactly even
 * as dagre re-lays the graph out.
 */
export function FiberEdge({
  id, sourceX, sourceY, targetX, targetY,
  sourcePosition, targetPosition, style, data,
}: EdgeProps) {
  const [path] = getBezierPath({
    sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition,
  });

  const d = data as FiberEdgeData | undefined;
  const dur = d?.dur ?? 2.6;

  return (
    <>
      <BaseEdge id={id} path={path} style={style} />

      {d?.lit && (
        <g className="fiber-pulse">
          <circle r={5.5} fill="#FFCC70" opacity={0.95} filter="url(#fiber-glow)">
            <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={path} />
          </circle>
          {/* Second pulse offset by half a cycle so the run never looks empty */}
          <circle r={3.5} fill="#FFE0A8" opacity={0.7} filter="url(#fiber-glow)">
            <animateMotion
              dur={`${dur}s`}
              begin={`${dur / 2}s`}
              repeatCount="indefinite"
              path={path}
            />
          </circle>
        </g>
      )}

      {d?.live && !d?.lit && (
        <g className="fiber-pulse">
          <circle r={3} fill="#E8A33D" opacity={0.5} filter="url(#fiber-glow)">
            <animateMotion dur={`${dur * 1.9}s`} repeatCount="indefinite" path={path} />
          </circle>
        </g>
      )}
    </>
  );
}
