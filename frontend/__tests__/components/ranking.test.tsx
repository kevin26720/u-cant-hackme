import { act, render, screen, within } from '@testing-library/react';
import { RankingScreen } from '@/components/ranking/ranking-screen';
import { buildRanking, viewerBelowTop } from '@/components/ranking/ranking-model';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCosmetics } from '@/lib/cosmetics-store';
import type { CosmeticsState, RankingEntry } from '@/lib/types';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      ranking: { get: jest.fn() },
      cosmetics: { get: jest.fn(), equip: jest.fn() },
    },
  };
});

const row = (over: Partial<RankingEntry>): RankingEntry => ({
  userId: 'x', nickname: 'x', totalPoints: 0, monthlyPoints: 0, solvedCount: 0, avatar: null, banner: null, badge: null, apodo: null, ...over,
});
const cos = (equipped: CosmeticsState['equipped'] = {}): CosmeticsState => ({ owned: ['nk-pantera', 'av-1', 'bn-1'], equipped });
const me = { id: 'me', email: 'k@k.k', nickname: 'Kreighner', role: 'user' };

beforeEach(() => {
  jest.clearAllMocks();
  useCosmetics.getState().reset();
  useAuth.setState({ user: me as never, isLoading: false });
  (api.auth.me as jest.Mock).mockResolvedValue(me);
  (api.cosmetics.get as jest.Mock).mockResolvedValue(cos());
  (api.ranking.get as jest.Mock).mockResolvedValue([]);
});

describe('buildRanking (order + personalization)', () => {
  it('orders by the points of the month, highest first, and numbers the places', () => {
    const list = buildRanking([row({ userId: 'a', nickname: 'ana', monthlyPoints: 100 }), row({ userId: 'b', nickname: 'beto', monthlyPoints: 900 }), row({ userId: 'c', nickname: 'cris', monthlyPoints: 400 })]);
    expect(list.map((p) => [p.rank, p.name, p.points])).toEqual([[1, 'BETO', 900], [2, 'CRIS', 400], [3, 'ANA', 100]]);
  });

  it('resolves what each player wears; nothing worn = no avatar, no banner, no apodo', () => {
    const [a, b] = buildRanking([
      row({ userId: 'a', nickname: 'ana', monthlyPoints: 50, avatar: 'av-1', banner: 'bn-1', apodo: 'nk-pantera' }),
      row({ userId: 'b', nickname: 'beto', monthlyPoints: 10 }),
    ]);
    expect(a).toMatchObject({ avatarUrl: '/recompensas/avatar-1.png', bannerUrl: '/recompensas/estandarte.png', alias: 'PANTERA' });
    expect(b.avatarUrl).toBeUndefined();
    expect(b.bannerUrl).toBeUndefined();
    expect(b.alias).toBeUndefined();
  });

  it('the signed-in player is included even with 0 points, and their live cosmetics win', () => {
    const list = buildRanking([row({ userId: 'z', nickname: 'zoe', monthlyPoints: 30, apodo: 'nk-pantera' })], { id: 'me', nickname: 'Kreighner', cosmetics: cos({ nickname: 'nk-pantera' }) });
    expect(list.map((p) => [p.rank, p.name, p.points, p.alias])).toEqual([[1, 'ZOE', 30, 'PANTERA'], [2, 'KREIGHNER', 0, 'PANTERA']]);
    // The player un-equipped it: the server list still says nk-pantera, the store (newer) says nothing.
    const again = buildRanking([row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 5, apodo: 'nk-pantera' })], { id: 'me', nickname: 'Kreighner', cosmetics: cos() });
    expect(again[0].alias).toBeUndefined();
  });

  it('keeps at most 10 places and does not add the viewer when the board is already full', () => {
    const many = Array.from({ length: 10 }, (_, i) => row({ userId: `u${i}`, nickname: `u${i}`, monthlyPoints: 100 - i }));
    const list = buildRanking(many, { id: 'me', nickname: 'Kreighner', cosmetics: null });
    expect(list).toHaveLength(10);
    expect(list.find((p) => p.name === 'KREIGHNER')).toBeUndefined();
  });
});

