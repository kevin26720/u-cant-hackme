import type { CSSProperties } from 'react';
import type { EventTaskConfig } from '@/lib/types';

/** Figma "JetBrains Mono Bold" — every text node in the Eventos frame. */
export const MONO_BOLD: CSSProperties = {
  fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
  fontWeight: 700,
};

/** The frame's 24px labels, scaled fluidly from its 1920px artboard. */
export const EVENT_TEXT = 'text-[clamp(11px,1.25vw,24px)] leading-tight';

export const EVENT_COLORS = {
  panel: '#222B42',
  today: '#56617C',
  muted: '#686B76',
  shadow: '#0147AD',
} as const;

export const WEEK_DAYS = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'] as const;

/** Where an event is in time, in Quito time. A future event is shown "bloqueado", a past one "finalizado". */
export type EventStatus = 'live' | 'upcoming' | 'ended';

/** An event of `GET /events`, ready to draw. */
export interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  /** Start and end, epoch milliseconds. No end: it lasts the day it starts. */
  startsAt: number;
  endsAt: number | null;
  status: EventStatus;
  /** "inicio - fin" under the title, in Quito time. */
  dateLabel: string;
  /** The banner picked for it (resolved: an unknown or missing one is the classic) and how to draw it. */
  banner: string;
  imageUrl: string;
  imagePosition: 'left' | 'center';
  /** Greyed art: the event is not running and its banner has no locked version. */
  imageDimmed: boolean;
  /** The 3 tasks configured for the event (empty for a server that does not send them). */
  tasks: EventTaskConfig[];
}

/** A calendar event placed on this week's grid. */
export interface PlacedEvent extends CalendarEvent {
  /** 1 = LUN … 7 = DOM. */
  startDay: number;
  /** How many day-columns the banner covers, starting at `startDay`. */
  span: number;
}
