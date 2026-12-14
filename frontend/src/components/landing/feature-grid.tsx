'use client';

import { motion } from 'framer-motion';
import type { LandingCopy } from './content';

export function FeatureGrid({ t }: { t: LandingCopy }) {
  return (
    <section id="modules" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24">
      <h2 className="font-terminal text-3xl font-bold md:text-4xl">{t.modulesTitle}</h2>
      <p className="mt-2 text-muted-foreground">{t.modulesSub}</p>
      <div className="mt-10 grid gap-5 sm:grid-cols-2">
        {t.modules.map((m, i) => (
          <motion.article
            key={m.tag}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ delay: i * 0.08, duration: 0.4 }}
            className="group relative overflow-hidden rounded-2xl border border-border bg-card p-7 transition-colors hover:border-primary/60"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-30"
              style={{ background: 'var(--primary)' }}
            />
            <span className="font-terminal text-[11px] tracking-widest text-primary">[ {m.tag} ]</span>
            <h3 className="mt-3 text-xl font-semibold">{m.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{m.desc}</p>
          </motion.article>
        ))}
      </div>
    </section>
  );
}
