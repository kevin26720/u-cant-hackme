'use client';

import { useEffect, useState } from 'react';

/**
 * Reveals `text` character by character, like a mission-briefing terminal
 * typing itself out — not HackerText's scramble-then-resolve, a straight
 * left-to-right reveal with a blinking cursor while it's still going.
 * Re-types from scratch whenever `text` changes (new node selected).
 */
export function Typewriter({
  text,
  className,
  speedMs = 14,
  cursorClassName = 'term-cursor',
  showCursor = true,
}: {
  text: string;
  className?: string;
  speedMs?: number;
  /** Swap for `term-cursor-h` when this sits inside vertical writing-mode
   *  text (the left-edge spine) — the normal tall caret reads as standing
   *  up sideways there; the horizontal bar lies flush with the text flow
   *  instead. */
  cursorClassName?: string;
  /** Off for secondary lines sitting next to another Typewriter in the
   *  same card — one blinking cursor per card reads as "live", three or
   *  four of them going at once in different colors reads as noise. */
  showCursor?: boolean;
}) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(0);
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      setCount(text.length);
      return;
    }

    let i = 0;
    let id: ReturnType<typeof setTimeout>;
    // Recursive setTimeout with a randomized per-character delay instead of
    // a fixed-interval tick — a real setInterval lands every character at
    // *exactly* the same spacing, which reads as a machine printing, not a
    // person typing. ±35% jitter around speedMs keeps the average pace the
    // same while giving each keystroke a little natural unevenness.
    const step = () => {
      i++;
      setCount(i);
      if (i >= text.length) return;
      const jitter = 0.65 + Math.random() * 0.7;
      id = setTimeout(step, speedMs * jitter);
    };
    id = setTimeout(step, speedMs);
    return () => clearTimeout(id);
  }, [text, speedMs]);

  return (
    <span className={className}>
      <span aria-hidden="true">{text.slice(0, count)}</span>
      {/* Keeps blinking after the text finishes too — an idle terminal
          cursor, not just a typing indicator that vanishes on done. */}
      {showCursor && <span className={cursorClassName} aria-hidden="true" />}
      <span className="sr-only">{text}</span>
    </span>
  );
}
