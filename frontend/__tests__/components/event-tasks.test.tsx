import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventsScreen } from '@/components/events/events-screen';
import { buildEventDetail } from '@/components/events/event-detail-data';
import { defaultTasks, taskPrompt } from '@/components/events/event-tasks';
import { api, ApiError } from '@/lib/api';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import type { CrateType, EventClaimResult, EventItem, EventProgress, EventTaskConfig, EventTaskProgress } from '@/lib/types';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      events: { ...actual.api.events, list: jest.fn(), progress: jest.fn(), claim: jest.fn(), claimAll: jest.fn() },
    },
  };
});

const NOW = Date.parse('2026-12-12T15:00:00Z');

const TASKS: EventTaskConfig[] = [
  { kind: 'solve_challenges', category: 'web', source: 'official', required: 2, points: 100, reward: 'mystery' },
  { kind: 'solve_challenges', category: 'forensics', source: 'community', required: 1, points: 150, reward: 'common' },
  { kind: 'solve_challenges', category: 'crypto', source: 'any', required: 3, points: 200, reward: 'special' },
];

const event = (over: Partial<EventItem> = {}): EventItem => ({
  id: 'e1', title: 'Reto Relámpago', description: 'desc', category: null,
  starts_at: '2026-12-10T15:00:00Z', ends_at: '2026-12-14T15:00:00Z', is_active: true, created_at: '2026-12-01T00:00:00Z',
  tasks: TASKS, ...over,
});

/** Progress for the 3 tasks: `solved` per task, `claimed` indexes (with their chest). */
function progress(solved: [number, number, number], claimed: Record<number, CrateType> = {}, live = true): EventProgress {
  const tasks: EventTaskProgress[] = TASKS.map((t, index) => {
    const isClaimed = index in claimed;
    const s = isClaimed ? t.required : Math.min(solved[index], t.required);
    return { ...t, index, solved: s, completed: s >= t.required, claimed: isClaimed, chest: claimed[index] };
  });
  return {
    eventId: 'e1', live, tasks,
    completed: tasks.filter((t) => t.completed).length,
    claimed: tasks.filter((t) => t.claimed).length,
    total: 3,
    allClaimed: tasks.every((t) => t.claimed),
    pointsClaimed: tasks.filter((t) => t.claimed).reduce((n, t) => n + t.points, 0),
  };
}

async function openEvent() {
  render(<EventsScreen />);
  await screen.findByRole('article');
  await userEvent.click(screen.getByRole('button', { name: 'RETO RELÁMPAGO' }));
}

const card = (n: number) => screen.getByRole('article', { name: new RegExp(`^Tarea ${n}:`) });
const eventBar = () => screen.getByRole('progressbar', { name: 'Progreso del evento' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  (api.auth.me as jest.Mock).mockRejectedValue(new Error('sin sesión'));
  (api.events.list as jest.Mock).mockResolvedValue([event()]);
  (api.events.progress as jest.Mock).mockResolvedValue(progress([0, 0, 0]));
});
afterEach(() => jest.restoreAllMocks());

describe('event tasks — text and detail data', () => {
  it('words a task from its configuration', () => {
    expect(taskPrompt(TASKS[0])).toBe('Resuelve 2 retos de web (oficiales)');
    expect(taskPrompt(TASKS[1])).toBe('Resuelve 1 reto de forense (comunitario)');
    expect(taskPrompt(TASKS[2])).toBe('Resuelve 3 retos de cripto');
  });

  it('suggests web, forense and cripto with 100 points each', () => {
    expect(defaultTasks().map((t) => [t.category, t.points, t.required, t.reward])).toEqual([
      ['web', 100, 1, 'mystery'], ['forensics', 100, 1, 'mystery'], ['crypto', 100, 1, 'mystery'],
    ]);
  });

  it('moves the event bar by thirds with the completed tasks', () => {
    const base = { id: 'e1', title: 'T', description: null, startsAt: 0, endsAt: 1, status: 'live', dateLabel: '', banner: 'clasico', imageUrl: '', imagePosition: 'center', imageDimmed: false, tasks: TASKS } as const;
    const bar = (p: EventProgress) => buildEventDetail(base as never, NOW, p).progress;
    expect(bar(progress([0, 0, 0]))).toBe(0);
    expect(bar(progress([2, 0, 0]))).toBe(33);
    expect(bar(progress([2, 1, 0]))).toBe(67);
    expect(bar(progress([2, 1, 3]))).toBe(100);
    expect(buildEventDetail(base as never, NOW, null).progress).toBe(0);
  });
});

