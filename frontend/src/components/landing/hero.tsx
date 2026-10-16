'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';
import PantherAnimation from '@/animations/PantherAnimation';
import { HackerText } from '@/components/hacker-text';
import { AUTH_LINKS, type LandingCopy } from './content';

export function Hero({ t }: { t: LandingCopy }) {
  return (
    <section className="relative mx-auto grid min-h-[88vh] max-w-6xl items-center gap-8 px-6 py-16 lg:grid-cols-2">
      {/* radial glow behind the panther */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-1/2 h-[520px] w-[520px] -translate-y-1/2 rounded-full opacity-30 blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--primary) 0%, transparent 65%)' }}
      />

      <motion.div
        className="relative z-10"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 font-terminal text-[11px] tracking-widest text-primary">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
          {t.heroTag}
        </p>
        <h1 className="font-terminal text-5xl font-bold leading-[1.02] md:text-7xl">
          {t.heroTitle[0]}
          <br />
          <HackerText text={t.heroTitle[1]} className="text-primary" intervalMs={7000} />
          <span
            className="ml-2 inline-block h-[0.8em] w-[0.45em] animate-pulse bg-primary align-baseline"
            aria-hidden="true"
          />
        </h1>
        <p className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground md:text-lg">{t.heroBody}</p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <a
            href={AUTH_LINKS.register}
            className="group inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 text-sm font-bold text-primary-foreground shadow-[0_0_28px_-4px_var(--primary)] transition-transform hover:scale-[1.03]"
          >
            {t.getStarted}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </a>
          <a
            href={AUTH_LINKS.login}
            className="inline-flex items-center rounded-full border border-border px-7 py-3 text-sm font-semibold transition-colors hover:border-primary hover:text-primary"
          >
            {t.signIn}
          </a>
          <a href="#modules" className="inline-flex items-center px-3 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground">
            {t.ctaSecondary} ↓
          </a>
        </div>
      </motion.div>

      <motion.div
        className="relative z-10 mx-auto aspect-square w-full max-w-[560px]"
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, delay: 0.15 }}
        aria-hidden="true"
      >
        <PantherAnimation />
      </motion.div>
    </section>
  );
}
