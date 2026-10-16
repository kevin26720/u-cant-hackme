import { useCallback, useState } from 'react';

export type VpnStatus = 'disconnected' | 'connected';
export type VpnProtocol = 'UDP' | 'TCP';

/** Fake address handed out by the mock "download certificate" step. */
const MOCK_VPN_IP = '10.10.14.5';

/**
 * Frontend-only VPN state for the /mapa screen. There is no VPN endpoint
 * wired yet, so "connecting" is simulated: downloading the certificate flips
 * the status to connected and assigns a mock IP. Lives on the screen (not on
 * the challenge card) so the status survives opening/closing challenges.
 */
export function useVpnConnection() {
  const [isVpnModalOpen, setIsVpnModalOpen] = useState(false);
  const [vpnStatus, setVpnStatus] = useState<VpnStatus>('disconnected');
  const [vpnIp, setVpnIp] = useState<string | null>(null);
  const [vpnProtocol, setVpnProtocol] = useState<VpnProtocol | null>(null);

  const openVpnModal = useCallback(() => setIsVpnModalOpen(true), []);
  const closeVpnModal = useCallback(() => setIsVpnModalOpen(false), []);

  // `protocol` is the profile the real download will request once the
  // endpoint exists; for now it's only remembered.
  const connectVpn = useCallback((protocol: VpnProtocol) => {
    setVpnProtocol(protocol);
    setVpnStatus('connected');
    setVpnIp(MOCK_VPN_IP);
    setIsVpnModalOpen(false);
  }, []);

  return { isVpnModalOpen, vpnStatus, vpnIp, vpnProtocol, openVpnModal, closeVpnModal, connectVpn };
}

export type VpnConnection = ReturnType<typeof useVpnConnection>;
