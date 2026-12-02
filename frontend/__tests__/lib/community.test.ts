import { categoryBranch, filterCommunity, templateToNode, communityIcon, CHALLENGE_ICON_KEYS, COMMUNITY_NODE_PREFIX } from '@/components/skill-tree/community';
import { ICON_IMAGES } from '@/components/skill-tree/skill-node';
import { BRANCH_INFO } from '@/components/skill-tree/data';
import { deleteConfirmText, needsFlag } from '@/components/skill-tree/admin/admin-templates-tab';
import type { CommunityLab } from '@/lib/types';

const lab = (over: Partial<CommunityLab>): CommunityLab =>
  ({
    id: 'uuid-1', name: 'Copia olvidada', description: 'robots.txt revela una copia', docker_image: 'reviewed-copia',
    difficulty: 'easy', category: 'web', max_time_minutes: 30, cpu_limit: 0.5, memory_limit: '256m', is_active: true,
    flags: [{ id: 'f', template_id: 'uuid-1', points: 100 }], key: 'reviewed-copia', author: 'ana', ...over,
  }) as CommunityLab;

describe('categoryBranch', () => {
  it('maps the template categories onto the three map branches', () => {
    expect(categoryBranch('crypto')).toBe('cripto');
    expect(categoryBranch('forensics')).toBe('forense');
    expect(categoryBranch('web')).toBe('web');
  });

  it('falls back to web for categories the map has no branch for', () => {
    expect(categoryBranch('pwn')).toBe('web');
    expect(categoryBranch(undefined)).toBe('web');
  });
});

describe('templateToNode', () => {
  it('builds an available, prerequisite-free node that opens the real template', () => {
    const n = templateToNode(lab({}));
    expect(n.id).toBe(`${COMMUNITY_NODE_PREFIX}uuid-1`);
    expect(n.templateId).toBe('uuid-1');
    expect(n.templateSlug).toBe('reviewed-copia');
    expect(n.status).toBe('available');
    expect(n.prerequisiteIds).toEqual([]);
    expect(n.title).toBe('Copia olvidada');
  });

  it('carries the real level, points and author (nickname)', () => {
    const n = templateToNode(lab({ difficulty: 'hard', flags: [{ id: 'f', template_id: 'uuid-1', points: 350 }] }));
    expect(n.level).toBe('avanzado');
    expect(n.points).toBe(350);
    expect(n.author).toBe('ana');
  });

  it('shows the icon its author picked, and the per-category default when none (or an unknown one) is stored', () => {
    expect(templateToNode(lab({ icon: 'skull' })).icon).toBe('skull');
    expect(templateToNode(lab({ category: 'crypto' })).icon).toBe('key');
    expect(templateToNode(lab({ category: 'forensics', icon: '' })).icon).toBe('eye');
    expect(communityIcon('dragon', 'web')).toBe('node');
  });

  it('offers exactly the artwork the map has (same list as the backend labs.ChallengeIcons)', () => {
    expect([...CHALLENGE_ICON_KEYS].sort()).toEqual(Object.keys(ICON_IMAGES).sort());
  });

  it('uses the branch of its category for color and label', () => {
    const n = templateToNode(lab({ category: 'crypto' }));
    expect(n.branch).toBe('cripto');
    expect(n.color).toBe(BRANCH_INFO.cripto.color);
  });

  it('shows "anónimo" without an author and a default text without a description', () => {
    const n = templateToNode(lab({ author: undefined, description: '  ' }));
    expect(n.author).toBe('anónimo');
    expect(n.description).toBe('Reto subido por la comunidad.');
  });

  it('has no points when the template has no flag yet', () => {
    expect(templateToNode(lab({ flags: [] })).points).toBeUndefined();
  });
});

describe('filterCommunity', () => {
  const nodes = [
    templateToNode(lab({ id: 'a', name: 'Copia olvidada', author: 'ana', category: 'web' })),
    templateToNode(lab({ id: 'b', name: 'César roto', author: 'bruno', category: 'crypto', difficulty: 'medium' })),
    templateToNode(lab({ id: 'c', name: 'Disco perdido', author: 'carla', category: 'forensics' })),
  ];
  const ids = (list: typeof nodes) => list.map((n) => n.templateId);

  it('keeps everything with an empty query', () => {
    expect(ids(filterCommunity(nodes, '   '))).toEqual(['a', 'b', 'c']);
  });

  it('matches title, author, category label and level, ignoring case and accents', () => {
    expect(ids(filterCommunity(nodes, 'cesar'))).toEqual(['b']);
    expect(ids(filterCommunity(nodes, 'CARLA'))).toEqual(['c']);
    expect(ids(filterCommunity(nodes, 'forense'))).toEqual(['c']);
    expect(ids(filterCommunity(nodes, 'intermedio'))).toEqual(['b']);
  });

  it('needs every word to match', () => {
    expect(ids(filterCommunity(nodes, 'ana copia'))).toEqual(['a']);
    expect(ids(filterCommunity(nodes, 'ana disco'))).toEqual([]);
  });

  it('filters by branch', () => {
    expect(ids(filterCommunity(nodes, '', 'cripto'))).toEqual(['b']);
  });
});

describe('deleteConfirmText', () => {
  it('names the challenge and its author, and says points are kept and it cannot be undone', () => {
    const text = deleteConfirmText({ name: 'Copia olvidada', author: 'ana' });
    expect(text).toContain('"Copia olvidada"');
    expect(text).toContain('de ana');
    expect(text).toMatch(/puntos .* se conservan/);
    expect(text).toContain('No se puede deshacer');
  });
});

describe('needsFlag', () => {
  it('offers "+ flag" only to a template without a flag (one flag per template)', () => {
    expect(needsFlag({ flags: [] })).toBe(true);
    expect(needsFlag({ flags: undefined as never })).toBe(true);
    expect(needsFlag({ flags: [{ id: 'f', template_id: 't', points: 100 }] as never })).toBe(false);
  });
});
