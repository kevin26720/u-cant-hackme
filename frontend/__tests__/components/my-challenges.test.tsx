import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MyChallenges } from '@/components/skill-tree/my-challenges';
import { api, ApiError } from '@/lib/api';
import type { MyChallenge, MyChallenges as MyChallengesData } from '@/lib/types';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      labs: { ...actual.api.labs, communityMine: jest.fn(), communityDelete: jest.fn(), communityCancelReview: jest.fn(), communityReviewStatus: jest.fn() },
    },
  };
});

const row = (over: Partial<MyChallenge>): MyChallenge => ({
  name: 'reto', category: 'web', difficulty: 'easy', points: 100, state: 'publicado', counts: true,
  can_delete: false, progress: 100, message: null, published_at: null, submitted_at: null, ...over,
});

const mine = (over: Partial<MyChallengesData> = {}): MyChallengesData => ({
  uploaded: 3,
  max_uploaded: 5,
  allowed: true,
  challenges: [
    row({ job_id: 'j1', name: 'En cola', state: 'en_revision', progress: 40, can_delete: false }),
    row({ id: 't1', name: 'Publicado', state: 'publicado', can_delete: true }),
    row({ id: 't2', name: 'Apagado', state: 'deshabilitado', can_delete: true }),
    row({ job_id: 'j2', name: 'Rechazado', state: 'rechazado', counts: false, message: 'El reto no fue publicado' }),
    row({ job_id: 'j3', name: 'Falló', state: 'fallido', counts: false }),
  ],
  ...over,
});

const item = (name: string) => screen.getByText(name).closest('li') as HTMLElement;

beforeEach(() => jest.clearAllMocks());

describe('MyChallenges (Phase 9B)', () => {
  it('cancels a review in progress for real, and lists a cancelled one as not counting', async () => {
    (api.labs.communityMine as jest.Mock)
      .mockResolvedValueOnce(mine())
      .mockResolvedValue(mine({ challenges: [row({ job_id: 'j1', name: 'En cola', state: 'cancelado', counts: false })] }));
    (api.labs.communityCancelReview as jest.Mock).mockResolvedValue({ status: 'cancelled' });
    const user = userEvent.setup();
    render(<MyChallenges />);
    await screen.findByText('En cola');
    // Only a review in progress can be cancelled.
    expect(screen.getAllByRole('button', { name: /cancelar la revisión de/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'cancelar la revisión de En cola' }));
    expect(api.labs.communityCancelReview).toHaveBeenCalledWith('j1');
    expect(await within(await screen.findByText('En cola').then((e) => e.closest('li') as HTMLElement)).findByText('cancelado')).toBeInTheDocument();
    expect(screen.getByText(/no cuenta para tu cupo/)).toBeInTheDocument();
  });

  it('shows the quota and one row per challenge with its state', async () => {
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
    render(<MyChallenges />);
    expect(await screen.findByTestId('my-challenges-quota')).toHaveTextContent('3/5 subidos');
    expect(screen.getAllByTestId('my-challenge')).toHaveLength(5);
    expect(within(item('En cola')).getByText(/en revisión · 40%/)).toBeInTheDocument();
    expect(within(item('Publicado')).getByText('publicado')).toBeInTheDocument();
    // A disabled challenge tells the user an admin disabled it.
    expect(within(item('Apagado')).getByText('reto deshabilitado por un admin')).toBeInTheDocument();
    expect(within(item('Apagado')).getByText(/Un admin decidió que no se puede desplegar/)).toBeInTheDocument();
    // Rejected and failed ones are listed, and say they do not count.
    expect(within(item('Rechazado')).getByText(/El reto no fue publicado\. no cuenta para tu cupo/)).toBeInTheDocument();
    expect(within(item('Falló')).getByText(/no cuenta para tu cupo/)).toBeInTheDocument();
  });

  it('offers "borrar" only on published and disabled challenges', async () => {
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
    render(<MyChallenges />);
    await screen.findByText('Publicado');
    const deletable = screen.getAllByRole('button', { name: /^borrar / }).map((b) => b.getAttribute('aria-label'));
    expect(deletable).toEqual(['borrar Publicado', 'borrar Apagado']);
  });

  it('asks for confirmation, deletes, reloads and tells the parent', async () => {
    const user = userEvent.setup();
    (api.labs.communityMine as jest.Mock)
      .mockResolvedValueOnce(mine())
      .mockResolvedValueOnce(mine({ uploaded: 2, challenges: mine().challenges.filter((c) => c.id !== 't2') }));
    (api.labs.communityDelete as jest.Mock).mockResolvedValue({ template_id: 't2' });
    const onChanged = jest.fn();
    render(<MyChallenges onChanged={onChanged} />);
    await user.click(await screen.findByRole('button', { name: 'borrar Apagado' }));
    expect(api.labs.communityDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'sí, borrar' }));
    expect(api.labs.communityDelete).toHaveBeenCalledWith('t2');
    await waitFor(() => expect(screen.getByTestId('my-challenges-quota')).toHaveTextContent('2/5 subidos'));
    expect(screen.queryByText('Apagado')).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('"cancelar" keeps the challenge', async () => {
    const user = userEvent.setup();
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
    render(<MyChallenges />);
    await user.click(await screen.findByRole('button', { name: 'borrar Publicado' }));
    await user.click(screen.getByRole('button', { name: 'cancelar' }));
    expect(api.labs.communityDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'borrar Publicado' })).toBeInTheDocument();
  });

  it('with the quota full it says so', async () => {
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine({ uploaded: 5, allowed: false }));
    render(<MyChallenges />);
    expect(await screen.findByTestId('my-challenges-quota')).toHaveTextContent('5/5 subidos');
    expect(screen.getByText(/Tienes el cupo lleno: borra uno de tus retos/)).toBeInTheDocument();
  });

  it('shows the error of a failed delete', async () => {
    const user = userEvent.setup();
    const { ApiError } = jest.requireActual('@/lib/api');
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
    (api.labs.communityDelete as jest.Mock).mockRejectedValue(new ApiError(404, 'Reto no encontrado'));
    render(<MyChallenges />);
    await user.click(await screen.findByRole('button', { name: 'borrar Publicado' }));
    await user.click(screen.getByRole('button', { name: 'sí, borrar' }));
    expect(await screen.findByText('Reto no encontrado')).toBeInTheDocument();
  });
});

