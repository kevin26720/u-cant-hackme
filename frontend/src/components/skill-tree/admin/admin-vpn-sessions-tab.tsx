'use client';

import { useCallback, useEffect, useState } from 'react';
import { Network, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { formatBytes, formatSince, type AdminVpnSessions } from '@/lib/vpn-sessions';

/** RNF-10.1: the data is at most 10 s old, so this tab asks again every 5 s (the other tabs use 15 s). */
export const VPN_SESSIONS_REFRESH_MS = 5_000;

/**
 * Live OpenVPN tunnels of every player (GET /admin/vpn/sessions): user, node, tunnel IP, traffic and
 * when each one connected. Read again every 5 s and with the refresh button.
 */
export function AdminVpnSessionsTab() {
  const [data, setData] = useState<AdminVpnSessions | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin
      .vpnSessions()
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudieron cargar las sesiones VPN'));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, VPN_SESSIONS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const rows = data?.sessions ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto font-terminal">
      <div className="mb-4 flex items-center gap-2">
        <Network size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          sesiones vpn
        </h2>
        <span className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          ({data?.count ?? 0} conectadas)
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
        <p role="alert" className="mb-3 text-xs lowercase" style={{ color: '#ef4444' }}>
          {error}
        </p>
      )}

      {data && !data.available && (
        <p role="alert" className="mb-3 text-xs lowercase" style={{ color: '#f59e0b' }}>
          ningún nodo vpn responde: no se puede saber quién está conectado.
        </p>
      )}

      {data === null && !error ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : data && data.available && rows.length === 0 ? (
        <p className="py-10 text-center text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          no hay nadie conectado a la vpn.
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((s) => (
            <div
              key={`${s.node}-${s.user_id}-${s.tunnel_ip}`}
              className="flex items-center justify-between gap-3 border px-4 py-3"
              style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                  {s.nickname || s.email || s.user_id}
                </p>
                <p className="mt-0.5 truncate text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                  {s.email} · {s.node} · {s.tunnel_ip} · conectado {formatSince(s.connected_since)}
                </p>
              </div>
              <p className="shrink-0 text-right text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                ↓ {formatBytes(s.bytes_received)} · ↑ {formatBytes(s.bytes_sent)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
