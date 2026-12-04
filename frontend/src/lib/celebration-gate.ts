import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * Keeps the full-screen celebrations from colliding. Each one holds a "slot" while it is on screen
 * (useCelebrationSlot); a celebration that wants to start (the "Creador" unlock) waits until no slot is
 * held. The "reto completado" terminal and the chest reveal are one overlay, so they already run in order
 * and only release the slot when the whole sequence is closed.
 */
interface GateState {
  active: number;
  acquire: () => void;
  release: () => void;
}

export const useCelebrationGate = create<GateState>((set) => ({
  active: 0,
  acquire: () => set((s) => ({ active: s.active + 1 })),
  release: () => set((s) => ({ active: Math.max(0, s.active - 1) })),
}));

/** Holds a slot for as long as the calling component is mounted. */
export function useCelebrationSlot(): void {
  useEffect(() => {
    useCelebrationGate.getState().acquire();
    return () => useCelebrationGate.getState().release();
  }, []);
}
