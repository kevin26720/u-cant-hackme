'use client';

import { useCallback, useEffect, useState } from 'react';
import { UserCog, ShieldCheck, ShieldOff, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { User } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/** What the warning modal says before switching a staff account off: its title and its body. */
export const deactivateAdminTitle = (u: Pick<User, 'email' | 'nickname'>): string =>
  `¿Desactivar la cuenta de personal (moderador/administrador) de ${u.nickname || u.email}?`;
export const DEACTIVATE_ADMIN_DETAIL = 'Perderá el acceso a la plataforma y a este panel.';
export const deactivateAdminText = (u: Pick<User, 'email' | 'nickname'>): string => `${deactivateAdminTitle(u)} ${DEACTIVATE_ADMIN_DETAIL}`;

/** What the warning modal says before deleting an account for good: its title and its body. */
export const deleteUserTitle = (u: Pick<User, 'email' | 'nickname'>): string => `¿Eliminar a ${u.nickname || u.email}?`;
export const DELETE_USER_DETAIL =
  'Se borran su cuenta y TODA su actividad (retos, notas, comunidad, tickets, recompensas). No se puede deshacer. Quedará constancia en Auditoría.';
export function deleteUserText(u: Pick<User, 'email' | 'nickname'>): string {
  return `${deleteUserTitle(u)} ${DELETE_USER_DETAIL}`;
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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // The account the warning modal is about (null: closed). Deleting runs from the modal's confirm button.
  const [pendingDelete, setPendingDelete] = useState<User | null>(null);
  // Same for switching a staff account off.
  const [pendingDeactivate, setPendingDeactivate] = useState<User | null>(null);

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
    if (u.id === me?.id || togglingId) return;
    setTogglingId(u.id);
    setActionError(null);
    try {
      await api.admin.toggleUser(u.id);
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la cuenta');
    } finally {
      setTogglingId(null);
      setPendingDeactivate(null);
    }
  }

  async function handleDelete(u: User) {
    if (u.id === me?.id || u.role !== 'user' || deletingId) return;
    setDeletingId(u.id);
    setActionError(null);
    try {
      await api.admin.deleteUser(u.id);
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo eliminar la cuenta');
    } finally {
      setDeletingId(null);
      setPendingDelete(null);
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
        <p role="alert" className="mb-3 text-xs" style={{ color: '#ef4444' }}>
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
        <p className="py-10 text-center text-xs" style={{ color: 'var(--st-text-secondary)' }}>
          No hay usuarios.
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
                        background: u.role !== 'user' ? withAlpha(u.role === 'admin' ? '#8b5cf6' : '#0ea5e9', 0.15) : 'transparent',
                        color: u.role !== 'user' ? (u.role === 'admin' ? '#8b5cf6' : '#0ea5e9') : 'var(--st-text-secondary)',
                        border: u.role !== 'user' ? 'none' : '1px solid var(--st-border)',
                      }}
                    >
                      {u.role}
                    </span>
                    {u.is_active ? 'activo' : 'desactivado'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                {!isMe && u.role === 'user' && (
                  <button
                    type="button"
                    onClick={() => setPendingDelete(u)}
                    disabled={deletingId === u.id}
                    aria-label={`eliminar ${u.nickname || u.email}`}
                    className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:cursor-wait disabled:opacity-60"
                    style={{ border: '1px solid #ef4444', color: '#ef4444' }}
                  >
                    {deletingId === u.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    eliminar
                  </button>
                )}
                {!isMe && (
                  <button
                    type="button"
                    onClick={() => (u.is_active && u.role !== 'user' ? setPendingDeactivate(u) : void handleToggle(u))}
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
              </div>
            );
          })}
        </div>
      )}
      {pendingDeactivate && (
        <ConfirmDialog
          title={deactivateAdminTitle(pendingDeactivate)}
          confirmLabel="Desactivar"
          busy={togglingId === pendingDeactivate.id}
          onCancel={() => setPendingDeactivate(null)}
          onConfirm={() => void handleToggle(pendingDeactivate)}
        >
          {DEACTIVATE_ADMIN_DETAIL}
        </ConfirmDialog>
      )}
      {pendingDelete && (
        <ConfirmDialog
          title={deleteUserTitle(pendingDelete)}
          confirmLabel="Eliminar"
          busy={deletingId === pendingDelete.id}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void handleDelete(pendingDelete)}
        >
          {DELETE_USER_DETAIL}
        </ConfirmDialog>
      )}
    </div>
  );
}
