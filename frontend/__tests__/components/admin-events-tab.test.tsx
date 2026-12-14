import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminEventsTab } from '@/components/skill-tree/admin/admin-events-tab';
import { api } from '@/lib/api';
import { defaultTasks } from '@/components/events/event-tasks';
import type { EventItem } from '@/lib/types';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: { ...actual.api, events: { ...actual.api.events, list: jest.fn(), create: jest.fn(), remove: jest.fn() } },
  };
});

const ev = (over: Partial<EventItem> = {}): EventItem => ({
  id: 'e1', title: 'CTF nocturno', description: null, category: null, starts_at: '2026-12-12T23:00:00Z',
  ends_at: null, is_active: true, banner: null, created_at: '2026-12-01T00:00:00Z', ...over,
});

/** Fills the form with a valid event (Quito wall-clock times, as typed in the `datetime-local` fields). */
async function fill(start = '2026-12-12T18:00', end = '2026-12-14T20:00') {
  await userEvent.type(screen.getByPlaceholderText('título del evento'), 'Reto Relámpago');
  const inputs = document.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]');
  await userEvent.type(inputs[0], start);
  if (end) await userEvent.type(inputs[1], end);
}

beforeEach(() => {
  jest.clearAllMocks();
  (api.events.list as jest.Mock).mockResolvedValue([]);
  (api.events.create as jest.Mock).mockResolvedValue(ev());
});

describe('admin "nuevo evento" — banner and Quito time', () => {
  it('keeps the existing fields and the list of active events', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev()]);
    render(<AdminEventsTab />);
    expect(screen.getByPlaceholderText('título del evento')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('descripción (opcional)')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'sin categoría' })).toBeInTheDocument();
    expect(screen.getByText('inicio')).toBeInTheDocument();
    expect(screen.getByText('fin (opcional)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /crear evento/ })).toBeInTheDocument();
    expect(await screen.findByText('eventos activos (1)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'eliminar evento' })).toBeInTheDocument();
  });

  it('offers the three banners, the classic one chosen at first', () => {
    render(<AdminEventsTab />);
    const group = screen.getByRole('radiogroup', { name: 'banner del evento' });
    const options = within(group).getAllByRole('radio');
    expect(options).toHaveLength(3);
    expect(options.map((o) => (o as HTMLInputElement).value)).toEqual(['clasico', 'radar', 'bandera']);
    expect(options[0]).toBeChecked();
    expect(within(group).getByText('radar')).toBeInTheDocument();
    expect(within(group).getByText('bandera')).toBeInTheDocument();
  });

  it('sends the chosen banner and the dates as Quito time (UTC-5)', async () => {
    render(<AdminEventsTab />);
    await fill();
    await userEvent.click(screen.getByRole('radio', { name: /radar/ }));
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));

    await waitFor(() => expect(api.events.create).toHaveBeenCalledTimes(1));
    expect(api.events.create).toHaveBeenCalledWith({
      title: 'Reto Relámpago',
      description: undefined,
      category: undefined,
      starts_at: '2026-12-12T23:00:00.000Z', // 18:00 in Quito
      ends_at: '2026-12-15T01:00:00.000Z', // 20:00 in Quito, which is already the next day in UTC
      banner: 'radar',
      tasks: defaultTasks(), // untouched: web, forensics and crypto, 1 challenge, 100 points, mystery chest
    });
  });

  it('sends the classic banner when none is picked, and goes back to it after creating', async () => {
    render(<AdminEventsTab />);
    await fill('2026-12-12T18:00', '');
    await userEvent.click(screen.getByRole('radio', { name: /bandera/ }));
    await userEvent.click(screen.getByRole('radio', { name: /candado/ }));
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));
    await waitFor(() => expect(api.events.create).toHaveBeenCalled());
    expect((api.events.create as jest.Mock).mock.calls[0][0]).toMatchObject({ banner: 'clasico', ends_at: undefined });

    await userEvent.click(screen.getByRole('radio', { name: /bandera/ }));
    await fill('2026-12-13T09:00', '');
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));
    await waitFor(() => expect(api.events.create).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('radio', { name: /candado/ })).toBeChecked());
  });

  it('refuses an end that is not after the start, and sends nothing', async () => {
    render(<AdminEventsTab />);
    await fill('2026-12-14T20:00', '2026-12-12T18:00');
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));
    expect(await screen.findByText('el fin debe ser posterior al inicio.')).toBeInTheDocument();
    expect(api.events.create).not.toHaveBeenCalled();
  });

  it('lists the events with their dates in Quito time, whatever the zone of the browser', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({ starts_at: '2026-12-12T23:00:00Z', ends_at: '2026-12-15T01:00:00Z' })]);
    render(<AdminEventsTab />);
    expect(await screen.findByText(/12-12-2026 18:00 → 14-12-2026 20:00 · quito/)).toBeInTheDocument();
  });
});

