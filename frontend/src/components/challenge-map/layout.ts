import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import type { LabTemplate, UserProgress } from '@/lib/types';
import { NODE_PX } from './challenge-node';
import type { ChallengeNodeData, NodeSize } from './node-types';

const TIER_ORDER = ['easy', 'medium', 'hard', 'insane'] as const;

export const TIER_NAME: Record<string, string> = {
  easy: 'TIER 1',
  medium: 'TIER 2',
  hard: 'TIER 3',
  insane: 'TIER 4',
};

export interface TierInfo {
  key: string;
  solved: number;
  total: number;
  locked: boolean;
}

interface BuiltGraph {
  nodes: Node<ChallengeNodeData>[];
  edges: Edge[];
  tiers: TierInfo[];
}

/**
 * Builds the graph then hands positioning to dagre. Letting a real layout
 * engine place the nodes is what removes the rigid hand-tuned grid — it
 * spaces ranks and rows to fit whatever the data actually is, and keeps
 * parents centred over their children so branches don't cross.
 */
export function buildGraph(
  templates: LabTemplate[],
  progress: UserProgress | null,
  selectedId: string | null,
): BuiltGraph {
  const solvedByTemplate = new Map<string, number>();
  (progress?.submissions ?? []).forEach((s) => {
    solvedByTemplate.set(s.templateId, (solvedByTemplate.get(s.templateId) ?? 0) + 1);
  });

  const groups = TIER_ORDER
    .map((d) => ({ key: d as string, items: templates.filter((t) => t.difficulty === d) }))
    .filter((g) => g.items.length > 0);

  const nodes: Node<ChallengeNodeData>[] = [];
  const tiers: TierInfo[] = [];
  const tierOf = new Map<string, number>();

  groups.forEach((group, tierIdx) => {
    const heaviest = group.items.reduce(
      (best, t) => ((t.flags?.length ?? 0) > (best.flags?.length ?? 0) ? t : best),
      group.items[0],
    );

    group.items.forEach((template) => {
      const total = template.flags?.length ?? 0;
      const solved = solvedByTemplate.get(template.id) ?? 0;
      const locked = !(template.unlocked ?? true);
      const complete = total > 0 && solved >= total;
      const isBoss = tierIdx === groups.length - 1 && template.id === heaviest.id && groups.length > 1;
      // Size tracks how much work a challenge holds, not merely its tier.
      const size: NodeSize = isBoss || total >= 6 ? 'lg' : total >= 4 ? 'md' : 'sm';

      tierOf.set(template.id, tierIdx);
      nodes.push({
        id: template.id,
        type: 'challenge',
        position: { x: 0, y: 0 },
        data: {
          template, solved, total, locked, complete,
          started: solved > 0 && !complete,
          isBoss, size,
          selected: selectedId === template.id,
          index: nodes.length,
        },
      });
    });

    tiers.push({
      key: group.key,
      solved: group.items.reduce((a, t) => a + (solvedByTemplate.get(t.id) ?? 0), 0),
      total: group.items.reduce((a, t) => a + (t.flags?.length ?? 0), 0),
      locked: group.items.every((t) => !(t.unlocked ?? true)),
    });
  });

  // ── Edges: pair each node with the single best parent in the previous tier,
  //    then let any parent with no child fan into the nearest next-tier node.
  //    One parent per node is what keeps branches from crossing.
  const edges: Edge[] = [];
  const byTier = (t: number) => nodes.filter((n) => tierOf.get(n.id) === t);
  const linkedParents = new Set<string>();

  // Trunk routes between the big nodes are drawn heavy; spurs off to minor
  // challenges stay thin. That weight difference is what guides the eye along
  // the main path instead of presenting every branch as equally important.
  const weightOf = (n: Node<ChallengeNodeData>) =>
    n.data.size === 'lg' ? 3 : n.data.size === 'md' ? 2 : 1;

  const addEdge = (from: Node<ChallengeNodeData>, to: Node<ChallengeNodeData>) => {
    const lit = from.data.complete && !to.data.locked;
    const locked = to.data.locked;
    const rank = Math.min(weightOf(from), weightOf(to));
    edges.push({
      id: `${from.id}->${to.id}`,
      source: from.id,
      target: to.id,
      // Custom edge draws the same bezier the built-in one would, plus the
      // travelling fibre-optic pulses.
      type: 'fiber',
      data: {
        lit,
        live: !locked && !lit,
        // Longer runs get proportionally more time so pulse speed looks even.
        dur: 1.9 + rank * 0.35,
      },
      style: {
        stroke: locked ? '#4A4D52' : '#E8A33D',
        strokeWidth: locked ? 3 : rank === 3 ? 11 : rank === 2 ? 7 : 4.5,
        strokeDasharray: locked ? '1 8' : undefined,
        strokeLinecap: 'round',
        opacity: locked ? 1 : lit ? 1 : 0.45,
      },
    });
  };

  // Pair strictly by position-in-tier. Choosing parents by "closest weight"
  // let two children grab the same parent while another parent fanned out
  // elsewhere, which is what produced crossing X shapes. Index pairing keeps
  // lane order intact, and dagre then has a graph it can lay out cleanly.
  groups.forEach((_, tier) => {
    if (tier === 0) return;
    const prev = byTier(tier - 1);
    const curr = byTier(tier);
    if (!prev.length || !curr.length) return;

    curr.forEach((child, i) => {
      const parent = prev[Math.min(i, prev.length - 1)];
      linkedParents.add(parent.id);
      addEdge(parent, child);
    });

    // Parents with no child of their own converge onto the nearest-in-order
    // child — the funnel into a shared capstone, still without crossing.
    prev.forEach((parent, i) => {
      if (linkedParents.has(parent.id)) return;
      linkedParents.add(parent.id);
      addEdge(parent, curr[Math.min(i, curr.length - 1)]);
    });
  });

  return { ...layout(nodes, edges), tiers };
}

/** Runs dagre left→right and writes the resulting positions back. */
function layout(nodes: Node<ChallengeNodeData>[], edges: Edge[]) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'LR',
    ranksep: 150,
    nodesep: 64,
    marginx: 40,
    marginy: 40,
  });

  const LABEL_H = 34; // node label sits under the disc and needs its own room
  nodes.forEach((n) => {
    const px = NODE_PX[n.data.size];
    g.setNode(n.id, { width: px, height: px + LABEL_H });
  });
  edges.forEach((e) => g.setEdge(e.source, e.target));

  dagre.layout(g);

  const positioned = nodes.map((n) => {
    const px = NODE_PX[n.data.size];
    const { x, y } = g.node(n.id);
    // dagre reports centres; React Flow wants the top-left corner.
    return { ...n, position: { x: Math.round(x - px / 2), y: Math.round(y - (px + LABEL_H) / 2) } };
  });

  return { nodes: positioned, edges };
}
