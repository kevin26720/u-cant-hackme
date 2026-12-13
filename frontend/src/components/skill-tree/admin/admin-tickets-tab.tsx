'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LifeBuoy, RefreshCw, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { ticketCode, type TicketPriority, type TicketStatus, type TicketSummary } from '@/components/support/ticket-model';
import { TicketManageModal, type TicketPatch } from './ticket-manage-modal';
import { formatDate, PrioritySelect, StatusChip, TICKET_BLUE, TICKET_YELLOW } from './ticket-parts';

type StatusFilter = '' | TicketStatus;

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: '', label: 'todos' },
  { id: 'open', label: 'pendientes' },
  { id: 'closed', label: 'cerrados' },
];

const COLUMNS = ['#Cód.', 'Demandante', 'Asunto', 'Fecha de creación', 'Últ. actualización', 'A cargo', 'Estado', 'Prioridad', 'Acciones'];
const GRID = '56px minmax(110px,1fr) minmax(160px,1.6fr) 110px 110px minmax(110px,1fr) 100px 100px 110px';

/** Text the search box looks in. */
export function ticketMatches(t: TicketSummary, q: string): boolean {
  const needle = q.trim().toLowerCase().replace(/^#/, '');
  if (!needle) return true;
  return [String(t.number), t.requester, t.subject, t.assignee ?? ''].some((v) => v.toLowerCase().includes(needle));
}

/**
 * Support desk (admins only): every ticket players filed from the "reportar" points, with a search box, a state
 * filter, the priority classifier (alta / media / baja) and "Gestionar", which opens the ticket's modal.
 * Loaded from GET /admin/tickets; changes made in the modal update their row without reloading the list.
 */
export function AdminTicketsTab() {
  const [rows, setRows] = useState<TicketSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.tickets
      .list()
      .then((data) => {
        setRows(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'No se pudieron cargar los tickets'));
  }, []);

  useEffect(load, [load]);

  const patchRow = useCallback((id: string, patch: TicketPatch) => {
    setRows((cur) => cur && cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  async function changePriority(t: TicketSummary, priority: TicketPriority) {
    const before = t.priority;
    patchRow(t.id, { priority });
    setSavingId(t.id);
    setActionError(null);
    try {
      await api.admin.tickets.setPriority(t.id, priority);
    } catch (err) {
      patchRow(t.id, { priority: before });
      setActionError(err instanceof Error ? err.message : 'No se pudo cambiar la prioridad');
    } finally {
      setSavingId(null);
    }
  }

  const visible = useMemo(() => (rows ?? []).filter((t) => (!status || t.status === status) && ticketMatches(t, query)), [rows, status, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col font-terminal">
      <div className="mb-4 flex shrink-0 items-center gap-2">
        <LifeBuoy size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          soporte
        </h2>
        <span className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          ({visible.length}
          {rows && visible.length !== rows.length ? ` de ${rows.length}` : ''} tickets)
        </span>
        <button
          type="button"
          onClick={load}
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide"
          style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
        >
          <RefreshCw size={13} />
          actualizar
        </button>
      </div>

      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2" role="group" aria-label="filtros de tickets">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={status === f.id}
            onClick={() => setStatus(f.id)}
            className="px-2.5 py-1 text-[11px] font-semibold lowercase tracking-wide"
            style={{
              background: status === f.id ? 'var(--st-accent)' : 'transparent',
              color: status === f.id ? 'var(--st-bg-base)' : 'var(--st-text-secondary)',
              border: status === f.id ? 'none' : '1px solid var(--st-border)',
            }}
          >
            {f.label}
          </button>
        ))}
        <label
          className="ml-auto flex items-center gap-2 rounded-full px-3 py-1.5 text-xs"
          style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
        >
          <Search size={13} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar ticket"
            placeholder="buscar ticket…"
            className="w-56 bg-transparent lowercase text-[var(--st-text-primary)] placeholder:text-[var(--st-text-secondary)] focus:outline-none"
          />
        </label>
      </div>

      {(loadError || actionError) && (
        <p role="alert" className="mb-3 text-xs lowercase" style={{ color: '#ef4444' }}>
          {loadError ?? actionError}
        </p>
      )}

      {rows === null && !loadError ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          {rows && rows.length > 0 ? 'ningún ticket coincide con la búsqueda.' : 'no hay tickets todavía.'}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto" role="table" aria-label="Lista de tickets">
          <div className="min-w-[960px]">
            <div role="row" className="sticky top-0 z-[1] grid items-center text-center text-[11px] font-bold" style={{ gridTemplateColumns: GRID, background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}>
              {COLUMNS.map((c) => (
                <div key={c} role="columnheader" className="px-2 py-2">
                  {c}
                </div>
              ))}
            </div>
            {visible.map((t) => (
              <div
                key={t.id}
                role="row"
                className="grid items-center border-b text-center text-xs"
                style={{ gridTemplateColumns: GRID, borderColor: 'var(--st-border)', background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' }}
              >
                <div role="cell" className="px-2 py-2.5 font-semibold">{ticketCode(t.number)}</div>
                <div role="cell" className="truncate px-2 py-2.5" title={t.requester}>{t.requester}</div>
                <div role="cell" className="truncate px-2 py-2.5 text-left" title={t.subject}>
                  {t.notesCount > 0 && (
                    <span
                      className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
                      style={{ background: TICKET_YELLOW }}
                      title={`${t.notesCount} nota(s) interna(s)`}
                      aria-label={`${t.notesCount} notas internas`}
                    />
                  )}
                  {t.subject}
                </div>
                <div role="cell" className="px-2 py-2.5">{formatDate(t.createdAt)}</div>
                <div role="cell" className="px-2 py-2.5">{formatDate(t.updatedAt)}</div>
                <div role="cell" className="truncate px-2 py-2.5" title={t.assignee ?? ''}>
                  {t.assignee ?? <span style={{ color: 'var(--st-text-secondary)' }}>sin asignar</span>}
                </div>
                <div role="cell" className="px-2 py-2.5"><StatusChip status={t.status} /></div>
                <div role="cell" className="px-2 py-2.5">
                  <PrioritySelect
                    label={`Prioridad del ticket ${ticketCode(t.number)}`}
                    value={t.priority}
                    disabled={savingId === t.id}
                    onChange={(p) => void changePriority(t, p)}
                  />
                </div>
                <div role="cell" className="px-2 py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpenId(t.id)}
                    aria-label={`Gestionar ticket ${ticketCode(t.number)}`}
                    className="rounded-md px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
                    style={{ background: TICKET_BLUE }}
                  >
                    Gestionar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {openId && <TicketManageModal ticketId={openId} onPatch={patchRow} onClose={() => setOpenId(null)} />}
    </div>
  );
}
