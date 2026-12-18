import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { notifyProgress } from '@/lib/progress-events';
import { useNow } from '@/lib/quito-time';
import type { CrateType, EventClaimResult } from '@/lib/types';
import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, MONO_BOLD } from './events-data';
import { buildEventDetail } from './event-detail-data';
import { EventConsole } from './event-console';
import { EventTasksPanel } from './event-tasks-panel';
import { ProgressBar } from './event-progress-bar';
import { EventCompleteOverlay } from './event-complete-overlay';
import { chestsOf } from './event-tasks';
import { useEventProgress } from './use-event-progress';

/** Replaces the calendar grid once an event is picked in the side list:
 *  hero banner + console + progress on the left, tasks on the right. The banner's clock ticks every
 *  second, in step with the real time (Quito). */
export function EventDetailView({ event }: { event: CalendarEvent }) {
  const now = useNow(1000);
  // The player's progress on the event's tasks: held by the server, only read (and claimed) from here.
  const { progress, setProgress } = useEventProgress(event.id, event.tasks.length > 0 && event.status !== 'upcoming');
  const detail = buildEventDetail(event, now, progress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finale, setFinale] = useState<{ points: number; chests: CrateType[] } | null>(null);

  async function claim(request: () => Promise<EventClaimResult>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await request();
      setProgress(result.progress);
      notifyProgress(); // points and chests changed: the rewards and ranking screens read them fresh
      // The last reward collected completes the event: the chest animation plays once, here.
      if (result.eventCompleted) {
        setFinale({ points: result.progress.pointsClaimed, chests: chestsOf(result.progress.tasks) });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo reclamar la recompensa.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex min-h-0 flex-1 gap-[clamp(8px,1.5vw,20px)] p-[clamp(4px,0.5vw,9px)]" style={{ background: EVENT_COLORS.panel }}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[clamp(8px,1.2vh,20px)]">
        <section
          aria-label="Cuenta regresiva del evento"
          className="relative h-[28%] shrink-0 overflow-hidden"
          style={{ background: '#9BE801', boxShadow: `0 4px 4px 0 ${EVENT_COLORS.shadow}` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={event.imageUrl}
            alt=""
            aria-hidden="true"
            className={`absolute inset-0 h-full w-full object-cover object-left ${event.imageDimmed ? 'opacity-90 grayscale-[0.6]' : ''}`}
          />
          <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.35)' }} />
          <div
            className="absolute left-[78%] top-1/2 w-[42%] -translate-x-1/2 -translate-y-1/2 text-center text-[clamp(20px,2.7vw,52px)] leading-snug text-white"
            style={MONO_BOLD}
          >
            <p>{detail.statusLine}</p>
            <p className="tabular-nums">{detail.statusValue}</p>
          </div>
        </section>

        <EventConsole title={detail.consoleTitle} description={detail.description} requirements={detail.requirements} />
        <ProgressBar value={detail.progress} />
      </div>

      <EventTasksPanel
        tasks={detail.tasks}
        busy={busy}
        error={error}
        onClaim={(index) => void claim(() => api.events.claim(event.id, index))}
        onClaimAll={() => void claim(() => api.events.claimAll(event.id))}
      />
      {finale && <EventCompleteOverlay title={event.title} points={finale.points} chests={finale.chests} onClose={() => setFinale(null)} />}
    </div>
  );
}
