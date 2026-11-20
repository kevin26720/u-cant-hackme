import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { getAllNodes, getAllEdges } from './data';
import { resolveTemplateIds, type TemplateRef } from './resolve-templates';

/**
 * Returns the whole unified map — all branches, all at once, no per-branch
 * fetch. The layout and the hand-authored "status"/"progress" fields come from
 * the local fixture in `data.ts` (there is no skill-tree/progression model in
 * the backend yet); what is real is the lab behind each node: nodes name it by
 * its stable `templateSlug`, and the template id with its real level, points
 * and duration are looked up from the backend.
 */
export function useSkillTree() {
  const fixture = useMemo(() => getAllNodes(), []);
  const edges = useMemo(() => getAllEdges(), []);
  const [templates, setTemplates] = useState<TemplateRef[]>([]);

  useEffect(() => {
    let cancelled = false;
    api.labs
      .templates()
      .then((list) => {
        if (!cancelled) setTemplates(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const nodes = useMemo(() => resolveTemplateIds(fixture, templates), [fixture, templates]);
  return { nodes, edges };
}
