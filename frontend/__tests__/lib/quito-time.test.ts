import { formatCountdown, formatDayNumber, formatQuitoFull, formatQuitoShort, quitoDayNumber, quitoInputToIso, quitoParts, quitoWeek } from '@/lib/quito-time';
import { eventStatus, placeInWeek, toCalendarEvents } from '@/components/events/events-calendar';
import type { EventItem } from '@/lib/types';

// Quito is UTC-5 all year (America/Guayaquil, no daylight saving). 2026-12-12 is a Saturday.
const SAT_10_QUITO = Date.parse('2026-12-12T15:00:00Z');

const item = (over: Partial<EventItem>): EventItem => ({
  id: 'e1', title: 'CTF de prueba', description: null, category: null,
  starts_at: '2026-12-08T15:00:00Z', ends_at: null, is_active: true, created_at: '2026-12-01T00:00:00Z', ...over,
});

describe('quito-time (America/Guayaquil)', () => {
  it('reads the wall clock of Quito, five hours behind UTC', () => {
    expect(quitoParts(Date.parse('2026-12-12T15:30:00Z'))).toEqual({ year: 2026, month: 12, day: 12, hour: 10, minute: 30 });
  });

  it('is still the previous day in Quito while UTC has already turned over', () => {
    // 03:00 UTC on the 13th is 22:00 on the 12th in Quito.
    const ms = Date.parse('2026-12-13T03:00:00Z');
    expect(formatDayNumber(quitoDayNumber(ms))).toBe('12-12-2026');
    // …and it is the 13th again at 05:00 UTC (00:00 in Quito).
    expect(formatDayNumber(quitoDayNumber(Date.parse('2026-12-13T05:00:00Z')))).toBe('13-12-2026');
  });

  it('builds the Monday-to-Sunday week and marks today', () => {
    const week = quitoWeek(SAT_10_QUITO);
    expect(week.days.map((d) => d.label)).toEqual([
      '07-12-2026', '08-12-2026', '09-12-2026', '10-12-2026', '11-12-2026', '12-12-2026', '13-12-2026',
    ]);
    expect(week.todayIndex).toBe(5); // SÁB
  });

  it('marks today by the date in Quito, not in UTC', () => {
    expect(quitoWeek(Date.parse('2026-12-13T03:00:00Z')).todayIndex).toBe(5); // Saturday night in Quito
    expect(quitoWeek(Date.parse('2026-12-13T05:00:00Z')).todayIndex).toBe(6); // Sunday starts in Quito
  });

  it('starts a new week on Monday in Quito, across a month and a year change', () => {
    const week = quitoWeek(Date.parse('2026-12-28T05:00:00Z')); // Monday 28-12-2026, 00:00 Quito
    expect(week.todayIndex).toBe(0);
    expect(week.days[0].label).toBe('28-12-2026');
    expect(week.days[6].label).toBe('03-01-2027');
  });

  it('formats dates and countdowns', () => {
    expect(formatQuitoShort(SAT_10_QUITO)).toBe('12-12 10:00');
    expect(formatQuitoFull(SAT_10_QUITO)).toBe('12-12-2026 10:00');
    expect(formatCountdown(((2 * 24 + 4) * 3600 + 34 * 60 + 20) * 1000)).toBe('2d 04h 34m 20s');
    expect(formatCountdown(65_000)).toBe('00h 01m 05s');
    expect(formatCountdown(-5000)).toBe('00h 00m 00s');
  });
});

describe('events-calendar', () => {
  it('tells upcoming, live and ended apart (an event with no end lasts its Quito day)', () => {
    const start = Date.parse('2026-12-12T13:00:00Z'); // 08:00 Quito
    const end = Date.parse('2026-12-12T23:00:00Z'); // 18:00 Quito
    expect(eventStatus(start, end, start - 1)).toBe('upcoming');
    expect(eventStatus(start, end, start)).toBe('live');
    expect(eventStatus(start, end, end + 1)).toBe('ended');
    expect(eventStatus(start, null, Date.parse('2026-12-13T03:00:00Z'))).toBe('live'); // still the 12th in Quito
    expect(eventStatus(start, null, Date.parse('2026-12-13T05:00:00Z'))).toBe('ended'); // the 13th has begun
  });

  it('maps rows to events and drops one with an unreadable date', () => {
    const events = toCalendarEvents([item({ ends_at: '2026-12-14T15:00:00Z' }), item({ id: 'x', starts_at: 'no-es-fecha' })], SAT_10_QUITO);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: 'e1', status: 'live', dateLabel: '08-12 10:00 - 14-12 10:00' });
  });

  it('places events on the week, clipped at both ends, and leaves out other weeks', () => {
    const week = quitoWeek(SAT_10_QUITO); // 07-12 … 13-12
    const events = toCalendarEvents(
      [
        item({ id: 'inside', starts_at: '2026-12-09T15:00:00Z', ends_at: '2026-12-10T20:00:00Z' }),
        item({ id: 'from-before', starts_at: '2026-12-01T15:00:00Z', ends_at: '2026-12-08T20:00:00Z' }),
        item({ id: 'to-after', starts_at: '2026-12-12T15:00:00Z', ends_at: '2026-12-20T20:00:00Z' }),
        item({ id: 'no-end', starts_at: '2026-12-11T15:00:00Z', ends_at: null }),
        item({ id: 'past', starts_at: '2026-11-01T15:00:00Z', ends_at: '2026-11-05T15:00:00Z' }),
        item({ id: 'next-week', starts_at: '2026-12-15T15:00:00Z', ends_at: null }),
      ],
      SAT_10_QUITO,
    );
    const placed = Object.fromEntries(placeInWeek(events, week).map((e) => [e.id, [e.startDay, e.span]]));
    expect(placed).toEqual({ inside: [3, 2], 'from-before': [1, 2], 'to-after': [6, 2], 'no-end': [5, 1] });
  });
});

describe('quitoInputToIso (the admin form: a datetime-local value is Quito time)', () => {
  it('adds the five hours of Quito, across the day change', () => {
    expect(quitoInputToIso('2026-12-12T18:00')).toBe('2026-12-12T23:00:00.000Z');
    expect(quitoInputToIso('2026-12-12T20:00')).toBe('2026-12-13T01:00:00.000Z');
    expect(quitoInputToIso('2026-12-31T22:30')).toBe('2027-01-01T03:30:00.000Z');
  });

  it('does not depend on the time zone of the browser (run it with JEST_TZ=Asia/Tokyo, America/Mexico_City…)', () => {
    // Fixed by the Quito wall clock, so the answer is the same in every zone the suite is run in.
    expect(quitoInputToIso('2026-12-12T18:00')).toBe('2026-12-12T23:00:00.000Z');
    // `new Date(value)` is the old way: it reads the value in the zone of the machine, so it only agrees
    // with Quito when that zone happens to be UTC-5.
    const naive = new Date('2026-12-12T18:00').toISOString();
    const inQuito = new Date().getTimezoneOffset() === 300;
    expect(naive === '2026-12-12T23:00:00.000Z').toBe(inQuito);
  });

  it('round-trips with the calendar: what the admin typed is what the screen reads back', () => {
    const iso = quitoInputToIso('2026-12-12T18:45')!;
    expect(formatQuitoFull(Date.parse(iso))).toBe('12-12-2026 18:45');
  });

  it('refuses what is not a date-time', () => {
    expect(quitoInputToIso('')).toBeNull();
    expect(quitoInputToIso('mañana')).toBeNull();
    expect(quitoInputToIso('2026-12-12')).toBeNull();
  });
});