describe('admin "nuevo evento" — the 3 tasks', () => {
  it('shows the 3 tasks ready to configure, with the suggested defaults', () => {
    render(<AdminEventsTab />);
    for (const n of [1, 2, 3]) {
      const task = screen.getByRole('group', { name: `tarea ${n}` });
      expect(within(task).getByLabelText('retos requeridos')).toHaveValue(1);
      expect(within(task).getByLabelText('puntos')).toHaveValue(100);
      expect(within(task).getByLabelText('origen del reto')).toHaveValue('any');
      expect(within(task).getByLabelText('recompensa de cofre')).toHaveValue('mystery');
    }
    // Web, forense and cripto by default, one per task.
    expect(within(screen.getByRole('group', { name: 'tarea 1' })).getByLabelText('categoría del reto')).toHaveValue('web');
    expect(within(screen.getByRole('group', { name: 'tarea 2' })).getByLabelText('categoría del reto')).toHaveValue('forensics');
    expect(within(screen.getByRole('group', { name: 'tarea 3' })).getByLabelText('categoría del reto')).toHaveValue('crypto');
  });

  it('offers official, community or both; web, forense or cripto; and the three chest rewards', () => {
    render(<AdminEventsTab />);
    const task = screen.getByRole('group', { name: 'tarea 1' });
    const options = (label: string) => within(within(task).getByLabelText(label)).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(options('origen del reto')).toEqual(['any', 'official', 'community']);
    expect(options('categoría del reto')).toEqual(['web', 'forensics', 'crypto']);
    expect(options('recompensa de cofre')).toEqual(['mystery', 'common', 'special']);
    expect(within(task).getByRole('option', { name: /cofre misterioso \(80 % común · 20 % especial\)/ })).toBeInTheDocument();
  });

  it('sends the configured tasks and goes back to the defaults afterwards', async () => {
    render(<AdminEventsTab />);
    await fill();
    const t2 = screen.getByRole('group', { name: 'tarea 2' });
    await userEvent.clear(within(t2).getByLabelText('retos requeridos'));
    await userEvent.type(within(t2).getByLabelText('retos requeridos'), '3');
    await userEvent.selectOptions(within(t2).getByLabelText('origen del reto'), 'community');
    await userEvent.clear(within(t2).getByLabelText('puntos'));
    await userEvent.type(within(t2).getByLabelText('puntos'), '250');
    await userEvent.selectOptions(within(t2).getByLabelText('recompensa de cofre'), 'special');
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));

    await waitFor(() => expect(api.events.create).toHaveBeenCalledTimes(1));
    const sent = (api.events.create as jest.Mock).mock.calls[0][0];
    expect(sent.tasks).toHaveLength(3);
    expect(sent.tasks[1]).toEqual({ kind: 'solve_challenges', category: 'forensics', source: 'community', required: 3, points: 250, reward: 'special' });
    expect(sent.tasks[0]).toEqual(defaultTasks()[0]);
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'tarea 2' })).getByLabelText('puntos')).toHaveValue(100));
  });

  it('refuses a task with no challenges or too many points, and says which task', async () => {
    render(<AdminEventsTab />);
    await fill();
    const t3 = screen.getByRole('group', { name: 'tarea 3' });
    await userEvent.clear(within(t3).getByLabelText('retos requeridos'));
    await userEvent.type(within(t3).getByLabelText('retos requeridos'), '0');
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));
    expect(await screen.findByText(/tarea 3: los retos requeridos van de 1 a 10/)).toBeInTheDocument();
    await userEvent.clear(within(t3).getByLabelText('retos requeridos'));
    await userEvent.type(within(t3).getByLabelText('retos requeridos'), '2');
    await userEvent.clear(within(t3).getByLabelText('puntos'));
    await userEvent.type(within(t3).getByLabelText('puntos'), '5000');
    await userEvent.click(screen.getByRole('button', { name: /crear evento/ }));
    expect(await screen.findByText(/tarea 3: los puntos van de 0 a 1000/)).toBeInTheDocument();
    expect(api.events.create).not.toHaveBeenCalled();
  });
});
