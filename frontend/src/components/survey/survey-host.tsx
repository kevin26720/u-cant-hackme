'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCelebrationGate } from '@/lib/celebration-gate';
import { useSurveyStore } from '@/lib/survey-store';
import { PostChallengeSurvey } from './post-challenge-survey';

/** A bit longer than the creator unlock's own wait (700 ms), so when both are due the creator one goes first. */
export const SURVEY_SETTLE_MS = 1200;

/**
 * Decides WHEN the post-challenge survey appears. Every full-screen celebration (reto completado, chest, creator
 * unlock...) holds a slot in the celebration gate; the survey waits until none is held, then waits a little more
 * and checks again before asking the server whether it applies. While it is open it holds a slot itself, so a
 * celebration that starts later waits for it. Mounted once, in the root layout.
 */
export function SurveyHost() {
  const user = useAuth((s) => s.user);
  const candidate = useSurveyStore((s) => s.candidate);
  const clear = useSurveyStore((s) => s.clear);
  const busy = useCelebrationGate((s) => s.active > 0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!candidate || visible || busy || !user) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (useCelebrationGate.getState().active > 0) return; // something started meanwhile: the effect reruns when it ends
      try {
        const { eligible } = await api.surveys.pending(candidate.templateId);
        if (cancelled) return;
        if (!eligible || useCelebrationGate.getState().active > 0) {
          if (!eligible) clear();
          return;
        }
        setVisible(true);
      } catch {
        if (!cancelled) clear(); // offline / not signed in: never block the player
      }
    }, SURVEY_SETTLE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [candidate, visible, busy, user, clear]);

  const close = useCallback(() => {
    setVisible(false);
    clear();
  }, [clear]);

  if (!visible || !candidate) return null;
  return <PostChallengeSurvey candidate={candidate} onClose={close} />;
}
