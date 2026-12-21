import { RankingScreen } from '@/components/ranking/ranking-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Ranking' };

/** Standalone leaderboard screen — same chromeless setup as /mapa, /eventos and /recompensas. */
export default function RankingPage() {
  return <RankingScreen />;
}
