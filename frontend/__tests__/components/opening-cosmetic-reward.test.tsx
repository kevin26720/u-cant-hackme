import { rewardFromOpenResult } from '@/components/rewards/opening/opening-rewards';
import type { CrateOpenResult, CrateStatus } from '@/lib/types';

const status = { common: 0, special: 0, opened: 1, lockedLabs: 0, points: 0, costs: { common: 300, special: 500 } } as CrateStatus;
const result = (over: Partial<CrateOpenResult>): CrateOpenResult => ({ message: 'ok', reward: null, unlocked: null, status, ...over });

describe('rewardFromOpenResult with a cosmetic drawn by the server', () => {
  it('maps an avatar to its artwork, category and rarity', () => {
    const r = rewardFromOpenResult(
      result({ reward: { id: 'av-m08', category: 'avatar', name: 'Pantera', rarity: 'epic', asset: '/avatars/avatar-08-pantera.svg', label: '' } }),
    );
    expect(r).toMatchObject({ id: 'av-m08', type: 'avatar', title: 'Pantera', subtitle: 'Épica', image: '/avatars/avatar-08-pantera.svg' });
  });

  it('shows an apodo with its label and no image', () => {
    const r = rewardFromOpenResult(
      result({ reward: { id: 'nk-buho', category: 'nickname', name: 'Búho', rarity: 'common', asset: '', label: 'BÚHO' } }),
    );
    expect(r).toMatchObject({ type: 'nickname', title: 'BÚHO', subtitle: 'Común', image: undefined });
  });

  it('still maps an extra challenge, and gives null when the chest was kept', () => {
    const extra = rewardFromOpenResult(result({ unlocked: { id: 't1', name: 'Reto', difficulty: 'easy', category: 'web' } }));
    expect(extra).toMatchObject({ id: 't1', type: 'extra-challenge' });
    expect(rewardFromOpenResult(result({}))).toBeNull();
  });
});
