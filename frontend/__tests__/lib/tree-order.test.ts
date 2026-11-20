/**
 * Phase 8F: the skill tree is ordered by difficulty. In every branch no reto is easier than any of its
 * prerequisites: comparing (difficulty, points) lexicographically, a node is >= each prerequisite.
 * The real difficulty and points come from a snapshot of GET /labs/templates
 * (fixtures/lab-levels.json, written by scripts/infra-tests/export-lab-levels.sh; CHECK=1 compares it
 * with the live API). Also checks the shape of the tree and that the new nodes fit on the canvas.
 */
import { CANVAS_HEIGHT, CANVAS_WIDTH, getAllNodes } from '@/components/skill-tree/data';
import type { Branch, SkillNode } from '@/components/skill-tree/types';
import edgePaths from '@/components/skill-tree/edge-paths.json';
import levels from '../fixtures/lab-levels.json';

type LabLevel = { difficulty: string; points: number | null };
const LEVELS = levels as Record<string, LabLevel>;
const RANK: Record<string, number> = { easy: 0, medium: 1, hard: 2, insane: 3 };

/** Every prerequisite edge whose target is easier than its source, as readable strings. */
function orderViolations(nodes: SkillNode[], data: Record<string, LabLevel>): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  for (const n of nodes) {
    const mine = n.templateSlug ? data[n.templateSlug] : undefined;
    if (!mine) {
      out.push(`${n.id}: no level data for ${n.templateSlug ?? '(no slug)'}`);
      continue;
    }
    for (const pid of n.prerequisiteIds) {
      const p = byId.get(pid);
      const theirs = p?.templateSlug ? data[p.templateSlug] : undefined;
      if (!theirs) {
        out.push(`${n.id}: prerequisite ${pid} has no level data`);
        continue;
      }
      const a = [RANK[mine.difficulty], mine.points ?? 0];
      const b = [RANK[theirs.difficulty], theirs.points ?? 0];
      if (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])) {
        out.push(`${n.templateSlug} (${mine.difficulty} ${mine.points}) is easier than its prerequisite ` +
          `${p!.templateSlug} (${theirs.difficulty} ${theirs.points})`);
      }
    }
  }
  return out;
}

const nodes = getAllNodes();
const maskId = (n: SkillNode) => Number(n.id.split('-').pop());

describe('tree shape', () => {
  it('has 20 web, 17 forense and 15 cripto nodes', () => {
    const count = (b: Branch) => nodes.filter((n) => n.branch === b).length;
    expect([count('web'), count('forense'), count('cripto')]).toEqual([20, 17, 15]);
  });

  it('names a lab on every node, each lab at most once', () => {
    const slugs = nodes.map((n) => n.templateSlug);
    expect(slugs.filter((s) => !s)).toEqual([]);
    expect(new Set(slugs).size).toBe(nodes.length);
  });

  it('keeps the 25 downloadable labs and leaves priv-escalation and community labs off the map', () => {
    const slugs = nodes.map((n) => n.templateSlug!);
    expect(slugs.filter((s) => s.startsWith('tree-'))).toHaveLength(25);
    expect(slugs).not.toContain('priv-escalation');
    expect(slugs.filter((s) => s.startsWith('reviewed-'))).toEqual([]);
  });

  it('has one root per branch, prerequisites inside the same branch and no cycles', () => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const b of ['web', 'forense', 'cripto'] as Branch[]) {
      const roots = nodes.filter((n) => n.branch === b && n.prerequisiteIds.length === 0);
      expect(roots.map((n) => n.isRoot)).toEqual([true]);
    }
    for (const n of nodes) {
      for (const p of n.prerequisiteIds) expect(byId.get(p)?.branch).toBe(n.branch);
    }
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (id: string): void => {
      if (state.get(id) === 'done') return;
      if (state.get(id) === 'visiting') throw new Error(`cycle through ${id}`);
      state.set(id, 'visiting');
      byId.get(id)!.prerequisiteIds.forEach(visit);
      state.set(id, 'done');
    };
    expect(() => nodes.forEach((n) => visit(n.id))).not.toThrow();
  });
});

