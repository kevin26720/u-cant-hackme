import { useEffect, useState } from 'react';

/**
 * Calendar maths for the "eventos" screen, always in Quito, Ecuador time.
 *
 * Ecuador (America/Guayaquil) is UTC-5 all year with no daylight saving. The zone is nevertheless asked
 * of `Intl` by name instead of hard-coding the offset, so the result never depends on the time zone of
 * the visitor's browser (or of the machine running the tests).
 *
 * A "day number" is a Quito calendar date counted in whole days since 1970-01-01. Working with those
 * (not with `Date` objects in the browser's zone) keeps week and span arithmetic free of zone surprises.
 */
export const QUITO_TZ = 'America/Guayaquil';

const DAY_MS = 86_400_000;

const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: QUITO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface QuitoParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

/** The wall-clock reading in Quito at the instant `ms` (epoch milliseconds). */
export function quitoParts(ms: number): QuitoParts {
  const out: Record<string, number> = {};
  for (const p of PARTS.formatToParts(new Date(ms))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour, minute: out.minute };
}

/** The Quito calendar date of the instant `ms`, as a day number. */
export function quitoDayNumber(ms: number): number {
  const p = quitoParts(ms);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `DD-MM-AAAA` for a day number. */
export function formatDayNumber(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

/** `DD-MM HH:MM`, Quito time. */
export function formatQuitoShort(ms: number): string {
  const p = quitoParts(ms);
  return `${pad(p.day)}-${pad(p.month)} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** `DD-MM-AAAA HH:MM`, Quito time. */
export function formatQuitoFull(ms: number): string {
  const p = quitoParts(ms);
  return `${pad(p.day)}-${pad(p.month)}-${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * A `datetime-local` value ("2026-12-12T18:30", which carries no zone) read as the wall clock of Quito,
 * as an ISO instant in UTC. `new Date(value)` would read it in the browser's own zone, so an admin
 * working from another country would save every event hours off the Quito time the calendar shows.
 * Returns null for anything that is not that shape.
 */
export function quitoInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = quitoParts(guess);
  // How far Quito's reading of `guess` is from `guess` itself is the zone's offset at that instant.
  const ms = guess + (guess - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export interface WeekInfo {
  /** Day number of the week's Monday. */
  startDay: number;
  /** LUN … DOM, each with its `DD-MM-AAAA` label. */
  days: { dayNumber: number; label: string }[];
  /** 0 = LUN … 6 = DOM: which column is today in Quito. */
  todayIndex: number;
}

/** The Monday-to-Sunday week that contains the instant `nowMs`, and which of its days is today (Quito). */
export function quitoWeek(nowMs: number): WeekInfo {
  const today = quitoDayNumber(nowMs);
  const weekday = new Date(today * DAY_MS).getUTCDay(); // 0 = Sunday … 6 = Saturday
  const sinceMonday = (weekday + 6) % 7;
  const startDay = today - sinceMonday;
  return {
    startDay,
    days: Array.from({ length: 7 }, (_, i) => ({ dayNumber: startDay + i, label: formatDayNumber(startDay + i) })),
    todayIndex: sinceMonday,
  };
}

/** `2d 04h 34m 20s` (days left out when there are none). Never negative. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const rest = `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
  return d > 0 ? `${d}d ${rest}` : rest;
}

/**
 * The current instant, kept fresh every `intervalMs`. `null` until the component has mounted: the server
 * and the first client render must agree, so nothing that depends on the clock is drawn before that.
 */
export function useNow(intervalMs: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
