/**
 * Phase 8H: the backend decides what a player may start from backend/internal/labs/skilltree.json
 * (embedded with go:embed): per branch, each node's lab `key` and the keys of its prerequisites. That
 * file is generated from this frontend's tree (data.ts, getAllNodes()) and this test keeps both equal.
 *
 *   scripts/infra-tests/export-skilltree.sh      rewrites skilltree.json from data.ts
 *   scripts/infra-tests/frontend-test.sh          (this test) fails when they differ
 *
 * The file is read from the backend folder (frontend-test.sh mounts it at /backend/internal/labs).
 */
import fs from 'fs';
import path from 'path';
import { getAllNodes } from '@/components/skill-tree/data';
import type { Branch, SkillNode } from '@/components/skill-tree/types';

const FILE = path.resolve(__dirname, '../../../backend/internal/labs/skilltree.json');

interface TreeFile {
  branches: Record<Branch, { key: string; requires: string[]; extra?: boolean }[]>;
}

/** The tree as the backend needs it: branch → [{key, requires}], in data.ts order. */
function treeFromNodes(nodes: SkillNode[]): TreeFile {
  const slugById = new Map(nodes.map((n) => [n.id, n.templateSlug ?? '']));
  const branches = {} as TreeFile['branches'];
  for (const n of nodes) {
    (branches[n.branch] ??= []).push({
      key: n.templateSlug ?? '',
      requires: n.prerequisiteIds.map((id) => slugById.get(id) ?? `?${id}`),
      // The "retos extras": the backend never opens them by the tree, only by a crate or a grant.
      ...(n.isExtra ? { extra: true } : {}),
    });
  }
  return { branches };
}

const expected = treeFromNodes(getAllNodes());

if (process.env.WRITE_SKILLTREE === '1') {
  fs.writeFileSync(FILE, JSON.stringify(expected, null, 2) + '\n');
}

describe('skilltree.json (backend) matches data.ts', () => {
  const onDisk = JSON.parse(fs.readFileSync(FILE, 'utf8')) as TreeFile;

  it('has the same branches, nodes, keys and prerequisites', () => {
    expect(onDisk).toEqual(expected);
  });

  it('names every prerequisite by a key of the same branch', () => {
    for (const [branch, list] of Object.entries(expected.branches)) {
      const keys = new Set(list.map((n) => n.key));
      for (const n of list) {
        for (const r of n.requires) expect(`${branch}:${keys.has(r) ? r : `missing ${r}`}`).toBe(`${branch}:${r}`);
      }
    }
  });

  it('has exactly one root (no prerequisites) per branch, the node marked isRoot', () => {
    for (const b of Object.keys(expected.branches) as Branch[]) {
      const roots = expected.branches[b].filter((n) => n.requires.length === 0).map((n) => n.key);
      const marked = getAllNodes().filter((n) => n.branch === b && n.isRoot).map((n) => n.templateSlug);
      expect(roots).toEqual(marked);
    }
  });
});
