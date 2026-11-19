import type { CommunityLab, LabTemplate } from '@/lib/types';
import { BRANCH_INFO, type ChallengeLevel } from './data';
import type { Branch, SkillNode } from './types';

/** Backend difficulty → the level names the map shows. */
export const DIFFICULTY_LEVEL: Record<LabTemplate['difficulty'], ChallengeLevel> = {
  easy: 'básico',
  medium: 'intermedio',
  hard: 'avanzado',
  insane: 'experto',
};

/** Template category → the map branch whose color and label it borrows ("web" for anything else). */
export function categoryBranch(category?: string): Branch {
  switch ((category ?? '').toLowerCase()) {
    case 'crypto':
    case 'cripto':
      return 'cripto';
    case 'forensics':
    case 'forense':
      return 'forense';
    default:
      return 'web';
  }
}

const ICON_BY_BRANCH: Record<Branch, string> = { web: 'node', cripto: 'key', forense: 'eye' };

/** Id prefix of the nodes built from community challenges (never clashes with the map's own ids). */
export const COMMUNITY_NODE_PREFIX = 'community-';

/**
 * A community challenge as a SkillNode, so the same briefing card, session and stat cards the map uses
 * can open it. Community challenges are not part of the tree: no position, no prerequisites, and any
 * signed-in user can start them (the backend's "community" unlock), so they are always "available".
 */
export function templateToNode(t: CommunityLab): SkillNode {
  const branch = categoryBranch(t.category);
  return {
    id: `${COMMUNITY_NODE_PREFIX}${t.id}`,
    branch,
    color: BRANCH_INFO[branch].color,
    x: 0,
    y: 0,
    icon: ICON_BY_BRANCH[branch],
    title: t.name,
    description: t.description?.trim() || 'Reto subido por la comunidad.',
    status: 'available',
    prerequisiteIds: [],
    templateId: t.id,
    templateSlug: t.key,
    author: t.author ?? 'anónimo',
    points: t.flags?.[0]?.points,
    level: DIFFICULTY_LEVEL[t.difficulty],
  };
}

/** Case- and accent-insensitive text for searching. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Filters the community list by free text (title, author, category, level) and, optionally, by branch.
 * An empty query keeps everything.
 */
export function filterCommunity(nodes: SkillNode[], query: string, branch: Branch | null = null): SkillNode[] {
  const q = fold(query.trim());
  return nodes.filter((n) => {
    if (branch && n.branch !== branch) return false;
    if (!q) return true;
    const hay = fold([n.title, n.author ?? '', BRANCH_INFO[n.branch].label, n.level ?? ''].join(' '));
    return q.split(/\s+/).every((word) => hay.includes(word));
  });
}
