import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { CreatorBadgeArt } from '@/components/creator-unlock/creator-badge';
import { useCreatorStatus } from '@/components/creator-unlock/use-creator-status';
import { RoundRewardItem } from '@/components/rewards/inventory-items';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({ api: { labs: { communityEligibility: jest.fn() } } }));

const elig = (over: Record<string, unknown> = {}) => ({
  allowed: true, admin: false, points: 0, solved: 0, min_points: 300, min_solved: 3,
  in_progress: 0, max_in_progress: 1, today: 0, max_per_day: 3, max_points: 500, ...over,
});

describe('CreatorBadgeArt', () => {
  it('is an accessible vector emblem; two instances do not share gradient ids', () => {
    const { container } = render(
      <>
        <CreatorBadgeArt />
        <CreatorBadgeArt />
      </>,
    );
    expect(screen.getAllByRole('img', { name: 'insignia de Creador' })).toHaveLength(2);
    const ids = Array.from(container.querySelectorAll('defs [id]')).map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('its only animation is the shine class that "menos animaciones" switches off', () => {
    const { container } = render(<CreatorBadgeArt />);
    expect(container.querySelectorAll('.cb-shine')).toHaveLength(1);
  });
});

describe('Creador badge in the INSIGNIAS slot', () => {
  it('RoundRewardItem renders the vector art with its caption and the neon-green outline when equipped', () => {
    render(
      <RoundRewardItem
        item={{ id: 'bd-creador', imageUrl: '', label: 'CREADOR', sublabel: 'RETOS PROPIOS' }}
        art={<CreatorBadgeArt className="h-full w-full" />}
        isSelected
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole('img', { name: 'insignia de Creador' })).toBeInTheDocument();
    expect(screen.getByText(/RETOS PROPIOS/)).toBeInTheDocument();
    expect(screen.queryByAltText('Seleccionado')).not.toBeInTheDocument(); // the check is gone
    expect(document.querySelector('.inv-equipped')).not.toBeNull();
    // no <img> of an empty url was rendered
    expect(document.querySelector('img[src=""]')).toBeNull();
  });
});

describe('useCreatorStatus', () => {
  const eligibility = api.labs.communityEligibility as jest.Mock;
  beforeEach(() => eligibility.mockReset());

  it('is true at 300 points or 3 solved challenges, false below, false signed out', async () => {
    eligibility.mockResolvedValue(elig({ points: 310 }));
    const a = renderHook(() => useCreatorStatus(true));
    await waitFor(() => expect(a.result.current).toBe(true));

    eligibility.mockResolvedValue(elig({ solved: 3 }));
    const b = renderHook(() => useCreatorStatus(true));
    await waitFor(() => expect(b.result.current).toBe(true));

    eligibility.mockResolvedValue(elig({ points: 120, solved: 2 }));
    const c = renderHook(() => useCreatorStatus(true));
    await waitFor(() => expect(eligibility).toHaveBeenCalledTimes(3));
    expect(c.result.current).toBe(false);

    eligibility.mockClear();
    const d = renderHook(() => useCreatorStatus(false));
    expect(d.result.current).toBe(false);
    expect(eligibility).not.toHaveBeenCalled();
  });
});