describe('order by difficulty', () => {
  it('the snapshot has the real level of every lab on the map', () => {
    expect(nodes.filter((n) => !LEVELS[n.templateSlug!]).map((n) => n.templateSlug)).toEqual([]);
  });

  it('no reto is easier than any of its prerequisites (difficulty, then points)', () => {
    expect(orderViolations(nodes, LEVELS)).toEqual([]);
  });

  it('the check is not vacuous: an easy reto behind a hard one is reported', () => {
    const bad = { ...LEVELS, 'blind-sqli-1': { difficulty: 'insane', points: 500 } };
    expect(orderViolations(nodes, bad).join('\n')).toMatch(/jwt-bypass .* is easier than its prerequisite blind-sqli-1/);
  });

  it('within the same difficulty, fewer points before more points is enforced', () => {
    const bad = { ...LEVELS, 'command-injection': { difficulty: 'medium', points: 290 } };
    expect(orderViolations(nodes, bad).join('\n')).toMatch(/csrf-account-takeover .* prerequisite command-injection/);
  });
});

describe('new nodes (maskId >= 45)', () => {
  const added = nodes.filter((n) => maskId(n) >= 45);

  it('are the 7 labs that were missing from the map', () => {
    expect(added.map((n) => n.templateSlug).sort()).toEqual([
      'blind-sqli-dark-side', 'hackers-haven-sqli', 'prompt-injection-01', 'sqli-lab',
      'ssti-template-vault', 'test-dup-a', 'test-dup-b',
    ]);
  });

  it('have unique mask ids and no traced connector (they use the computed curve)', () => {
    expect(new Set(nodes.map(maskId)).size).toBe(nodes.length);
    const traced = Object.keys(edgePaths).flatMap((k) => k.split('-').map(Number));
    expect(traced.filter((id) => id >= 45)).toEqual([]);
  });

  const r = (n: SkillNode) => (n.size ?? 64) / 2;

  it('fit inside the canvas', () => {
    // Only the new ones: the traced web-23 (x 1744, radius 13) already overhung the right edge by
    // 7 px before Phase 8F, and traced positions are never moved.
    const outside = added.filter((n) => !(n.x - r(n) >= 0 && n.x + r(n) <= CANVAS_WIDTH && n.y - r(n) >= 0 && n.y + r(n) <= CANVAS_HEIGHT));
    expect(outside.map((n) => n.id)).toEqual([]);
  });

  it('no two discs on the map overlap', () => {
    const MARGIN = 8;
    const overlaps: string[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < r(a) + r(b) + MARGIN) overlaps.push(`${a.id}/${b.id}`);
      }
    }
    expect(overlaps).toEqual([]);
  });

  it("their title label overlaps no other label or disc (labels of traced nodes already touched)", () => {
    // skill-node.tsx: the label sits 6 px under the disc, 16 px monospace (~10 px per character,
    // truncated at 150 px), ~20 px tall. ui-8f.sh measures the real boxes in the browser.
    type Box = [number, number, number, number];
    const label = (n: SkillNode): Box => {
      const half = Math.min(150, n.title.length * 10) / 2;
      return [n.x - half, n.y + r(n) + 6, n.x + half, n.y + r(n) + 26];
    };
    const disc = (n: SkillNode): Box => [n.x - r(n), n.y - r(n), n.x + r(n), n.y + r(n)];
    const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const clashes: string[] = [];
    for (const a of added) {
      for (const b of nodes) {
        if (a === b) continue;
        if (hit(label(a), label(b)) || hit(label(a), disc(b)) || hit(label(b), disc(a))) clashes.push(`${a.id}/${b.id}`);
      }
    }
    expect(clashes).toEqual([]);
  });
});
