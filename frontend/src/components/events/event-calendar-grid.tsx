import { EventBanner } from './event-banner';
import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, EVENT_TEXT, MONO_BOLD, WEEK_DAYS, formatWeekDay } from './events-data';

/**
 * 7-column week grid, LUN–DOM. Day headers sit in row 1 (sticky); each day's
 * column body is a tall background cell spanning every event row, so the
 * "current day" column is just a lighter background on that one cell. Banners
 * sit on top, one grid row each, spanning `span` columns from `startDay`.
 */
export function EventCalendarGrid({ events, todayDay }: { events: CalendarEvent[]; todayDay: number }) {
  const bodyRows = events.length + 1; // +1 trailing spacer row

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto pr-3 [&::-webkit-scrollbar-thumb]:bg-[#D9D9D9] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[9px]"
      style={{ scrollbarColor: '#D9D9D9 transparent', scrollbarWidth: 'thin' }}
    >
      <div className="grid grid-cols-7 gap-x-[clamp(4px,0.4vw,8px)]">
        {WEEK_DAYS.map((day, i) => {
          const isToday = i + 1 === todayDay;
          return (
            <div
              key={`head-${day}`}
              className="sticky top-0 z-20 pb-[clamp(4px,1vh,11px)]"
              style={{ gridColumn: i + 1, gridRow: 1, background: 'var(--st-bg-base)' }}
            >
              <div
                className={`flex h-[clamp(40px,8.8vh,95px)] flex-col items-center justify-center text-center ${EVENT_TEXT}`}
                style={{ ...MONO_BOLD, background: isToday ? EVENT_COLORS.today : EVENT_COLORS.panel }}
              >
                <span style={{ color: isToday ? '#0C1222' : EVENT_COLORS.muted }}>{day}</span>
                <span className="text-[0.82em]" style={{ color: isToday ? '#fff' : EVENT_COLORS.muted }}>
                  {formatWeekDay(i)}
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
              gridRow: `2 / span ${bodyRows}`,
              background: i + 1 === todayDay ? EVENT_COLORS.today : EVENT_COLORS.panel,
            }}
          />
        ))}

        {events.map((event, i) => (
          <div
            key={event.id}
            className="relative z-10 py-[clamp(4px,0.9vh,10px)]"
            style={{ gridColumn: `${event.startDay} / span ${event.span}`, gridRow: i + 2 }}
          >
            <EventBanner event={event} />
          </div>
        ))}

        <div aria-hidden="true" className="h-[clamp(40px,10vh,100px)]" style={{ gridColumn: '1 / -1', gridRow: bodyRows + 1 }} />
      </div>
    </div>
  );
}
