import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/lib/reduced-motion';

/**
 * Types `text` out character by character, like a terminal echoing input.
 * If there's already a line on screen when it restarts, it backspaces that
 * one out first (faster than typing, like a real shell clearing its line)
 * and only then types the new value in.
 *
 * By default the animation restarts every time `text` itself changes. Pass
 * `resetKey` when the caller wants to distinguish "this is a genuinely new
 * line" from "the same line's content just ticked" (e.g. a live counter
 * updating mid-string) — the restart is then keyed off `resetKey` instead.
 * Once a line has fully finished typing, further `text` changes under the
 * same `resetKey` are mirrored straight through with no animation (like an
 * odometer), rather than retriggering the whole delete-and-retype — without
 * this, a value that ticks every second or two retriggers the full
 * animation on every tick, which reads as the line stuttering (deleting
 * itself and popping back in) instead of a single continuous type.
 */
export function useTypewriter(text: string, cps = 35, resetKey?: unknown) {
  const [shown, setShown] = useState('');
  // Mirrors `shown` synchronously so the effect always reads the current
  // on-screen value, even mid-delete/mid-type from a previous run.
  const shownRef = useRef('');
  // Always the latest `text`, read live by the typing interval so it keeps
  // typing toward a moving target if `text` grows mid-animation.
  const textRef = useRef(text);
  textRef.current = text;
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // True once the current resetKey's line has fully finished typing.
  const settledRef = useRef(false);

  const key = resetKey ?? text;

  useEffect(() => {
    settledRef.current = false;

    if (typeof window !== 'undefined'
      && prefersReducedMotion()) {
      shownRef.current = textRef.current;
      setShown(textRef.current);
      settledRef.current = true;
      return;
    }

    if (timer.current) clearInterval(timer.current);

    const typeIn = () => {
      let i = 0;
      timer.current = setInterval(() => {
        i += 1;
        const next = textRef.current.slice(0, i);
        shownRef.current = next;
        setShown(next);
        if (i >= textRef.current.length) {
          if (timer.current) clearInterval(timer.current);
          settledRef.current = true;
        }
      }, 1000 / cps);
    };

    if (shownRef.current.length === 0) {
      typeIn();
    } else {
      const deleteCps = cps * 2.5;
      timer.current = setInterval(() => {
        const next = shownRef.current.slice(0, -1);
        shownRef.current = next;
        setShown(next);
        if (next.length === 0) {
          if (timer.current) clearInterval(timer.current);
          typeIn();
        }
      }, 1000 / deleteCps);
    }

    return () => { if (timer.current) clearInterval(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cps]);

  // Once settled, later ticks to `text` under the same resetKey just
  // update the value directly — no delete/retype for every tick.
  useEffect(() => {
    if (settledRef.current) {
      shownRef.current = text;
      setShown(text);
    }
  }, [text]);

  return shown;
}
