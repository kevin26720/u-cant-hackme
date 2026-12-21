import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChallengeUploadForm } from '@/components/skill-tree/challenge-upload-form';
import { api, ApiError } from '@/lib/api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      labs: { ...actual.api.labs, communityEligibility: jest.fn() },
      admin: { ...actual.api.admin, inferTemplateMetadata: jest.fn(), reviewTemplate: jest.fn(), templateReviewStatus: jest.fn(), cancelTemplateReview: jest.fn() },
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
    expect(screen.getByText(/Puedes subir retos/)).toBeInTheDocument();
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
    expect(await screen.findByText(/Obligatorio en la raíz: HINTS\.json/)).toBeInTheDocument();
    unmount();
    render(<ChallengeUploadForm mode="admin" />);
    expect(screen.queryByText(/Obligatorio en la raíz: HINTS\.json/)).not.toBeInTheDocument();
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

describe('ChallengeUploadForm — cancel the AI review', () => {
  const admin = () => api.admin as unknown as Record<string, jest.Mock>;
  async function startReview(onShowMine?: () => void) {
    admin().inferTemplateMetadata.mockResolvedValue({});
    admin().reviewTemplate.mockResolvedValue({ jobId: 'j1', review: { status: 'running', progress: 10, message: 'Analizando' } });
    admin().templateReviewStatus.mockResolvedValue({ status: 'running', progress: 20, message: 'Analizando', stage: 'analysis' });
    const { container } = render(<ChallengeUploadForm mode="admin" onShowMine={onShowMine} />);
    await userEvent.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'reto.zip'));
    await waitFor(() => expect(screen.getByRole('button', { name: /verificar y crear/i })).not.toBeDisabled());
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    return screen.findByRole('button', { name: 'cancelar revisión' });
  }

  it('asks the server to cancel and says nothing was published', async () => {
    admin().cancelTemplateReview.mockResolvedValue({ status: 'cancelled' });
    await userEvent.click(await startReview());
    expect(admin().cancelTemplateReview).toHaveBeenCalledWith('j1');
    expect(await screen.findByText(/Cancelaste la revisión: no se publicó nada/, undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'cancelar revisión' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'nuevo' })).toBeInTheDocument();
  });

  it('when the server cannot cancel, stops waiting and says it keeps going, to be found in «mis retos»', async () => {
    admin().cancelTemplateReview.mockRejectedValue(new Error('sin red'));
    const onShowMine = jest.fn();
    await userEvent.click(await startReview(onShowMine));
    expect(await screen.findByText(/La revisión sigue en curso, consúltala en «mis retos»/, undefined, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ver mis retos' }));
    expect(onShowMine).toHaveBeenCalledTimes(1);
  });

  it('when the review already finished (409) it keeps waiting and explains why', async () => {
    admin().cancelTemplateReview.mockRejectedValue(new ApiError(409, 'La revisión ya terminó'));
    await userEvent.click(await startReview());
    expect(await screen.findByText(/La revisión ya terminó\. En unos segundos verás el resultado/)).toBeInTheDocument();
    expect(screen.queryByText(/Cancelaste la revisión/)).not.toBeInTheDocument();
  });
});
