import type { CSSProperties } from 'react';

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

export interface CalendarEvent {
  id: string;
  title: string;
  /** Free-text range shown under the title ("inicio - fin" in the mockup). */
  dateLabel: string;
  /** 1 = LUN … 7 = DOM. */
  startDay: number;
  /** How many day-columns the banner covers, starting at `startDay`. */
  span: number;
  isActive?: boolean;
  isLocked?: boolean;
  imageUrl: string;
}

// Static for now — the week is pinned so the "current day" highlight and the
// DD-MM-AAAA headers are deterministic (no SSR/client clock mismatch) until
// the calendar is wired to the real /events endpoint.
export const WEEK_START = new Date(2026, 9, 12); // Monday 12-10-2026
export const TODAY_DAY = 2; // MAR

const ACTIVE_IMAGE = '/evento-banner-activo.png';
const LOCKED_IMAGE = '/evento-banner-bloqueado.png';

export const MOCK_EVENTS: CalendarEvent[] = [
  { id: 'ev-1', title: 'Título evento', dateLabel: 'inicio - fin', startDay: 1, span: 3, isActive: true, imageUrl: ACTIVE_IMAGE },
  { id: 'ev-2', title: 'Título evento', dateLabel: 'inicio - fin', startDay: 1, span: 3, isActive: true, imageUrl: ACTIVE_IMAGE },
  { id: 'ev-3', title: 'Título evento', dateLabel: 'inicio - fin', startDay: 1, span: 3, isActive: true, imageUrl: ACTIVE_IMAGE },
  { id: 'ev-4', title: 'Título evento', dateLabel: 'inicio - fin', startDay: 3, span: 4, isLocked: true, imageUrl: LOCKED_IMAGE },
  { id: 'ev-5', title: 'Título evento', dateLabel: 'inicio - fin', startDay: 3, span: 5, isLocked: true, imageUrl: LOCKED_IMAGE },
];

/** `offset` days after the week's Monday, as DD-MM-AAAA. */
export function formatWeekDay(offset: number): string {
  const d = new Date(WEEK_START);
  d.setDate(d.getDate() + offset);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}
