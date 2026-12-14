/** Areas of the platform a report can come from (one trigger per area, except Retos: one per challenge). */
export type TicketModule = 'retos' | 'eventos' | 'ranking' | 'recompensas' | 'ajustes';

/** What the desk shows: a ticket is pending (open) until an admin closes it; closing can be undone. */
export type TicketStatus = 'open' | 'closed';

/** Where the player was when they opened the form: the area and, when it applies, the exact challenge/event. */
export interface TicketContext {
  module: TicketModule;
  /** Human name of the origin, e.g. "Retos". */
  moduleLabel: string;
  /** Id of the challenge / event the report is about, when there is one. */
  refId?: string;
  /** Its name, shown to the player and kept with the ticket. */
  refLabel?: string;
}

/** What the player fills in (plus the context the trigger gives). */
export interface TicketInput {
  context: TicketContext;
  category: string;
  subject: string;
  description: string;
}

/** Priority an admin gives a ticket (the player never sets or sees it). */
export type TicketPriority = 'alta' | 'media' | 'baja';

export const TICKET_PRIORITIES: { id: TicketPriority; label: string; color: string }[] = [
  { id: 'alta', label: 'Alta', color: '#C8102E' },
  { id: 'media', label: 'Media', color: '#FAC12E' },
  { id: 'baja', label: 'Baja', color: '#9BE801' },
];

export const priorityMeta = (p: TicketPriority) => TICKET_PRIORITIES.find((x) => x.id === p) ?? TICKET_PRIORITIES[1];

/** An admin answer under the player's description (the picture, if any, comes from its own route). */
export interface TicketMessage {
  id: string;
  authorId: string;
  author: string;
  body: string;
  hasImage: boolean;
  createdAt: string;
}

/** A ticket as its own author sees it (GET /tickets/mine): no priority, no assignee, never the internal notes. */
export interface MyTicket {
  id: string;
  number: number;
  module: TicketModule;
  refLabel: string | null;
  category: string;
  subject: string;
  description: string;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  /** How many admin answers there are (the list does not carry them; `get` does). */
  replyCount: number;
  /** True while some answer has not been opened by the player: it drives the red "!" on AJUSTES. */
  unread: boolean;
  replies: TicketMessage[];
}

/** One row of the admin table (GET /admin/tickets). */
export interface TicketSummary {
  id: string;
  number: number;
  module: TicketModule;
  refId: string | null;
  refLabel: string | null;
  category: string;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  requesterId: string;
  requester: string;
  assigneeId: string | null;
  assignee: string | null;
  notesCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Internal note between admins (GET /admin/tickets/{id}); never reaches the player. */
export interface TicketNote {
  id: string;
  authorId: string;
  author: string;
  body: string;
  createdAt: string;
}

/** What the management modal shows (GET /admin/tickets/{id}). */
export interface TicketDetail extends TicketSummary {
  description: string;
  path: string;
  /** How many tickets the requester has filed in total. */
  requesterTickets: number;
  messages: TicketMessage[];
  notes: TicketNote[];
}

export const ANSWER_MAX = 2000;
export const NOTE_MAX = 1000;
export const ANSWER_IMAGE_MAX = 2 * 1024 * 1024;

export interface TicketCategory {
  id: string;
  label: string;
}

/** The kinds of incident the form offers in each area (the first one is the default). */
export const TICKET_CATEGORIES: Record<TicketModule, TicketCategory[]> = {
  retos: [
    { id: 'laboratorio', label: 'El laboratorio no inicia o falla' },
    { id: 'flag', label: 'Mi flag es correcta pero no la acepta' },
    { id: 'pistas', label: 'Problema con las pistas' },
    { id: 'enunciado', label: 'Duda o error en el enunciado' },
    { id: 'otro', label: 'Otro' },
  ],
  eventos: [
    { id: 'recompensa', label: 'No recibí la recompensa de una tarea' },
    { id: 'progreso', label: 'Mi progreso en una tarea no avanza' },
    { id: 'fechas', label: 'Fechas u horarios del evento' },
    { id: 'otro', label: 'Otro' },
  ],
  ranking: [
    { id: 'puntos', label: 'Mis puntos no coinciden' },
    { id: 'posicion', label: 'Mi posición en el ranking es incorrecta' },
    { id: 'perfil', label: 'Mi apodo, avatar o estandarte no se ve bien' },
    { id: 'otro', label: 'Otro' },
  ],
  recompensas: [
    { id: 'cofre', label: 'Problema al canjear o abrir un cofre' },
    { id: 'puntos', label: 'Mis puntos disponibles no coinciden' },
    { id: 'inventario', label: 'Falta un objeto en mi inventario' },
    { id: 'otro', label: 'Otro' },
  ],
  ajustes: [
    { id: 'cuenta', label: 'Problema con mi cuenta o acceso' },
    { id: 'ajuste', label: 'Un ajuste no se guarda' },
    { id: 'sugerencia', label: 'Sugerencia' },
    { id: 'otro', label: 'Otro' },
  ],
};

export const SUBJECT_MIN = 5;
export const SUBJECT_MAX = 100;
export const DESCRIPTION_MIN = 20;
export const DESCRIPTION_MAX = 1000;

export interface TicketErrors {
  category?: string;
  subject?: string;
  description?: string;
}

/** Field-by-field problems of a draft (empty object = it can be sent). Whitespace-only text does not count. */
export function validateTicket(input: Pick<TicketInput, 'category' | 'subject' | 'description'>, module: TicketModule): TicketErrors {
  const errors: TicketErrors = {};
  if (!TICKET_CATEGORIES[module].some((c) => c.id === input.category)) errors.category = 'Elige el tipo de incidencia.';
  const subject = input.subject.trim();
  if (subject.length < SUBJECT_MIN) errors.subject = `El asunto necesita al menos ${SUBJECT_MIN} caracteres.`;
  else if (input.subject.length > SUBJECT_MAX) errors.subject = `El asunto supera el máximo de ${SUBJECT_MAX} caracteres.`;
  const description = input.description.trim();
  if (description.length < DESCRIPTION_MIN) errors.description = `Cuéntanos un poco más: al menos ${DESCRIPTION_MIN} caracteres.`;
  else if (input.description.length > DESCRIPTION_MAX) errors.description = `La descripción supera el máximo de ${DESCRIPTION_MAX} caracteres.`;
  return errors;
}

/** "#12": the number the player and the admins use for a ticket. */
export const ticketCode = (number: number) => `#${number}`;
