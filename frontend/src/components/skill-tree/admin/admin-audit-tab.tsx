'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { withAlpha } from '@/lib/skill-tree-theme';
import { AUDIT_MODULES, actionLabel, moduleOf, outcomeOf } from './audit-labels';

/** Distinctive colour of everything an admin did (rows, chip and filter). */
const ADMIN_COLOR = '#f59e0b';

/** One row of GET /admin/audit (the latest 100 actions). */
export interface AuditRow {
  id: string;
  timestamp: string;
  action: string;
  user_id?: string | null;
  user?: { email: string } | null;
  nickname?: string;
  actor_role?: string | null;
  module?: string | null;
  status?: number | null;
  metadata?: unknown;
}

/** The metadata of an entry as one short line ("" when there is none). */
export function metadataText(metadata: unknown): string {
  if (metadata === null || metadata === undefined || metadata === '') return '';
  const text = typeof metadata === 'string' ? metadata : JSON.stringify(metadata);
  return text === '{}' || text === 'null' ? '' : text;
}

/** Record of the actions the platform logged (GET /admin/audit): when, who, what and the details. */
export function AdminAuditTab() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [module, setModule] = useState('');
  const [onlyAdmins, setOnlyAdmins] = useState(false);

  const load = useCallback(() => {
    api.admin
      .auditLogs({ module: module || undefined, role: onlyAdmins ? 'staff' : undefined, limit: 200 })
      .then((data) => {
        setRows(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo cargar la auditoría'));
  }, [module, onlyAdmins]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto font-terminal">
      <div className="mb-4 flex items-center gap-2">
        <FileText size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          auditoría
        </h2>
        <span className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          ({rows?.length ?? 0} acciones)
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

      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="filtros de auditoría">
        {[{ id: '', label: 'todo' }, ...AUDIT_MODULES].map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={module === m.id}
            onClick={() => setModule(m.id)}
            className="px-2.5 py-1 text-[11px] font-semibold lowercase tracking-wide"
            style={{
              background: module === m.id ? 'var(--st-accent)' : 'transparent',
              color: module === m.id ? 'var(--st-bg-base)' : 'var(--st-text-secondary)',
              border: module === m.id ? 'none' : '1px solid var(--st-border)',
            }}
          >
            {m.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={onlyAdmins}
          onClick={() => setOnlyAdmins((v) => !v)}
          className="ml-auto px-2.5 py-1 text-[11px] font-semibold lowercase tracking-wide"
          style={{
            background: onlyAdmins ? ADMIN_COLOR : 'transparent',
            color: onlyAdmins ? '#fff' : ADMIN_COLOR,
            border: `1px solid ${ADMIN_COLOR}`,
          }}
        >
          solo personal
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-3 text-xs lowercase" style={{ color: '#ef4444' }}>
          {error}
        </p>
      )}

      {rows === null && !error ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : rows && rows.length === 0 ? (
        <p className="py-10 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          aún no hay acciones registradas.
        </p>
      ) : (
        <div className="space-y-2">
          {rows?.map((r) => {
            const isAdmin = r.actor_role === 'admin' || r.actor_role === 'moderador';
            const outcome = outcomeOf(r.status);
            return (
              <div
                key={r.id}
                data-admin={isAdmin ? 'true' : undefined}
                className="border px-4 py-2.5"
                style={{
                  borderColor: isAdmin ? withAlpha(ADMIN_COLOR, 0.55) : 'var(--st-border)',
                  borderLeft: isAdmin ? `3px solid ${ADMIN_COLOR}` : undefined,
                  background: isAdmin ? withAlpha(ADMIN_COLOR, 0.07) : 'var(--st-bg-base)',
                }}
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--st-text-secondary)' }}>
                    {moduleOf(r)}
                  </span>
                  <span className="text-sm font-semibold" style={{ color: 'var(--st-accent)' }}>
                    {actionLabel(r.action)}
                  </span>
                  <span className="truncate text-xs" style={{ color: 'var(--st-text-primary)' }}>
                    {r.nickname || r.user?.email || r.user_id || '—'}
                  </span>
                  {isAdmin && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                      style={{ background: ADMIN_COLOR, color: '#fff' }}
                    >
                      {r.actor_role === 'moderador' ? 'mod' : 'admin'}
                    </span>
                  )}
                  {outcome !== 'ok' && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide"
                      style={{ background: withAlpha('#ef4444', 0.15), color: '#ef4444' }}
                    >
                      {outcome === 'denied' ? 'denegado' : 'falló'}
                    </span>
                  )}
                  <span className="ml-auto text-xs" style={{ color: 'var(--st-text-secondary)' }}>
                    {new Date(r.timestamp).toLocaleString()}
                  </span>
                </div>
                {metadataText(r.metadata) && (
                  <p className="mt-1 break-all text-xs" style={{ color: 'var(--st-text-secondary)' }}>
                    {metadataText(r.metadata)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
