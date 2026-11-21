'use client';

import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { useAuth } from '@/lib/auth';
import { applyReduceMotion, storedReduceMotion, useReducedMotionPref } from '@/lib/reduced-motion';

/**
 * Global reduced-motion gate. Phase 9B: besides the OS "reduce motion", the account setting "menos
 * animaciones" (users.reduce_motion) counts too. This keeps the `data-reduce-motion` attribute on
 * <html> in step with the signed-in user (CSS and scripts read it, see lib/reduced-motion.ts) and tells
 * framer-motion to drop transforms when either source asks for it.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  const user = useAuth((s) => s.user);
  const isLoading = useAuth((s) => s.isLoading);

  // Before /auth/me answers: the value remembered on this browser, so a reload does not flash motion.
  useEffect(() => {
    if (storedReduceMotion()) applyReduceMotion(true);
  }, []);

  // Once the user is known: their account setting; signed out: off (the OS preference still applies).
  useEffect(() => {
    if (isLoading) return;
    applyReduceMotion(!!user?.reduce_motion);
  }, [user, isLoading]);

  const reduced = useReducedMotionPref();
  return <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>{children}</MotionConfig>;
}
