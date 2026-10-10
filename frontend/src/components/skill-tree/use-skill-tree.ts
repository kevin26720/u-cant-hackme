import { useMemo } from 'react';
import { getAllNodes, getAllEdges } from './data';

/**
 * Returns the whole unified map — all branches, all at once, no per-branch
 * fetch. Currently reads from the local fixture in `data.ts` — swap point
 * for a real API once the backend has a skill-tree/progression model
 * (there isn't one yet; today's node "status"/"progress" fields are
 * hand-authored, not derived from user data).
 */
export function useSkillTree() {
  const nodes = useMemo(() => getAllNodes(), []);
  const edges = useMemo(() => getAllEdges(), []);
  return { nodes, edges };
}
