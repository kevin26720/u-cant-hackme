'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCelebrationGate } from '@/lib/celebration-gate';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import { isStaff } from '@/lib/roles';
import { decideCreatorUnlock, meetsCreatorThreshold, readCreatorMark, writeCreatorMark } from './creator-unlock-logic';
import { CreatorUnlockOverlay } from './creator-unlock-overlay';

/** Quiet time with no other celebration on screen before this one starts. */
const SETTLE_MS = 700;

/**
 * Watches the player's milestone (300 points or 3 solved challenges) wherever they are in the app, and
 * shows the "Creador" celebration the first time they reach it.
 *  - Looks at the upload eligibility when the session loads, on every route change and whenever
 *    something announces progress (PROGRESS_EVENT: a correct flag now, other activities later), so it
 *    does not depend on the player having just solved a challenge.
 *  - Never overlaps another animation: it waits until the celebration gate is free (the "reto
 *    completado" terminal and the chest reveal go first) and then for a short quiet moment.
 *  - Shows once per account on this browser (see creator-unlock-logic.ts): a reload does not repeat it.
 */
export function CreatorUnlockHost() {
  const user = useAuth((s) => s.user);
  const pathname = usePathname();
  const router = useRouter();
  const busyElsewhere = useCelebrationGate((s) => s.active > 0);
  const [pending, setPending] = useState<{ points: number; solved: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const checking = useRef(false);
  const again = useRef(false);
  const userId = user?.id;
  const isAdmin = isStaff(user);

  const check = useCallback(async () => {
    if (!userId || isAdmin) return;
    // A trigger that arrives mid-request (e.g. a correct flag during the route-change look) re-checks after.
    if (checking.current) {
      again.current = true;
      return;
    }
    checking.current = true;
    try {
      const e = await api.labs.communityEligibility();
      const decision = decideCreatorUnlock(readCreatorMark(userId), meetsCreatorThreshold(e));
      if (decision.next) writeCreatorMark(userId, decision.next);
      if (decision.celebrate) setPending({ points: e.points, solved: e.solved });
    } catch {
      // Not signed in yet / offline: the next trigger looks again.
    } finally {
      checking.current = false;
      if (again.current) {
        again.current = false;
        void check();
      }
    }
  }, [userId, isAdmin]);

  useEffect(() => {
    void check();
  }, [check, pathname]);

  useEffect(() => {
    const onProgress = () => void check();
    window.addEventListener(PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(PROGRESS_EVENT, onProgress);
  }, [check]);

  // Start only after the screen has been free of other celebrations for a moment.
  useEffect(() => {
    if (!pending || visible || busyElsewhere) return;
    const timer = setTimeout(() => {
      if (userId) writeCreatorMark(userId, 'seen'); // from now on it never repeats, even on a reload
      setVisible(true);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [pending, visible, busyElsewhere, userId]);

  const close = useCallback(() => {
    setVisible(false);
    setPending(null);
  }, []);

  if (!visible || !pending) return null;
  return (
    <CreatorUnlockOverlay
      points={pending.points}
      solved={pending.solved}
      onClose={close}
      onUpload={() => {
        close();
        router.push('/mapa?subir=1');
      }}
    />
  );
}
