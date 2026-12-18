'use client';

import { useCallback, useEffect, useState } from 'react';
import { Boxes, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { withAlpha } from '@/lib/skill-tree-theme';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/** What GET /admin/instances returns for each running lab (the parts this tab shows). */
export interface AdminInstance {
  id: string;
  user_id: string;
  template_id: string;
  vpn_ip: string | null;
  status: string;
  expires_at: string;
  user?: { email: string } | null;
  template?: { name: string } | null;
}

/** What the destroy warning modal says: its title and its body. */
export const destroyTitle = (i: Pick<AdminInstance, 'user' | 'template' | 'user_id' | 'template_id'>): string =>
  `¿Destruir la instancia de «${i.template?.name ?? i.template_id}» de ${i.user?.email ?? i.user_id}?`;
export const DESTROY_DETAIL = 'El jugador pierde su laboratorio en ejecución.';
export const destroyConfirmText = (i: Pick<AdminInstance, 'user' | 'template' | 'user_id' | 'template_id'>): string =>
  `${destroyTitle(i)} ${DESTROY_DETAIL}`;

/**
 * Running labs of every player (GET /admin/instances) with a button to force-destroy one
 * (DELETE /admin/instances/{id}); read again every 15 s and with the refresh button.
 */
export function AdminInstancesTab() {
  const [items, setItems] = useState<AdminInstance[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The instance the warning modal is about (null: closed).
  const [pending, setPending] = useState<AdminInstance | null>(null);

  const load = useCallback(() => {
    api.admin
      .instances()
      .then((data) => {
        setItems(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudieron cargar las instancias'));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  async function destroy(i: AdminInstance) {
    if (busy) return;
    setBusy(i.id);
    try {
      await api.admin.destroyInstance(i.id);
      setError(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo destruir la instancia');
    } finally {
      setBusy(null);
      setPending(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto font-terminal">
      <div className="mb-4 flex items-center gap-2">
        <Boxes size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          instancias
        </h2>
        <span className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          ({items?.length ?? 0} activas)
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

      {error && (
        <p role="alert" className="mb-3 text-xs" style={{ color: '#ef4444' }}>
          {error}
        </p>
      )}

      {items === null && !error ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : items && items.length === 0 ? (
        <p className="py-10 text-center text-xs" style={{ color: 'var(--st-text-secondary)' }}>
          No hay instancias activas.
        </p>
      ) : (
        <div className="space-y-2">
          {items?.map((i) => (
            <div
              key={i.id}
              className="flex items-center justify-between gap-3 border px-4 py-3"
              style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                  {i.template?.name ?? i.template_id}
                </p>
                <p className="mt-0.5 truncate text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                  {i.user?.email ?? i.user_id} · {i.vpn_ip ?? 'sin ip'} · expira {new Date(i.expires_at).toLocaleString()}
                </p>
              </div>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide"
                style={{ background: withAlpha('#22c55e', 0.15), color: '#22c55e' }}
              >
                {i.status}
              </span>
              <button
                type="button"
                onClick={() => setPending(i)}
                disabled={busy === i.id}
                aria-label={`destruir ${i.template?.name ?? i.template_id}`}
                className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:cursor-wait disabled:opacity-60"
                style={{ border: '1px solid #ef4444', color: '#ef4444' }}
              >
                {busy === i.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                destruir
              </button>
            </div>
          ))}
        </div>
      )}
      {pending && (
        <ConfirmDialog
          title={destroyTitle(pending)}
          confirmLabel="Destruir"
          busy={busy === pending.id}
          onCancel={() => setPending(null)}
          onConfirm={() => void destroy(pending)}
        >
          {DESTROY_DETAIL}
        </ConfirmDialog>
      )}
    </div>
  );
}
