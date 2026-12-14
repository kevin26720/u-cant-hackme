import type { SkillNode } from './types';

/** "A", "A o B", "A, B o C". */
function orList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} o ${items[items.length - 1]}`;
}

/**
 * How to open a locked node (Phase 8H): solving ANY of its prerequisites opens it, and a crate is the
 * shortcut. Shown in the detail panel and in the challenge view.
 */
export function unlockHint(node: SkillNode, allNodes: SkillNode[]): string {
  const prereqs = node.prerequisiteIds
    .map((id) => allNodes.find((n) => n.id === id))
    .filter((n): n is SkillNode => n != null)
    .map((n) => n.title);
  return prereqs.length > 0
    ? `Resuelve ${orList(prereqs)}, o abre un cofre.`
    : 'Abre un cofre para desbloquearlo.';
}
