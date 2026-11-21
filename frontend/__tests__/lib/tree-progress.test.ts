/**
 * Phase 8H: each node's status is the signed-in user's real one, from GET /labs/templates/unlocks
 * (solved → completed, unlocked → available, otherwise locked), and a locked node explains how to open
 * it (solve ANY prerequisite, or a crate). data.ts no longer carries hand-written statuses or counters.
 */
import { nodeStatus, resolveTemplateIds } from '@/components/skill-tree/resolve-templates';
import { unlockHint } from '@/components/skill-tree/unlock-hint';
import { getAllNodes } from '@/components/skill-tree/data';
import type { SkillNode } from '@/components/skill-tree/types';

const node = (over: Partial<SkillNode>): SkillNode =>
  ({ id: 'n', branch: 'web', color: '#000', x: 0, y: 0, icon: 'x', title: 't', description: '', status: 'locked', prerequisiteIds: [], ...over }) as SkillNode;

describe('nodeStatus', () => {
  it('follows the unlock list: solved, unlocked, locked', () => {
    expect(nodeStatus({}, { id: 'a', key: 'k', unlocked: true, solved: true })).toBe('completed');
    expect(nodeStatus({}, { id: 'a', key: 'k', unlocked: true, solved: false })).toBe('available');
    expect(nodeStatus({}, { id: 'a', key: 'k', unlocked: false, solved: false })).toBe('locked');
  });

  it('a solved lab reads completed even if its unlock came from having solved it', () => {
    expect(nodeStatus({}, { id: 'a', key: 'k', unlocked: true, solved: true })).toBe('completed');
  });

  it('without unlock data only the roots are available; a missing lab is locked', () => {
    expect(nodeStatus({ isRoot: true }, { id: 'a', key: 'k' })).toBe('available');
    expect(nodeStatus({}, { id: 'a', key: 'k' })).toBe('locked');
    expect(nodeStatus({ isRoot: true }, undefined)).toBe('locked');
  });
});

describe('resolveTemplateIds with the unlock list', () => {
  it('sets status and the points the solve gave', () => {
    const [a, b, c] = resolveTemplateIds(
      [node({ id: 'a', templateSlug: 'a' }), node({ id: 'b', templateSlug: 'b' }), node({ id: 'c', templateSlug: 'c' })],
      [
        { id: '1', key: 'a', unlocked: true, solved: true, points_awarded: 77, flags: [{ points: 100 }] },
        { id: '2', key: 'b', unlocked: true, solved: false, points_awarded: null, flags: [{ points: 200 }] },
        { id: '3', key: 'c', unlocked: false, solved: false },
      ],
    );
    expect([a.status, b.status, c.status]).toEqual(['completed', 'available', 'locked']);
    expect(a.pointsAwarded).toBe(77);
    expect(b.pointsAwarded).toBeUndefined();
  });

  it('a new player (only the roots unlocked) sees exactly the three roots available', () => {
    const roots = new Set(['basic-web', 'tree-cadena-de-custodia', 'tree-fundamentos-de-cifrado']);
    const all = getAllNodes();
    const list = all.map((n, i) => ({ id: String(i), key: n.templateSlug!, unlocked: roots.has(n.templateSlug!), solved: false }));
    const out = resolveTemplateIds(all, list);
    expect(out.filter((n) => n.status === 'available').map((n) => n.templateSlug).sort()).toEqual([...roots].sort());
    expect(out.filter((n) => n.status === 'completed')).toEqual([]);
  });
});

describe('data.ts', () => {
  it('has no hand-written progress: every node starts locked and carries no counter', () => {
    for (const n of getAllNodes()) {
      expect(n.status).toBe('locked');
      expect(n).not.toHaveProperty('progress');
    }
  });
});

describe('unlockHint', () => {
  const all = [node({ id: 'p1', title: 'Uno' }), node({ id: 'p2', title: 'Dos' }), node({ id: 'p3', title: 'Tres' })];

  it('names the prerequisites joined by "o" and the crate shortcut', () => {
    expect(unlockHint(node({ prerequisiteIds: ['p1'] }), all)).toBe('Resuelve Uno, o abre un cofre.');
    expect(unlockHint(node({ prerequisiteIds: ['p1', 'p2'] }), all)).toBe('Resuelve Uno o Dos, o abre un cofre.');
    expect(unlockHint(node({ prerequisiteIds: ['p1', 'p2', 'p3'] }), all)).toBe('Resuelve Uno, Dos o Tres, o abre un cofre.');
  });

  it('without prerequisites, only the crate', () => {
    expect(unlockHint(node({}), all)).toBe('Abre un cofre para desbloquearlo.');
  });
});
