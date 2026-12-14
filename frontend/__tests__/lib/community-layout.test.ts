import { layoutCommunity, COMMUNITY_ZONES, CELL_W } from '@/components/skill-tree/community-layout';
import type { Branch, SkillNode } from '@/components/skill-tree/types';

function node(id: string, branch: Branch): SkillNode {
  return { id, branch, color: '#fff', x: 0, y: 0, icon: 'node', title: id, description: '', status: 'available', prerequisiteIds: [] };
}

function many(n: number): SkillNode[] {
  const out: SkillNode[] = [];
  for (let i = 0; i < n; i++) out.push(node(`community-${i}-${i * 7919}`, COMMUNITY_ZONES[i % 3]));
  return out;
}

describe('layoutCommunity', () => {
  it('keeps forense left, cripto in the centre and web right', () => {
    const { nodes, zones } = layoutCommunity(many(40));
    for (const n of nodes) {
      const z = zones.find((zz) => zz.branch === n.branch)!;
      expect(n.x).toBeGreaterThanOrEqual(z.x);
      expect(n.x).toBeLessThanOrEqual(z.x + z.width);
    }
    expect(zones.map((z) => z.branch)).toEqual(['forense', 'cripto', 'web']);
  });

  it('never overlaps two nodes or their labels, and keeps every node inside the canvas', () => {
    for (const count of [1, 5, 17, 60, 150]) {
      const { nodes, width, height } = layoutCommunity(many(count));
      expect(nodes).toHaveLength(count);
      for (const n of nodes) {
        expect(n.x - 75).toBeGreaterThanOrEqual(0);
        expect(n.x + 75).toBeLessThanOrEqual(width);
        expect(n.y - 32).toBeGreaterThanOrEqual(0);
        expect(n.y + 32 + 28).toBeLessThanOrEqual(height);
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = Math.abs(nodes[i].x - nodes[j].x);
          const dy = Math.abs(nodes[i].y - nodes[j].y);
          // A node's footprint is a 150 px wide label under a 64 px disc (about 90 px tall): two
          // footprints overlap only if both distances are below those sizes.
          expect(dx >= 150 || dy >= 95).toBe(true);
        }
      }
    }
  });

  it('is deterministic and independent of the order the server lists them in', () => {
    const list = many(30);
    const a = layoutCommunity(list).nodes;
    const b = layoutCommunity([...list].reverse()).nodes;
    const pos = (ns: SkillNode[]) => Object.fromEntries(ns.map((n) => [n.id, [n.x, n.y]]));
    expect(pos(b)).toEqual(pos(a));
  });

  it('does not line the nodes up in a rigid grid', () => {
    const { nodes } = layoutCommunity(many(60));
    const xs = new Set(nodes.map((n) => n.x));
    const ys = new Set(nodes.map((n) => n.y));
    // A rigid grid would repeat a handful of coordinates; with jitter almost every node has its own.
    expect(xs.size).toBeGreaterThan(nodes.length * 0.6);
    expect(ys.size).toBeGreaterThan(nodes.length * 0.6);
    expect(CELL_W).toBeGreaterThan(150);
  });
});