describe('MyChallenges for an admin', () => {
  it('shows the count without a limit and never "cupo lleno"', async () => {
    (api.labs.communityMine as jest.Mock).mockResolvedValue(mine({ uploaded: 6, max_uploaded: 5, allowed: true }));
    render(<MyChallenges isAdmin />);
    expect(await screen.findByTestId('my-challenges-quota')).toHaveTextContent('6 subidos (sin límite)');
    expect(screen.queryByText(/cupo lleno/)).not.toBeInTheDocument();
    expect(screen.getByText(/Como admin no tienes cupo/)).toBeInTheDocument();
  });

  describe('ver motivo', () => {
    it('is offered only on rejected and failed uploads', async () => {
      (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
      render(<MyChallenges />);
      await screen.findByText('Rechazado');
      const labels = screen.getAllByRole('button', { name: /^ver el motivo de / }).map((b) => b.getAttribute('aria-label'));
      expect(labels).toEqual(['ver el motivo de Rechazado', 'ver el motivo de Falló']);
    });

    it('loads the review once and shows its message and findings, as text', async () => {
      (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
      (api.labs.communityReviewStatus as jest.Mock).mockResolvedValue({
        id: 'r1', job_id: 'j2', verdict: 'reject', message: 'Rechazado por la revisión',
        findings: [{ severity: 'high', message: 'El Dockerfile corre como root <b>x</b>' }, 'sin guía'],
      });
      const user = userEvent.setup();
      render(<MyChallenges />);
      await screen.findByText('Rechazado');
      await user.click(screen.getByRole('button', { name: 'ver el motivo de Rechazado' }));
      expect(api.labs.communityReviewStatus).toHaveBeenCalledWith('j2');
      const box = await screen.findByTestId('review-reason');
      expect(within(box).getByText('Rechazado por la revisión')).toBeInTheDocument();
      const findings = within(box).getByTestId('review-findings');
      expect(findings).toHaveTextContent('[high] El Dockerfile corre como root <b>x</b>');
      expect(findings).toHaveTextContent('[info] sin guía');
      expect(findings.querySelector('b')).toBeNull();
      // Hiding and showing again does not ask the server twice.
      await user.click(screen.getByRole('button', { name: 'ver el motivo de Rechazado' }));
      expect(screen.queryByTestId('review-reason')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'ver el motivo de Rechazado' }));
      expect(await screen.findByTestId('review-reason')).toBeInTheDocument();
      expect(api.labs.communityReviewStatus).toHaveBeenCalledTimes(1);
    });

    it('says so when the review cannot be loaded', async () => {
      (api.labs.communityMine as jest.Mock).mockResolvedValue(mine());
      (api.labs.communityReviewStatus as jest.Mock).mockRejectedValue(new ApiError(404, 'Revisión no encontrada'));
      const user = userEvent.setup();
      render(<MyChallenges />);
      await screen.findByText('Falló');
      await user.click(screen.getByRole('button', { name: 'ver el motivo de Falló' }));
      expect(await within(await screen.findByTestId('review-reason')).findByText('Revisión no encontrada')).toBeInTheDocument();
    });
  });
});
