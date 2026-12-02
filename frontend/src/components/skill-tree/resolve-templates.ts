import { DIFFICULTY_LEVEL } from './data';
import type { NodeStatus, SkillNode } from './types';

/** The bits of GET /labs/templates (or /labs/templates/unlocks, signed in) the map needs. */
export interface TemplateRef {
  id: string;
  /** Stable public name of the lab: its docker image (container labs) or its folder name (downloads). */
  key: string;
  difficulty?: keyof typeof DIFFICULTY_LEVEL;
  max_time_minutes?: number;
  /** One flag per template (Phase 8E): its points are the reto's points. */
  flags?: { points: number }[] | null;
  /** From /labs/templates/unlocks only (Phase 8H): the caller's unlock state and progress. */
  unlocked?: boolean;
  solved?: boolean;
  points_awarded?: number | null;
  /** From /labs/templates/unlocks only: why it is open ('box' = a chest gave it, 'starter' = manual grant). */
  unlock_source?: string;
}

/**
 * Does the player OWN this extra challenge (it must show in the tree and in the inventory)? Reads the
 * unlock state the backend already gives for the signed-in user: a chest (`box`) or a manual grant
 * (`starter`) opened it, or they solved it before it became an extra. Anything else — locked, or open
 * only by the tree rule / as an admin — does not count as owning it. This is the single place to change
 * if the backend later exposes an explicit "owned" flag.
 */
export function isExtraOwned(t: TemplateRef | undefined): boolean {
  if (!t) return false;
  if (t.solved) return true;
  return t.unlocked === true && (t.unlock_source === 'box' || t.unlock_source === 'starter');
}

/**
 * A node's status for the signed-in user (Phase 8H): completed if solved, available if the backend's
 * unlock rule opens it, locked otherwise. Without unlock data (the public list, before it loads) only
 * the branch roots read as available — the backend opens nothing else to a new player.
 */
export function nodeStatus(node: Pick<SkillNode, 'isRoot' | 'isExtra'>, t: TemplateRef | undefined): NodeStatus {
  if (!t) return 'locked';
  // An owned extra is open whatever its old prerequisite: it never waits for the tree, it is only
  // recommended to solve that one first (detail panel). Not owned → locked (and not drawn).
  if (node.isExtra) return t.solved ? 'completed' : isExtraOwned(t) ? 'available' : 'locked';
  if (t.unlocked === undefined) return node.isRoot ? 'available' : 'locked';
  if (t.solved) return 'completed';
  return t.unlocked ? 'available' : 'locked';
}

/**
 * Connects each node to its lab through `templateSlug` (the lab's `key`): fills `templateId`, the lab's
 * real level, points and duration, and the user's status on it. A node whose lab does not exist in
 * this database stays unconnected (no `templateId`, no real data, locked) instead of pointing at a
 * UUID that 404s. Nodes without a slug are returned unchanged.
 */
export function resolveTemplateIds(nodes: SkillNode[], templates: TemplateRef[]): SkillNode[] {
  const byKey = new Map<string, TemplateRef>();
  for (const t of templates) {
    if (t.key && !byKey.has(t.key)) byKey.set(t.key, t);
  }
  return nodes.map((n) => {
    if (!n.templateSlug) return n;
    const t = byKey.get(n.templateSlug);
    return {
      ...n,
      templateId: t?.id,
      level: t?.difficulty ? DIFFICULTY_LEVEL[t.difficulty] : undefined,
      points: t?.flags?.[0]?.points,
      durationMinutes: t?.max_time_minutes,
      status: nodeStatus(n, t),
      extraOwned: n.isExtra ? isExtraOwned(t) : undefined,
      pointsAwarded: t?.solved ? (t.points_awarded ?? undefined) : undefined,
    };
  });
}
