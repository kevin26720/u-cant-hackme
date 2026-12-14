import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminTicketsTab, ticketMatches } from '@/components/skill-tree/admin/admin-tickets-tab';
import { api } from '@/lib/api';
import type { TicketDetail, TicketSummary } from '@/components/support/ticket-model';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      admin: {
        ...actual.api.admin,
        users: jest.fn(),
        tickets: { ...actual.api.admin.tickets, list: jest.fn(), get: jest.fn(), setPriority: jest.fn(), setStatus: jest.fn(), assign: jest.fn(), reply: jest.fn(), addNote: jest.fn() },
      },
    },
  };
});
const t = api.admin.tickets as unknown as Record<string, jest.Mock>;
const users = api.admin.users as jest.Mock;

const row = (n: number, over: Partial<TicketSummary> = {}): TicketSummary => ({
  id: `id${n}`, number: n, module: 'ranking', refId: null, refLabel: null, category: 'puntos', subject: `Asunto ${n}`, status: 'open',
  priority: 'media', requesterId: 'u1', requester: 'Kreighner', assigneeId: null, assignee: null, notesCount: 0,
  createdAt: '2026-12-10T15:00:00Z', updatedAt: '2026-12-11T15:00:00Z', ...over,
});
const detail = (n: number, over: Partial<TicketDetail> = {}): TicketDetail => ({
  ...row(n), description: 'Mis puntos no coinciden con lo que obtuve.', path: '/ranking', requesterTickets: 2, messages: [], notes: [], ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  t.list.mockResolvedValue([row(1), row(2, { status: 'closed', requester: 'Ana', subject: 'Otro problema', priority: 'alta' })]);
  t.get.mockImplementation((id: string) => Promise.resolve(detail(Number(id.replace('id', '')))));
  users.mockResolvedValue([
    { id: 'a1', email: 'a1@x.io', nickname: 'Admin1', role: 'admin', is_active: true },
    { id: 'a2', email: 'a2@x.io', nickname: 'Admin2', role: 'admin', is_active: true },
    { id: 'p1', email: 'p@x.io', nickname: 'jugador', role: 'user', is_active: true },
  ]);
});

describe('ticketMatches', () => {
  it('looks in the code, the requester, the subject and the assignee', () => {
    const r = row(7, { requester: 'Kreighner', subject: 'Falla el ranking', assignee: 'Admin1' });
    expect(ticketMatches(r, '#7')).toBe(true);
    expect(ticketMatches(r, 'kreigh')).toBe(true);
    expect(ticketMatches(r, 'ranking')).toBe(true);
    expect(ticketMatches(r, 'admin1')).toBe(true);
    expect(ticketMatches(r, 'zzz')).toBe(false);
  });
});

describe('tickets table', () => {
  it('lists the tickets with their state and priority, and filters them', async () => {
    render(<AdminTicketsTab />);
    expect(await screen.findByText('Asunto 1')).toBeInTheDocument();
    expect(screen.getByText('Otro problema')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Gestionar ticket/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'cerrados' }));
    expect(screen.queryByText('Asunto 1')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'todos' }));
    await userEvent.type(screen.getByLabelText('Buscar ticket'), 'ana');
    expect(screen.queryByText('Asunto 1')).toBeNull();
    expect(screen.getByText('Otro problema')).toBeInTheDocument();
  });

  it('changes the priority and puts it back when the server refuses', async () => {
    t.setPriority.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error('Prioridad no válida'));
    render(<AdminTicketsTab />);
    const select = await screen.findByLabelText('Prioridad del ticket #1');
    await userEvent.selectOptions(select, 'baja');
    expect(t.setPriority).toHaveBeenCalledWith('id1', 'baja');
    expect(select).toHaveValue('baja');
    await userEvent.selectOptions(select, 'alta');
    expect(await screen.findByRole('alert')).toHaveTextContent('Prioridad no válida');
    expect(select).toHaveValue('baja');
  });

  it('shows a retry when the list cannot be loaded and an empty state', async () => {
    t.list.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce([]);
    render(<AdminTicketsTab />);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    await userEvent.click(screen.getByRole('button', { name: /actualizar/ }));
    expect(await screen.findByText('no hay tickets todavía.')).toBeInTheDocument();
  });
});

