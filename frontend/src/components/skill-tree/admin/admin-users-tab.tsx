'use client';

import { useEffect, useState } from 'react';
import { UserCog, ShieldCheck, ShieldOff, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import type { User } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';

export function AdminUsersTab() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  function load() {
    api.admin.users().then((data) => {
      setUsers(data);
      setLoading(false);
    });
  }

  useEffect(() => {
    load();
  }, []);

  async function handleToggle(id: string) {
    setTogglingId(id);
    try {
      await api.admin.toggleUser(id);
      load();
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
          ({users.length})
        </span>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {users.map((u) => (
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
                  {u.email}
                </p>
                <p className="mt-0.5 flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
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
              <button
                type="button"
                onClick={() => handleToggle(u.id)}
                disabled={togglingId === u.id}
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
