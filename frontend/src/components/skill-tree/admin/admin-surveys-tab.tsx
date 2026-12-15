'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { SurveySummary, SurveyTemplateRow } from '@/lib/surveys';

const GREEN = '#9BE801';
const AMBER = '#F5B544';
const RED = '#EF6B6B';
const BLUE = '#5B9DFF';
const DIFFICULTY_LABEL: Record<string, string> = { easy: 'fácil', medium: 'media', hard: 'difícil', insane: 'insana' };

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

function Kpi({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="rounded-lg border p-3" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }} data-testid={testId}>
      <p className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--st-text-secondary)' }}>{label}</p>
      <p className="mt-1 text-xl font-bold" style={{ color: GREEN }}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)' }} title={hint}>{hint}</p>}
    </div>
  );
}

function Card({ title, subtitle, children, testId }: { title: string; subtitle?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-lg border p-4" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }} data-testid={testId}>
      <h3 className="text-sm font-semibold lowercase" style={{ color: 'var(--st-text-primary)' }}>{title}</h3>
      {subtitle && <p className="mt-0.5 text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)' }}>{subtitle}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A horizontal bar per option: label, bar scaled to the largest value, count and share. */
export function BarList({ rows, total }: { rows: Array<{ label: string; value: number; color: string }>; total: number }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[9rem_1fr_5rem] items-center gap-2 text-[12px]">
          <span className="truncate lowercase" style={{ color: 'var(--st-text-secondary)' }}>{r.label}</span>
          <span className="h-3 rounded-full" style={{ background: 'var(--st-border)' }} aria-hidden="true">
            <span className="block h-3 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
          </span>
          <span className="text-right tabular-nums" style={{ color: 'var(--st-text-primary)' }}>{r.value} · {pct(r.value, total)}%</span>
        </li>
      ))}
    </ul>
  );
}

/** One 100% bar split in segments (colour + count), with the legend as text for screen readers and the title. */
export function StackedBar({ segments }: { segments: Array<{ label: string; value: number; color: string }> }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  if (total === 0) return <span className="text-[11px]" style={{ color: 'var(--st-text-secondary)' }}>sin datos</span>;
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full" role="img" aria-label={segments.map((s) => `${s.label}: ${pct(s.value, total)}%`).join(', ')}>
        {segments.map((s) => s.value > 0 && <span key={s.label} title={`${s.label}: ${s.value}`} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />)}
      </div>
      <p className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--st-text-secondary)' }}>
        {segments.map((s) => `${s.label} ${pct(s.value, total)}%`).join(' · ')}
      </p>
    </div>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <p className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)' }}>
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden="true" />{i.label}</span>
      ))}
    </p>
  );
}

const rowLabel = (r: SurveyTemplateRow | null) => (r ? `${r.name} · ${r.avg_satisfaction.toFixed(2)} ★ (${r.answered})` : 'aún no hay suficientes retos valorados');

/**
 * "Satisfacción" (admins only): results of the post-challenge survey of the official challenges — KPIs, the
 * distribution of the stars, how the difficulty and the time felt against what each challenge states, how useful
 * the hints were, and the latest anonymous comments. A selector narrows everything to one challenge.
 */
