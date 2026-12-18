'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import { TutorialHelp } from '@/components/tutorial/tutorial-help';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { quitoWeek, useNow } from '@/lib/quito-time';
import type { EventItem } from '@/lib/types';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { EventCalendarGrid } from './event-calendar-grid';
import { EventDetailView } from './event-detail-view';
import { EventListPanel } from './event-list-panel';
import { placeInWeek, toCalendarEvents } from './events-calendar';
import { ReportButton } from '@/components/support/report-button';

/** How often the screen asks the platform for the events again (new ones appear without a reload). */
const REFRESH_MS = 60_000;
/** How often the clock is re-read: enough to change the "today" column and every status at midnight. */
const CLOCK_MS = 30_000;

type Load = 'loading' | 'ready' | 'error';

/** /eventos — "Eventos" and "Eventos Selección" frames of PROTOTIPOS DE BAJA FIDELIDAD. Standalone like
 *  /mapa. Shows the active events of `GET /events` on the current week (Monday to Sunday, Quito time,
 *  America/Guayaquil) and, when one is picked in the side list, its detail. With no events it shows the
 *  same calendar, empty. */
export function EventsScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<EventItem[]>([]);
  const [load, setLoad] = useState<Load>('loading');
  const now = useNow(CLOCK_MS);

  const fetchEvents = useCallback(async () => {
    try {
      setItems(await api.events.list());
      setLoad('ready');
    } catch {
      // Keep what is on screen on a failed refresh; only the very first load shows the error.
      setLoad((prev) => (prev === 'ready' ? prev : 'error'));
    }
  }, []);

  useEffect(() => {
    void fetchEvents();
    const id = setInterval(() => void fetchEvents(), REFRESH_MS);
    return () => clearInterval(id);
  }, [fetchEvents]);

  const week = useMemo(() => (now === null ? null : quitoWeek(now)), [now]);
  const events = useMemo(() => (now === null ? [] : toCalendarEvents(items, now)), [items, now]);
  const placed = useMemo(() => (week ? placeInWeek(events, week) : []), [events, week]);

  // An event that disappears (an admin removed it) closes its detail instead of leaving a blank screen.
  const selected = events.find((e) => e.id === selectedId) ?? null;

  let emptyMessage: string | null = null;
  if (placed.length === 0) {
    if (load === 'loading' || now === null) emptyMessage = 'cargando eventos…';
    else if (load === 'error') emptyMessage = 'no se pudieron cargar los eventos';
    else emptyMessage = events.length === 0 ? 'no hay eventos por ahora' : 'no hay eventos esta semana';
  }
  const listNote = load === 'error' ? 'sin conexión con los eventos' : load === 'loading' ? 'cargando…' : 'sin eventos';

  const navigate = useShellNavigate('eventos');

  return (
    <div
      className="relative flex h-screen flex-col overflow-hidden"
      style={{ background: FIGMA.base, color: '#fff' }}
    >
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="eventos" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale flex min-w-0 flex-1 flex-col gap-[clamp(6px,1.2vh,14px)] px-[1.4vw] pb-3 pt-2">
          <div className="flex shrink-0 items-end justify-between gap-4">
            <div className="flex min-w-0 items-center gap-[0.8vw]">
              <ModuleTitle>
                {selected ? selected.title.toUpperCase() : 'CALENDARIO DE EVENTOS'}
              </ModuleTitle>
              <TutorialHelp topics={['eventos']} />
            </div>
            {/* One general point for the whole module (the open event, if any, travels as context). */}
            <ReportButton
              scaled
              className="mb-2 shrink-0"
              context={{ module: 'eventos', moduleLabel: 'Eventos', refId: selected?.id, refLabel: selected?.title }}
            />
          </div>

          <div className="flex min-h-0 flex-1 gap-[1.2vw]">
            <EventListPanel events={events} selectedId={selected?.id ?? null} onSelect={setSelectedId} emptyNote={listNote} />
            {selected ? (
              <EventDetailView key={selected.id} event={selected} />
            ) : (
              <EventCalendarGrid week={week} events={placed} emptyMessage={emptyMessage} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
