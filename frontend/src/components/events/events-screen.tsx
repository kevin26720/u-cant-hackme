'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppHeader, AppSidebar, FIGMA, useShellUser, type NavKey } from '@/components/skill-tree/app-shell';
import { EventCalendarGrid } from './event-calendar-grid';
import { EventDetailView } from './event-detail-view';
import { EventListPanel } from './event-list-panel';
import { getEventDetail } from './event-detail-data';
import { EVENT_COLORS, MOCK_EVENTS, MONO_BOLD, TODAY_DAY } from './events-data';

/** /eventos — "Eventos" and "Eventos Selección" frames of PROTOTIPOS DE BAJA
 *  FIDELIDAD. Standalone like /mapa; runs on the mock data in events-data.ts
 *  and event-detail-data.ts for now. */
export function EventsScreen() {
  const router = useRouter();
  const { isAdmin, userInitial } = useShellUser();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selectedIndex = MOCK_EVENTS.findIndex((e) => e.id === selectedId);
  const selected = selectedIndex >= 0 ? MOCK_EVENTS[selectedIndex] : null;
  const detail = selected ? getEventDetail(selected, selectedIndex) : null;

  // The map screen owns ranking/admin as in-page views, so from here
  // everything except "eventos" itself and "recompensas" goes to /mapa.
  const navigate = (key: NavKey) => {
    if (key === 'recompensas') router.push('/recompensas');
    else if (key !== 'eventos') router.push('/mapa');
  };

  return (
    <div
      className="relative flex h-screen flex-col overflow-hidden"
      style={{ background: FIGMA.base, color: '#fff' }}
    >
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="eventos" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="flex min-w-0 flex-1 flex-col gap-[clamp(6px,1.2vh,14px)] px-[1.4vw] pb-3 pt-2">
          <h1
            className="shrink-0 text-[clamp(26px,3.33vw,64px)] leading-tight"
            style={{ ...MONO_BOLD, color: FIGMA.accent, textShadow: `0 4px 4px ${EVENT_COLORS.shadow}` }}
          >
            {detail ? detail.heading : 'CALENDARIO DE EVENTOS'}
          </h1>

          <div className="flex min-h-0 flex-1 gap-[1.2vw]">
            <EventListPanel events={MOCK_EVENTS} selectedId={selectedId} onSelect={setSelectedId} />
            {selected && detail ? (
              <EventDetailView key={selected.id} event={selected} detail={detail} />
            ) : (
              <EventCalendarGrid events={MOCK_EVENTS} todayDay={TODAY_DAY} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
