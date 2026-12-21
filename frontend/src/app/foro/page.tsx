import { CommunityScreen } from '@/components/community/community-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Foro' };

/** Standalone Foro feed — same chromeless setup as /mapa, /eventos, /ranking and /recompensas. */
export default function ForoPage() {
  return <CommunityScreen />;
}
