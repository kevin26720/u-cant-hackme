import type { SkillNode } from './types';

/** The bits of GET /labs/templates the map needs. */
export interface TemplateRef {
  id: string;
  /** Stable public name of the lab: its docker image (container labs) or its folder name (downloads). */
  key: string;
}

/**
 * Fills each node's `templateId` from its `templateSlug` (the lab's `key`). A
 * node whose lab does not exist in this database stays unconnected (no
 * `templateId`) instead of pointing at a UUID that 404s. Nodes without a slug
 * keep whatever `templateId` they already had.
 */
export function resolveTemplateIds(nodes: SkillNode[], templates: TemplateRef[]): SkillNode[] {
  const byKey = new Map<string, string>();
  for (const t of templates) {
    if (t.key && !byKey.has(t.key)) byKey.set(t.key, t.id);
  }
  return nodes.map((n) => (n.templateSlug ? { ...n, templateId: byKey.get(n.templateSlug) } : n));
}
