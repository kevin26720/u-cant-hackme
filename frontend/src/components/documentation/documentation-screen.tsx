'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ModuleTitle } from '@/components/ui/module-title';
import { FIGMA } from '@/components/skill-tree/app-shell';
import { DOC_INDEX } from './doc-data';
import { DocSections } from './doc-sections';

/** The section the reader is on: the last one whose top has passed the upper fifth of the window. */
function useActiveSection(ids: readonly string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = ids.find((id) => seen.get(id));
        if (first) setActive(first);
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

const IDS = DOC_INDEX.map((s) => s.id);

/**
 * /documentation: the user guide (Nielsen heuristic #10, help and documentation). Public, like the landing, so it can
 * be read before signing up; it needs no session and calls no API. Desktop layout: a sticky index on the left whose
 * entries are plain anchors (they work without JavaScript) and the sections on the right. The look is the app's:
 * dark base, panels of the shell, neon-green accent and the unified module title.
 */
export function DocumentationScreen() {
  const router = useRouter();
  const active = useActiveSection(IDS);

  // "Volver" goes back to wherever the reader came from (landing, Ajustes…) and falls back to the landing when the
  // page was opened directly, where there is no history to go back to.
  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push('/');
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: FIGMA.base, color: '#fff' }}>
      <header
        className="sticky top-0 z-30 flex h-16 items-center justify-between border-b px-6 backdrop-blur-md"
        style={{ borderColor: FIGMA.edge, background: 'rgba(12,18,34,0.9)' }}
      >
        <Link href="/" aria-label="Inicio" className="flex h-full items-center">
          <Image src="/logo-pantera-cabeza.png" alt="Pantera" width={63} height={52} priority className="h-10 w-auto object-contain" />
        </Link>
        <button
          type="button"
          onClick={goBack}
          className="flex items-center gap-2 rounded-full border px-4 py-2 font-terminal text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
          style={{ borderColor: FIGMA.accent, color: FIGMA.accent }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Volver
        </button>
      </header>

      <div className="mx-auto flex max-w-[1280px] gap-10 px-6 pb-16 pt-8">
        <nav aria-label="Índice de la documentación" className="sticky top-24 hidden h-fit w-64 shrink-0 lg:block">
          <p className="mb-3 font-terminal text-xs font-bold uppercase tracking-wide" style={{ color: FIGMA.muted }}>
            En esta página
          </p>
          <ol className="m-0 list-none space-y-1 p-0">
            {DOC_INDEX.map((s, i) => {
              const current = s.id === active;
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    aria-current={current ? 'location' : undefined}
                    className="flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                    style={{
                      borderColor: current ? FIGMA.accent : 'transparent',
                      color: current ? FIGMA.accent : '#C8CBD3',
                      background: current ? 'rgba(155,232,1,0.08)' : undefined,
                    }}
                  >
                    <span className="font-terminal text-xs" style={{ color: FIGMA.muted }}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {s.label}
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>

        <main className="min-w-0 flex-1">
          <ModuleTitle>DOCUMENTACIÓN Y AYUDA</ModuleTitle>
          <p className="mt-4 max-w-3xl text-base leading-relaxed" style={{ color: '#C8CBD3' }}>
            Guía para entender qué es la plataforma, cómo se resuelve un reto y qué hace cada módulo. Usa el índice para ir directo a lo que
            necesitas.
          </p>

          {/* The index of small screens: the sticky one is for desktop. */}
          <nav aria-label="Índice de la documentación (compacto)" className="mt-6 flex flex-wrap gap-2 lg:hidden">
            {DOC_INDEX.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: FIGMA.edge, color: '#C8CBD3' }}>
                {s.label}
              </a>
            ))}
          </nav>

          <div className="mt-8">
            <DocSections />
          </div>
        </main>
      </div>
    </div>
  );
}
