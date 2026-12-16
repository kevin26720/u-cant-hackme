'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { useCelebrationSlot } from '@/lib/celebration-gate';
import { api, ApiError } from '@/lib/api';
import {
  DIFFICULTY_OPTIONS, EMPTY_ANSWERS, HINTS_OPTIONS, isSurveyComplete, STAR_LABELS, SURVEY_COMMENT_MAX, TIME_OPTIONS,
  toSurveyPayload, type Option, type SurveyAnswers,
} from '@/lib/surveys';
import type { SurveyCandidate } from '@/lib/survey-store';

const ACCENT = '#9BE801';
const BASE = '#0C1222';
const PANEL = '#222B42';
const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';

/** One closed question: a row of radio chips. */
function Choice<T extends string>({ legend, options, value, onChange }: { legend: string; options: Option<T>[]; value: T | ''; onChange: (v: T) => void }) {
  return (
    <fieldset className="mt-4">
      <legend className="mb-2 text-[13px] text-white/85">{legend}</legend>
      <div role="radiogroup" aria-label={legend} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className="rounded-full border px-3 py-1.5 text-[12px] lowercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
              style={{ background: on ? ACCENT : 'transparent', color: on ? BASE : '#C8CBD3', borderColor: on ? ACCENT : '#56617C', fontWeight: on ? 700 : 400 }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * "¿Qué tal estuvo el reto?" — four quick questions and an optional comment, offered once after an OFFICIAL
 * challenge is solved. It holds a celebration slot while open (so nothing else starts under it) and is only
 * mounted by SurveyHost once the "reto completado" / chest / creator animations are over. Animations are the
 * shared `cc-*` ones, which "menos animaciones" and the OS setting switch off. Skipping always works and is
 * remembered, so the player is not asked again.
 */
export function PostChallengeSurvey({ candidate, onClose }: { candidate: SurveyCandidate; onClose: () => void }) {
  useCelebrationSlot();
  const uid = useId();
  const [answers, setAnswers] = useState<SurveyAnswers>(EMPTY_ANSWERS);
  const [hover, setHover] = useState(0);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  const skipRef = useRef<HTMLButtonElement>(null);
  const set = <K extends keyof SurveyAnswers>(k: K, v: SurveyAnswers[K]) => setAnswers((a) => ({ ...a, [k]: v }));

  useEffect(() => {
    skipRef.current?.focus();
  }, []);

  async function send(skipped: boolean) {
    if (sending) return;
    if (!skipped && !isSurveyComplete(answers)) return;
    setSending(true);
    setFailure(null);
    try {
      await api.surveys.submit(skipped ? { template_id: candidate.templateId, skipped: true } : toSurveyPayload(candidate.templateId, answers));
      if (skipped) onClose();
      else setThanks(true);
    } catch (err) {
      // 409/403: it was answered elsewhere or does not apply any more: nothing left to ask.
      if (err instanceof ApiError && (err.status === 409 || err.status === 403)) return onClose();
      if (skipped) return onClose();
      setFailure(err instanceof ApiError ? err.message : 'No se pudo enviar. Inténtalo de nuevo.');
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    if (!thanks) return;
    const t = setTimeout(onClose, 1600);
    return () => clearTimeout(t);
  }, [thanks, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !thanks && void send(true);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thanks, sending]);

  const shown = hover || answers.satisfaction;
  return createPortal(
    <div className="cc-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" data-testid="survey-modal">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        className="cc-window relative max-h-[94vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6 text-left"
        style={{ background: BASE, borderColor: 'rgba(155,232,1,0.35)', boxShadow: '0 0 24px rgba(155,232,1,0.15)', fontFamily: MONO }}
      >
        {thanks ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
            <CheckCircle2 size={40} style={{ color: ACCENT }} />
            <p className="text-lg font-bold lowercase text-white">¡gracias por tu opinión!</p>
            <p className="text-[13px] text-white/60">nos ayuda a mejorar los retos.</p>
          </div>
        ) : (
          <>
            <p className="text-[11px] uppercase tracking-widest" style={{ color: ACCENT }}>
              <span aria-hidden="true">&gt; </span>retroalimentación · 1 minuto
            </p>
            <h2 id={`${uid}-title`} className="mt-1 text-xl font-bold lowercase text-white">
              ¿qué tal estuvo «{candidate.title}»?
            </h2>

            <fieldset className="mt-4">
              <legend className="mb-2 text-[13px] text-white/85">¿qué tanto te gustó este reto?</legend>
              <div role="radiogroup" aria-label="satisfacción" className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={answers.satisfaction === n}
                    aria-label={`${n} de 5: ${STAR_LABELS[n]}`}
                    onMouseEnter={() => setHover(n)}
                    onClick={() => set('satisfaction', n)}
                    className="rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                  >
                    <Star size={30} fill={n <= shown ? ACCENT : 'transparent'} style={{ color: n <= shown ? ACCENT : '#56617C' }} />
                  </button>
                ))}
                <span className="ml-2 text-[12px] lowercase text-white/60" aria-live="polite">{STAR_LABELS[shown]}</span>
              </div>
            </fieldset>

            <Choice legend={`comparado con su dificultad${candidate.difficulty ? ` (${candidate.difficulty})` : ''}, lo sentiste…`} options={DIFFICULTY_OPTIONS} value={answers.difficulty_felt} onChange={(v) => set('difficulty_felt', v)} />
            <Choice legend="si usaste pistas, ¿te ayudaron sin darte la respuesta?" options={HINTS_OPTIONS} value={answers.hints_usefulness} onChange={(v) => set('hints_usefulness', v)} />
            <Choice legend={`¿el tiempo estimado${candidate.minutes ? ` (${candidate.minutes} min)` : ''} coincidió con lo que te tomó?`} options={TIME_OPTIONS} value={answers.time_felt} onChange={(v) => set('time_felt', v)} />

            <div className="mt-4">
              <label htmlFor={`${uid}-comment`} className="mb-2 block text-[13px] text-white/85">
                ¿alguna sugerencia sobre el laboratorio o el enunciado? <span className="text-white/45">(opcional)</span>
              </label>
              <textarea
                id={`${uid}-comment`}
                value={answers.comment}
                maxLength={SURVEY_COMMENT_MAX}
                rows={3}
                onChange={(e) => set('comment', e.target.value)}
                className="w-full resize-none rounded-lg border p-2.5 text-[13px] text-white outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                style={{ background: PANEL, borderColor: '#56617C' }}
              />
              <p className="mt-1 text-right text-[11px] text-white/45">{answers.comment.length}/{SURVEY_COMMENT_MAX}</p>
            </div>

            {failure && <p role="alert" className="mt-2 text-[12px] text-red-400">{failure}</p>}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <button
                ref={skipRef}
                type="button"
                onClick={() => void send(true)}
                disabled={sending}
                className="rounded-full px-3 py-2 text-[13px] lowercase text-white/70 underline-offset-4 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] disabled:opacity-50"
              >
                omitir encuesta
              </button>
              <button
                type="button"
                onClick={() => void send(false)}
                disabled={!isSurveyComplete(answers) || sending}
                className="flex items-center gap-2 rounded-full px-5 py-2 text-[13px] font-bold lowercase transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40"
                style={{ background: ACCENT, color: BASE }}
              >
                {sending && <Loader2 size={14} className="animate-spin" />}
                enviar
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
