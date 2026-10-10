'use client';

import { create } from 'zustand';

type LabNavigationState = {
  isNavigating: boolean;
  targetLabId: string | null;
  targetLabName: string | null;
  startedAt: number | null;
  setNavigating: (input: { id: string; name: string }) => void;
  clearNavigation: () => void;
};

export const useLabsNavigation = create<LabNavigationState>((set) => ({
  isNavigating: false,
  targetLabId: null,
  targetLabName: null,
  startedAt: null,
  setNavigating: ({ id, name }) =>
    set({
      isNavigating: true,
      targetLabId: id,
      targetLabName: name,
      startedAt: Date.now(),
    }),
  clearNavigation: () =>
    set({
      isNavigating: false,
      targetLabId: null,
      targetLabName: null,
      startedAt: null,
    }),
}));
