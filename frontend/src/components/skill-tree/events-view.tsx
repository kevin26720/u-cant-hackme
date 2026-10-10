'use client';

import { useEffect, useMemo, useState } from 'react';
import { Calendar, Search, LayoutGrid, List, Clock } from 'lucide-react';
import { GlowCard } from '@/components/ui/glow-card';
import { api } from '@/lib/api';
import type { EventItem } from '@/lib/types';
import { BRANCH_INFO } from './data';
import { withAlpha } from '@/lib/skill-tree-theme';

/** "Eventos disponibles" — same shell as the reference mockup (search +
 *  list/grid toggle), now backed by the real /events endpoint instead of a
 *  static empty state. Admins create these from the admin panel's
 *  "eventos" tab. */
export function EventsView() {
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [query, setQuery] = useState('');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.events.list().then((data) => {
      setEvents(data);
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) => ev.title.toLowerCase().includes(q));
  }, [events, query]);

  return (
    <GlowCard className="!rounded-none flex min-h-0 flex-1 flex-col font-terminal">
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
          <Calendar size={18} style={{ color: 'var(--st-accent)' }} />
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
            eventos disponibles
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
            style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
          >
            <Search size={13} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="buscar evento..."
              className="w-40 bg-transparent font-terminal text-xs lowercase tracking-wide outline-none placeholder:opacity-60"
              style={{ color: 'var(--st-text-primary)' }}
            />
          </div>

          <div className="flex items-center gap-1 text-[10px] uppercase tracking-widest" style={{ color: 'var(--st-text-secondary)' }}>
            <span>vista:</span>
            <button
              type="button"
              onClick={() => setLayout('list')}
              aria-label="vista lista"
              className="rounded p-1 transition-colors"
              style={{ background: layout === 'list' ? 'var(--st-bg-base)' : 'transparent', color: layout === 'list' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
            >
              <List size={14} />
            </button>
            <button
              type="button"
              onClick={() => setLayout('grid')}
              aria-label="vista grid"
              className="rounded p-1 transition-colors"
              style={{ background: layout === 'grid' ? 'var(--st-bg-base)' : 'transparent', color: layout === 'grid' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
            >
              <LayoutGrid size={14} />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 border border-dashed p-16 text-center" style={{ borderColor: 'var(--st-border)' }}>
          <Calendar size={32} style={{ color: 'var(--st-text-secondary)', opacity: 0.4 }} />
          <p className="text-xs lowercase tracking-wide" style={{ color: 'var(--st-text-secondary)' }}>
            {events.length === 0 ? 'todavía no hay eventos programados.' : 'sin coincidencias.'}
          </p>
          {events.length === 0 && (
            <p className="text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)', opacity: 0.6 }}>
              vuelve pronto — acá aparecerán los CTF en vivo y competencias por tiempo limitado.
            </p>
          )}
        </div>
      ) : (
        <div className={layout === 'grid' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'space-y-2'}>
          {filtered.map((ev) => {
            const branch = ev.category && ev.category in BRANCH_INFO ? BRANCH_INFO[ev.category as keyof typeof BRANCH_INFO] : null;
            const upcoming = new Date(ev.starts_at).getTime() > Date.now();
            return (
              <div
                key={ev.id}
                className="border px-4 py-3"
                style={{ borderColor: branch ? withAlpha(branch.color, 0.35) : 'var(--st-border)', background: 'var(--st-bg-base)' }}
              >
                <div className="flex items-center gap-2">
                  {branch && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: branch.color }} aria-hidden="true" />}
                  <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>{ev.title}</p>
                  {upcoming && (
                    <span className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide" style={{ background: withAlpha('#6dff3c', 0.12), color: 'var(--st-accent)' }}>
                      próximo
                    </span>
                  )}
                </div>
                {ev.description && (
                  <p className="mt-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>{ev.description}</p>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                  <Clock size={12} />
                  {new Date(ev.starts_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </GlowCard>
  );
}
