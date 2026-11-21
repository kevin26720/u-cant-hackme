import React from 'react';
import { render, screen } from '@testing-library/react';
import { CrateProgress } from '@/components/skill-tree/crate-progress';
import { crateGoals, pointsForCrates } from '@/lib/crate-progress';
import { api } from '@/lib/api';
import type { CrateStatus } from '@/lib/types';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, labs: { ...actual.api.labs, crateStatus: jest.fn() } } };
});

const status = (over: Partial<CrateStatus> = {}): CrateStatus => ({
  totalPoints: 130, solvedCount: 1, earnedBoxes: 0, bonusCredits: 0, openedBoxes: 0, spentBoxes: 0,
  availableBoxes: 0, lockedLabs: 40, crateCosts: { bronze: 1, silver: 2, elite: 3 }, ...over,
});

describe('crate thresholds (mirror of labs.earnedBoxes, Phase 9A)', () => {
  it('first crate at 200, then 500, 900, 1400 and one more every 600', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(pointsForCrates)).toEqual([0, 200, 500, 900, 1400, 2000, 2600]);
  });

  it('a new player needs 200 for bronze, 500 for silver, 900 for elite', () => {
    expect(crateGoals(status()).map((g) => [g.type, g.target, g.ready])).toEqual([
      ['bronze', 200, false], ['silver', 500, false], ['elite', 900, false],
    ]);
  });

  it('crates already spent push the goals further; bonus credits bring them closer', () => {
    // 520 points = 2 earned, 2 spent (a silver opened): 0 available.
    const spent = status({ totalPoints: 520, earnedBoxes: 2, spentBoxes: 2, availableBoxes: 0 });
    expect(crateGoals(spent).map((g) => g.target)).toEqual([900, 1400, 2000]);
    const credits = status({ totalPoints: 130, bonusCredits: 1, availableBoxes: 1 });
    expect(crateGoals(credits).map((g) => [g.target, g.ready])).toEqual([[130, true], [200, false], [500, false]]);
  });
});

describe('CrateProgress', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows each quality with the points it needs, and what this challenge would add', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status());
    render(<CrateProgress reward={100} solved={false} />);
    expect(await screen.findByTestId('crate-goal-bronze')).toHaveTextContent('bronce a 200 pts');
    expect(screen.getByTestId('crate-goal-silver')).toHaveTextContent('plata a 500 pts');
    expect(screen.getByTestId('crate-goal-elite')).toHaveTextContent('élite a 900 pts');
    expect(screen.getByText(/tienes 130 pts; con este reto, 230/)).toBeInTheDocument();
    expect(screen.getByTestId('crate-progress-gain')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'puntos para tu próximo cofre' })).toHaveAttribute('aria-valuenow', '130');
  });

  it('a solved challenge adds nothing; a crate already affordable reads "listo para abrir"', async () => {
    (api.labs.crateStatus as jest.Mock).mockResolvedValue(status({ totalPoints: 250, earnedBoxes: 1, availableBoxes: 1 }));
    render(<CrateProgress reward={100} solved />);
    expect(await screen.findByTestId('crate-goal-bronze')).toHaveTextContent('bronce listo para abrir');
    expect(screen.getByTestId('crate-goal-silver')).toHaveTextContent('plata a 500 pts');
    expect(screen.queryByTestId('crate-progress-gain')).not.toBeInTheDocument();
    expect(screen.getByText('tienes 250 pts.')).toBeInTheDocument();
  });

  it('renders nothing when the status cannot be read', async () => {
    (api.labs.crateStatus as jest.Mock).mockRejectedValue(new Error('401'));
    const { container } = render(<CrateProgress reward={100} solved={false} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });
});
