import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { ChallengeUploadForm } from '@/components/skill-tree/challenge-upload-form';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      labs: { ...actual.api.labs, communityEligibility: jest.fn() },
    },
  };
});

const eligibility = (over: object) => ({
  allowed: true, admin: false, points: 0, solved: 0, min_points: 300, min_solved: 3,
  in_progress: 0, max_in_progress: 1, today: 0, max_per_day: 5, max_points: 500, ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('ChallengeUploadForm (community)', () => {
  it('shows the reason and blocks the form when the user does not meet the requirement', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(
      eligibility({ allowed: false, reason: 'Para subir retos necesitas 300 puntos o 3 retos resueltos (tienes 0 puntos y 0 resueltos).' }),
    );
    render(<ChallengeUploadForm mode="community" />);
    expect(await screen.findByText(/Para subir retos necesitas 300 puntos/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /verificar y crear/i })).toBeDisabled();
    expect(screen.getByPlaceholderText('nombre del reto')).toBeDisabled();
  });

  it('lets an eligible user fill it, with the points capped at the community maximum', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(eligibility({ allowed: true, points: 320, solved: 2 }));
    render(<ChallengeUploadForm mode="community" />);
    await waitFor(() => expect(screen.getByPlaceholderText('nombre del reto')).not.toBeDisabled());
    expect(screen.getByText(/puedes subir retos/)).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: /puntos/ })).toHaveAttribute('max', '500');
    expect(screen.getByRole('spinbutton', { name: /tiempo máx/ })).toHaveAttribute('max', '120');
  });

  it('does not ask for eligibility in admin mode', () => {
    render(<ChallengeUploadForm mode="admin" />);
    expect(api.labs.communityEligibility).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('nombre del reto')).not.toBeDisabled();
  });
});

describe('ChallengeUploadForm — guides (Phase 8G)', () => {
  it('tells community users that HINTS.json and SOLUTION.md are required; admins are not asked', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(eligibility({ allowed: true, points: 320 }));
    const { unmount } = render(<ChallengeUploadForm mode="community" />);
    expect(await screen.findByText(/obligatorio en la raíz: HINTS\.json/)).toBeInTheDocument();
    unmount();
    render(<ChallengeUploadForm mode="admin" />);
    expect(screen.queryByText(/obligatorio en la raíz: HINTS\.json/)).not.toBeInTheDocument();
  });
});

describe('ChallengeUploadForm — quota (Phase 9B)', () => {
  it('shows uploaded/max next to the requirement', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(eligibility({ allowed: true, points: 320, uploaded: 3, max_uploaded: 5 }));
    render(<ChallengeUploadForm mode="community" />);
    expect(await screen.findByText(/retos subidos: 3\/5/)).toBeInTheDocument();
  });

  it('with 5/5 shows the reason, blocks the form and links to "mis retos"', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(eligibility({
      allowed: false, points: 320, uploaded: 5, max_uploaded: 5,
      reason: 'Tienes 5/5 retos subidos: borra uno de los tuyos para subir otro.',
    }));
    const onShowMine = jest.fn();
    render(<ChallengeUploadForm mode="community" onShowMine={onShowMine} />);
    expect(await screen.findByText(/Tienes 5\/5 retos subidos/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('nombre del reto')).toBeDisabled();
    screen.getByRole('button', { name: 'ver mis retos' }).click();
    expect(onShowMine).toHaveBeenCalledTimes(1);
  });

  it('no "mis retos" link when the refusal is not the quota', async () => {
    (api.labs.communityEligibility as jest.Mock).mockResolvedValue(eligibility({
      allowed: false, uploaded: 1, max_uploaded: 5, reason: 'Ya tienes 1 reto(s) en revisión; espera a que termine.',
    }));
    render(<ChallengeUploadForm mode="community" onShowMine={jest.fn()} />);
    expect(await screen.findByText(/en revisión; espera/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ver mis retos' })).not.toBeInTheDocument();
  });
});
