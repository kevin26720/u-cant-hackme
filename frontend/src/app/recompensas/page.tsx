import { RewardsScreen } from '@/components/rewards/rewards-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Recompensas' };

/** Standalone rewards screen — same chromeless setup as /mapa and /eventos. */
export default function RecompensasPage() {
  return <RewardsScreen />;
}
