'use client';

import type { SkillNode } from './types';
import { ChallengeCard } from './challenge-card';

/**
 * Flat card-grid alternative to the constellation map — same nodes, same
 * `onSelect` contract (still opens the shared detail panel), just laid out
 * as a scrollable grid instead of a pannable canvas. Toggled from the
 * legend row in index.tsx; owns no state of its own. Also used for the
 * community challenges (Phase 8E), with an optional empty-state message.
 */
export function SkillGridView({
  nodes,
  selectedId,
  highlightedIds,
  onSelect,
  emptyText,
}: {
  nodes: SkillNode[];
  selectedId: string | null;
  highlightedIds: Set<string> | null;
  onSelect: (node: SkillNode) => void;
  emptyText?: string;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto p-3">
      {nodes.length === 0 && emptyText ? (
        <p className="p-6 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          {emptyText}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {nodes.map((node) => (
            <ChallengeCard
              key={node.id}
              node={node}
              selected={node.id === selectedId}
              dimmed={highlightedIds !== null && !highlightedIds.has(node.id)}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}
