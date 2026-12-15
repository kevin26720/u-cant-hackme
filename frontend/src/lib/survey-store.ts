import { create } from 'zustand';

/** The challenge a survey may be offered for, set right after a correct flag (see use-challenge-session). */
export interface SurveyCandidate {
  templateId: string;
  title: string;
  difficulty?: string;
  minutes?: number;
}

interface SurveyState {
  candidate: SurveyCandidate | null;
  request: (c: SurveyCandidate) => void;
  clear: () => void;
}

/**
 * Hand-off between the place that detects "official challenge solved" and SurveyHost, which owns WHEN the
 * modal appears (never together with another celebration).
 */
export const useSurveyStore = create<SurveyState>((set) => ({
  candidate: null,
  request: (candidate) => set({ candidate }),
  clear: () => set({ candidate: null }),
}));
