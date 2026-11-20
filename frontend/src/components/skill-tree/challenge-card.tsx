'use client';

import { CheckCircle2, Loader2, Lock, Search } from 'lucide-react';
import type { SkillNode } from './types';
import { BRANCH_INFO } from './data';
import { ICON_IMAGES } from './skill-node';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';

/**
 * One challenge as a card: icon, title, category and, when the node carries real data from its
 * template (every connected node since Phase 8F), its level and points; community challenges also
 * show their author. Shared by the official grid and the community grid so both read the same.
 */
export function ChallengeCard({
  node,
  selected,
  dimmed = false,
  onSelect,
}: {
  node: SkillNode;
  selected: boolean;
  dimmed?: boolean;
  onSelect: (node: SkillNode) => void;
}) {
  const branch = BRANCH_INFO[node.branch];
  const locked = node.status === 'locked';
  const iconSrc = node.image ?? ICON_IMAGES[node.icon];
  // Points go on their own line (with the author for community challenges): inside the meta line a
  // narrow card cut them off.
  const meta = [branch.label, node.level].filter(Boolean).join(' · ');
  return (
    <button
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
        <span className="block truncate text-[10px] lowercase tracking-wide" style={{ color: branch.color }}>
          {meta}
        </span>
        {(node.points != null || node.author) && (
          <span className="block truncate text-[10px] tracking-wide" style={{ color: 'var(--st-text-secondary)' }}>
            {node.points != null && (
              <span className="font-semibold" style={{ color: branch.color }}>
                {node.points} pts
              </span>
            )}
            {node.points != null && node.author && ' · '}
            {node.author && `por ${node.author}`}
          </span>
        )}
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
}
