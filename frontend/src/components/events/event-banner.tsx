import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, EVENT_TEXT, MONO_BOLD } from './events-data';

const STATUS_NOTE = { upcoming: '(bloqueado)', ended: '(finalizado)' } as const;

/**
 * Horizontal event card. The caller decides how many columns it spans (CSS grid); this only paints the
 * card. Live = lime base + 35% black scrim over the artwork; an event that has not started ("bloqueado")
 * or is over ("finalizado") = the same artwork under a 15% white veil, with that extra line. Both carry
 * the frame's 0 4px 4px #0147ad shadow.
 *
 * The text block sits in the right part of a wide banner (as in the design); in a one- or two-day banner
 * there is no room for that, so it is centred and uses the whole width.
 */
export function EventBanner({ event, span }: { event: CalendarEvent; span: number }) {
  const live = event.status === 'live';
  const note = event.status === 'live' ? null : STATUS_NOTE[event.status];
  const wide = span >= 3;

  return (
    <article
      aria-label={note ? `${event.title} ${note}` : event.title}
      className="relative h-[clamp(108px,14vh,170px)] overflow-hidden"
      style={{
        background: live ? '#9BE801' : 'rgba(255,255,255,0.15)',
        boxShadow: `0 4px 4px 0 ${EVENT_COLORS.shadow}`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={event.imageUrl}
        alt=""
        aria-hidden="true"
        className={`absolute inset-0 h-full w-full object-cover ${event.imagePosition === 'left' ? 'object-left' : 'object-center'} ${
          event.imageDimmed ? 'opacity-90 grayscale-[0.6]' : ''
        }`}
      />
      <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.35)' }} />

      <div
        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 break-words text-center text-white ${EVENT_TEXT} ${
          wide ? 'left-[71%] w-[50%]' : 'left-1/2 w-[92%]'
        }`}
        style={MONO_BOLD}
      >
        <p className="line-clamp-2">{event.title}</p>
        <p className="text-[0.85em]">{event.dateLabel}</p>
        {note && <p className="text-[0.85em]">{note}</p>}
      </div>
    </article>
  );
}
