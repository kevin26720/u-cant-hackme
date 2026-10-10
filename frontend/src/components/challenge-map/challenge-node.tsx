'use client';

import { memo } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { IconLock } from '@tabler/icons-react';
import { iconForNode, BOSS_ICON, type ChallengeNodeData } from './node-types';

// Wide spread on purpose: in the reference tree a minor skill is roughly a
// third of a capstone, and that contrast is what stops every node reading as
// interchangeable.
export const NODE_PX: Record<ChallengeNodeData['size'], number> = {
  sm: 46,
  md: 78,
  lg: 124,
};

/**
 * A single skill-tree node. Rendered as real DOM (not hand-drawn SVG) so the
 * bezel, glow and badges are plain CSS — far easier to tune than path maths,
 * and React Flow handles all positioning/panning around it.
 */
function ChallengeNodeInner({ data }: NodeProps<Node<ChallengeNodeData>>) {
  const {
    template, solved, total, locked, complete, started,
    isBoss, size, selected, index,
  } = data;
  const Icon = isBoss ? BOSS_ICON : iconForNode(template);
  const px = NODE_PX[size];
  const iconPx = size === 'lg' ? 44 : size === 'md' ? 28 : 18;
  const lit = complete || started;
  const available = !locked && !lit;

  return (
    <div
      className="node-drop-in flex flex-col items-center"
      style={{ width: px, animationDelay: `${index * 55}ms` }}
    >
      {/* Edges attach here; invisible because the curve should meet the bezel. */}
      <Handle type="target" position={Position.Left} className="!h-0 !w-0 !min-w-0 !border-0 !bg-transparent" />
      <Handle type="source" position={Position.Right} className="!h-0 !w-0 !min-w-0 !border-0 !bg-transparent" />

      <div className="relative" style={{ width: px, height: px }}>
        {/* Lock-on ring, only while selected */}
        {selected && (
          <span
            className="node-lockon absolute rounded-full"
            style={{ inset: -6, border: '2px solid var(--map-amber-edge)' }}
            aria-hidden="true"
          />
        )}

        {/* Outer bezel — spins slowly while the node is unclaimed */}
        <div
          className={`absolute inset-0 rounded-full transition-transform duration-200 ${available ? 'node-spin' : ''}`}
          style={{
            border: `${available ? '2px dashed' : '1px solid'} ${
              locked ? '#232A33' : complete ? 'var(--map-amber)' : '#3A4756'
            }`,
            opacity: locked ? 0.5 : 0.85,
          }}
        />

        {/* Core disc */}
        <div
          className={`absolute rounded-full transition-all duration-200 ${lit ? 'node-breathe' : ''}`}
          style={{
            inset: 7,
            background: locked
              ? '#141A21'
              : lit
                ? 'radial-gradient(circle at 38% 32%, var(--map-amber-hi), var(--map-amber-deep))'
                : '#161B22',
            border: `2px solid ${locked ? '#2A2F38' : lit ? 'var(--map-amber-edge)' : 'var(--map-amber)'}`,
            boxShadow: lit ? undefined : selected ? '0 0 18px rgba(232,163,61,0.5)' : 'none',
            opacity: locked ? 0.85 : 1,
            transform: selected ? 'scale(1.12)' : 'scale(1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon
            size={iconPx}
            stroke={1.5}
            color={locked ? '#4A4D52' : lit ? '#1A1408' : 'var(--map-amber)'}
            style={{ opacity: locked ? 0.45 : 1 }}
          />
        </div>

        {/* Lock badge */}
        {locked && (
          <span
            className="absolute grid place-items-center rounded-full"
            style={{
              top: -2, right: -2, width: 20, height: 20,
              background: '#0D1117', border: '1px solid #2A2F38',
            }}
          >
            <IconLock size={11} stroke={2.2} color="#4A4D52" />
          </span>
        )}

        {/* Progress chip, overlapping the disc's chin */}
        {!locked && total > 0 && (
          <span
            className="absolute left-1/2 -translate-x-1/2 rounded px-1.5 py-px text-[10px] leading-tight"
            style={{
              bottom: -7,
              background: '#0D1117',
              border: `1px solid ${lit ? 'var(--map-amber)' : '#2A2F38'}`,
              color: lit ? 'var(--map-amber)' : '#8B92A0',
              fontFamily: 'var(--font-term), monospace',
            }}
          >
            {solved}/{total}
          </span>
        )}
      </div>

      <span
        className="mt-3 max-w-[130px] truncate text-center text-[12px] tracking-wide transition-colors"
        style={{
          color: locked ? '#4A4D52' : selected ? 'var(--map-amber-hi)' : '#D1D5DB',
          opacity: locked ? 0.45 : 1,
          fontFamily: 'var(--font-hud), sans-serif',
        }}
        title={template.name}
      >
        {template.name}
      </span>
    </div>
  );
}

export const ChallengeNode = memo(ChallengeNodeInner);
