'use client';

import { MotionConfig } from 'framer-motion';

/**
 * Global reduced-motion gate: when the OS/browser has "reduce motion" set,
 * every framer-motion animation in the tree falls back to instant/opacity-only
 * transitions automatically, without each component checking manually.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
