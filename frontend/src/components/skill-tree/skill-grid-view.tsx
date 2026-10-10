'use client';

import { CheckCircle2, Loader2, Lock, Search } from 'lucide-react';
import type { SkillNode } from './types';
import { BRANCH_INFO } from './data';
import { ICON_IMAGES } from './skill-node';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';

/**
 * Flat card-grid alternative to the constellation map — same nodes, same
 * `onSelect` contract (still opens the shared detail panel), just laid out
 * as a scrollable grid instead of a pannable canvas. Toggled from the
 * legend row in index.tsx; owns no state of its own.
 */
export function SkillGridView({
  nodes,
  selectedId,
  highlightedIds,
  onSelect,
}: {
  nodes: SkillNode[];
  selectedId: string | null;
  highlightedIds: Set<string> | null;
  onSelect: (node: SkillNode) => void;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto p-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
        {nodes.map((node) => {
          const branch = BRANCH_INFO[node.branch];
          const locked = node.status === 'locked';
          const selected = node.id === selectedId;
          const dimmed = highlightedIds !== null && !highlightedIds.has(node.id);
          const iconSrc = node.image ?? ICON_IMAGES[node.icon];
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => onSelect(node)}
              className="flex items-center gap-2.5 border px-3 py-2.5 text-left transition-all duration-200"
              style={{
                borderColor: selected ? branch.color : 'var(--st-border)',
                background: selected ? withAlpha(branch.color, 0.1) : 'var(--st-bg-panel)',
                boxShadow: selected ? `0 0 16px ${withAlpha(branch.color, 0.3)}` : undefined,
                opacity: dimmed ? 0.3 : locked ? 0.55 : 1,
              }}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border"
                style={{ borderColor: withAlpha(branch.color, locked ? 0.3 : 0.7), background: 'var(--st-bg-base)' }}
              >
                {iconSrc ? (
                  <img src={iconSrc} alt="" aria-hidden="true" className="h-5 w-5 object-contain" style={{ filter: locked ? 'grayscale(1)' : undefined }} />
                ) : (
                  <Search size={13} style={{ color: branch.color }} />
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--st-text-primary)' }}>
                  {node.title}
                </span>
                <span className="text-[10px] lowercase tracking-wide" style={{ color: branch.color }}>
                  {branch.label}
                </span>
              </span>

              <span className="shrink-0">
                {node.status === 'completed' ? (
                  <CheckCircle2 size={14} style={{ color: branch.color }} />
                ) : node.status === 'in_progress' ? (
                  <Loader2 size={14} className="animate-spin" style={{ color: skillTreeTheme.warning }} />
                ) : locked ? (
                  <Lock size={13} style={{ color: 'var(--st-text-secondary)' }} />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
