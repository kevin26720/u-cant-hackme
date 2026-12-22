'use client';

import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Loader2, Search, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { MyChallenge, MyChallenges as MyChallengesData, MyChallengeState, TemplateReview } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';
import { ReviewFindings } from './review-findings';

/** Chip text and color per state. `deshabilitado` is always an admin's decision (Phase 9A). */
const STATE_CHIP: Record<MyChallengeState, { label: string; color: string }> = {
  en_revision: { label: 'en revisión', color: 'var(--st-color-warning)' },
  publicado: { label: 'publicado', color: 'var(--st-accent)' },
  deshabilitado: { label: 'reto deshabilitado por un admin', color: 'var(--st-color-critical)' },
  rechazado: { label: 'rechazado', color: 'var(--st-text-secondary)' },
  fallido: { label: 'falló', color: 'var(--st-text-secondary)' },
  cancelado: { label: 'cancelado', color: 'var(--st-text-secondary)' },
};

const DIFFICULTY: Record<string, string> = { easy: 'fácil', medium: 'media', hard: 'difícil', insane: 'extrema' };

function rowKey(c: MyChallenge) {
  return c.id ?? c.job_id ?? c.name;
}

function details(c: MyChallenge) {
  return [c.category, c.difficulty ? DIFFICULTY[c.difficulty] ?? c.difficulty : null, c.points != null ? `${c.points} pts` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * "Mis retos" (Phase 9B): every challenge the user uploaded, with its state, and the quota. Published and
 * disabled ones can be deleted (with a confirmation); a review in progress can be cancelled; rejected,
 * failed and cancelled ones are listed dimmed and do not count.
 */
export function MyChallenges({
  onChanged,
  onUpload,
  isAdmin = false,
}: {
  /** Admins have no upload quota (9A): the count is shown without a limit. */
  isAdmin?: boolean;
  /** After a delete: reload the community grid and the unlocks. */
  onChanged?: () => void;
  /** Opens the upload form. */
  onUpload?: () => void;
}) {
  const [data, setData] = useState<MyChallengesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  // "ver motivo" of a rejected or failed upload: the review (message + findings), loaded on demand per job.
  const [reasonOpen, setReasonOpen] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, TemplateReview>>({});
  const [reasonLoading, setReasonLoading] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.labs
      .communityMine()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'No se pudieron cargar tus retos.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // A review in progress moves on its own: ask again every few seconds while there is one.
  const reviewing = data?.challenges.some((c) => c.state === 'en_revision') ?? false;
  useEffect(() => {
    if (!reviewing) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [reviewing, load]);

  async function remove(id: string) {
    setDeleting(id);
    setDeleteError(null);
    try {
      await api.labs.communityDelete(id);
      setConfirming(null);
      load();
      onChanged?.();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'No se pudo borrar el reto.');
    } finally {
      setDeleting(null);
    }
  }

  async function cancelReview(jobId: string) {
    setCancelling(jobId);
    setDeleteError(null);
    try {
      await api.labs.communityCancelReview(jobId);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'No se pudo cancelar la revisión.');
    } finally {
      setCancelling(null);
      load();
    }
  }

  async function toggleReason(jobId: string) {
    if (reasonOpen === jobId) {
      setReasonOpen(null);
      return;
    }
    setReasonOpen(jobId);
    setReasonError(null);
    if (reasons[jobId]) return;
    setReasonLoading(jobId);
    try {
      const review = await api.labs.communityReviewStatus(jobId);
      setReasons((prev) => ({ ...prev, [jobId]: review }));
    } catch (err) {
      setReasonError(err instanceof ApiError ? err.message : 'No se pudo cargar el motivo.');
    } finally {
      setReasonLoading(null);
    }
  }

  const limited = !!data && !isAdmin && data.max_uploaded > 0;
  const full = limited && data.uploaded >= data.max_uploaded;

  return (
    <div className="space-y-4 font-terminal" aria-label="mis retos">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FolderOpen size={18} style={{ color: 'var(--st-accent)' }} />
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
            mis retos
          </h2>
        </div>
        {data && (
          <p
            className="text-xs"
            data-testid="my-challenges-quota"
            style={{ color: full ? 'var(--st-color-warning)' : 'var(--st-text-secondary)' }}
          >
            {limited ? `${data.uploaded}/${data.max_uploaded} subidos` : `${data.uploaded} subidos (sin límite)`}
          </p>
        )}
      </div>

      {data && (
        <p className="border p-3 text-xs" style={{ borderColor: 'var(--st-border)', color: 'var(--st-text-secondary)' }}>
          {isAdmin
            ? 'Como admin no tienes cupo de retos.'
            : full
              ? 'Tienes el cupo lleno: borra uno de tus retos publicados o deshabilitados para subir otro.'
              : 'Cuentan para el cupo los retos en revisión, publicados y deshabilitados por un admin; los rechazados, fallidos y cancelados no.'}{' '}
          Una revisión en curso se puede cancelar desde aquí.
        </p>
      )}

      {error ? (
        <p className="text-xs" style={{ color: 'var(--st-color-critical)' }}>{error}</p>
      ) : !data ? (
        <p className="flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          <Loader2 size={12} className="animate-spin" /> Cargando tus retos…
        </p>
      ) : data.challenges.length === 0 ? (
        <div className="space-y-3 text-xs" style={{ color: 'var(--st-text-secondary)' }}>
          <p>Todavía no has subido ningún reto.</p>
          {onUpload && data.allowed && (
            <button type="button" onClick={onUpload} className="underline lowercase" style={{ color: 'var(--st-accent)' }}>
              subir el primero
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {data.challenges.map((c) => {
            const chip = STATE_CHIP[c.state];
            const key = rowKey(c);
            const dim = !c.counts;
            return (
              <li
                key={key}
                data-testid="my-challenge"
                data-state={c.state}
                className="flex flex-wrap items-center justify-between gap-3 border p-3"
                style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)', opacity: dim ? 0.6 : 1 }}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }} title={c.name}>
                    {c.name}
                  </p>
                  {details(c) && <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>{details(c)}</p>}
                  {c.state === 'deshabilitado' && (
                    <p className="text-xs" style={{ color: 'var(--st-text-secondary)' }}>
                      Un admin decidió que no se puede desplegar. Sigue contando para tu cupo hasta que lo borres.
                    </p>
                  )}
                  {(c.state === 'rechazado' || c.state === 'fallido' || c.state === 'cancelado') && (
                    <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                      {c.message ? `${c.message}. ` : ''}no cuenta para tu cupo.
                    </p>
                  )}
                  {c.job_id && reasonOpen === c.job_id && (
                    <div data-testid="review-reason" className="mt-2 space-y-2 border p-3" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-panel)' }}>
                      {reasonLoading === c.job_id ? (
                        <p className="flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                          <Loader2 size={12} className="animate-spin" /> Cargando el motivo…
                        </p>
                      ) : reasonError ? (
                        <p className="text-xs" style={{ color: 'var(--st-color-critical)' }}>{reasonError}</p>
                      ) : reasons[c.job_id] ? (
                        <>
                          {(reasons[c.job_id].message || reasons[c.job_id].error) && (
                            <p className="text-xs" style={{ color: 'var(--st-text-primary)' }}>
                              {reasons[c.job_id].message || reasons[c.job_id].error}
                            </p>
                          )}
                          <ReviewFindings findings={reasons[c.job_id].findings} />
                          {!reasons[c.job_id].message && !reasons[c.job_id].error && !reasons[c.job_id].findings?.length && (
                            <p className="text-xs" style={{ color: 'var(--st-text-secondary)' }}>La revisión no dejó ningún motivo detallado.</p>
                          )}
                        </>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-1 text-xs font-semibold lowercase"
                    style={{ color: chip.color, border: `1px solid ${chip.color}`, background: 'var(--st-bg-panel)' }}
                  >
                    {chip.label}
                    {c.state === 'en_revision' ? ` · ${c.progress}%` : ''}
                  </span>
                  {c.state === 'en_revision' && c.job_id && (
                    <button
                      type="button"
                      onClick={() => cancelReview(c.job_id!)}
                      disabled={cancelling === c.job_id}
                      aria-label={`cancelar la revisión de ${c.name}`}
                      className="rounded px-2 py-1 text-xs lowercase disabled:opacity-60"
                      style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-primary)' }}
                    >
                      {cancelling === c.job_id ? 'cancelando…' : 'cancelar revisión'}
                    </button>
                  )}
                  {(c.state === 'rechazado' || c.state === 'fallido') && c.job_id && (
                    <button
                      type="button"
                      onClick={() => toggleReason(c.job_id!)}
                      aria-expanded={reasonOpen === c.job_id}
                      aria-label={`ver el motivo de ${c.name}`}
                      className="flex items-center gap-1 rounded px-2 py-1 text-xs lowercase"
                      style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-primary)' }}
                    >
                      <Search size={12} /> {reasonOpen === c.job_id ? 'ocultar motivo' : 'ver motivo'}
                    </button>
                  )}
                  {c.can_delete && c.id && (
                    confirming === c.id ? (
                      <span className="flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                        ¿Borrar? No se puede deshacer
                        <button
                          type="button"
                          onClick={() => remove(c.id!)}
                          disabled={deleting === c.id}
                          className="rounded px-2 py-1 font-semibold"
                          style={{ background: 'var(--st-color-critical)', color: '#fff' }}
                        >
                          {deleting === c.id ? 'borrando…' : 'sí, borrar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="rounded px-2 py-1"
                          style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-primary)' }}
                        >
                          cancelar
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirming(c.id!);
                          setDeleteError(null);
                        }}
                        aria-label={`borrar ${c.name}`}
                        className="flex items-center gap-1 rounded px-2 py-1 text-xs lowercase"
                        style={{ border: `1px solid ${withAlpha('#ff4d4d', 0.6)}`, color: 'var(--st-color-critical)' }}
                      >
                        <Trash2 size={12} /> borrar
                      </button>
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {deleteError && <p className="text-xs" style={{ color: 'var(--st-color-critical)' }}>{deleteError}</p>}
    </div>
  );
}
