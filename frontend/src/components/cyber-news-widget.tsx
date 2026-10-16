'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { api } from '@/lib/api';
import type { CyberNewsItem } from '@/lib/types';

type Lang = 'es' | 'en';

type CyberNewsWidgetProps = {
  lang?: Lang;
};

const TEXTS: Record<Lang, {
  title: string;
  viewAll: string;
  loadingAria: string;
  loadError: string;
  empty: string;
}> = {
  es: {
    title: 'Resumen de Amenazas',
    viewAll: 'VER TODO',
    loadingAria: 'Cargando inteligencia de amenazas',
    loadError: 'No se pudo cargar el feed de inteligencia en este momento.',
    empty: 'El feed esta tranquilo por ahora. Revisa la vista completa para mas novedades.',
  },
  en: {
    title: 'Threat Intel Snapshot',
    viewAll: 'VIEW ALL',
    loadingAria: 'Loading threat intel',
    loadError: 'Unable to load threat intel feed right now.',
    empty: 'Threat feed currently quiet. Check full feed for latest updates.',
  },
};

export function CyberNewsWidget({ lang = 'es' }: CyberNewsWidgetProps) {
  const [items, setItems] = useState<CyberNewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const t = TEXTS[lang];

  useEffect(() => {
    setLoading(true);
    setError(null);
    api.news
      .latest(4)
      .then((res) => setItems((res.items ?? []) as CyberNewsItem[]))
      .catch(() => {
        setItems([]);
        setError(t.loadError);
      })
      .finally(() => setLoading(false));
  }, [t.loadError]);

  const hasItems = items.length > 0;

  return (
    <motion.section 
      className="px-6 pb-24 max-w-7xl mx-auto" 
      id="threat-intel"
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-100px" }}
      transition={{ duration: 0.6 }}
    >
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-base tracking-[0.25em] text-green-300 uppercase">{t.title}</h2>
        <a href="/api/auth/sign-in" className="text-sm tracking-[0.2em] text-green-400/70 hover:text-green-300">
          {t.viewAll}
        </a>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-live="polite" aria-label={t.loadingAria}>
          {Array.from({ length: 4 }).map((_, i) => (
            <article key={i} className="border border-green-400/20 bg-[#0d2418] p-4 animate-pulse">
              <div className="h-5 w-24 bg-green-400/20 mb-3" />
              <div className="h-5 w-5/6 bg-green-400/15 mb-2" />
              <div className="h-5 w-full bg-green-400/10" />
            </article>
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="border border-amber-400/30 bg-amber-500/10 p-4 text-amber-200 text-base tracking-wide">
          {error}
        </div>
      )}

      {!loading && !error && !hasItems && (
        <div className="border border-green-400/20 bg-[#0d2418] p-4 text-green-200/80 text-base tracking-wide">
          {t.empty}
        </div>
      )}

      {!loading && hasItems && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((item, idx) => (
            <article
              key={`${item.source}-${item.id}`}
              className="border border-green-400/20 bg-[#0d2418] p-4 ui-hover-lift"
              style={{ animation: `ui-fade-up 420ms ease ${idx * 80}ms both` }}
            >
              <p className="text-sm tracking-[0.2em] text-green-400/50 uppercase">{item.source}</p>
              <a href={item.url} target="_blank" rel="noreferrer" className="mt-2 block text-sm font-semibold text-green-300 hover:underline">
                {item.title}
              </a>
              <p className="mt-2 text-sm text-green-400/60 line-clamp-3">{item.summary}</p>
            </article>
          ))}
        </div>
      )}
    </motion.section>
  );
}
