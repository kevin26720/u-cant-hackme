import { act, fireEvent, render, screen } from '@testing-library/react';
import { CrateOpeningOverlay } from '@/components/rewards/opening/crate-opening-overlay';
import { OPENING_PROFILES } from '@/components/rewards/opening/opening-profiles';
import { rewardFromOpenResult } from '@/components/rewards/opening/opening-rewards';
import type { OpeningReward } from '@/components/rewards/opening/opening-types';
import type { CrateOpenResult } from '@/lib/types';

const extra = (id: string, title: string): OpeningReward => ({
  id,
  type: 'extra-challenge',
  title,
  subtitle: 'web',
  color: '#3b82f6',
});

afterEach(() => {
  document.documentElement.removeAttribute('data-reduce-motion');
  jest.useRealTimers();
});

describe('chest opening animation', () => {
  it('common chest: charges, then reveals the reward after its own time', () => {
    jest.useFakeTimers();
    render(<CrateOpeningOverlay kind="common" rewards={[extra('a', 'Reto uno')]} onClose={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: 'abriendo caja' })).toBeInTheDocument();
    expect(screen.getByText(/descifrando caja/)).toBeInTheDocument();
    expect(screen.queryByText('Reto uno')).not.toBeInTheDocument();

    act(() => void jest.advanceTimersByTime(OPENING_PROFILES.common.chargeMs - 1));
    expect(screen.queryByText('Reto uno')).not.toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(2));
    expect(screen.getByText('Reto uno')).toBeInTheDocument();
    expect(screen.getByText('caja abierta')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'nuevo reto extra: Reto uno' })).toBeInTheDocument();
  });

  it('special chest takes longer, with its own texts and a rotating crown of rays', () => {
    jest.useFakeTimers();
    expect(OPENING_PROFILES.special.chargeMs).toBeGreaterThan(OPENING_PROFILES.common.chargeMs);
    const { container } = render(<CrateOpeningOverlay kind="special" rewards={[extra('a', 'Reto raro')]} onClose={jest.fn()} />);
    expect(screen.getByText(/rompiendo el cifrado especial/)).toBeInTheDocument();
    expect(container.querySelectorAll('.co-ring')).toHaveLength(OPENING_PROFILES.special.rings);
    act(() => void jest.advanceTimersByTime(OPENING_PROFILES.common.chargeMs + 100));
    expect(screen.queryByText('Reto raro')).not.toBeInTheDocument(); // still charging: the special one is longer
    act(() => void jest.advanceTimersByTime(OPENING_PROFILES.special.chargeMs));
    expect(screen.getByText('Reto raro')).toBeInTheDocument();
    expect(screen.getByText('¡caja especial abierta!')).toBeInTheDocument();
    expect(container.querySelector('.co-rays')).not.toBeNull();
    expect(container.querySelectorAll('.cc-burst')).toHaveLength(OPENING_PROFILES.special.burstParticles);
  });

  it('the common reveal has no rays and a lighter burst', () => {
    jest.useFakeTimers();
    const { container } = render(<CrateOpeningOverlay kind="common" rewards={[extra('a', 'Reto uno')]} onClose={jest.fn()} />);
    act(() => void jest.advanceTimersByTime(OPENING_PROFILES.common.chargeMs + 10));
    expect(container.querySelector('.co-rays')).toBeNull();
    expect(container.querySelectorAll('.cc-burst')).toHaveLength(OPENING_PROFILES.common.burstParticles);
  });

  it('a click during the charge skips to the reveal; "genial" closes', () => {
    const onClose = jest.fn();
    render(<CrateOpeningOverlay kind="common" rewards={[extra('a', 'Reto uno')]} onClose={onClose} />);
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByText('Reto uno')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'genial' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('several chests play one after the other and can be skipped', () => {
    const onClose = jest.fn();
    render(<CrateOpeningOverlay kind="common" rewards={[extra('a', 'Uno'), extra('b', 'Dos')]} onClose={onClose} />);
    expect(screen.getByText('caja 1 de 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByText('Uno')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'siguiente' }));
    expect(screen.getByText('caja 2 de 2')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'abriendo caja' })).toBeInTheDocument(); // the next one charges again
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByText('Dos')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'saltar todo' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'genial' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('"saltar todo" and Escape close the whole batch', () => {
    const onClose = jest.fn();
    render(<CrateOpeningOverlay kind="special" rewards={[extra('a', 'Uno'), extra('b', 'Dos')]} onClose={onClose} />);
    fireEvent.click(screen.getByRole('dialog'));
    fireEvent.click(screen.getByRole('button', { name: 'saltar todo' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('"menos animaciones": no charge stage, it opens on the reward', () => {
    document.documentElement.setAttribute('data-reduce-motion', '');
    const { container } = render(<CrateOpeningOverlay kind="special" rewards={[extra('a', 'Reto raro')]} onClose={jest.fn()} />);
    expect(screen.getByText('Reto raro')).toBeInTheDocument();
    expect(screen.queryByText(/rompiendo/)).not.toBeInTheDocument();
    expect(container.querySelector('.co-ring')).toBeNull();
  });

  it('a reward type nobody registered still shows (generic card), so new cosmetics need no change here', () => {
    render(
      <CrateOpeningOverlay
        kind="common"
        rewards={[{ id: 'x', type: 'banner', title: 'Estandarte neón', subtitle: 'raro' }]}
        onClose={jest.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByText('Estandarte neón')).toBeInTheDocument();
    expect(screen.getByText('nuevo estandarte')).toBeInTheDocument();
  });

  it('renders nothing without rewards', () => {
    const { container } = render(<CrateOpeningOverlay kind="common" rewards={[]} onClose={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('rewardFromOpenResult', () => {
  const status = { points: 0, common: 0, special: 0, costs: { common: 1000, special: 5000 } } as unknown as CrateOpenResult['status'];

  it('maps an unlocked lab to an extra-challenge reward', () => {
    const r = rewardFromOpenResult({
      message: 'ok',
      unlocked: { id: 't1', name: 'Reto secreto', difficulty: 'easy', category: 'web' },
      status,
    });
    expect(r).toMatchObject({ id: 't1', type: 'extra-challenge', title: 'Reto secreto' });
    expect(r?.subtitle).toBeTruthy();
  });

  it('is null when the chest gave nothing', () => {
    expect(rewardFromOpenResult({ message: 'nada', unlocked: null, status })).toBeNull();
  });
});
