'use client';

import { useCallback, useEffect, useState } from 'react';
import { UserCog, ShieldCheck, ShieldOff, Loader2, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { User } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';

/** What the confirmation says before switching an admin account off. */
export function deactivateAdminText(u: Pick<User, 'email' | 'nickname'>): string {
  return `¿Desactivar la cuenta de administrador de ${u.nickname || u.email}? Perderá el acceso a la plataforma y a este panel.`;
}

/**
 * Every account (GET /admin/users) with its state and a button to switch it on or off. Failures are shown:
 * a load error offers a retry, a refused switch keeps the list as it was and says why. Nobody can switch their
 * own account off (the server refuses it too) and switching an admin off asks for confirmation.
 */
export function AdminUsersTab() {
  const me = useAuth((s) => s.user);
  const [users, setUsers] = useState<User[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .users()
      .then((data) => {
        setUsers(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'No se pudieron cargar los usuarios'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleToggle(u: User) {
    if (u.id === me?.id) return;
    if (u.is_active && u.role === 'admin' && !window.confirm(deactivateAdminText(u))) return;
    setTogglingId(u.id);
    setActionError(null);
    try {
      await api.admin.toggleUser(u.id);
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la cuenta');
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto font-terminal">
      <div className="mb-4 flex items-center gap-2">
        <UserCog size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          usuarios
        </h2>
        <span className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          ({users?.length ?? 0})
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

      {(loadError || actionError) && (
        <p role="alert" className="mb-3 text-xs lowercase" style={{ color: '#ef4444' }}>
          {loadError ?? actionError}
        </p>
      )}

      {users === null && !loadError ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : users && users.length === 0 ? (
        <p className="py-10 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          no hay usuarios.
        </p>
      ) : (
        <div className="space-y-2">
          {users?.map((u) => {
            const isMe = u.id === me?.id;
            return (
              <div
                key={u.id}
                className="flex items-center justify-between gap-3 border px-4 py-3"
                style={{
                  borderColor: u.is_active ? 'var(--st-border)' : withAlpha('#ef4444', 0.3),
                  background: u.is_active ? 'var(--st-bg-base)' : withAlpha('#ef4444', 0.05),
                }}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                    {u.nickname || u.email}
                    {isMe && (
                      <span className="ml-2 text-[10px] font-normal uppercase tracking-wide" style={{ color: 'var(--st-accent)' }}>
                        (tú)
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                    {u.nickname && <span className="truncate">{u.email}</span>}
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px] uppercase tracking-wide"
                      style={{
                        background: u.role === 'admin' ? withAlpha('#8b5cf6', 0.15) : 'transparent',
                        color: u.role === 'admin' ? '#8b5cf6' : 'var(--st-text-secondary)',
                        border: u.role === 'admin' ? 'none' : '1px solid var(--st-border)',
                      }}
                    >
                      {u.role}
                    </span>
                    {u.is_active ? 'activo' : 'desactivado'}
                  </p>
                </div>
                {!isMe && (
                  <button
                    type="button"
                    onClick={() => void handleToggle(u)}
                    disabled={togglingId === u.id}
                    aria-label={`${u.is_active ? 'desactivar' : 'activar'} ${u.nickname || u.email}`}
                    className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:cursor-wait disabled:opacity-60"
                    style={
                      u.is_active
                        ? { border: '1px solid #ef4444', color: '#ef4444' }
                        : { background: 'var(--st-accent)', color: 'var(--st-bg-base)' }
                    }
                  >
                    {togglingId === u.id ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : u.is_active ? (
                      <ShieldOff size={13} />
                    ) : (
                      <ShieldCheck size={13} />
                    )}
                    {u.is_active ? 'desactivar' : 'activar'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
