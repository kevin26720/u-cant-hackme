import { useSyncExternalStore } from 'react';

/**
 * "Menos animaciones" (Phase 9B). Two sources, either one is enough:
 *  - the account setting (users.reduce_motion, PATCH /auth/me/settings), which MotionProvider mirrors
 *    as the `data-reduce-motion` attribute on <html>;
 *  - the operating system's "reduce motion" (prefers-reduced-motion), always honoured.
 * CSS reads the attribute (globals.css repeats each prefers-reduced-motion block under
 * `:root[data-reduce-motion]`); scripts call prefersReducedMotion() or the hook below.
 */
export const REDUCE_MOTION_ATTR = 'data-reduce-motion';
/** Last value of the account setting on this browser, so a reload does not animate until /auth/me answers. */
export const REDUCE_MOTION_STORAGE_KEY = 'reduce-motion';
const OS_QUERY = '(prefers-reduced-motion: reduce)';

/** The operating system asks for less motion. */
export function osPrefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(OS_QUERY)?.matches;
}

/** The account setting is on (the attribute MotionPreference keeps on <html>). */
export function accountPrefersReducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(REDUCE_MOTION_ATTR);
}

/** Either source asks for less motion. For one-off checks (an effect, a canvas loop's start). */
export function prefersReducedMotion(): boolean {
  return osPrefersReducedMotion() || accountPrefersReducedMotion();
}

/** Mirrors the account setting on <html> and remembers it on this browser. */
export function applyReduceMotion(on: boolean) {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.setAttribute(REDUCE_MOTION_ATTR, '');
  else document.documentElement.removeAttribute(REDUCE_MOTION_ATTR);
  try {
    if (on) window.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, '1');
    else window.localStorage.removeItem(REDUCE_MOTION_STORAGE_KEY);
  } catch {
    // Storage blocked (private mode): the attribute alone still works for this page.
  }
}

/** The value remembered on this browser (see applyReduceMotion). */
export function storedReduceMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  const mq = window.matchMedia?.(OS_QUERY);
  mq?.addEventListener?.('change', onChange);
  const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(onChange) : null;
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: [REDUCE_MOTION_ATTR] });
  return () => {
    mq?.removeEventListener?.('change', onChange);
    observer?.disconnect();
  };
}

/** prefersReducedMotion() as React state: re-renders when the setting or the OS preference changes. */
export function useReducedMotionPref(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