export function AdminSurveysTab() {
  const [templateId, setTemplateId] = useState('');
  const [data, setData] = useState<SurveySummary | null>(null);
  const [templates, setTemplates] = useState<SurveyTemplateRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.admin
      .surveys(templateId || undefined)
      .then((d) => {
        setData(d);
        setTemplates((prev) => (d.templates.length >= prev.length ? d.templates : prev));
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No se pudieron cargar las encuestas'));
  }, [templateId]);

  useEffect(load, [load]);

  if (error) return <p role="alert" className="text-xs lowercase" style={{ color: RED }}>{error}</p>;
  if (!data) return <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>cargando…</p>;

  const answered = data.answered;
  const empty = answered + data.skipped === 0;
  const stars = [1, 2, 3, 4, 5].map((n) => ({ label: `${n} ${n === 1 ? 'estrella' : 'estrellas'}`, value: data.satisfaction[n - 1] ?? 0, color: GREEN }));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1" data-testid="surveys-tab">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="survey-filter" className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>reto oficial</label>
        <select
          id="survey-filter"
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
          className="rounded-md border px-2 py-1 text-xs"
          style={{ background: 'var(--st-bg-base)', color: 'var(--st-text-primary)', borderColor: 'var(--st-border)' }}
        >
          <option value="">todos los retos</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.answered})</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi testId="kpi-answered" label="respondidas" value={String(answered)} />
        <Kpi testId="kpi-participation" label="participación" value={`${Math.round(data.participation * 100)}%`} hint={`${data.skipped} omitidas`} />
        <Kpi testId="kpi-avg" label="satisfacción media" value={answered ? `${data.avg_satisfaction.toFixed(2)} / 5` : '—'} />
        <Kpi testId="kpi-best" label="mejor valorado" value={data.best ? data.best.avg_satisfaction.toFixed(2) : '—'} hint={rowLabel(data.best)} />
        <Kpi testId="kpi-worst" label="peor valorado" value={data.worst ? data.worst.avg_satisfaction.toFixed(2) : '—'} hint={rowLabel(data.worst)} />
      </div>

      {empty ? (
        <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }} data-testid="surveys-empty">
          todavía no hay encuestas{templateId ? ' de este reto' : ''}: aparecerán cuando los jugadores resuelvan retos oficiales.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="satisfacción general" subtitle="¿qué tanto le gustó el reto?" testId="chart-satisfaction">
            <BarList rows={stars} total={answered} />
          </Card>

          <Card title="efectividad de las pistas" subtitle="¿ayudaron sin dar la respuesta?" testId="chart-hints">
            <BarList
              total={answered}
              rows={[
                { label: 'muy útiles', value: data.hints.useful, color: GREEN },
                { label: 'algo útiles', value: data.hints.partial, color: AMBER },
                { label: 'poco útiles', value: data.hints.not_useful, color: RED },
                { label: 'no usó pistas', value: data.hints.none, color: BLUE },
              ]}
            />
          </Card>

          <Card title="dificultad percibida vs asignada" subtitle="por dificultad indicada en el reto" testId="chart-difficulty">
            <Legend items={[{ label: 'más fácil', color: BLUE }, { label: 'acorde', color: GREEN }, { label: 'más difícil', color: RED }]} />
            <div className="flex flex-col gap-3">
              {data.by_difficulty.map((r) => (
                <div key={r.difficulty} data-testid={`difficulty-${r.difficulty}`}>
                  <p className="mb-1 text-[12px] lowercase" style={{ color: 'var(--st-text-primary)' }}>{DIFFICULTY_LABEL[r.difficulty] ?? r.difficulty} <span style={{ color: 'var(--st-text-secondary)' }}>({r.answered})</span></p>
                  <StackedBar segments={[{ label: 'más fácil', value: r.easier, color: BLUE }, { label: 'acorde', value: r.as_stated, color: GREEN }, { label: 'más difícil', value: r.harder, color: RED }]} />
                </div>
              ))}
            </div>
          </Card>

          <Card title="tiempo real vs estimado" subtitle="por dificultad indicada en el reto" testId="chart-time">
            <Legend items={[{ label: 'menos tiempo', color: BLUE }, { label: 'acorde', color: GREEN }, { label: 'más tiempo', color: RED }]} />
            <div className="flex flex-col gap-3">
              {data.by_difficulty.map((r) => (
                <div key={r.difficulty}>
                  <p className="mb-1 text-[12px] lowercase" style={{ color: 'var(--st-text-primary)' }}>{DIFFICULTY_LABEL[r.difficulty] ?? r.difficulty} <span style={{ color: 'var(--st-text-secondary)' }}>({r.answered})</span></p>
                  <StackedBar segments={[{ label: 'menos', value: r.time_less, color: BLUE }, { label: 'acorde', value: r.time_as_stated, color: GREEN }, { label: 'más', value: r.time_more, color: RED }]} />
                </div>
              ))}
            </div>
          </Card>

          <Card title="comentarios recientes" subtitle="anónimos" testId="surveys-comments">
            {data.comments.length === 0 ? (
              <p className="text-[12px] lowercase" style={{ color: 'var(--st-text-secondary)' }}>sin comentarios.</p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                {data.comments.map((c, i) => (
                  <li key={i} className="rounded-md border p-2 text-[12px]" style={{ borderColor: 'var(--st-border)', color: 'var(--st-text-primary)' }}>
                    <p className="mb-1 text-[11px] lowercase" style={{ color: 'var(--st-text-secondary)' }}>{c.template} · {c.satisfaction}★ · {new Date(c.created_at).toLocaleDateString('es')}</p>
                    {c.comment}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
