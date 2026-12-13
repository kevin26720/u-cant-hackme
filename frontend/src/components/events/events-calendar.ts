import type { EventItem } from '@/lib/types';
import { formatQuitoShort, quitoDayNumber, type WeekInfo } from '@/lib/quito-time';
import { bannerArt } from './event-banners';
import type { CalendarEvent, EventStatus, PlacedEvent } from './events-data';

/** Where an event is at `nowMs`. An event with no end lasts the (Quito) day it starts. */
export function eventStatus(startsAt: number, endsAt: number | null, nowMs: number): EventStatus {
  if (nowMs < startsAt) return 'upcoming';
  if (endsAt !== null) return nowMs <= endsAt ? 'live' : 'ended';
  return quitoDayNumber(nowMs) <= quitoDayNumber(startsAt) ? 'live' : 'ended';
}

/** "inicio - fin" in Quito time, e.g. `12-10 08:00 - 14-10 18:00` (just the start when there is no end). */
export function eventDateLabel(startsAt: number, endsAt: number | null): string {
  return endsAt === null ? formatQuitoShort(startsAt) : `${formatQuitoShort(startsAt)} - ${formatQuitoShort(endsAt)}`;
}

/** `GET /events` rows → events ready to draw. Rows with an unreadable start date are dropped. */
export function toCalendarEvents(items: EventItem[], nowMs: number): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const item of items) {
    const startsAt = Date.parse(item.starts_at);
    if (Number.isNaN(startsAt)) continue;
    const parsedEnd = item.ends_at ? Date.parse(item.ends_at) : NaN;
    const endsAt = Number.isNaN(parsedEnd) ? null : parsedEnd;
    const status = eventStatus(startsAt, endsAt, nowMs);
    const art = bannerArt(item.banner, status);
    out.push({
      id: item.id,
      title: item.title,
      description: item.description,
      startsAt,
      endsAt,
      status,
      dateLabel: eventDateLabel(startsAt, endsAt),
      banner: art.id,
      imageUrl: art.src,
      imagePosition: art.position,
      imageDimmed: art.dimmed,
      tasks: item.tasks ?? [],
    });
  }
  return out;
}

/**
 * The events that touch this week, with the column they start in and how many columns they cover. An
 * event that began last week starts in LUN; one that ends next week stops at DOM; the rest of the
 * events (other weeks) are left out of the grid, though they stay in the side list.
 */
export function placeInWeek(events: CalendarEvent[], week: WeekInfo): PlacedEvent[] {
  const weekEnd = week.startDay + 6;
  const placed: PlacedEvent[] = [];
  for (const event of events) {
    const first = quitoDayNumber(event.startsAt);
    const last = event.endsAt === null ? first : Math.max(first, quitoDayNumber(event.endsAt));
    if (last < week.startDay || first > weekEnd) continue;
    const from = Math.max(first, week.startDay) - week.startDay + 1;
    const to = Math.min(last, weekEnd) - week.startDay + 1;
    placed.push({ ...event, startDay: from, span: to - from + 1 });
  }
  return placed;
}
