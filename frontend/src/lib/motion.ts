/**
 * motion.ts — Shared Framer Motion variant library
 * Hacker / Matrix design system — CiberSistema
 *
 * Usage:
 *   import { fadeUp, staggerContainer, tacticalHover, useReducedMotionSafe } from '@/lib/motion';
 *   <motion.div variants={fadeUp} initial="hidden" animate="visible">
 *
 * All entrance/gesture variants below are honored as-is by Framer Motion's own
 * reduced-motion handling when wrapped in <MotionConfig reduceMotion="user">
 * (see providers in dashboard-shell / root layout). Imperative "living" pulse
 * effects (pulseGlow, breathePulse) take an explicit `reduced` flag instead,
 * since they're plain animate objects, not variants.
 */
import { useReducedMotion } from 'framer-motion';
import type { Variants, Transition } from 'framer-motion';

/** Wraps framer-motion's hook so callers don't need a second import. */
export function useReducedMotionSafe(): boolean {
  return useReducedMotion() ?? false;
}

// ── Timing presets ────────────────────────────────────────────
export const ease = {
  tactical:  [0.22, 1, 0.36, 1] as [number, number, number, number],
  spring:    { type: 'spring', stiffness: 120, damping: 18 } as Transition,
  springFast:{ type: 'spring', stiffness: 240, damping: 22 } as Transition,
  springSlam:{ type: 'spring', stiffness: 400, damping: 28 } as Transition,
};

// ── Entrance variants ─────────────────────────────────────────
export const fadeUp: Variants = {
  hidden:  { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: ease.tactical } },
};

export const fadeIn: Variants = {
  hidden:  { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.35 } },
};

export const fadeLeft: Variants = {
  hidden:  { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.4, ease: ease.tactical } },
};

export const fadeRight: Variants = {
  hidden:  { opacity: 0, x: 20 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.4, ease: ease.tactical } },
};

export const scaleIn: Variants = {
  hidden:  { opacity: 0, scale: 0.93 },
  visible: { opacity: 1, scale: 1, transition: ease.spring },
};

// ── Stagger containers ────────────────────────────────────────
export const staggerContainer: Variants = {
  hidden:  { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.07, delayChildren: 0.1 },
  },
};

export const staggerSlow: Variants = {
  hidden:  { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.14, delayChildren: 0.15 },
  },
};

// ── Interaction gestures ──────────────────────────────────────
export const tacticalHover = {
  y: -6,
  scale: 1.015,
  transition: { duration: 0.18, ease: ease.tactical },
};

export const subtleHover = {
  y: -3,
  transition: { duration: 0.15 },
};

export const pressDown = {
  scale: 0.96,
  transition: { duration: 0.1 },
};

// ── Living / status indicators (green hacker glow) ─────────────
// Functions, not constants: pass the caller's `useReducedMotionSafe()`
// result so infinite-repeat glow effects collapse to a static state
// instead of looping when the user has reduced motion enabled.
export function breathePulse(reduced = false) {
  if (reduced) {
    return { animate: { boxShadow: '0 0 10px rgba(0,255,120,0.15)' } };
  }
  return {
    animate: {
      boxShadow: [
        '0 0 0px rgba(0,255,120,0)',
        '0 0 16px rgba(0,255,120,0.3)',
        '0 0 0px rgba(0,255,120,0)',
      ],
      transition: { repeat: Infinity, duration: 3, ease: 'easeInOut' },
    },
  };
}

export function glowActive(reduced = false) {
  if (reduced) {
    return { boxShadow: '0 0 10px rgba(0,255,120,0.2)' };
  }
  return {
    boxShadow: [
      '0 0 4px rgba(0,255,120,0.12)',
      '0 0 20px rgba(0,255,120,0.35)',
      '0 0 4px rgba(0,255,120,0.12)',
    ],
  };
}

// ── Terminal typewriter ───────────────────────────────────────
export const terminalLine: Variants = {
  hidden:  { opacity: 0, x: -6 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.18, ease: 'easeOut' },
  },
};

export const terminalContainer: Variants = {
  hidden:  {},
  visible: { transition: { staggerChildren: 0.04 } },
};