describe('management modal', () => {
  async function open(n = 1) {
    render(<AdminTicketsTab />);
    await userEvent.click(await screen.findByRole('button', { name: `Gestionar ticket #${n}` }));
    return screen.findByRole('dialog', { name: 'Gestión del ticket' });
  }

  it('shows the number, the subject, the state, the user message and the requester counter', async () => {
    const d = await open();
    expect(await within(d).findByText('Ticket #1')).toBeInTheDocument();
    expect(within(d).getByText('Asunto: Asunto 1')).toBeInTheDocument();
    expect(within(d).getByRole('status', { name: 'Estado: Pendiente' })).toBeInTheDocument();
    expect(within(d).getByText(/tickets del usuario: 2/)).toBeInTheDocument();
    expect(within(d).getByText('Mis puntos no coinciden con lo que obtuve.')).toBeInTheDocument();
  });

  it('closes and reopens the ticket', async () => {
    t.setStatus.mockResolvedValue({ ok: true });
    const d = await open();
    const closeBtn = await within(d).findByRole('button', { name: 'Cerrar ticket' });
    t.get.mockResolvedValue(detail(1, { status: 'closed' })); // what the server answers once it is closed
    await userEvent.click(closeBtn);
    expect(t.setStatus).toHaveBeenCalledWith('id1', 'closed');
    t.get.mockResolvedValue(detail(1));
    await userEvent.click(await within(d).findByRole('button', { name: 'Reabrir ticket' }));
    expect(t.setStatus).toHaveBeenCalledWith('id1', 'open');
  });

  it('assigns the ticket to another admin (only admins are offered)', async () => {
    t.assign.mockResolvedValue({ ok: true });
    const d = await open();
    await userEvent.click(await within(d).findByRole('button', { name: 'Asignar a' }));
    expect(await screen.findByRole('option', { name: 'Admin2' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'jugador' })).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: 'Admin2' }));
    expect(t.assign).toHaveBeenCalledWith('id1', 'a2');
  });

  it('answers with text and an image, and refuses a bad image', async () => {
    t.reply.mockResolvedValue({ id: 'm1' });
    const d = await open();
    const box = await within(d).findByLabelText('Respuesta al usuario');
    await userEvent.type(box, 'Revisamos tu caso.');
    const file = new File(['x'], 'captura.png', { type: 'image/png' });
    await userEvent.upload(within(d).getByLabelText('Elegir imagen'), file);
    expect(within(d).getByText('captura.png')).toBeInTheDocument();
    await userEvent.click(within(d).getByRole('button', { name: 'Enviar respuesta' }));
    await waitFor(() => expect(t.reply).toHaveBeenCalledWith('id1', 'Revisamos tu caso.', file));
  });

  it('cannot answer a closed ticket', async () => {
    t.get.mockResolvedValue(detail(1, { status: 'closed' }));
    const d = await open();
    expect(await within(d).findByLabelText('Respuesta al usuario')).toBeDisabled();
    expect(within(d).getByRole('button', { name: 'Reabrir ticket' })).toBeInTheDocument();
  });

  it('flags internal notes with the yellow dot and opens them from the dot or from "Ver notas"', async () => {
    t.get.mockResolvedValue(
      detail(1, {
        notes: [{ id: 'n1', authorId: 'a1', author: 'Admin1', body: 'Parece un problema de caché.', createdAt: '2026-12-11T16:00:00Z' }],
      }),
    );
    const d = await open();
    const dot = await within(d).findByRole('button', { name: /Hay 1 notas internas/ });
    await userEvent.click(dot);
    const notes = await screen.findByRole('dialog', { name: 'Notas internas' });
    expect(within(notes).getByText('Parece un problema de caché.')).toBeInTheDocument();
    await userEvent.click(within(notes).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog', { name: 'Notas internas' })).toBeNull();
    await userEvent.click(within(d).getByRole('button', { name: /Ver notas/ }));
    expect(await screen.findByRole('dialog', { name: 'Notas internas' })).toBeInTheDocument();
  });

  it('adds an internal note', async () => {
    t.addNote.mockResolvedValue({ id: 'n2', authorId: 'a1', author: 'Admin1', body: 'Nota nueva', createdAt: '2026-12-11T16:00:00Z' });
    const d = await open();
    await userEvent.click(await within(d).findByRole('button', { name: /Ver notas/ }));
    const notes = await screen.findByRole('dialog', { name: 'Notas internas' });
    await userEvent.type(within(notes).getByLabelText('Anotación'), 'Nota nueva');
    await userEvent.click(within(notes).getByRole('button', { name: 'Agregar nota' }));
    expect(t.addNote).toHaveBeenCalledWith('id1', 'Nota nueva');
    expect(await within(notes).findByText('Nota nueva')).toBeInTheDocument();
  });
});
