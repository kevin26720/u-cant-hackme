import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RewardsScreen } from '@/components/rewards/rewards-screen';
import { avatarUrlFor } from '@/components/rewards/cosmetics-catalog';
import { equippedFromServer } from '@/components/rewards/inventory';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCosmetics } from '@/lib/cosmetics-store';
import type { CosmeticsState } from '@/lib/types';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      labs: {
        ...actual.api.labs,
        crateStatus: jest.fn(),
        templatesWithUnlocks: jest.fn(),
        communityEligibility: jest.fn(),
      },
      cosmetics: { get: jest.fn(), equip: jest.fn() },
    },
  };
});

const state = (equipped: CosmeticsState['equipped'] = {}, owned: string[] = ['nk-pantera']): CosmeticsState => ({ owned, equipped });

beforeEach(() => {
  jest.clearAllMocks();
  useCosmetics.getState().reset();
  useAuth.setState({ user: { id: 'u1', email: 'a@b.c', nickname: 'Kreighner', role: 'user' } as never });
  (api.auth.me as jest.Mock).mockResolvedValue({ id: 'u1', nickname: 'Kreighner', role: 'user' });
  (api.labs.crateStatus as jest.Mock).mockResolvedValue({ points: 0, common: 0, special: 0, costs: { common: 1000, special: 5000 } });
  (api.labs.templatesWithUnlocks as jest.Mock).mockResolvedValue([]);
  (api.labs.communityEligibility as jest.Mock).mockResolvedValue({ admin: false, points: 0, solved: 0, min_points: 300, min_solved: 3 });
  (api.cosmetics.get as jest.Mock).mockResolvedValue(state());
});

describe('/recompensas — equipped cosmetics are saved', () => {
  it('equips Pantera and saves it; clicking again unequips it and saves null', async () => {
    (api.cosmetics.equip as jest.Mock)
      .mockResolvedValueOnce(state({ nickname: 'nk-pantera' }))
      .mockResolvedValueOnce(state());
    render(<RewardsScreen />);
    const pantera = await screen.findByRole('button', { name: 'PANTERA' });
    expect(pantera).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(pantera);
    expect(api.cosmetics.equip).toHaveBeenLastCalledWith('nickname', 'nk-pantera');
    await waitFor(() => expect(pantera).toHaveAttribute('aria-pressed', 'true'));
    expect(pantera).toHaveClass('inv-equipped');

    await userEvent.click(pantera);
    expect(api.cosmetics.equip).toHaveBeenLastCalledWith('nickname', null);
    await waitFor(() => expect(pantera).toHaveAttribute('aria-pressed', 'false'));
  });

  it('shows what the server says is already worn (it survives a reload)', async () => {
    (api.cosmetics.get as jest.Mock).mockResolvedValue(state({ nickname: 'nk-pantera' }));
    render(<RewardsScreen />);
    const pantera = await screen.findByRole('button', { name: 'PANTERA' });
    await waitFor(() => expect(pantera).toHaveAttribute('aria-pressed', 'true'));
  });

  it('goes back and tells the player when the server refuses', async () => {
    (api.cosmetics.equip as jest.Mock).mockRejectedValue(new ApiError(403, 'todavía no tienes ese cosmético'));
    render(<RewardsScreen />);
    const pantera = await screen.findByRole('button', { name: 'PANTERA' });
    await userEvent.click(pantera);
    expect(await screen.findByText('todavía no tienes ese cosmético')).toBeInTheDocument();
    expect(pantera).toHaveAttribute('aria-pressed', 'false');
  });

  it('a cosmetic the player owns from chests shows up in the inventory, and nothing else', async () => {
    (api.cosmetics.get as jest.Mock).mockResolvedValue(state({}, ['nk-pantera', 'av-1']));
    render(<RewardsScreen />);
    expect(await screen.findByRole('button', { name: /Hacker/ })).toBeInTheDocument();
    expect(screen.queryByAltText('Estandarte')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Estandarte/ })).not.toBeInTheDocument();
  });
});

describe('helpers', () => {
  it('equippedFromServer maps the backend categories to the inventory ones', () => {
    expect(equippedFromServer(state({ avatar: 'av-1', banner: 'bn-1' }))).toEqual({ banners: 'bn-1', badges: null, avatars: 'av-1', nicknames: null });
    expect(equippedFromServer(null)).toEqual({ banners: null, badges: null, avatars: null, nicknames: null });
  });

  it('avatarUrlFor gives the artwork of a worn avatar and nothing for no avatar (default circle)', () => {
    expect(avatarUrlFor('av-1')).toBe('/recompensas/avatar-1.png');
    expect(avatarUrlFor(null)).toBeUndefined();
    expect(avatarUrlFor('av-999')).toBeUndefined();
  });
});
