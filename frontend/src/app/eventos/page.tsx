import { EventsScreen } from '@/components/events/events-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Eventos' };

/** Standalone calendar screen — same chromeless setup as /mapa. */
export default function EventosPage() {
  return <EventsScreen />;
}
