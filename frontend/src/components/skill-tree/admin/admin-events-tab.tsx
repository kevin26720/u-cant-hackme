'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus, Trash2, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { EventItem } from '@/lib/types';
import { BRANCH_INFO } from '../data';
import { withAlpha } from '@/lib/skill-tree-theme';

const inputStyle = {
  border: '1px solid var(--st-border)',
  background: 'var(--st-bg-base)',
  color: 'var(--st-text-primary)',
} as const;

export function AdminEventsTab() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');

  function load() {
    api.events.list().then((data) => {
      setEvents(data);
      setLoading(false);
    });
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startsAt) return;
    setCreating(true);
    setError(null);
    try {
      await api.events.create({
        title: title.trim(),
        description: description.trim() || undefined,
        category: category || undefined,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: endsAt ? new Date(endsAt).toISOString() : undefined,
      });
      setTitle('');
      setDescription('');
      setCategory('');
      setStartsAt('');
      setEndsAt('');
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'no se pudo crear el evento.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRemove(id: string) {
    setRemovingId(id);
    try {
      await api.events.remove(id);
      load();
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto font-terminal">
      <div>
        <div className="mb-3 flex items-center gap-2">
          <CalendarPlus size={18} style={{ color: 'var(--st-accent)' }} />
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
            nuevo evento
          </h2>
        </div>
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="título del evento"
            required
            className="px-3 py-2 text-sm outline-none sm:col-span-2"
            style={inputStyle}
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="descripción (opcional)"
            className="min-h-16 px-3 py-2 text-sm outline-none sm:col-span-2"
            style={inputStyle}
          />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle}>
            <option value="">sin categoría</option>
            {Object.values(BRANCH_INFO).map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
          <div />
          <label className="flex flex-col gap-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
            inicio
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
              className="px-3 py-2 text-sm outline-none"
              style={inputStyle}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
            fin (opcional)
            <input
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className="px-3 py-2 text-sm outline-none"
              style={inputStyle}
            />
          </label>
          <button
            type="submit"
            disabled={creating}
            className="flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold lowercase tracking-wide disabled:cursor-wait disabled:opacity-60 sm:col-span-2"
            style={{ background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />}
            {creating ? 'creando…' : 'crear evento'}
          </button>
          {error && <p className="text-xs lowercase sm:col-span-2" style={{ color: 'var(--st-color-critical)' }}>{error}</p>}
        </form>
      </div>

      <div className="border-t pt-4" style={{ borderColor: 'var(--st-border)' }}>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--st-text-secondary)' }}>
          eventos activos ({events.length})
        </h3>
        {loading ? (
          <div className="h-12 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
        ) : events.length === 0 ? (
          <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>todavía no hay eventos creados.</p>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => {
              const branchColor = ev.category && BRANCH_INFO[ev.category as keyof typeof BRANCH_INFO]
                ? BRANCH_INFO[ev.category as keyof typeof BRANCH_INFO].color
                : 'var(--st-accent)';
              return (
                <div key={ev.id} className="flex items-center justify-between gap-3 border px-4 py-3" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }}>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                      {ev.category && (
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: branchColor }} aria-hidden="true" />
                      )}
                      {ev.title}
                    </p>
                    <p className="mt-0.5 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                      {new Date(ev.starts_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(ev.id)}
                    disabled={removingId === ev.id}
                    aria-label="eliminar evento"
                    className="shrink-0 p-1.5 disabled:cursor-wait disabled:opacity-60"
                    style={{ color: 'var(--st-color-critical)' }}
                  >
                    {removingId === ev.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
