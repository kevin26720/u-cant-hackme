'use client';

import { useState } from 'react';
import { UserCog, CalendarPlus, UploadCloud, ListChecks } from 'lucide-react';
import { GlowCard } from '@/components/ui/glow-card';
import { AdminUsersTab } from './admin-users-tab';
import { AdminEventsTab } from './admin-events-tab';
import { AdminUploadTab } from './admin-upload-tab';
import { AdminTemplatesTab } from './admin-templates-tab';

const TABS = [
  { id: 'usuarios', label: 'usuarios', icon: UserCog },
  { id: 'eventos', label: 'eventos', icon: CalendarPlus },
  { id: 'retos', label: 'retos', icon: ListChecks },
  { id: 'subir-reto', label: 'subir reto', icon: UploadCloud },
] as const;

type TabId = (typeof TABS)[number]['id'];

/** Admin-only surface — same GlowCard shell every other tab uses. Scope is
 *  deliberately narrow (users, events, challenges and their upload), not a port of the
 *  full old dashboard's admin section (templates/instances/audit). */
export function AdminView() {
  const [tab, setTab] = useState<TabId>('usuarios');

  return (
    <GlowCard className="!rounded-none flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-2">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 font-terminal text-xs font-semibold lowercase tracking-wide transition-colors duration-200"
              style={{
                background: active ? 'var(--st-accent)' : 'transparent',
                color: active ? 'var(--st-bg-base)' : 'var(--st-text-secondary)',
                border: active ? 'none' : '1px solid var(--st-border)',
              }}
            >
              <t.icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'usuarios' && <AdminUsersTab />}
      {tab === 'eventos' && <AdminEventsTab />}
      {tab === 'retos' && <AdminTemplatesTab />}
      {tab === 'subir-reto' && <AdminUploadTab />}
    </GlowCard>
  );
}
