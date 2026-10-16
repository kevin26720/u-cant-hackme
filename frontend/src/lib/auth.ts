import { create } from 'zustand';
import { api } from './api';

interface AuthUser {
  id: string;
  email: string;
  role: string;
}

interface AuthState {
  user: AuthUser | null;
  isLoading: boolean;
  clearAuth: () => void;
  loadUser: () => Promise<void>;
}

// The session lives in Logto's HttpOnly cookie, so the browser never sees a
// token: identity is always resolved through the proxied backend (/auth/me).
export const useAuth = create<AuthState>((set) => ({
  user: null,
  isLoading: true,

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
