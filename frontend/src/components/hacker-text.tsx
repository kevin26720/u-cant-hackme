'use client';

import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '@/lib/reduced-motion';

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*/\\<>';
const STEP_MS = 45;

/**
 * Text that periodically "decodes" itself — scrambles through random
 * characters, then resolves left-to-right back into the real string, like
 * a terminal cracking a value. Purely cosmetic; the accessible text is the
 * real string underneath (scrambled frames are aria-hidden).
 */
export function HackerText({
  text,
  className,
  intervalMs = 6000,
  scrambleMs = 900,
}: {
  text: string;
  className?: string;
  intervalMs?: number;
  scrambleMs?: number;
}) {
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      prefersReducedMotion();
    if (reduceMotion) return;

    const totalSteps = Math.ceil(scrambleMs / STEP_MS);
    let frame = 0;
    let scrambleId: ReturnType<typeof setInterval>;
    let cycleId: ReturnType<typeof setTimeout>;

    const runScramble = () => {
      frame = 0;
      scrambleId = setInterval(() => {
        frame++;
        const revealCount = Math.floor((frame / totalSteps) * text.length);
        setDisplay(
          text
            .split('')
            .map((ch, i) => {
              if (ch === ' ' || ch === '.') return ch;
              if (i < revealCount) return ch;
              return CHARS[Math.floor(Math.random() * CHARS.length)];
            })
            .join(''),
        );
        if (frame >= totalSteps) {
          clearInterval(scrambleId);
          setDisplay(text);
          cycleId = setTimeout(runScramble, intervalMs);
        }
      }, STEP_MS);
    };

    cycleId = setTimeout(runScramble, intervalMs);

    return () => {
      clearInterval(scrambleId);
      clearTimeout(cycleId);
    };
  }, [text, intervalMs, scrambleMs]);

  return (
    <span className={className}>
      <span aria-hidden="true">{display}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