describe('/eventos — the tasks of an event', () => {
  it('shows the 3 configured tasks in progress, no check and nothing to claim', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([1, 0, 0]));
    await openEvent();

    expect(await screen.findByText('Resuelve 2 retos de web (oficiales)')).toBeInTheDocument();
    expect(screen.getByText('Resuelve 1 reto de forense (comunitario)')).toBeInTheDocument();
    expect(screen.getByText('Resuelve 3 retos de cripto')).toBeInTheDocument();
    await waitFor(() => expect(within(card(1)).getByText('1/2 retos')).toBeInTheDocument());
    expect(within(card(1)).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(screen.queryByAltText('Tarea completada')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /RECOGER TODO/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Reclamar la recompensa/ })).not.toBeInTheDocument();
    expect(eventBar()).toHaveAttribute('aria-valuenow', '0');
    expect(api.events.progress).toHaveBeenCalledWith('e1');
  });

  it('marks a completed task with the green check, enables its reward and moves the bar to a third', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 0, 0]));
    await openEvent();

    await waitFor(() => expect(within(card(1)).getByAltText('Tarea completada')).toBeInTheDocument());
    expect(within(screen.getByRole('article', { name: 'Tarea 1: completada' })).getByRole('button', { name: /Reclamar la recompensa de la tarea 1: 100 ptos/ })).toBeEnabled();
    expect(within(card(2)).queryByAltText('Tarea completada')).not.toBeInTheDocument();
    expect(eventBar()).toHaveAttribute('aria-valuenow', '33');
    expect(screen.getByRole('button', { name: /RECOGER TODO \(1\)/ })).toBeEnabled();
  });

  it('collects one reward by clicking it, once, without the final animation', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 0, 0]));
    const after = progress([2, 0, 0], { 0: 'common' });
    const result: EventClaimResult = { points: 100, chests: ['common'], claimed: [0], eventCompleted: false, progress: after };
    (api.events.claim as jest.Mock).mockImplementation(async () => {
      (api.events.progress as jest.Mock).mockResolvedValue(after); // the server now holds the claim
      return result;
    });
    await openEvent();

    await userEvent.click(await screen.findByRole('button', { name: /Reclamar la recompensa de la tarea 1/ }));
    expect(api.events.claim).toHaveBeenCalledWith('e1', 0);
    await waitFor(() => expect(within(card(1)).getByText('reclamada ✔')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Reclamar la recompensa/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /RECOGER TODO/ })).toBeDisabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"RECOGER TODO" collects only what is completed, and tells the rest of the app the points changed', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 1, 0]));
    const after = progress([2, 1, 0], { 0: 'common', 1: 'common' });
    (api.events.claimAll as jest.Mock).mockImplementation(async () => {
      (api.events.progress as jest.Mock).mockResolvedValue(after);
      return { points: 250, chests: ['common', 'common'], claimed: [0, 1], eventCompleted: false, progress: after };
    });
    const heard = jest.fn();
    window.addEventListener(PROGRESS_EVENT, heard);
    await openEvent();

    await userEvent.click(await screen.findByRole('button', { name: /RECOGER TODO \(2\)/ }));
    expect(api.events.claimAll).toHaveBeenCalledWith('e1');
    await waitFor(() => expect(within(card(2)).getByText('reclamada ✔')).toBeInTheDocument());
    expect(within(card(3)).queryByText('reclamada ✔')).not.toBeInTheDocument();
    expect(eventBar()).toHaveAttribute('aria-valuenow', '67');
    expect(heard).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    window.removeEventListener(PROGRESS_EVENT, heard);
  });

  it('plays the chest animation when the last reward completes the event: points first, then each chest', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 1, 3], { 0: 'common', 1: 'common' }));
    const after = progress([2, 1, 3], { 0: 'common', 1: 'common', 2: 'special' });
    (api.events.claimAll as jest.Mock).mockResolvedValue({ points: 200, chests: ['special'], claimed: [2], eventCompleted: true, progress: after });
    await openEvent();

    await userEvent.click(await screen.findByRole('button', { name: /RECOGER TODO \(1\)/ }));
    const dialog = await screen.findByRole('dialog', { name: 'evento completado' });
    expect(within(dialog).getByText('evento completado')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'continuar' }));
    // The three chests the event gave, as the server rolled them: common, common, special.
    expect(await screen.findByRole('dialog', { name: 'cofre del evento obtenido' })).toBeInTheDocument();
    expect(screen.getByAltText('Caja misteriosa común')).toBeInTheDocument();
    expect(screen.getByText(/cofre 1 de 3/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'siguiente' }));
    await userEvent.click(screen.getByRole('button', { name: 'siguiente' }));
    expect(screen.getByAltText('Caja misteriosa especial')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'genial' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(eventBar()).toHaveAttribute('aria-valuenow', '100');
  });

  it('shows the server message when a claim is refused and keeps the cards as they were', async () => {
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 0, 0]));
    (api.events.claim as jest.Mock).mockRejectedValue(new ApiError(400, 'El evento no está en curso: ya no se pueden reclamar recompensas.'));
    await openEvent();
    await userEvent.click(await screen.findByRole('button', { name: /Reclamar la recompensa de la tarea 1/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El evento no está en curso');
    expect(screen.getByRole('button', { name: /Reclamar la recompensa de la tarea 1/ })).toBeEnabled();
  });

  it('reads the progress again when a flag is accepted elsewhere in the app', async () => {
    await openEvent();
    await waitFor(() => expect(api.events.progress).toHaveBeenCalledTimes(1));
    (api.events.progress as jest.Mock).mockResolvedValue(progress([2, 0, 0]));
    act(() => {
      window.dispatchEvent(new Event(PROGRESS_EVENT));
    });
    await waitFor(() => expect(within(card(1)).getByAltText('Tarea completada')).toBeInTheDocument());
  });

  it('does not ask for progress of an event that has not started, and cannot claim in it', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([event({ starts_at: '2026-12-13T15:00:00Z', ends_at: '2026-12-14T15:00:00Z' })]);
    await openEvent();
    expect(await screen.findByText('Resuelve 2 retos de web (oficiales)')).toBeInTheDocument();
    expect(api.events.progress).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /RECOGER TODO/ })).toBeDisabled();
  });
});
