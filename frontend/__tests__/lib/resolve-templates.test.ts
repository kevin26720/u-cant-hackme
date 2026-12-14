import { resolveTemplateIds } from '@/components/skill-tree/resolve-templates';
import { challengeDuration, challengeLevel, challengePoints, getAllNodes } from '@/components/skill-tree/data';
import type { SkillNode } from '@/components/skill-tree/types';

const node = (over: Partial<SkillNode>): SkillNode =>
  ({ id: 'n', branch: 'web', color: '#000', x: 0, y: 0, icon: 'x', title: 't', description: '', status: 'available', prerequisiteIds: [], ...over }) as SkillNode;

describe('resolveTemplateIds', () => {
  it('fills templateId from the template whose docker_image matches the slug', () => {
    const out = resolveTemplateIds([node({ templateSlug: 'idor-user-vault' })], [
      { id: 'uuid-1', key: 'other' },
      { id: 'uuid-2', key: 'idor-user-vault' },
    ]);
    expect(out[0].templateId).toBe('uuid-2');
  });

  it('leaves a node unconnected when its lab does not exist in this database', () => {
    const out = resolveTemplateIds([node({ templateSlug: 'gone' })], [{ id: 'uuid-1', key: 'other' }]);
    expect(out[0].templateId).toBeUndefined();
  });

  it('does not touch nodes without a slug', () => {
    const plain = node({ templateId: 'keep-me' });
    expect(resolveTemplateIds([plain], [])[0]).toBe(plain);
  });

  it('is unconnected until the templates arrive, never pointing at a stale id', () => {
    expect(resolveTemplateIds([node({ templateSlug: 'idor-user-vault' })], [])[0].templateId).toBeUndefined();
  });

  it('carries the real level, points and duration of the lab (Phase 8F)', () => {
    const [out] = resolveTemplateIds([node({ templateSlug: 'jwt-bypass', size: 37 })], [
      { id: 'u', key: 'jwt-bypass', difficulty: 'medium', max_time_minutes: 120, flags: [{ points: 250 }] },
    ]);
    expect([out.level, out.points, out.durationMinutes]).toEqual(['intermedio', 250, 120]);
    expect([challengeLevel(out), challengePoints(out), challengeDuration(out)]).toEqual(['intermedio', 250, '120 min']);
  });

  it('drops stale real data when the lab disappears, so the fallbacks apply again', () => {
    const [out] = resolveTemplateIds([node({ templateSlug: 'gone', size: 37, level: 'experto', points: 500, durationMinutes: 9 })], []);
    expect([out.level, out.points, out.durationMinutes]).toEqual([undefined, undefined, undefined]);
    // size 37 → the illustrative "básico" level, its reward and duration.
    expect([challengeLevel(out), challengePoints(out), challengeDuration(out)]).toEqual(['básico', 100, '15 min']);
  });

  it('a lab without a flag has no real points (fallback by level)', () => {
    const [out] = resolveTemplateIds([node({ templateSlug: 'k' })], [
      { id: 'u', key: 'k', difficulty: 'hard', max_time_minutes: 60, flags: null },
    ]);
    expect([challengeLevel(out), challengePoints(out)]).toEqual(['avanzado', 350]);
  });
});

describe('map fixture', () => {
  const nodes = getAllNodes();

  it('never hard-codes a template UUID (they are generated per install)', () => {
    expect(nodes.filter((n) => n.templateId)).toEqual([]);
  });

  it('names its labs by slug, each slug at most once', () => {
    const slugs = nodes.map((n) => n.templateSlug).filter(Boolean) as string[];
    expect(slugs.length).toBeGreaterThanOrEqual(20);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe('downloadable labs', () => {
  it('are found by their folder name (they all share the docker image "static-artifact")', () => {
    const out = resolveTemplateIds([node({ templateSlug: 'tree-padding-oracle' })], [
      { id: 'a', key: 'tree-xor-bit-a-bit' },
      { id: 'b', key: 'tree-padding-oracle' },
    ]);
    expect(out[0].templateId).toBe('b');
  });

  it('every map node of the forensic and crypto trees has a key', () => {
    const keyed = getAllNodes().filter((n) => n.templateSlug?.startsWith('tree-'));
    expect(keyed.length).toBe(25);
  });
});
