import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { getAllNodes, getAllEdges } from './data';
import { resolveTemplateIds, type TemplateRef } from './resolve-templates';

/**
 * Returns the whole unified map — all branches, all at once. The layout comes from `data.ts`; what is
 * real is the lab behind each node (its template id, level, points and duration, by `templateSlug`)
 * and, for a signed-in user, the node's status (Phase 8H): GET /labs/templates/unlocks says what the
 * backend's unlock rule opens and what the user solved. `reload()` asks again (after a correct flag,
 * so the next nodes open without a page reload). `byTemplateId` exposes the same data for the
 * community challenges (solved or not).
 */
export function useSkillTree(signedIn: boolean) {
  const fixture = useMemo(() => getAllNodes(), []);
  const allEdges = useMemo(() => getAllEdges(), []);
  const [templates, setTemplates] = useState<TemplateRef[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load: Promise<TemplateRef[]> = signedIn ? api.labs.templatesWithUnlocks() : api.labs.templates();
    load
      .then((list) => {
        if (!cancelled) setTemplates(list as TemplateRef[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [signedIn, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const resolved = useMemo(() => resolveTemplateIds(fixture, templates), [fixture, templates]);
  // The extra challenges the player does not own are not on the map at all: no node, no connector. They
  // are all leaves of their branch, so nothing is left hanging.
  const nodes = useMemo(() => resolved.filter((n) => !n.isExtra || n.extraOwned), [resolved]);
  const edges = useMemo(() => {
    const visible = new Set(nodes.map((n) => n.id));
    return allEdges.filter((e) => visible.has(e.from) && visible.has(e.to));
  }, [allEdges, nodes]);
  const byTemplateId = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  return { nodes, edges, reload, byTemplateId };
}