describe('/ranking screen', () => {
  it('with only the signed-in player: place 1 filled, 2 and 3 empty, real points, no burned-in data', async () => {
    (api.ranking.get as jest.Mock).mockResolvedValue([row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 120, totalPoints: 120 })]);
    (api.cosmetics.get as jest.Mock).mockResolvedValue(cos({ nickname: 'nk-pantera' }));
    render(<RankingScreen />);
    expect(await screen.findByText('120 Pts')).toBeInTheDocument();
    expect(screen.queryByText('5000 Pts')).not.toBeInTheDocument();
    const podium = within(screen.getByRole('list', { name: 'Podio' }));
    expect(podium.getAllByText('KREIGHNER')).toHaveLength(1);
    expect(podium.getByRole('img', { name: 'Avatar de KREIGHNER' })).toHaveTextContent('K');
    expect(podium.getByRole('img', { name: 'Avatar del puesto 2: vacío' })).toBeInTheDocument();
    expect(podium.getByRole('img', { name: 'Avatar del puesto 3: vacío' })).toBeInTheDocument();
    expect(screen.getByText('TOP 1 MENSUAL')).toBeInTheDocument();
    expect(screen.queryByText('TOP 2 MENSUAL')).not.toBeInTheDocument();
    expect(await screen.findByText('PANTERA')).toBeInTheDocument();
    expect(screen.getByLabelText('Puesto 2: vacío')).toBeInTheDocument();
    expect(screen.getByLabelText('Puesto 10: vacío')).toBeInTheDocument();
    // No estandarte worn: the card has no background image.
    expect(document.querySelector('li img[src*="estandarte"]')).toBeNull();
  });

  it('shows no apodo when none is worn, and the estandarte as the card background when one is', async () => {
    (api.ranking.get as jest.Mock).mockResolvedValue([row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 120 })]);
    render(<RankingScreen />);
    await screen.findByText('120 Pts');
    expect(screen.queryByText('PANTERA')).not.toBeInTheDocument();
    expect(document.querySelector('img[src*="estandarte"]')).toBeNull();
    // Equipped in /recompensas (the shared store) → shows here at once, with no new request to the board.
    await act(async () => {
      useCosmetics.setState({ state: cos({ nickname: 'nk-pantera', banner: 'bn-1', avatar: 'av-1' }), forUser: 'me' });
    });
    expect(await screen.findByText('PANTERA')).toBeInTheDocument();
    expect(document.querySelector('li img[src="/recompensas/estandarte.png"]')).not.toBeNull();
    expect(screen.getAllByRole('img', { name: 'Avatar de KREIGHNER' })[0]).toHaveAttribute('src', '/recompensas/avatar-1.png');
    // And back: unequipped = clean again.
    await act(async () => {
      useCosmetics.setState({ state: cos(), forUser: 'me' });
    });
    expect(screen.queryByText('PANTERA')).not.toBeInTheDocument();
    expect(document.querySelector('img[src*="estandarte"]')).toBeNull();
  });

  it('fills the podium and the list in order with several players, medals 1-2-3', async () => {
    (api.ranking.get as jest.Mock).mockResolvedValue([
      row({ userId: 'a', nickname: 'ana', monthlyPoints: 700 }),
      row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 900 }),
      row({ userId: 'c', nickname: 'cris', monthlyPoints: 300 }),
      row({ userId: 'd', nickname: 'dani', monthlyPoints: 100 }),
    ]);
    render(<RankingScreen />);
    await screen.findByText('900 Pts');
    const list = within(screen.getByRole('list', { name: 'Top 10' }));
    const items = list.getAllByRole('listitem');
    expect(within(items[0]).getByText('KREIGHNER')).toBeInTheDocument();
    expect(within(items[1]).getByText('ANA')).toBeInTheDocument();
    expect(within(items[2]).getByText('CRIS')).toBeInTheDocument();
    expect(within(items[3]).getByText('DANI')).toBeInTheDocument();
    expect(within(items[3]).queryByText(/MENSUAL/)).not.toBeInTheDocument(); // only places 1-3 carry the line
    expect(screen.getByText('TOP 3 MENSUAL')).toBeInTheDocument();
    expect(screen.getByAltText('Medalla del puesto 1')).toBeInTheDocument();
    expect(screen.getByAltText('Medalla del puesto 3')).toBeInTheDocument();
  });

  it('says so when the board cannot be read', async () => {
    (api.ranking.get as jest.Mock).mockRejectedValue(new Error('down'));
    render(<RankingScreen />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el ranking');
  });
});

describe('/ranking — report point', () => {
  it('has a report link for points and positions', async () => {
    render(<RankingScreen />);
    await act(async () => {});
    expect(screen.getAllByRole('button', { name: /reportar/i })).toHaveLength(1);
  });
});

describe('a player outside the top 10 still sees their own place', () => {
  const crowd = Array.from({ length: 12 }, (_, i) => row({ userId: `p${i}`, nickname: `jugador${i}`, monthlyPoints: 1000 - i * 10 }));

  it('viewerBelowTop gives the real place (same ordering as the board) and null while on the board', () => {
    const outside = [...crowd, row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 15 })];
    expect(viewerBelowTop(outside, { id: 'me', nickname: 'Kreighner' })).toMatchObject({ rank: 13, name: 'KREIGHNER', points: 15 });
    // On the board (top 10) → no extra row; no viewer → none; free places on the board → buildRanking puts the player there.
    expect(viewerBelowTop([...crowd.slice(0, 9), row({ userId: 'me', nickname: 'K', monthlyPoints: 5 })], { id: 'me' })).toBeNull();
    expect(viewerBelowTop(outside, null)).toBeNull();
    expect(viewerBelowTop(crowd.slice(0, 4), { id: 'me', nickname: 'K' })).toBeNull();
  });

  it('a player with no points this month goes right after the last listed one', () => {
    expect(viewerBelowTop(crowd, { id: 'me', nickname: 'Kreighner' })).toMatchObject({ rank: 13, points: 0 });
  });

  it('when the list read from the server is full, the exact place is unknown: "100+"', () => {
    const full = Array.from({ length: 100 }, (_, i) => row({ userId: `p${i}`, nickname: `j${i}`, monthlyPoints: 5000 - i }));
    expect(viewerBelowTop(full, { id: 'me', nickname: 'Kreighner' })).toMatchObject({ rank: 101, rankLabel: '100+' });
  });

  it('the screen shows the player under the top 10 with the same row, and nothing extra for a player on the board', async () => {
    (api.ranking.get as jest.Mock).mockResolvedValue([...crowd, row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 15 })]);
    render(<RankingScreen />);
    const mine = await screen.findByTestId('ranking-mine');
    expect(within(mine).getByText('KREIGHNER')).toBeInTheDocument();
    expect(within(mine).getByText('13.')).toBeInTheDocument();
    expect(within(mine).getByText('15 Pts')).toBeInTheDocument();
    expect(api.ranking.get).toHaveBeenCalledWith(100, 'month');
  });

  it('shows no extra row when the player is inside the top 10', async () => {
    (api.ranking.get as jest.Mock).mockResolvedValue([row({ userId: 'me', nickname: 'Kreighner', monthlyPoints: 120 })]);
    render(<RankingScreen />);
    await screen.findAllByText('KREIGHNER');
    expect(screen.queryByTestId('ranking-mine')).not.toBeInTheDocument();
  });
});
