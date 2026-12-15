import { create } from 'zustand';
import { api } from './api';

interface AuthUser {
  id: string;
  email: string;
  role: string;
  /** Public display name chosen at sign-up; null for accounts created before it existed. */
  nickname?: string | null;
  /** "Menos animaciones" (Phase 9A/9B), stored in the account. */
  reduce_motion?: boolean;
  has_password?: boolean;
  has_recovery_code?: boolean;
  linked_providers?: string[];
}

interface AuthState {
  user: AuthUser | null;
  isLoading: boolean;
  /** Signed in: the server already stored the session in HttpOnly cookies, only the profile lives here. */
  setUser: (user: AuthUser) => void;
  clearAuth: () => void;
  loadUser: () => Promise<void>;
}

// The session lives in HttpOnly cookies set by the Next.js server, so the browser never sees a
// token: identity is always resolved through the proxied backend (/auth/me).
export const useAuth = create<AuthState>((set) => ({
  user: null,
  isLoading: true,

  setUser: (user) => set({ user, isLoading: false }),

  clearAuth: () => set({ user: null, isLoading: false }),

  loadUser: async () => {
    try {
      const user = await api.auth.me();
      set({ user, isLoading: false });
    } catch {
      set({ user: null, isLoading: false });
    }
  },
}));
