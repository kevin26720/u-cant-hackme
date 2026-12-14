import { api } from '@/lib/api';
import { validateTicket, type MyTicket, type TicketInput } from './ticket-model';

/**
 * The only place the "reportar" form talks to the backend. The server trims and re-validates the ticket and
 * applies the anti-spam limit (3 per 10 minutes per player; it answers 429 with the message to show), so this
 * only runs the quick client-side checks first.
 */
export async function submitTicket(input: TicketInput): Promise<MyTicket> {
  const problems = validateTicket(input, input.context.module);
  if (Object.keys(problems).length > 0) throw new Error(Object.values(problems)[0]);
  return api.tickets.create({
    ...input,
    subject: input.subject.trim(),
    description: input.description.trim(),
    path: typeof window !== 'undefined' ? window.location.pathname.slice(0, 200) : '',
  });
}

/** The player's own tickets, newest first. */
export const fetchMyTickets = (): Promise<MyTicket[]> => api.tickets.mine();

/** How many own tickets have an unread answer. */
export const fetchUnreadTickets = async (): Promise<number> => (await api.tickets.unread()).count;

/** The player has opened the answers of a ticket. */
export const markTicketSeen = (id: string) => api.tickets.markSeen(id);

/** One own ticket with the admins' answers. */
export const fetchMyTicket = (id: string): Promise<MyTicket> => api.tickets.get(id);
