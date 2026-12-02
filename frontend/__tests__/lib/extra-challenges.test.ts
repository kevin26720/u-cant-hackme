import { getAllEdges, getAllNodes } from '@/components/skill-tree/data';
import { isExtraOwned, resolveTemplateIds, type TemplateRef } from '@/components/skill-tree/resolve-templates';

const extras = getAllNodes().filter((n) => n.isExtra);

describe('retos extras secretos', () => {
  it('are exactly the 8 chosen challenges', () => {
    expect(extras.map((n) => n.title).sort()).toEqual(
      [
        'Logs del servidor web', 'Mensaje oculto en un log', 'ECC mal implementada', 'SQLi en un foro',
        'Extracción con SQLi', 'Blind SQLi avanzada', 'Prompt injection', 'SSTI',
      ].sort(),
    );
  });

  it('are leaves of their branch: hiding them leaves no orphan connector or gap', () => {
    const ids = new Set(extras.map((n) => n.id));
    const edgesOut = getAllEdges().filter((e) => ids.has(e.from));
    expect(edgesOut).toEqual([]);
  });

  it('keep their old prerequisite (a recommendation, never a lock)', () => {
    expect(extras.every((n) => n.prerequisiteIds.length > 0)).toBe(true);
  });
});

describe('isExtraOwned / status', () => {
  const t = (over: Partial<TemplateRef>): TemplateRef => ({ id: 'u', key: 'tree-ecc-mal-implementada', ...over });
  const resolve = (ref: TemplateRef) => resolveTemplateIds(extras.filter((n) => n.id === 'cripto-1'), [ref])[0];

  it('is not owned without a chest: locked and hidden', () => {
    expect(isExtraOwned(t({ unlocked: false, unlock_source: 'locked' }))).toBe(false);
    expect(isExtraOwned(undefined)).toBe(false);
    expect(resolve(t({ unlocked: false, unlock_source: 'locked' }))).toMatchObject({ extraOwned: false, status: 'locked' });
  });

  it('a chest unlock owns it and opens it even with its old prerequisite unsolved', () => {
    const n = resolve(t({ unlocked: true, unlock_source: 'box' }));
    expect(n).toMatchObject({ extraOwned: true, status: 'available' });
  });

  it('solved reads completed and stays owned', () => {
    expect(resolve(t({ unlocked: true, unlock_source: 'tree', solved: true }))).toMatchObject({ extraOwned: true, status: 'completed' });
  });

  it('opened only by the tree rule or as admin is not "owned"', () => {
    expect(isExtraOwned(t({ unlocked: true, unlock_source: 'tree' }))).toBe(false);
    expect(isExtraOwned(t({ unlocked: true, unlock_source: 'admin' }))).toBe(false);
  });
});
