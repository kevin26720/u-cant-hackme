'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus, Trash2, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { EventItem, EventTaskConfig } from '@/lib/types';
import { BRANCH_INFO } from '../data';
import { DEFAULT_BANNER_ID, EVENT_BANNERS } from '@/components/events/event-banners';
import { formatQuitoFull, quitoInputToIso } from '@/lib/quito-time';
import {
  MAX_POINTS,
  MAX_REQUIRED,
  TASK_CATEGORIES,
  TASK_REWARDS,
  TASK_SOURCES,
  defaultTasks,
} from '@/components/events/event-tasks';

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
  const [banner, setBanner] = useState(DEFAULT_BANNER_ID);
  const [tasks, setTasks] = useState<EventTaskConfig[]>(defaultTasks);

  function patchTask(i: number, patch: Partial<EventTaskConfig>) {
    setTasks((prev) => prev.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  }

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
    // The date fields carry no zone: they are read as Quito time (the calendar's), not the browser's.
    const starts = quitoInputToIso(startsAt);
    const ends = endsAt ? quitoInputToIso(endsAt) : undefined;
    if (!starts || ends === null) {
      setError('la fecha no es válida.');
      return;
    }
    if (ends && Date.parse(ends) <= Date.parse(starts)) {
      setError('el fin debe ser posterior al inicio.');
      return;
    }
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (!Number.isInteger(t.required) || t.required < 1 || t.required > MAX_REQUIRED) {
        setError(`tarea ${i + 1}: los retos requeridos van de 1 a ${MAX_REQUIRED}.`);
        return;
      }
      if (!Number.isInteger(t.points) || t.points < 0 || t.points > MAX_POINTS) {
        setError(`tarea ${i + 1}: los puntos van de 0 a ${MAX_POINTS}.`);
        return;
      }
    }
    setCreating(true);
    setError(null);
    try {
      await api.events.create({
        title: title.trim(),
        description: description.trim() || undefined,
        category: category || undefined,
        starts_at: starts,
        ends_at: ends,
        banner,
        tasks,
      });
      setTitle('');
      setDescription('');
      setCategory('');
      setStartsAt('');
      setEndsAt('');
      setBanner(DEFAULT_BANNER_ID);
      setTasks(defaultTasks());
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
          <p className="text-[11px] lowercase sm:col-span-2" style={{ color: 'var(--st-text-secondary)' }}>
            las fechas se guardan en hora de Quito, Ecuador (UTC-5), la misma del calendario de eventos.
          </p>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
              banner del evento
            </legend>
            <div role="radiogroup" aria-label="banner del evento" className="grid gap-2 sm:grid-cols-3">
              {EVENT_BANNERS.map((b) => {
                const selected = banner === b.id;
                return (
                  <label
                    key={b.id}
                    className="flex cursor-pointer flex-col gap-1.5 border p-1.5 transition-colors focus-within:ring-2 focus-within:ring-[var(--st-accent)]"
                    style={{
                      borderColor: selected ? 'var(--st-accent)' : 'var(--st-border)',
                      background: selected ? 'rgba(155, 232, 1, 0.08)' : 'var(--st-bg-base)',
                    }}
                  >
                    <input
                      type="radio"
                      name="event-banner"
                      value={b.id}
                      checked={selected}
                      onChange={() => setBanner(b.id)}
                      className="sr-only"
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={b.live}
                      alt=""
                      aria-hidden="true"
                      className={`h-14 w-full object-cover ${b.position === 'left' ? 'object-left' : 'object-center'}`}
                    />
                    <span className="flex items-baseline justify-between gap-2 text-xs lowercase">
                      <span className="font-semibold" style={{ color: selected ? 'var(--st-accent)' : 'var(--st-text-primary)' }}>
                        {b.label}
                      </span>
                      <span className="truncate text-[10px]" style={{ color: 'var(--st-text-secondary)' }}>{b.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
              tareas del evento (3, resolver retos)
            </legend>
            <p className="mb-2 text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)' }}>
              todos los jugadores participan solos. los retos solo cuentan mientras el evento está en curso; el jugador reclama cada recompensa
              (puntos + cofre) antes de que termine.
            </p>
            <div className="grid gap-2 lg:grid-cols-3">
              {tasks.map((t, i) => (
                <div
                  key={i}
                  role="group"
                  aria-label={`tarea ${i + 1}`}
                  className="flex flex-col gap-2 border p-2.5 text-xs lowercase"
                  style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)', color: 'var(--st-text-secondary)' }}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--st-accent)' }}>tarea {i + 1}</p>
                  <label className="flex flex-col gap-1">
                    retos requeridos
                    <input
                      type="number"
                      value={t.required}
                      onChange={(e) => patchTask(i, { required: Number(e.target.value) })}
                      className="px-2 py-1.5 text-sm outline-none"
                      style={inputStyle}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    categoría del reto
                    <select
                      value={t.category}
                      onChange={(e) => patchTask(i, { category: e.target.value as EventTaskConfig['category'] })}
                      className="px-2 py-1.5 text-sm outline-none"
                      style={inputStyle}
                    >
                      {TASK_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    origen del reto
                    <select
                      value={t.source}
                      onChange={(e) => patchTask(i, { source: e.target.value as EventTaskConfig['source'] })}
                      className="px-2 py-1.5 text-sm outline-none"
                      style={inputStyle}
                    >
                      {TASK_SOURCES.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    puntos
                    <input
                      type="number"
                      value={t.points}
                      onChange={(e) => patchTask(i, { points: Number(e.target.value) })}
                      className="px-2 py-1.5 text-sm outline-none"
                      style={inputStyle}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    recompensa de cofre
                    <select
                      value={t.reward}
                      onChange={(e) => patchTask(i, { reward: e.target.value as EventTaskConfig['reward'] })}
                      className="px-2 py-1.5 text-sm outline-none"
                      style={inputStyle}
                    >
                      {TASK_REWARDS.map((r) => (
                        <option key={r.id} value={r.id}>{r.label} ({r.detail})</option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </div>
          </fieldset>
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
                      {formatQuitoFull(Date.parse(ev.starts_at))}
                      {ev.ends_at ? ` → ${formatQuitoFull(Date.parse(ev.ends_at))}` : ''} · quito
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
