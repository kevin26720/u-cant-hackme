import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppSidebar } from '@/components/skill-tree/app-shell';
import { TicketHistoryButton } from '@/components/support/history-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useNotices } from '@/lib/notices.store';
import type { MyTicket } from '@/components/support/ticket-model';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      labs: { ...actual.api.labs, crateStatus: jest.fn() },
      tickets: { ...actual.api.tickets, mine: jest.fn(), get: jest.fn(), unread: jest.fn(), markSeen: jest.fn() },
    },
  };
});
const t = api.tickets as unknown as Record<string, jest.Mock>;
const crateStatus = api.labs.crateStatus as jest.Mock;

const ticket = (n: number, over: Partial<MyTicket> = {}): MyTicket => ({
  id: `id${n}`, number: n, module: 'ranking', refLabel: null, category: 'puntos', subject: `Asunto ${n}`,
  description: 'Mis puntos no coinciden con lo que obtuve.', status: 'open', createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-11T15:00:00Z', replyCount: 0, unread: false, replies: [], ...over,
});
const answered = ticket(2, {
  status: 'closed', replyCount: 1, unread: true,
  replies: [{ id: 'm1', authorId: 'a1', author: 'Admin1', body: 'Ya corregimos tu puntaje.', hasImage: true, createdAt: '2026-12-11T16:00:00Z' }],
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: { id: 'u1', email: 'a@b.c', role: 'user', nickname: 'ana' } as never });
  useNotices.setState({ chests: 0, ticketReplies: 0 });
  crateStatus.mockResolvedValue({ common: 0, special: 0, points: 900, opened: 0, lockedLabs: 0, costs: { common: 300, special: 500 } });
  t.unread.mockResolvedValue({ count: 0 });
  t.mine.mockResolvedValue([ticket(1), answered]);
  t.get.mockImplementation((id: string) => Promise.resolve(id === 'id2' ? answered : ticket(1)));
  t.markSeen.mockResolvedValue({ ok: true });
});

describe('red "!" badges of the sidebar', () => {
  const badge = (name: RegExp) => screen.queryByRole('img', { name });

  it('RECOMPENSAS lights up only with chests to open, never because of points', async () => {
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);
    await waitFor(() => expect(crateStatus).toHaveBeenCalled());
    expect(badge(/cofres por abrir/)).toBeNull(); // 900 points, no chests
    act(() => useNotices.getState().setChests(2));
    expect(badge(/cofres por abrir/)).toBeInTheDocument();
    act(() => useNotices.getState().setChests(0));
    expect(badge(/cofres por abrir/)).toBeNull();
  });

  it('counts common and special chests from the server', async () => {
    crateStatus.mockResolvedValue({ common: 1, special: 1, points: 0, opened: 0, lockedLabs: 0, costs: { common: 300, special: 500 } });
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);
    expect(await screen.findByRole('img', { name: /cofres por abrir/ })).toBeInTheDocument();
    expect(useNotices.getState().chests).toBe(2);
  });

  it('AJUSTES lights up while an answer is unread', async () => {
    t.unread.mockResolvedValue({ count: 1 });
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);
    expect(await screen.findByRole('img', { name: /respuestas nuevas en tus tickets/ })).toBeInTheDocument();
    act(() => useNotices.getState().setTicketReplies(0));
    expect(badge(/respuestas nuevas/)).toBeNull();
  });

  it('keeps the last values when the server cannot be reached', async () => {
    useNotices.setState({ chests: 3 });
    crateStatus.mockRejectedValue(new Error('down'));
    t.unread.mockRejectedValue(new Error('down'));
    await act(() => useNotices.getState().refresh());
    expect(useNotices.getState().chests).toBe(3);
  });

  it('does not ask anything for a visitor', async () => {
    useAuth.setState({ user: null });
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={jest.fn()} />);
    expect(crateStatus).not.toHaveBeenCalled();
  });
});

describe('ticket history', () => {
  async function openHistory() {
    render(<TicketHistoryButton />);
    await userEvent.click(screen.getByRole('button', { name: /Historial de Tickets/ }));
    return screen.findByRole('dialog', { name: 'Historial de tickets' });
  }

  it('lists the tickets with their state, date and a marker on the one with a new answer', async () => {
    const d = await openHistory();
    expect(await within(d).findByText('Asunto 1')).toBeInTheDocument();
    expect(within(d).getByText('Pendiente')).toBeInTheDocument();
    expect(within(d).getByText('Cerrado')).toBeInTheDocument();
    expect(within(d).getAllByText(/10\/12\/2026 10:00:00/).length).toBe(2);
    expect(within(d).getByText('nueva')).toBeInTheDocument();
    expect(within(d).getByText(/sin respuestas/)).toBeInTheDocument();
  });

  it('shows the conversation with the admin answer and its picture, and marks the answer as read', async () => {
    t.unread.mockResolvedValue({ count: 0 }); // what the server says once it was marked
    useNotices.setState({ ticketReplies: 1 });
    const d = await openHistory();
    await userEvent.click(await within(d).findByRole('button', { name: /Abrir ticket #2/ }));
    expect(await within(d).findByText('Ya corregimos tu puntaje.')).toBeInTheDocument();
    expect(within(d).getByText('Admin1')).toBeInTheDocument();
    expect(within(d).getByAltText('Imagen adjunta por el administrador')).toHaveAttribute('src', '/api/tickets/mine/id2/messages/m1/image');
    await waitFor(() => expect(t.markSeen).toHaveBeenCalledWith('id2'));
    await waitFor(() => expect(useNotices.getState().ticketReplies).toBe(0));
    // back to the list: the marker is gone
    await userEvent.click(within(d).getByRole('button', { name: /volver al historial/ }));
    expect(within(d).queryByText('nueva')).toBeNull();
  });

  it('does not mark anything as read for a ticket without new answers', async () => {
    const d = await openHistory();
    await userEvent.click(await within(d).findByRole('button', { name: /Abrir ticket #1/ }));
    expect(await within(d).findByText(/el equipo lo está revisando/)).toBeInTheDocument();
    expect(t.markSeen).not.toHaveBeenCalled();
  });

  it('has an empty state, an error with retry, and closes with Escape', async () => {
    t.mine.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce([]);
    const d = await openHistory();
    expect(await within(d).findByRole('alert')).toHaveTextContent('boom');
    await userEvent.click(within(d).getByRole('button', { name: 'reintentar' }));
    expect(await within(d).findByText('Todavía no has enviado ningún ticket.')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a red dot on the button while an answer is unread', () => {
    useNotices.setState({ ticketReplies: 2 });
    render(<TicketHistoryButton />);
    expect(screen.getByRole('button', { name: 'Historial de Tickets (2 con respuesta nueva)' })).toBeInTheDocument();
  });
});
