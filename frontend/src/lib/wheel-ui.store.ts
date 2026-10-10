'use client';

import { create } from 'zustand';

type WheelUiState = {
  isWheelOpen: boolean;
  setWheelOpen: (open: boolean) => void;
};

/** Lets the category wheel (rendered inside /labs) tell DashboardShell's
 *  sidebar to dim/disable itself while the wheel overlay is showing. */
export const useWheelUi = create<WheelUiState>((set) => ({
  isWheelOpen: false,
  setWheelOpen: (open) => set({ isWheelOpen: open }),
}));
