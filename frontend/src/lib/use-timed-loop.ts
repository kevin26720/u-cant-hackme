'use client';

import { useEffect, useRef } from 'react';

/**
 * Plays a short animation once every `periodMs` and leaves the page alone in between.
 *
 * - The first play starts after `firstDelayMs`; the next ones are chained with `setTimeout`, one per period.
 * - A play lasts `durationMs`: `onFrame(t)` runs on every animation frame with `t` = milliseconds since that
 *   play began (the last call always has `t === durationMs`, so the scene can settle on its resting state).
 *   Nothing runs between plays, not even frames.
 * - `enabled = false` (reduced motion) sets up nothing at all.
 * - A play whose moment arrives while the tab is hidden is skipped.
 * - The cleanup cancels the pending timeout and the pending frame, so unmounting leaves nothing running.
 */
export function useTimedLoop(
  onFrame: (t: number) => void,
  { periodMs, durationMs, enabled = true, firstDelayMs = 600 }: { periodMs: number; durationMs: number; enabled?: boolean; firstDelayMs?: number },
) {
  const frame = useRef(onFrame);
  useEffect(() => {
    frame.current = onFrame;
  });

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const play = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      let start = -1;
      const step = (now: number) => {
        if (start < 0) start = now;
        const t = Math.min(now - start, durationMs);
        frame.current(t);
        if (t < durationMs) raf = requestAnimationFrame(step);
      };
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(step);
    };
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        play();
        schedule(periodMs);
      }, delay);
    };
    schedule(firstDelayMs);

    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [periodMs, durationMs, enabled, firstDelayMs]);
}
