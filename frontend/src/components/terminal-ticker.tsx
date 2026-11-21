'use client';

import { useEffect, useRef, useState } from 'react';
import { useTypewriter } from '@/hooks/use-typewriter';
import { prefersReducedMotion } from '@/lib/reduced-motion';

const COUNT_START = 12400;
const COUNT_MIN_DELAY_MS = 1000;
const COUNT_MAX_DELAY_MS = 4000;
const COUNT_MIN_STEP = 1;
const COUNT_MAX_STEP = 50;
// Long enough that a fully-typed line sits still and readable for a while
// before the next one starts — at TYPE_CPS=20 a ~40-char line already
// takes ~2s just to type, so a short rotate interval barely left it on
// screen before swapping out.
const ROTATE_INTERVAL_MS = 6000;
const TYPE_CPS = 20;

// Slot 0 is always the live counter (built dynamically below); these are
// the rest of the rotation — a mix of real recon/exploitation-tool
// invocations (nmap, gobuster, hydra, sqlmap...) and platform stats, so the
// panel reads like an actual pentest session log, not a marketing badge.
const STATIC_LINES: { prompt: '$' | '>'; text: string }[] = [
  { prompt: '$', text: 'nmap -sV -p- 10.10.14.22' },
  { prompt: '>', text: '22/tcp open ssh OpenSSH 8.2p1' },
  { prompt: '>', text: '80/tcp open http nginx 1.18.0' },
  { prompt: '$', text: 'gobuster dir -u http://target -w common.txt' },
  { prompt: '$', text: 'sqlmap -u target --dbs --batch' },
  { prompt: '$', text: 'hydra -l admin -P rockyou.txt ssh://10.10.14.5' },
  { prompt: '$', text: 'hashcat -m 0 hash.txt rockyou.txt' },
  { prompt: '$', text: 'nc -lvnp 4444' },
  { prompt: '>', text: 'connection received on port 4444' },
  { prompt: '$', text: 'whoami && id' },
  { prompt: '>', text: 'uid=0(root) gid=0(root)' },
  { prompt: '$', text: '+6 máquinas nuevas esta semana' },
  { prompt: '$', text: '40+ laboratorios activos' },
  { prompt: '$', text: 'contenedores Kali listos en segundos' },
  { prompt: '$', text: 'VPN embebida disponible' },
  { prompt: '>', text: 'despliega tu red aislada' },
  { prompt: '>', text: 'explota, documenta, repite' },
];

const TOTAL_SLOTS = STATIC_LINES.length + 1;

/**
 * Illustrative terminal-style ticker — not wired to a real feed. Cycles
 * through a live-looking counter and a few short lines so the login
 * screen's brand panel reads as a running system log, not a static badge.
 * Every change (a new line, or the counter ticking up) gets retyped
 * character-by-character, like a console printing fresh output.
 */
export function TerminalTicker({ className }: { className?: string }) {
  const [count, setCount] = useState(COUNT_START);
  const [slot, setSlot] = useState(0);
  const slotRef = useRef(0);
  slotRef.current = slot;

  useEffect(() => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      prefersReducedMotion();
    if (reduceMotion) return;

    const timeouts: ReturnType<typeof setTimeout>[] = [];

    const tickCount = () => {
      const delay = COUNT_MIN_DELAY_MS + Math.random() * (COUNT_MAX_DELAY_MS - COUNT_MIN_DELAY_MS);
      timeouts.push(
        setTimeout(() => {
          const step = COUNT_MIN_STEP + Math.floor(Math.random() * (COUNT_MAX_STEP - COUNT_MIN_STEP + 1));
          setCount((c) => c + step);
          tickCount();
        }, delay),
      );
    };
    tickCount();

    const rotateId = setInterval(() => {
      setSlot((s) => (s + 1) % TOTAL_SLOTS);
    }, ROTATE_INTERVAL_MS);

    return () => {
      timeouts.forEach(clearTimeout);
      clearInterval(rotateId);
    };
  }, []);

  const line =
    slot === 0
      ? { prompt: '$' as const, text: `${count.toLocaleString('es-MX')} vulnerabilidades documentadas` }
      : STATIC_LINES[slot - 1];

  // Keyed off `slot`, not `line.text` — a rotation (slot change) gets the
  // full delete-and-retype; the counter ticking to a new value within slot
  // 0 just updates the number in place once it's finished typing, instead
  // of restarting the whole animation every 1-4s.
  const typed = useTypewriter(line.text, TYPE_CPS, slot);

  return (
    <div className={className} aria-live="off">
      {/* Old-school bash/xterm look: ASCII box-drawing corners, a faint
          scanline texture, a real "bash — user@host: ~" title, and an
          actual shell prompt (root@host:~# ) instead of a bare $/> — no
          glow, no rounded corners, left-aligned so the typed line grows
          the normal left-to-right way instead of re-centering itself. */}
      <div className="relative border border-primary/40 bg-black">
        <span aria-hidden="true" className="absolute -top-[10px] -left-[8px] text-sm text-primary/60">┌</span>
        <span aria-hidden="true" className="absolute -top-[10px] -right-[8px] text-sm text-primary/60">┐</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -left-[8px] text-sm text-primary/60">└</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -right-[8px] text-sm text-primary/60">┘</span>

        {/* Faint scanlines — texture, not glow. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, #fff 0px, #fff 1px, transparent 1px, transparent 3px)',
          }}
        />

        <div className="border-b border-primary/25 px-4 py-1.5 text-[10px] uppercase tracking-widest text-primary/70">
          bash — root@cibersistema: ~
        </div>
        <p className="px-4 py-3 text-left">
          <span aria-hidden="true" className="text-primary">root@cibersistema:~#</span>{' '}
          <span className="tabular-nums">{typed}</span>{' '}
          <span aria-hidden="true" className="term-cursor" />
        </p>
      </div>
    </div>
  );
}
