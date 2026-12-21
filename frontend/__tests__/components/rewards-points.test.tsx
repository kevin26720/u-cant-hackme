import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RewardsScreen } from '@/components/rewards/rewards-screen';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCosmetics } from '@/lib/cosmetics-store';
import type { CrateStatus } from '@/lib/types';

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
        redeemCrate: jest.fn(),
        openCrate: jest.fn(),
        templatesWithUnlocks: jest.fn(),
        communityEligibility: jest.fn(),
      },
      ranking: { get: jest.fn() },
      cosmetics: { get: jest.fn(), equip: jest.fn() },
    },
  };
});

const status = (over: Partial<CrateStatus>): CrateStatus =>
  ({ points: 0, common: 0, special: 0, opened: 0, lockedLabs: 3, costs: { common: 300, special: 500 }, ...over }) as CrateStatus;

beforeEach(() => {
  jest.clearAllMocks();
  useCosmetics.getState().reset();
  useAuth.setState({ user: { id: 'u1', email: 'a@b.c', nickname: 'Kreighner', role: 'user' } as never });
  (api.auth.me as jest.Mock).mockResolvedValue({ id: 'u1', nickname: 'Kreighner', role: 'user' });
  (api.labs.templatesWithUnlocks as jest.Mock).mockResolvedValue([]);
  (api.labs.communityEligibility as jest.Mock).mockResolvedValue({ admin: false, points: 0, solved: 0, min_points: 300, min_solved: 3 });
  (api.cosmetics.get as jest.Mock).mockResolvedValue({ owned: ['nk-pantera'], equipped: {} });
});

describe('/recompensas shows only the redeemable balance', () => {
  it('says why a chest button is dimmed: no chests to open, or points missing to redeem', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status({ points: 400, common: 0, special: 0 }));
    render(<RewardsScreen />);
    expect(await screen.findByText('400 pts disponibles')).toBeInTheDocument();
    expect(screen.getByTestId('lootbox-reason-common')).toHaveTextContent('No tienes cajas para abrir.');
    expect(screen.getByTestId('lootbox-reason-special')).toHaveTextContent('Te faltan 100 pts para canjear.');
  });

  it('the balance is the server one, drops when a chest is redeemed, and the ranking is never read', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status({ points: 7000 }));
    (api.labs.redeemCrate as jest.Mock).mockResolvedValue(status({ points: 2000, special: 1 }));
    render(<RewardsScreen />);
    expect(await screen.findByText('7000 pts disponibles')).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: /CANJEAR/ })[1]);
    // Spending points asks first: nothing is charged until the player confirms.
    expect(api.labs.redeemCrate).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: /Canjear por 500 pts/ }));
    await waitFor(() => expect(api.labs.redeemCrate).toHaveBeenCalledWith('special'));
    expect(await screen.findByText('2000 pts disponibles')).toBeInTheDocument();
    // The ranking (monthly points) lives on its own endpoint: this screen never asks for it.
    expect(api.ranking.get).not.toHaveBeenCalled();
  });

  it('cancelling the redeem confirmation spends nothing and says what would be left', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status({ points: 7000 }));
    render(<RewardsScreen />);
    expect(await screen.findByText('7000 pts disponibles')).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: /CANJEAR/ })[0]);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('300 pts');
    expect(dialog).toHaveTextContent('6700 pts');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.labs.redeemCrate).not.toHaveBeenCalled();
    expect(screen.getByText('7000 pts disponibles')).toBeInTheDocument();
  });

  it('opening a chest does not change the balance shown', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status({ points: 2000, common: 1 }));
    (api.labs.openCrate as jest.Mock).mockResolvedValue({
      message: 'ok',
      unlocked: { id: 't1', name: 'Reto', difficulty: 'easy', category: 'web' },
      status: status({ points: 2000, common: 0, opened: 1 }),
    });
    render(<RewardsScreen />);
    expect(await screen.findByText('2000 pts disponibles')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'ABRIR' })[0]);
    await waitFor(() => expect(api.labs.openCrate).toHaveBeenCalledWith('common'));
    expect(await screen.findByText('2000 pts disponibles')).toBeInTheDocument();
  });
});
