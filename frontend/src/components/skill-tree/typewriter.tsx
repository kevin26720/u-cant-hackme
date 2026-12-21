'use client';

import { useEffect, useRef, useState } from 'react';
import { useReducedMotionPref } from '@/lib/reduced-motion';

/**
 * Reveals `text` character by character, like a mission-briefing terminal
 * typing itself out — not HackerText's scramble-then-resolve, a straight
 * left-to-right reveal with a blinking cursor while it's still going.
 * Re-types from scratch whenever `text` changes (new node selected).
 * With "menos animaciones" (account setting or the OS, Phase 9B) the text is
 * shown whole at once and there is no blinking cursor.
 */
export function Typewriter({
  text,
  className,
  speedMs = 14,
  cursorClassName = 'term-cursor',
  showCursor = true,
  skippable = false,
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
  /** Offers «mostrar todo» while the text is still typing, for long briefings the player wants to read now. */
  skippable?: boolean;
}) {
  const reduced = useReducedMotionPref();
  const [count, setCount] = useState(0);
  /** «mostrar todo» was pressed: the typing timer must not write a smaller count over the full text. */
  const skipped = useRef(false);

  useEffect(() => {
    if (reduced) {
      setCount(text.length);
      return;
    }
    setCount(0);
    skipped.current = false;

    let i = 0;
    let id: ReturnType<typeof setTimeout>;
    // Recursive setTimeout with a randomized per-character delay instead of
    // a fixed-interval tick — a real setInterval lands every character at
    // *exactly* the same spacing, which reads as a machine printing, not a
    // person typing. ±35% jitter around speedMs keeps the average pace the
    // same while giving each keystroke a little natural unevenness.
    const step = () => {
      if (skipped.current) return;
      i++;
      setCount(i);
      if (i >= text.length) return;
      const jitter = 0.65 + Math.random() * 0.7;
      id = setTimeout(step, speedMs * jitter);
    };
    id = setTimeout(step, speedMs);
    return () => clearTimeout(id);
  }, [text, speedMs, reduced]);

  return (
    <span className={className}>
      <span aria-hidden="true">{reduced ? text : text.slice(0, count)}</span>
      {/* Keeps blinking after the text finishes too — an idle terminal
          cursor, not just a typing indicator that vanishes on done. */}
      {showCursor && !reduced && <span className={cursorClassName} aria-hidden="true" />}
      <span className="sr-only">{text}</span>
      {skippable && !reduced && count < text.length && (
        <button
          type="button"
          onClick={() => {
            skipped.current = true;
            setCount(text.length);
          }}
          className="ml-2 text-xs underline underline-offset-2 opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-current"
        >
          mostrar todo
        </button>
      )}
    </span>
  );
}
