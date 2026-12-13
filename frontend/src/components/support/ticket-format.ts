import { QUITO_TZ } from '@/lib/quito-time';
import type { TicketStatus } from './ticket-model';

const dateFmt = new Intl.DateTimeFormat('es-EC', { timeZone: QUITO_TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('es-EC', { timeZone: QUITO_TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** dd/mm/aaaa in Quito time. */
export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
/** dd/mm/aaaa HH:mm:ss in Quito time. */
export const formatDateTime = (iso: string) => `${dateFmt.format(new Date(iso))} ${timeFmt.format(new Date(iso))}`;

/** The two states the desk and the player see: "Pendiente" until an admin closes the ticket. */
export const statusLabel = (s: TicketStatus) => (s === 'closed' ? 'Cerrado' : 'Pendiente');
