import { SkillTreeScreen } from '@/components/skill-tree';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Retos' };

/**
 * Standalone skill-tree screen — deliberately decoupled from the backend
 * (no auth wrapper, no dashboard shell), matching the reference design's
 * chromeless look. Runs entirely on the fixture data in
 * `components/skill-tree/data.ts`.
 */
export default function MapaPage() {
  return <SkillTreeScreen />;
}
