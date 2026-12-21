import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from './api';
import { useAuth } from './auth';

export type VpnStatus = 'disconnected' | 'connected';

/** Matches the VPN nodes' status-file refresh (status ... 5). */
export const VPN_POLL_MS = 5000;

/** Consecutive failed polls before the header says the server does not answer (a single hiccup is not news). */
const FAILURES_BEFORE_UNREACHABLE = 2;

/**
 * The real state behind the header's "STATUS" and the VPN badge of the challenge view, kept in one place so the header
 * (on every screen) and /mapa share a single poll instead of each asking the server every 5 s.
 *  - `status` / `tunnelIp`: this user's own tunnel, as the backend reads it from the OpenVPN nodes.
 *  - `serverReachable`: false after a few failed polls in a row (the API does not answer).
 *  - `known`: false until the first answer arrives, so the header never claims a state it has not checked.
 */
interface VpnStatusState {
  status: VpnStatus;
  tunnelIp: string | null;
  serverReachable: boolean;
  known: boolean;
  failures: number;
  poll: () => Promise<void>;
}

export const useVpnStatus = create<VpnStatusState>((set, get) => ({
  status: 'disconnected',
  tunnelIp: null,
  serverReachable: true,
  known: false,
  failures: 0,
  poll: async () => {
    if (!useAuth.getState().user) return;
    try {
      const s = await Promise.resolve().then(() => api.vpn.status());
      set({ status: s.connected ? 'connected' : 'disconnected', tunnelIp: s.tunnel_ip, serverReachable: true, known: true, failures: 0 });
    } catch {
      const failures = get().failures + 1;
      set({ failures, serverReachable: failures < FAILURES_BEFORE_UNREACHABLE });
    }
  },
}));

let subscribers = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** Starts the shared poll while at least one component needs it (and a user is signed in); the last one out stops it. */
export function useVpnStatusPolling() {
  const signedIn = useAuth((s) => !!s.user);
  useEffect(() => {
    if (!signedIn) return;
    subscribers += 1;
    if (subscribers === 1) {
      void useVpnStatus.getState().poll();
      timer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void useVpnStatus.getState().poll();
      }, VPN_POLL_MS);
    }
    return () => {
      subscribers -= 1;
      if (subscribers === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, [signedIn]);
}
