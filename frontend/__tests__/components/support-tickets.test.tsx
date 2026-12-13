import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReportButton } from '@/components/support/report-button';
import { submitTicket } from '@/components/support/ticket-service';
import {
  DESCRIPTION_MAX,
  TICKET_CATEGORIES,
  ticketCode,
  validateTicket,
  type TicketContext,
} from '@/components/support/ticket-model';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, tickets: { ...actual.api.tickets, create: jest.fn() } } };
});
const create = api.tickets.create as jest.Mock;

const ctx: TicketContext = { module: 'retos', moduleLabel: 'Retos', refId: 't1', refLabel: 'SSTI Vault' };
const good = { category: 'flag', subject: 'La flag no se acepta', description: 'Envié la flag correcta pero responde que es incorrecta.' };

beforeEach(() => {
  jest.clearAllMocks();
  create.mockResolvedValue({ id: 'abc', number: 12, status: 'open', replies: [] });
  useAuth.setState({ user: { id: 'u1', email: 'a@b.c', role: 'user', nickname: 'ana' } as never });
});

describe('validateTicket', () => {
  it('accepts a complete draft', () => {
    expect(validateTicket(good, 'retos')).toEqual({});
  });
  it('requires a known category, subject and description (blank text does not count)', () => {
    const e = validateTicket({ category: 'nope', subject: '   ', description: ' '.repeat(40) }, 'retos');
    expect(Object.keys(e).sort()).toEqual(['category', 'description', 'subject']);
  });
  it('limits the length', () => {
    expect(validateTicket({ ...good, subject: 'x'.repeat(101) }, 'retos').subject).toMatch(/máximo/);
    expect(validateTicket({ ...good, description: 'x'.repeat(DESCRIPTION_MAX + 1) }, 'retos').description).toMatch(/máximo/);
  });
  it('has categories for every area', () => {
    for (const m of ['retos', 'eventos', 'ranking', 'recompensas', 'ajustes'] as const) {
      expect(TICKET_CATEGORIES[m].length).toBeGreaterThan(2);
    }
  });
});

describe('submitTicket', () => {
  it('sends the trimmed ticket with its origin and the page it was opened from', async () => {
    const t = await submitTicket({ context: ctx, ...good, subject: `  ${good.subject}  ` });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ context: ctx, category: 'flag', subject: good.subject, path: '/' }));
    expect(t).toMatchObject({ number: 12, status: 'open' });
    expect(ticketCode(t.number)).toBe('#12');
  });
  it('refuses an invalid draft without calling the server', async () => {
    await expect(submitTicket({ context: ctx, ...good, subject: '' })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
  it('passes on the server refusal (the anti-spam limit lives there)', async () => {
    create.mockRejectedValueOnce(new Error('Has enviado varios reportes seguidos. Espera unos minutos antes de enviar otro.'));
    await expect(submitTicket({ context: ctx, ...good })).rejects.toThrow(/varios reportes/);
  });
});

describe('report form', () => {
  it('opens from the trigger showing where it comes from, and sends a ticket', async () => {
    render(<ReportButton context={ctx} />);
    await userEvent.click(screen.getByRole('button', { name: /reportar/i }));
    const dialog = screen.getByRole('dialog', { name: 'Reportar un problema' });
    expect(within(dialog).getByText('Retos · SSTI Vault')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Asunto'), good.subject);
    await userEvent.type(within(dialog).getByLabelText('Descripción'), good.description);
    expect(screen.getByTestId('report-counter')).toHaveTextContent(`${good.description.length}/1000`);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar reporte' }));
    expect(await screen.findByRole('dialog', { name: 'Reporte enviado' })).toHaveTextContent('#12');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ subject: good.subject, context: ctx }));
  });
  it('shows what is missing instead of sending', async () => {
    render(<ReportButton context={ctx} />);
    await userEvent.click(screen.getByRole('button', { name: /reportar/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Enviar reporte' }));
    expect(screen.getAllByRole('alert').length).toBe(2);
    expect(create).not.toHaveBeenCalled();
  });
  it('closes with Escape and with Cancelar', async () => {
    render(<ReportButton context={ctx} />);
    await userEvent.click(screen.getByRole('button', { name: /reportar/i }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: /reportar/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('offers the categories of its area', async () => {
    render(<ReportButton context={{ module: 'recompensas', moduleLabel: 'Recompensas' }} />);
    await userEvent.click(screen.getByRole('button', { name: /reportar/i }));
    expect(screen.getByRole('option', { name: 'Problema al canjear o abrir un cofre' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /flag/i })).toBeNull();
  });
});
