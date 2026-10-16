import type { CalendarEvent } from './events-data';

export interface EventTask {
  id: string;
  /** Challenge the task points at — shown in italics inside the prompt. */
  challengeName: string;
  /** "flag" = first task of the chain; "chain" = concatenate with the previous flag. */
  kind: 'flag' | 'chain';
  inputPlaceholder: string;
  rewardText: string;
  isCompleted: boolean;
  challengeHref: string;
}

export interface EventDetail {
  eventId: string;
  /** Title in the big header, e.g. "TÍTULO DE EVENTO 1". */
  heading: string;
  /** Shown in the banner exactly as designed (static until wired to a clock). */
  endsInLabel: string;
  consoleTitle: string;
  description: string;
  requirements: string[];
  /** 0–100. */
  progress: number;
  tasks: EventTask[];
}

/** Mock detail for any calendar event, keyed off its position so every list
 *  entry opens a believable screen until the real /events data is wired in. */
export function getEventDetail(event: CalendarEvent, index: number): EventDetail {
  const n = index + 1;
  return {
    eventId: event.id,
    heading: `TÍTULO DE EVENTO ${n}`,
    endsInLabel: '2d/ 4h34m / 4m20s / 20s',
    consoleTitle: 'Título del EVENTO',
    description: 'DESCRIPCIÓN DEL EVENTO',
    requirements: ['****', '****', '***', '****'],
    progress: 30,
    tasks: [
      {
        id: `${event.id}-t1`,
        challengeName: 'nombre_reto',
        kind: 'flag',
        inputPlaceholder: 'Flag encontrada',
        rewardText: 'Cofre misterioso',
        isCompleted: true,
        challengeHref: '/mapa',
      },
      {
        id: `${event.id}-t2`,
        challengeName: 'nombre_reto',
        kind: 'chain',
        inputPlaceholder: 'FlagAnterior+FlagNueva',
        rewardText: 'Cofre misterioso',
        isCompleted: false,
        challengeHref: '/mapa',
      },
      {
        id: `${event.id}-t3`,
        challengeName: 'nombre_reto',
        kind: 'chain',
        inputPlaceholder: 'FlagAnterior+FlagNueva',
        rewardText: 'Insignia + 2000 pts + cofre especial',
        isCompleted: false,
        challengeHref: '/mapa',
      },
    ],
  };
}
