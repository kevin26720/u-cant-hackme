import { useCallback, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useVpnStatus, useVpnStatusPolling } from '@/lib/vpn-status.store';

export type { VpnStatus } from '@/lib/vpn-status.store';

/**
 * VPN state for the /mapa screen. The status comes from the backend, which
 * reads the OpenVPN nodes' client list: "connected" means this user's own
 * tunnel is up, and tunnelIp is the address the server assigned it. Container
 * labs can only be started (and reached) while connected. The poll itself is shared with the header
 * (lib/vpn-status.store.ts), so the status is the same on every screen.
 *
 * "Descargar certificado" issues the user's client certificate (idempotent on
 * the backend) and saves the .ovpn profile. Lives on the screen (not on the
 * challenge card) so the status survives opening/closing challenges.
 */
export function useVpnConnection() {
  useVpnStatusPolling();
  const vpnStatus = useVpnStatus((s) => s.status);
  const tunnelIp = useVpnStatus((s) => s.tunnelIp);
  const [isVpnModalOpen, setIsVpnModalOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // The profile was saved in this session: the modal stays open and walks the player to "connected".
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      a.download = 'uchm.ovpn';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo descargar el certificado VPN');
    } finally {
      setDownloading(false);
    }
  }, []);

  return { isVpnModalOpen, vpnStatus, tunnelIp, downloading, downloaded, error, openVpnModal, closeVpnModal, connectVpn };
}

export type VpnConnection = ReturnType<typeof useVpnConnection>;
