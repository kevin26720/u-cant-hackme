import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import { meetsCreatorThreshold } from './creator-unlock-logic';

/**
 * Does the signed-in player hold the "Creador" status? It is derived, not stored: it is true exactly
 * when they meet the milestone that opens challenge uploads (300 points or 3 solved challenges), read
 * from the same eligibility the upload form and the unlock celebration use. So the badge can never
 * disagree with the rule. Re-checks when something announces progress.
 */
export function useCreatorStatus(signedIn: boolean): boolean {
  const [creator, setCreator] = useState(false);

  const check = useCallback(() => {
    if (!signedIn) {
      setCreator(false);
      return;
    }
    api.labs
      .communityEligibility()
      .then((e) => setCreator(meetsCreatorThreshold(e)))
      .catch(() => {});
  }, [signedIn]);

  useEffect(() => {
    check();
    window.addEventListener(PROGRESS_EVENT, check);
    return () => window.removeEventListener(PROGRESS_EVENT, check);
  }, [check]);

  return creator;
}
