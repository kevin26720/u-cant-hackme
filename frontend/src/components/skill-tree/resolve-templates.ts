import { DIFFICULTY_LEVEL } from './data';
import type { SkillNode } from './types';

/** The bits of GET /labs/templates the map needs. */
export interface TemplateRef {
  id: string;
  /** Stable public name of the lab: its docker image (container labs) or its folder name (downloads). */
  key: string;
  difficulty?: keyof typeof DIFFICULTY_LEVEL;
  max_time_minutes?: number;
  /** One flag per template (Phase 8E): its points are the reto's points. */
  flags?: { points: number }[] | null;
}

/**
 * Connects each node to its lab through `templateSlug` (the lab's `key`): fills `templateId` and the
 * lab's real level, points and duration. A node whose lab does not exist in this database stays
 * unconnected (no `templateId`, no real data, so the illustrative fallbacks apply) instead of
 * pointing at a UUID that 404s. Nodes without a slug are returned unchanged.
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
    };
  });
}
