'use client';

import { useEffect, useState } from 'react';
import { BookOpen, Lightbulb, Loader2, Lock } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { HintState } from '@/lib/types';
import { MarkdownView } from './markdown-view';

/**
 * "Pistas (k/N)": revealed hints in order and a button for the next one. Before solving, every hint
 * lowers the points (round(P × (1 − 0.7 × k / N)), computed by the backend), so the button says what
 * it costs and asks for confirmation with the points that would be left. After solving, hints are free.
 */
export function HintsBlock({
  state,
  revealing,
  error,
  onReveal,
  color,
}: {
  state: HintState;
  revealing: boolean;
  error?: string | null;
  onReveal: () => void;
  color: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const k = state.revealed.length;
  const left = k < state.total;
  const cost = Math.max(0, state.points_now - state.points_next);

  if (state.total === 0) {
    return (
      <p className="text-[11px] lowercase opacity-70" style={{ color: 'var(--st-text-secondary)' }}>
        este reto no tiene pistas.
      </p>
    );
  }

  return (
    <section aria-label="pistas" className="flex min-w-0 flex-col gap-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold lowercase tracking-wide" style={{ color }}>
        <Lightbulb size={13} aria-hidden="true" />
        Pistas ({k}/{state.total})
      </p>
      {k > 0 && (
        <ol className="flex flex-col gap-1.5">
          {state.revealed.map((h, i) => (
            <li key={i} className="flex min-w-0 gap-2 text-xs leading-relaxed" style={{ color: 'var(--st-text-secondary)' }}>
              <span className="shrink-0 font-mono" style={{ color }}>{i + 1}.</span>
              <span className="min-w-0 break-words">{h}</span>
            </li>
          ))}
        </ol>
      )}
      {left && !confirming && (
        <button
          type="button"
          onClick={() => (state.solved ? onReveal() : setConfirming(true))}
          disabled={revealing}
          className="flex w-fit items-center gap-2 px-3 py-1.5 text-xs font-semibold tracking-wide disabled:cursor-wait disabled:opacity-60"
          style={{ border: `1px dashed ${color}`, color }}
        >
          {revealing && <Loader2 size={12} className="animate-spin" />}
          {state.solved ? `Ver pista ${k + 1} (sin coste)` : `Ver pista ${k + 1} (−${cost} pts)`}
        </button>
      )}
      {left && confirming && (
        <div
          role="alertdialog"
          aria-label="confirmar pista"
          className="flex flex-col gap-2 p-3 text-xs"
          style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
        >
          <p>
            Si la ves, resolver este reto te dará <strong style={{ color }}>{state.points_next} pts</strong> en lugar de{' '}
            {state.points_now} pts.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onReveal();
              }}
              className="px-3 py-1 font-semibold"
              style={{ background: color, color: '#0C1222' }}
            >
              ver pista {k + 1}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="px-3 py-1" style={{ border: '1px solid var(--st-border)' }}>
              cancelar
            </button>
          </div>
        </div>
      )}
      {!left && (
        <p className="text-[11px] lowercase opacity-70" style={{ color: 'var(--st-text-secondary)' }}>
          ya has visto todas las pistas.
        </p>
      )}
      {error && (
        <p className="text-[11px]" style={{ color: 'var(--st-color-critical)' }}>
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * "Solución": locked until the challenge is solved (an admin always sees it). The writeup is fetched
 * only when unlocked and shown as safe Markdown.
 */
export function SolutionBlock({ templateId, unlocked, color }: { templateId: string; unlocked: boolean; color: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setOpen(false);
    setText(null);
    setMessage(null);
  }, [templateId]);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (text !== null) return;
    setLoading(true);
    setMessage(null);
    try {
      setText((await api.labs.solution(templateId)).solution_md);
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.status === 404
          ? 'este reto todavía no tiene guía.'
          : err instanceof ApiError
            ? err.message
            : 'no se pudo cargar la guía.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="solución" className="flex min-w-0 flex-col gap-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold lowercase tracking-wide" style={{ color }}>
        <BookOpen size={13} aria-hidden="true" />
        Solución
      </p>
      {!unlocked ? (
        <p className="flex items-center gap-2 text-xs" style={{ color: 'var(--st-text-secondary)' }}>
          <Lock size={12} aria-hidden="true" />
          Resuelve el reto para ver la guía
        </p>
      ) : (
        <>
          <button
            type="button"
            onClick={toggle}
            className="w-fit px-3 py-1.5 text-xs font-semibold lowercase tracking-wide"
            style={{ border: `1px solid ${color}`, color }}
          >
            {open ? 'ocultar guía' : 'ver guía'}
          </button>
          {open && loading && <Loader2 size={14} className="animate-spin" style={{ color }} />}
          {open && message && (
            <p className="text-[11px]" style={{ color: 'var(--st-text-secondary)' }}>
              {message}
            </p>
          )}
          {open && text !== null && (
            <div className="min-w-0 p-3" style={{ border: '1px solid var(--st-border)' }}>
              <MarkdownView source={text} accent={color} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
