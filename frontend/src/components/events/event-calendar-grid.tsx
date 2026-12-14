import type { WeekInfo } from '@/lib/quito-time';
import { EventBanner } from './event-banner';
import type { PlacedEvent } from './events-data';
import { EVENT_COLORS, EVENT_TEXT, MONO_BOLD, WEEK_DAYS } from './events-data';

/** Header row, one row per banner, then the free space. `repeat(0, …)` is not valid CSS (the browser would
 *  drop the whole declaration and the columns would collapse), so with no banners there is no repeat. */
export function gridRows(banners: number): string {
  const rows = banners > 0 ? `repeat(${banners}, auto)` : '';
  return `auto ${rows} minmax(clamp(40px,10vh,100px), 1fr)`.replace(/\s+/g, ' ');
}

/**
 * 7-column week grid, LUN–DOM. Day headers sit in row 1 (sticky); each day's column body is one tall
 * background cell spanning every row below the header, so the "current day" column is just a lighter
 * background on that one cell. Banners sit on top, one grid row each, spanning `span` columns.
 *
 * The last row is `1fr` and the grid itself stretches to the height of the screen (it is the flex-1
 * child of the scroll box), so the day columns always run down to the bottom edge, with few events or
 * none, instead of ending right under the last banner. With many events the box scrolls as before.
 *
 * `week` is null until the clock is known (first render, server side): the headers then show the day
 * names with a dash for the date and nothing is marked as today.
 */
export function EventCalendarGrid({
  week,
  events,
  emptyMessage,
}: {
  week: WeekInfo | null;
  events: PlacedEvent[];
  /** Shown over the empty columns when there is no banner to draw; null when there is. */
  emptyMessage: string | null;
}) {
  const todayIndex = week?.todayIndex ?? -1;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-3 [&::-webkit-scrollbar-thumb]:bg-[#D9D9D9] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[9px]"
      style={{ scrollbarColor: '#D9D9D9 transparent', scrollbarWidth: 'thin' }}
    >
      <div
        className="grid flex-1 grid-cols-7 gap-x-[clamp(4px,0.4vw,8px)]"
        style={{ gridTemplateRows: gridRows(events.length) }}
      >
        {WEEK_DAYS.map((day, i) => {
          const isToday = i === todayIndex;
          return (
            <div
              key={`head-${day}`}
              className="sticky top-0 z-20 pb-[clamp(4px,1vh,11px)]"
              style={{ gridColumn: i + 1, gridRow: 1, background: 'var(--st-bg-base)' }}
              aria-current={isToday ? 'date' : undefined}
            >
              <div
                className={`flex h-[clamp(40px,8.8vh,95px)] flex-col items-center justify-center text-center ${EVENT_TEXT}`}
                style={{ ...MONO_BOLD, background: isToday ? EVENT_COLORS.today : EVENT_COLORS.panel }}
              >
                <span style={{ color: isToday ? '#0C1222' : EVENT_COLORS.muted }}>{day}</span>
                <span className="text-[0.82em]" style={{ color: isToday ? '#fff' : EVENT_COLORS.muted }}>
                  {week ? week.days[i].label : '—'}
                </span>
              </div>
            </div>
          );
        })}

        {WEEK_DAYS.map((day, i) => (
          <div
            key={`col-${day}`}
            aria-hidden="true"
            style={{
              gridColumn: i + 1,
              gridRow: '2 / -1',
              background: i === todayIndex ? EVENT_COLORS.today : EVENT_COLORS.panel,
            }}
          />
        ))}

        {events.map((event, i) => (
          <div
            key={event.id}
            className="relative z-10 py-[clamp(4px,0.9vh,10px)]"
            style={{ gridColumn: `${event.startDay} / span ${event.span}`, gridRow: i + 2 }}
          >
            <EventBanner event={event} span={event.span} />
          </div>
        ))}

        {emptyMessage && (
          <p
            role="status"
            className={`pointer-events-none relative z-10 flex items-center justify-center px-4 text-center ${EVENT_TEXT}`}
            style={{ ...MONO_BOLD, gridColumn: '1 / -1', gridRow: '2 / -1', color: EVENT_COLORS.muted }}
          >
            {emptyMessage}
          </p>
        )}
      </div>
    </div>
  );
}
