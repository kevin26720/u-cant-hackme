'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { LandingCopy } from './content';
import { prefersReducedMotion } from '@/lib/reduced-motion';

const SCRIPT: Array<{ p: '$' | '>'; text: string }> = [
  { p: '$', text: 'nmap -sV -p- 10.10.14.22' },
  { p: '>', text: '22/tcp  open  ssh   OpenSSH 8.2p1' },
  { p: '>', text: '80/tcp  open  http  nginx 1.18.0' },
  { p: '$', text: 'sqlmap -u http://target/?id=1 --dbs --batch' },
  { p: '>', text: '[+] available databases: ctf_users, flag_store' },
  { p: '$', text: 'nc -lvnp 4444' },
  { p: '>', text: 'connection received on 10.10.14.22' },
  { p: '$', text: 'whoami && id' },
  { p: '>', text: 'uid=0(root) gid=0(root)  ✔ FLAG CAPTURED' },
];

export function TerminalDemo({ t }: { t: LandingCopy }) {
  const [shown, setShown] = useState(0);
  const [chars, setChars] = useState(0);

  useEffect(() => {
    const reduce = prefersReducedMotion();
    if (reduce) {
      setShown(SCRIPT.length);
      return;
    }
    const line = SCRIPT[shown];
    const advance = (ms: number) => {
      const id = setTimeout(() => { setShown((s) => s + 1); setChars(0); }, ms);
      return () => clearTimeout(id);
    };
    if (!line) {
      const id = setTimeout(() => { setShown(0); setChars(0); }, 4000);
      return () => clearTimeout(id);
    }
    if (line.p === '>') return advance(350);
    if (chars < line.text.length) {
      const id = setTimeout(() => setChars((c) => c + 1), 28);
      return () => clearTimeout(id);
    }
    return advance(450);
  }, [shown, chars]);

  const done = SCRIPT.slice(0, shown);
  const current = SCRIPT[shown];

  return (
    <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-24">
      <h2 className="font-terminal text-3xl font-bold md:text-4xl">{t.howTitle}</h2>
      <p className="mt-2 text-muted-foreground">{t.howSub}</p>

      <div className="mt-10 grid items-center gap-10 lg:grid-cols-2">
        <ol className="space-y-6">
          {t.steps.map((s, i) => (
            <motion.li
              key={s.title}
              className="flex gap-4"
              initial={{ opacity: 0, x: -14 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1, duration: 0.4 }}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/50 font-terminal text-sm font-bold text-primary">
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.desc}</p>
              </div>
            </motion.li>
          ))}
        </ol>

        <div
          className="overflow-hidden rounded-xl border border-border bg-[#0A0F16] shadow-[0_0_60px_-20px_var(--primary)]"
          role="img"
          aria-label="Demostración de una sesión de terminal"
        >
          <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-destructive/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-warning/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-primary/80" />
            <span className="ml-3 font-terminal text-xs text-muted-foreground">kali@cibersistema:~</span>
          </div>
          <div className="min-h-[300px] space-y-1.5 p-5 font-terminal text-[13px] leading-relaxed" aria-hidden="true">
            {done.map((l, i) => (
              <div key={i} className={l.p === '$' ? 'text-foreground' : 'text-muted-foreground'}>
                <span className="mr-2 text-primary">{l.p}</span>{l.text}
              </div>
            ))}
            {current && current.p === '$' && (
              <div className="text-foreground">
                <span className="mr-2 text-primary">$</span>{current.text.slice(0, chars)}
                <span className="ml-0.5 inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-primary" />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
