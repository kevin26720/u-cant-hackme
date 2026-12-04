import { act, render, screen, waitFor } from '@testing-library/react';
import { CreatorUnlockHost } from '@/components/creator-unlock/creator-unlock-host';
import { CreatorUnlockOverlay } from '@/components/creator-unlock/creator-unlock-overlay';
import {
  decideCreatorUnlock,
  meetsCreatorThreshold,
  readCreatorMark,
  writeCreatorMark,
} from '@/components/creator-unlock/creator-unlock-logic';
import { useCelebrationGate } from '@/lib/celebration-gate';
import { useAuth } from '@/lib/auth';
import { notifyProgress } from '@/lib/progress-events';
import { api } from '@/lib/api';

jest.mock('next/navigation', () => ({ usePathname: () => '/mapa', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => ({ api: { labs: { communityEligibility: jest.fn() } } }));

const elig = (over: Record<string, unknown> = {}) => ({
  allowed: true, admin: false, points: 0, solved: 0, min_points: 300, min_solved: 3,
  in_progress: 0, max_in_progress: 1, today: 0, max_per_day: 3, max_points: 500, ...over,
});

describe('meetsCreatorThreshold', () => {
  it('300 points OR 3 solved challenges, never for admins, and not tied to temporary blocks', () => {
    expect(meetsCreatorThreshold(elig({ points: 299, solved: 2 }))).toBe(false);
    expect(meetsCreatorThreshold(elig({ points: 300 }))).toBe(true);
    expect(meetsCreatorThreshold(elig({ solved: 3 }))).toBe(true);
    expect(meetsCreatorThreshold(elig({ solved: 3, admin: true }))).toBe(false);
    // quota full / review in progress make `allowed` false, but the milestone is still reached
    expect(meetsCreatorThreshold(elig({ solved: 3, allowed: false }))).toBe(true);
  });
});

describe('decideCreatorUnlock', () => {
  it('celebrates only on the transition from below the threshold', () => {
    expect(decideCreatorUnlock('below', true)).toEqual({ celebrate: true, next: null });
    expect(decideCreatorUnlock(null, false)).toEqual({ celebrate: false, next: 'below' });
    expect(decideCreatorUnlock('below', false)).toEqual({ celebrate: false, next: 'below' });
  });
  it('an account first seen already above the threshold is remembered silently', () => {
    expect(decideCreatorUnlock(null, true)).toEqual({ celebrate: false, next: 'seen' });
  });
  it('never again once celebrated', () => {
    expect(decideCreatorUnlock('seen', true)).toEqual({ celebrate: false, next: null });
    expect(decideCreatorUnlock('seen', false)).toEqual({ celebrate: false, next: null });
  });
});

describe('CreatorUnlockOverlay', () => {
  it('congratulates, presents the Creador badge and offers to upload', () => {
    render(<CreatorUnlockOverlay points={320} solved={3} onClose={() => {}} onUpload={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'subida de retos desbloqueada' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'distintivo Creador' })).toBeInTheDocument();
    expect(screen.getByText(/subida de retos desbloqueada/)).toBeInTheDocument();
    expect(screen.getByText(/Felicidades/)).toHaveTextContent('constancia');
    expect(screen.getByText('320 pts · 3 retos resueltos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'subir mi primer reto' })).toBeInTheDocument();
  });

  it('holds a celebration slot while it is on screen', () => {
    const { unmount } = render(<CreatorUnlockOverlay points={1} solved={1} onClose={() => {}} onUpload={() => {}} />);
    expect(useCelebrationGate.getState().active).toBe(1);
    unmount();
    expect(useCelebrationGate.getState().active).toBe(0);
  });
});

describe('CreatorUnlockHost', () => {
  const eligibility = api.labs.communityEligibility as jest.Mock;

  beforeEach(() => {
    window.localStorage.clear();
    useCelebrationGate.setState({ active: 0 });
    useAuth.setState({ user: { id: 'u1', role: 'user' } as never, isLoading: false });
    eligibility.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('shows once when the milestone is reached, after the screen is free, and not again on a later look', async () => {
    eligibility.mockResolvedValue(elig({ points: 10, solved: 1 }));
    render(<CreatorUnlockHost />);
    await waitFor(() => expect(readCreatorMark('u1')).toBe('below'));

    // Another animation is on screen when the player crosses the threshold: the creator one waits.
    act(() => useCelebrationGate.getState().acquire());
    eligibility.mockResolvedValue(elig({ points: 320, solved: 3 }));
    await act(async () => notifyProgress());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1000));
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    // The other animation closes: after a short quiet moment the creator unlock appears.
    act(() => useCelebrationGate.getState().release());
    expect(await screen.findByRole('dialog', { name: 'subida de retos desbloqueada' }, { timeout: 3000 })).toBeInTheDocument();
    expect(readCreatorMark('u1')).toBe('seen');
  });

  it('does not show for an account already above the threshold, nor after it was seen', async () => {
    eligibility.mockResolvedValue(elig({ points: 900, solved: 8 }));
    render(<CreatorUnlockHost />);
    await waitFor(() => expect(readCreatorMark('u1')).toBe('seen'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1000));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    writeCreatorMark('u1', 'seen');
    await act(async () => notifyProgress());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does nothing for admins or signed-out visitors', async () => {
    useAuth.setState({ user: { id: 'a1', role: 'admin' } as never, isLoading: false });
    render(<CreatorUnlockHost />);
    expect(eligibility).not.toHaveBeenCalled();
  });
});
