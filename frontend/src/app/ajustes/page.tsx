import { SettingsScreen } from '@/components/settings/settings-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Ajustes' };

/** User settings (Phase 9B) — same chromeless setup as /ranking; needs a session (middleware). */
export default function SettingsPage() {
  return <SettingsScreen />;
}
