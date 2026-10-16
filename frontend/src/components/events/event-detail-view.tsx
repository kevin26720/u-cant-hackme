import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, MONO_BOLD } from './events-data';
import type { EventDetail } from './event-detail-data';
import { EventConsole } from './event-console';
import { EventTasksPanel } from './event-tasks-panel';
import { ProgressBar } from './event-progress-bar';

/** Replaces the calendar grid once an event is picked in the side list:
 *  hero banner + console + progress on the left, tasks on the right. */
export function EventDetailView({ event, detail }: { event: CalendarEvent; detail: EventDetail }) {
  return (
    <div className="flex min-h-0 flex-1 gap-[clamp(8px,1.5vw,20px)] p-[clamp(4px,0.5vw,9px)]" style={{ background: EVENT_COLORS.panel }}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[clamp(8px,1.2vh,20px)]">
        <section
          aria-label="Cuenta regresiva del evento"
          className="relative h-[28%] shrink-0 overflow-hidden"
          style={{ background: '#9BE801', boxShadow: `0 4px 4px 0 ${EVENT_COLORS.shadow}` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={event.imageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover object-left" />
          <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.35)' }} />
          <div
            className="absolute left-[81%] top-1/2 w-[38%] -translate-x-1/2 -translate-y-1/2 text-center text-[clamp(13px,1.67vw,32px)] leading-tight text-white"
            style={MONO_BOLD}
          >
            <p>El evento terminará en:</p>
            <p>{detail.endsInLabel}</p>
          </div>
        </section>

        <EventConsole title={detail.consoleTitle} description={detail.description} requirements={detail.requirements} />
        <ProgressBar value={detail.progress} />
      </div>

      <EventTasksPanel tasks={detail.tasks} />
    </div>
  );
}
