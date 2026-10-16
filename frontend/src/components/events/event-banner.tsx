import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, EVENT_TEXT, MONO_BOLD } from './events-data';

/**
 * Horizontal event card. The caller decides how many columns it spans (CSS
 * grid); this only paints the card. Active = lime base + 35% black scrim over
 * the artwork; locked = same artwork under a 15% white veil, with the extra
 * "(bloqueado)" line. Both carry the frame's 0 4px 4px #0147ad shadow.
 */
export function EventBanner({ event }: { event: CalendarEvent }) {
  const locked = Boolean(event.isLocked) && !event.isActive;

  return (
    <article
      aria-label={locked ? `${event.title} (bloqueado)` : event.title}
      className="relative h-[clamp(84px,11.7vh,126px)] overflow-hidden"
      style={{
        background: locked ? 'rgba(255,255,255,0.15)' : '#9BE801',
        boxShadow: `0 4px 4px 0 ${EVENT_COLORS.shadow}`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={event.imageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
      <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.35)' }} />

      <div
        className={`absolute left-[71%] top-1/2 w-[50%] -translate-x-1/2 -translate-y-1/2 text-center text-white ${EVENT_TEXT}`}
        style={MONO_BOLD}
      >
        <p>{event.title}</p>
        <p>{event.dateLabel}</p>
        {locked && <p>(bloqueado)</p>}
      </div>
    </article>
  );
}
