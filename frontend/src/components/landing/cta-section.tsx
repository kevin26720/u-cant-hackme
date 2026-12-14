'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { AUTH_LINKS, type LandingCopy } from './content';

export function CtaSection({ t }: { t: LandingCopy }) {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-24">
      <motion.div
        className="relative overflow-hidden rounded-3xl border border-primary/30 bg-card p-12 text-center md:p-16"
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.45 }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{ background: 'radial-gradient(ellipse at 50% 120%, var(--primary), transparent 60%)' }}
        />
        <h2 className="relative font-terminal text-3xl font-bold md:text-5xl">{t.finalTitle}</h2>
        <p className="relative mt-3 text-muted-foreground">{t.finalBody}</p>
        <div className="relative mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a href={AUTH_LINKS.register} className="rounded-full bg-primary px-8 py-3 text-sm font-bold text-primary-foreground shadow-[0_0_28px_-4px_var(--primary)] transition-transform hover:scale-[1.03]">
            {t.getStarted}
          </a>
          <a href={AUTH_LINKS.login} className="rounded-full border border-border px-8 py-3 text-sm font-semibold transition-colors hover:border-primary hover:text-primary">
            {t.signIn}
          </a>
        </div>
      </motion.div>
    </section>
  );
}
