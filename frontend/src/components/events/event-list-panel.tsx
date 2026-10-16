import { FIGMA } from '@/components/skill-tree/app-shell';
import type { CalendarEvent } from './events-data';
import { EVENT_COLORS, EVENT_TEXT, MONO_BOLD } from './events-data';

const CARD = 'flex h-[clamp(60px,12.9vh,140px)] shrink-0 items-center justify-center px-3 text-center transition-colors';

const ACTIVE_STYLE = { ...MONO_BOLD, background: FIGMA.accent, color: FIGMA.base };
const IDLE_STYLE = { ...MONO_BOLD, background: EVENT_COLORS.panel, color: EVENT_COLORS.muted };

/** Left column: the "CALENDARIO DE EVENTOS" card (back to the week grid)
 *  followed by one card per event. Exactly one card is lime — the calendar
 *  card while no event is open, otherwise the selected event. */
export function EventListPanel({
  events,
  selectedId,
  onSelect,
}: {
  events: CalendarEvent[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <div className="flex min-h-0 w-[14.2%] min-w-[150px] shrink-0 flex-col gap-[clamp(6px,1.1vh,12px)] overflow-y-auto">
      {/* Empty strip above the header card — aligns it with the day headers. */}
      <div className="h-[clamp(20px,3.5vh,38px)] shrink-0" style={{ background: EVENT_COLORS.panel }} aria-hidden="true" />

      <button
        type="button"
        aria-pressed={selectedId === null}
        onClick={() => onSelect(null)}
        className={`${CARD} ${EVENT_TEXT} ${selectedId === null ? '' : 'hover:brightness-125'}`}
        style={selectedId === null ? ACTIVE_STYLE : IDLE_STYLE}
      >
        CALENDARIO DE EVENTOS
      </button>

      {events.map((event, i) => {
        const active = event.id === selectedId;
        return (
          <button
            key={event.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(event.id)}
            className={`${CARD} ${EVENT_TEXT} ${active ? '' : 'hover:brightness-125'}`}
            style={active ? ACTIVE_STYLE : IDLE_STYLE}
          >
            TITULO EVENTO {i + 1}
          </button>
        );
      })}
    </div>
  );
}
