import { create } from 'zustand';
import Cookies from 'js-cookie';
import { api } from './api';

interface AuthUser {
  id: string;
  email: string;
  role: string;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  setAuth: (user: AuthUser, token: string, remember?: boolean) => void;
  clearAuth: () => void;
  loadUser: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  token: Cookies.get('token') || null,
  isLoading: true,

  setAuth: (user, token, remember = true) => {
    Cookies.set('token', token, {
      // "Recuérdame" unchecked: a session cookie that clears when the
      // browser closes, instead of persisting for a fixed number of days.
      ...(remember ? { expires: 30 } : {}),
      sameSite: 'lax',
      // Local Docker is served over HTTP even though Next.js is built in production mode.
      secure: typeof window !== 'undefined' && window.location.protocol === 'https:',
    });
    set({ user, token, isLoading: false });
  },

  clearAuth: () => {
    Cookies.remove('token');
    set({ user: null, token: null, isLoading: false });
  },

  loadUser: async () => {
    const token = Cookies.get('token');
    if (!token) {
      set({ isLoading: false });
      return;
    }
    try {
      const user = await api.auth.me();
      set({ user, token, isLoading: false });
    } catch {
      Cookies.remove('token');
      set({ user: null, token: null, isLoading: false });
    }
  },
}));
