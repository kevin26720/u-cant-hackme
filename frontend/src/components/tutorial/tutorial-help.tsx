'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import {
  TUTORIALS,
  markTutorialSeen,
  markTutorialSkipped,
  pendingTopics,
  type TutorialStep,
  type TutorialTopic,
} from '@/lib/tutorials';

const ACCENT = '#9BE801';

/** The section of /documentation (ids in documentation/doc-data.ts) that explains each tutorial topic. */
const DOC_SECTION: Record<TutorialTopic, string> = {
  retos: 'mapa',
  eventos: 'eventos',
  ranking: 'gamificacion',
  puntos: 'gamificacion',
  usoPuntos: 'gamificacion',
  foro: 'foro',
};

interface FlatStep extends TutorialStep {
  topic: TutorialTopic;
}

const flatten = (topics: TutorialTopic[]): FlatStep[] =>
  topics.flatMap((t) => TUTORIALS[t].steps.map((s) => ({ ...s, topic: t })));

/**
 * The "?" button of a module plus its tutorial modal. Given the topics of the screen it
 *  - opens on its own the first time the player sees them (topics already seen for good or skipped this session are left out),
 *  - reopens all of them on demand from the "?" button,
 *  - chains the steps of every topic in one short, consecutive sequence.
 * "Saltar" closes it until the next session; "No mostrar de nuevo" (or finishing) remembers it for the account.
 */
export function TutorialHelp({ topics, className = '' }: { topics: TutorialTopic[]; className?: string }) {
  const userId = useAuth((s) => s.user?.id);
  const [shown, setShown] = useState<TutorialTopic[] | null>(null);
  const [index, setIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const topicsKey = topics.join(',');

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!userId) return;
    const pending = pendingTopics(userId, topics);
    if (pending.length) {
      setShown(pending);
      setIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, topicsKey]);

  const steps = shown ? flatten(shown) : [];
  const step = steps[index];
  const last = index === steps.length - 1;

  const close = useCallback(() => setShown(null), []);
  const skip = useCallback(() => {
    if (userId && shown) shown.forEach((t) => markTutorialSkipped(userId, t));
    close();
  }, [userId, shown, close]);
  const dismissForGood = useCallback(() => {
    if (userId && shown) shown.forEach((t) => markTutorialSeen(userId, t));
    close();
  }, [userId, shown, close]);

  useEffect(() => {
    if (!shown) return;
    primaryRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, index, skip]);

  const Icon = step?.icon;
  return (
    <>
      <button
        type="button"
        data-testid="tutorial-open"
        aria-label={`ayuda: cómo funciona ${topics.map((t) => TUTORIALS[t].label).join(' y ')}`}
        title="ver tutorial"
        onClick={() => {
          setShown(topics);
          setIndex(0);
        }}
        className={`tutorial-help inline-flex shrink-0 items-center justify-center rounded-full text-[#9BE801]/70 transition-colors hover:bg-[#9BE801]/10 hover:text-[#9BE801] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] ${className}`}
      >
        <HelpCircle className="h-full w-full" aria-hidden="true" />
      </button>

      {mounted && shown && step && Icon &&
        createPortal(
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" onMouseDown={(e) => e.target === e.currentTarget && skip()}>
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="tutorial-title"
              data-testid="tutorial-modal"
              className="map-zoom w-full max-w-[440px] rounded-lg border p-6 shadow-2xl"
              style={{ background: '#0C1222', borderColor: 'rgba(155,232,1,0.35)', boxShadow: '0 0 28px rgba(155,232,1,0.12)' }}
            >
              <div className="mb-3 flex items-center justify-between font-terminal text-[11px] uppercase tracking-widest" style={{ color: ACCENT }}>
                <span>tutorial · {TUTORIALS[step.topic].label}</span>
                <span data-testid="tutorial-progress" aria-label={`paso ${index + 1} de ${steps.length}`}>
                  {index + 1}/{steps.length}
                </span>
              </div>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md" style={{ background: 'rgba(155,232,1,0.12)', color: ACCENT }}>
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="tutorial-title" className="font-terminal text-lg font-bold lowercase" style={{ color: ACCENT }}>
                    {step.title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/80">{step.body}</p>
                </div>
              </div>

              <div className="mt-4 flex gap-1" aria-hidden="true">
                {steps.map((_, i) => (
                  <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= index ? ACCENT : 'rgba(255,255,255,0.15)' }} />
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-white/55">
                  <button type="button" onClick={skip} className="underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]">
                    saltar
                  </button>
                  <button type="button" onClick={dismissForGood} className="underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]">
                    no mostrar de nuevo
                  </button>
                  <a
                    href={`/documentation#${DOC_SECTION[step.topic]}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                  >
                    ver en la guía
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  {index > 0 && (
                    <button
                      type="button"
                      onClick={() => setIndex(index - 1)}
                      className="rounded border border-white/20 px-3 py-1.5 font-terminal text-xs lowercase text-white/80 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                    >
                      atrás
                    </button>
                  )}
                  <button
                    ref={primaryRef}
                    type="button"
                    data-testid="tutorial-next"
                    onClick={() => (last ? dismissForGood() : setIndex(index + 1))}
                    className="rounded px-4 py-1.5 font-terminal text-xs font-bold lowercase text-[#0C1222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    style={{ background: ACCENT }}
                  >
                    {last ? '¡entendido!' : 'siguiente'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
