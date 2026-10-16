import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export type VpnStatus = 'disconnected' | 'connected';

/** Matches the VPN nodes' status-file refresh (status ... 5). */
const POLL_MS = 5000;

/**
 * VPN state for the /mapa screen. The status comes from the backend, which
 * reads the OpenVPN nodes' client list: "connected" means this user's own
 * tunnel is up, and tunnelIp is the address the server assigned it. Container
 * labs can only be started (and reached) while connected.
 *
 * "Descargar certificado" issues the user's client certificate (idempotent on
 * the backend) and saves the .ovpn profile. Lives on the screen (not on the
 * challenge card) so the status survives opening/closing challenges.
 */
export function useVpnConnection() {
  // Session lives in an HttpOnly cookie; `user` (loaded via /auth/me) is the signed-in signal.
  const { user } = useAuth();
  const [isVpnModalOpen, setIsVpnModalOpen] = useState(false);
  const [vpnStatus, setVpnStatus] = useState<VpnStatus>('disconnected');
  const [tunnelIp, setTunnelIp] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const poll = () =>
      api.vpn
        .status()
        .then((s) => {
          if (cancelled) return;
          setVpnStatus(s.connected ? 'connected' : 'disconnected');
          setTunnelIp(s.tunnel_ip);
        })
        .catch(() => {});
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [user]);

  const openVpnModal = useCallback(() => {
    setError(null);
    setIsVpnModalOpen(true);
  }, []);
  const closeVpnModal = useCallback(() => setIsVpnModalOpen(false), []);

  const connectVpn = useCallback(async () => {
    setDownloading(true);
    setError(null);
    try {
      await api.vpn.generate();
      const blob = await api.vpn.downloadConfig();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cibersistema.ovpn';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setIsVpnModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo descargar el certificado VPN');
    } finally {
      setDownloading(false);
    }
  }, []);

  return { isVpnModalOpen, vpnStatus, tunnelIp, downloading, error, openVpnModal, closeVpnModal, connectVpn };
}

export type VpnConnection = ReturnType<typeof useVpnConnection>;
