import { create } from 'zustand';
import { api } from './api';
import type { CosmeticCategory, CosmeticsState } from './types';

interface CosmeticsStore {
  /** What the signed-in player owns and wears (null until loaded). The one copy every screen reads:
   *  /recompensas edits it, /ranking draws from it, so a change shows up everywhere at once. */
  state: CosmeticsState | null;
  /** Id of the player `state` belongs to. */
  forUser: string | null;
  /** Reads the state from the server (GET /cosmetics/me). */
  load: (userId: string) => Promise<void>;
  /** Wears `id` in `category` (null takes it off): shown at once, saved by the server; if the server
   *  refuses, the previous state comes back and the error is thrown to the caller. */
  equip: (category: CosmeticCategory, id: string | null) => Promise<void>;
  reset: () => void;
}

export const useCosmetics = create<CosmeticsStore>((set, get) => ({
  state: null,
  forUser: null,

  load: async (userId) => {
    const state = await api.cosmetics.get();
    set({ state, forUser: userId });
  },

  equip: async (category, id) => {
    const before = get().state;
    if (before) {
      const equipped = { ...before.equipped };
      if (id) equipped[category] = id;
      else delete equipped[category];
      set({ state: { ...before, equipped } });
    }
    try {
      set({ state: await api.cosmetics.equip(category, id) });
    } catch (err) {
      set({ state: before });
      throw err;
    }
  },

  reset: () => set({ state: null, forUser: null }),
}));
