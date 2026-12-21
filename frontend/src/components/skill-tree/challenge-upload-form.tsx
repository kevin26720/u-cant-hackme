'use client';

import { useEffect, useRef, useState } from 'react';
import { UploadCloud, Loader2, CheckCircle2, XCircle, AlertTriangle, Lock } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { ReviewVerdict, TemplateReview, UploadEligibility } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';
import { IconPicker, DEFAULT_CHALLENGE_ICON } from './icon-picker';

const reviewPhases = [
  { key: 'queued', label: 'en cola', threshold: 5 },
  { key: 'validacion', label: 'validación', threshold: 20 },
  { key: 'deepseek', label: 'análisis deepseek', threshold: 50 },
  { key: 'clasificacion', label: 'clasificación', threshold: 90 },
  { key: 'publishing', label: 'publicación', threshold: 95 },
] as const;

const verdictLabels: Record<ReviewVerdict, string> = { valid: 'válido', invalid: 'inválido', insecure: 'inseguro' };

const inputStyle = { border: '1px solid var(--st-border)', background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' } as const;
const labelStyle = { color: 'var(--st-text-secondary)' } as const;

/** Caps the backend applies to community uploads (review/community.go); admins have none. */
export const COMMUNITY_CAPS = { cpu: 0.5, memory: '256m', maxMinutes: 120 } as const;

/** The two backends of the same upload flow. */
const ENDPOINTS = {
  admin: {
    metadata: api.admin.inferTemplateMetadata,
    review: api.admin.reviewTemplate,
    status: api.admin.templateReviewStatus,
    cancel: api.admin.cancelTemplateReview,
  },
  community: {
    metadata: api.labs.communityMetadata,
    review: api.labs.communityReview,
    status: api.labs.communityReviewStatus,
    cancel: api.labs.communityCancelReview,
  },
} as const;

/**
 * The challenge upload: files → the AI fills the fields → the user checks them → AI review → published
 * at once if the verdict is "valid". `mode="admin"` posts to /admin/templates/review (no limits);
 * `mode="community"` to /labs/community/review: it first asks whether the user may upload (points or
 * solved challenges, one review at a time, a daily limit) and shows the reason when not, and keeps
 * the fields within the community caps. The backend enforces all of it anyway.
 */
export function ChallengeUploadForm({
  mode,
  onPublished,
  onShowMine,
}: {
  mode: 'admin' | 'community';
  onPublished?: (templateId?: string) => void;
  /** Opens "mis retos" (community mode): offered when the upload quota is full. */
  onShowMine?: () => void;
}) {
  const endpoint = ENDPOINTS[mode];
  const community = mode === 'community';

  const [eligibility, setEligibility] = useState<UploadEligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dockerImage, setDockerImage] = useState('');
  const [category, setCategory] = useState('web');
  const [deliveryMode, setDeliveryMode] = useState<'container' | 'download'>('container');
  const [ports, setPorts] = useState('80');
  const [difficulty, setDifficulty] = useState('easy');
  const [maxTime, setMaxTime] = useState('60');
  const [cpuLimit, setCpuLimit] = useState('0.5');
  const [memoryLimit, setMemoryLimit] = useState('256m');
  const [flag, setFlag] = useState('');
  const [points, setPoints] = useState('100');
  const [icon, setIcon] = useState(DEFAULT_CHALLENGE_ICON);
  const [challengeFiles, setChallengeFiles] = useState<File[]>([]);
  const [detectingMetadata, setDetectingMetadata] = useState(false);
  const [metadataReady, setMetadataReady] = useState(false);
  const [metadataWarnings, setMetadataWarnings] = useState<string[]>([]);
  const [review, setReview] = useState<TemplateReview | null>(null);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [creating, setCreating] = useState(false);
  /** The review being waited on (null until the server accepts the upload). */
  const [jobId, setJobId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNote, setCancelNote] = useState<string | null>(null);
  /** Set when the server confirmed the cancellation: the review was stopped and nothing will be published. */
  const cancelled = useRef(false);
  /** Set when the author stops waiting but the server could not cancel: the review keeps running there. */
  const stopWaiting = useRef(false);
  const [stillRunning, setStillRunning] = useState(false);
  const [wasCancelled, setWasCancelled] = useState(false);

  function loadEligibility() {
    if (!community) return;
    api.labs
      .communityEligibility()
      .then((e) => {
        setEligibility(e);
        setEligibilityError(null);
      })
      .catch((err) => setEligibilityError(err instanceof ApiError ? err.message : 'No se pudo comprobar si puedes subir retos.'));
  }

  useEffect(() => {
    loadEligibility();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const capped = community && !eligibility?.admin;
  const maxPoints = capped ? eligibility?.max_points ?? 500 : 10000;
  const blocked = community && (eligibility === null || !eligibility.allowed);
  // Phase 9A quota: full when the user already has max_uploaded challenges (0 = no limit; admins none).
  const quotaFull = !!eligibility && !eligibility.admin && (eligibility.max_uploaded ?? 0) > 0
    && (eligibility.uploaded ?? 0) >= (eligibility.max_uploaded ?? 0);

  /** Asks the server to cancel the review. If it already finished or is publishing (409) the wait goes on and the
   *  outcome arrives as usual; if the server cannot be reached the author stops waiting and is told it continues. */
  async function cancelReview() {
    if (!jobId || cancelling) return;
    setCancelling(true);
    setCancelNote(null);
    try {
      await endpoint.cancel(jobId);
      cancelled.current = true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setCancelNote(err.message);
      else stopWaiting.current = true;
    } finally {
      setCancelling(false);
    }
  }

  function resetForm() {
    setReview(null);
    setStillRunning(false);
    setWasCancelled(false);
    setCancelNote(null);
    setJobId(null);
    setProgress(0);
    setStage('');
    setChallengeFiles([]);
    setName('');
    setDescription('');
    setDockerImage('');
    setCategory('web');
    setDeliveryMode('container');
    setPorts('80');
    setDifficulty('easy');
    setMaxTime('60');
    setCpuLimit('0.5');
    setMemoryLimit('256m');
    setFlag('');
    setPoints('100');
    setIcon(DEFAULT_CHALLENGE_ICON);
    setMetadataReady(false);
    setMetadataWarnings([]);
    loadEligibility();
  }

  function filesForm(files: File[]) {
    const formData = new FormData();
    files.forEach((file) => {
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      formData.append('files', file, relative);
    });
    return formData;
  }

  /** Keeps a detected value within the community caps instead of letting the backend refuse it. */
  function cap(value: number, max: number) {
    return capped && value > max ? max : value;
  }

  async function handleFilesSelected(files: File[]) {
    setChallengeFiles(files);
    setMetadataReady(false);
    setMetadataWarnings([]);
    if (!files.length) return;

    setName('');
    setDescription('');
    setDockerImage('');
    setFlag('');
    setDetectingMetadata(true);
    try {
      const detected = await endpoint.metadata(filesForm(files));
      if (detected.name) setName(String(detected.name));
      if (detected.description) setDescription(String(detected.description));
      setDockerImage(detected.docker_image ? String(detected.docker_image) : '');
      if (detected.category) setCategory(String(detected.category));
      if (detected.delivery_mode === 'download' || detected.delivery_mode === 'container') setDeliveryMode(detected.delivery_mode);
      if (detected.ports) setPorts(String(detected.ports));
      if (['easy', 'medium', 'hard', 'insane'].includes(detected.difficulty)) setDifficulty(detected.difficulty);
      if (detected.max_time_minutes) setMaxTime(String(cap(Number(detected.max_time_minutes), COMMUNITY_CAPS.maxMinutes)));
      if (detected.cpu_limit) setCpuLimit(String(cap(Number(detected.cpu_limit), COMMUNITY_CAPS.cpu)));
      if (detected.memory_limit && !capped) setMemoryLimit(String(detected.memory_limit));
      if (detected.flag) setFlag(String(detected.flag));
      if (detected.points) setPoints(String(cap(Number(detected.points), maxPoints)));
      setMetadataWarnings(Array.isArray(detected.warnings) ? detected.warnings.map(String) : []);
      setMetadataReady(true);
    } catch (err) {
      const reason = err instanceof ApiError ? `${err.message} — ` : '';
      setMetadataWarnings([`${reason}no se pudieron detectar los datos automáticamente: completa el formulario a mano.`]);
    } finally {
      setDetectingMetadata(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeFiles.length || blocked) return;
    setCreating(true);
    stopWaiting.current = false;
    cancelled.current = false;
    setStillRunning(false);
    setWasCancelled(false);
    setCancelNote(null);
    setJobId(null);
    setReview(null);
    setProgress(2);
    setStage('Subiendo archivos del reto…');

    try {
      const formData = filesForm(challengeFiles);
      const fields: Record<string, string> = {
        name, description, category, delivery_mode: deliveryMode,
        docker_image: deliveryMode === 'container' ? dockerImage : 'static-artifact',
        ports: deliveryMode === 'container' ? ports : '', difficulty,
        max_time_minutes: maxTime, cpu_limit: cpuLimit, memory_limit: memoryLimit, flag, points,
        // The icon the author picked (key of the official icon set, see icon-picker.tsx).
        icon,
      };
      Object.entries(fields).forEach(([key, value]) => formData.append(key, value));

      const submitted = await endpoint.review(formData);
      let current: TemplateReview = submitted.review;
      setJobId(submitted.jobId);
      setProgress(current.progress);
      setStage(current.message || 'Trabajo en cola…');

      for (let attempt = 0; attempt < 190 && !stopWaiting.current && !cancelled.current; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        if (stopWaiting.current || cancelled.current) break;
        current = await endpoint.status(submitted.jobId);
        setProgress(current.progress);
        setStage(current.message || current.stage);
        if (current.status === 'completed' || current.status === 'failed' || current.status === 'cancelled') break;
      }

      // Cancelled (here or elsewhere): the server stopped it and nothing is published.
      if (cancelled.current || current.status === 'cancelled') {
        setWasCancelled(true);
        setStage('Revisión cancelada');
        return;
      }

      // The wait ran out, or the server could not cancel and the author stopped waiting: the review keeps going there.
      if (current.status !== 'completed' && current.status !== 'failed') {
        setStillRunning(true);
        setStage('Esperando en segundo plano');
        return;
      }

      setReview(current);
      if (current.status === 'failed') throw new Error(current.error || 'La revisión falló.');
      if (current.verdict === 'valid') onPublished?.(current.template_id);
    } catch (err) {
      setStage(err instanceof ApiError || err instanceof Error ? err.message : 'No se pudo revisar el reto.');
    } finally {
      setCreating(false);
      loadEligibility();
    }
  }

  const resultColor =
    review?.verdict === 'valid' ? '#22c55e' : review?.verdict === 'insecure' ? '#ef4444' : '#f59e0b';

  return (
    <form onSubmit={handleCreate} className="space-y-4 font-terminal">
      <div className="flex items-center gap-2">
        <UploadCloud size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          subir reto
        </h2>
      </div>

      {community && (
        <div className="space-y-1 border p-3 text-xs" style={{ borderColor: 'var(--st-border)', color: 'var(--st-text-secondary)' }}>
          {eligibilityError ? (
            <p style={{ color: 'var(--st-color-critical)' }}>{eligibilityError}</p>
          ) : !eligibility ? (
            <p className="flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Comprobando si puedes subir retos…</p>
          ) : eligibility.allowed ? (
            <p style={{ color: 'var(--st-accent)' }}>
              Puedes subir retos. La ia los revisa y, si se aprueban, se publican al momento con tu nickname como autor.
            </p>
          ) : (
            <p className="flex items-start gap-2" style={{ color: 'var(--st-color-warning)' }}>
              <Lock size={13} className="mt-0.5 shrink-0" />
              <span>
                {eligibility.reason}
                {quotaFull && onShowMine && (
                  <>
                    {' '}
                    <button type="button" onClick={onShowMine} className="underline" style={{ color: 'var(--st-accent)' }}>
                      ver mis retos
                    </button>
                  </>
                )}
              </span>
            </p>
          )}
          {eligibility && !eligibility.admin && (
            <p>
              {(eligibility.max_uploaded ?? 0) > 0 && (
                <>retos subidos: {eligibility.uploaded ?? 0}/{eligibility.max_uploaded} · </>
              )}
              requisito: {eligibility.min_points} puntos o {eligibility.min_solved} retos resueltos (tienes {eligibility.points} y {eligibility.solved}) ·
              en revisión {eligibility.in_progress}/{eligibility.max_in_progress} · hoy {eligibility.today}/{eligibility.max_per_day} ·
              topes: {COMMUNITY_CAPS.cpu} cpu, {COMMUNITY_CAPS.memory}, {COMMUNITY_CAPS.maxMinutes} min, {eligibility.max_points} puntos
            </p>
          )}
        </div>
      )}

      <fieldset disabled={blocked} className="space-y-4 disabled:opacity-50">
        <div className="space-y-2 border border-dashed p-4" style={{ borderColor: 'var(--st-accent)', background: withAlpha('#6dff3c', 0.05) }}>
          <p className="text-xs" style={{ color: 'var(--st-text-primary)' }}>
            1. Sube los archivos del reto (zip, o Dockerfile + código si es de contenedor) — la IA completa el resto de los campos.
          </p>
          {community && (
            <p className="text-xs" style={{ color: 'var(--st-text-secondary)' }}>
              Obligatorio en la raíz: HINTS.json (array de pistas, de orientación a casi solución) y SOLUTION.md (la guía,
              sin la flag). Los jugadores ven las pistas a cambio de puntos y la guía al resolver.
            </p>
          )}
          <input
            type="file"
            multiple
            required
            disabled={detectingMetadata || creating}
            onChange={(e) => void handleFilesSelected(Array.from(e.target.files || []))}
            className="w-full text-xs"
            style={{ color: 'var(--st-text-secondary)' }}
          />
          {detectingMetadata && (
            <p className="flex items-center gap-2 text-xs" style={{ color: 'var(--st-accent)' }}>
              <Loader2 size={13} className="animate-spin" />
              Analizando archivos…
            </p>
          )}
          {metadataReady && (
            <p className="text-xs" style={{ color: 'var(--st-accent)' }}>
              Datos detectados — revísalos abajo.
            </p>
          )}
          {metadataWarnings.map((w, i) => (
            <p key={i} className="text-xs" style={{ color: 'var(--st-color-warning)' }}>Aviso: {w}</p>
          ))}
        </div>

        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="nombre del reto" required
          className="w-full px-3 py-2 text-sm outline-none" style={inputStyle} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="descripción del reto"
          required className="min-h-20 w-full px-3 py-2 text-sm outline-none" style={inputStyle} />

        <IconPicker value={icon} onChange={setIcon} />

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            categoría
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle}>
              <option value="web">web</option>
              <option value="crypto">crypto</option>
              <option value="forensics">forense</option>
              <option value="reversing">reversing</option>
              <option value="pwn">pwn</option>
              <option value="misc">misc</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            entrega
            <select value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as 'container' | 'download')} className="px-3 py-2 text-sm outline-none" style={inputStyle}>
              <option value="container">contenedor docker (Dockerfile)</option>
              <option value="download">archivos para descargar</option>
            </select>
          </label>
        </div>

        {deliveryMode === 'container' && (
          <input type="text" value={dockerImage} onChange={(e) => setDockerImage(e.target.value)} placeholder="ctf/basic-web:1.0.0" required
            className="w-full px-3 py-2 font-mono text-sm outline-none" style={inputStyle} />
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            dificultad
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle}>
              <option value="easy">easy</option>
              <option value="medium">medium</option>
              <option value="hard">hard</option>
              <option value="insane">insane</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            tiempo máx. (min)
            <input type="number" value={maxTime} onChange={(e) => setMaxTime(e.target.value)} min="5"
              max={capped ? COMMUNITY_CAPS.maxMinutes : 480} className="px-3 py-2 text-sm outline-none" style={inputStyle} />
          </label>
        </div>

        <div className={deliveryMode === 'container' ? 'grid grid-cols-3 gap-3' : 'grid grid-cols-2 gap-3'}>
          {deliveryMode === 'container' && (
            <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
              puerto
              <input type="text" value={ports} onChange={(e) => setPorts(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle} />
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            cpu
            <input type="number" step="0.1" min="0.1" max={capped ? COMMUNITY_CAPS.cpu : 4} value={cpuLimit}
              onChange={(e) => setCpuLimit(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle} />
          </label>
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            memoria
            <input type="text" value={memoryLimit} onChange={(e) => setMemoryLimit(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle} />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            flag del reto
            <input type="text" value={flag} onChange={(e) => setFlag(e.target.value)} placeholder="CTF{flag_del_reto}" required
              className="px-3 py-2 font-mono text-sm outline-none" style={inputStyle} />
          </label>
          <label className="flex flex-col gap-1 text-xs lowercase" style={labelStyle}>
            puntos
            <input type="number" value={points} onChange={(e) => setPoints(e.target.value)} min="1" max={maxPoints} required
              className="px-3 py-2 text-sm outline-none" style={inputStyle} />
          </label>
        </div>
      </fieldset>

      {(creating || progress > 0) && (
        <div className="space-y-2 border p-3" style={{ borderColor: 'var(--st-border)' }}>
          <div className="flex items-center justify-between text-xs lowercase">
            <span className="flex items-center gap-2" style={{ color: 'var(--st-text-primary)' }}>
              {creating ? <Loader2 size={13} className="animate-spin" style={{ color: 'var(--st-accent)' }} /> : <CheckCircle2 size={13} style={{ color: 'var(--st-accent)' }} />}
              {stage}
            </span>
            <span className="font-mono" style={{ color: 'var(--st-text-secondary)' }}>{progress}%</span>
          </div>
          {wasCancelled && (
            <p role="status" className="text-xs" style={{ color: 'var(--st-text-primary)' }}>
              Cancelaste la revisión: no se publicó nada y puedes volver a subir el reto cuando quieras.
            </p>
          )}
          {cancelNote && (
            <p role="status" className="text-xs" style={{ color: 'var(--st-color-warning)' }}>
              {cancelNote}. En unos segundos verás el resultado.
            </p>
          )}
          {stillRunning && (
            <p role="status" className="text-xs" style={{ color: 'var(--st-text-primary)' }}>
              La revisión sigue en curso, consúltala en «mis retos».{' '}
              {onShowMine && (
                <button type="button" onClick={onShowMine} className="underline" style={{ color: 'var(--st-accent)' }}>
                  ver mis retos
                </button>
              )}
            </p>
          )}
          <div className="grid grid-cols-5 gap-1 text-center text-xs lowercase">
            {reviewPhases.map((phase) => {
              const active = progress >= phase.threshold;
              return (
                <div key={phase.key} style={{ color: active ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}>
                  <div className="mx-auto mb-1 h-1 w-full" style={{ background: active ? 'var(--st-accent)' : 'var(--st-border)' }} />
                  {phase.label}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {review && (
        <div className="space-y-3 border p-3" style={{ borderColor: withAlpha(resultColor, 0.4), background: withAlpha(resultColor, 0.06) }}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm">
              {review.verdict === 'valid' ? <CheckCircle2 size={16} color={resultColor} /> : review.verdict === 'insecure' ? <XCircle size={16} color={resultColor} /> : <AlertTriangle size={16} color={resultColor} />}
              <span className="lowercase" style={{ color: 'var(--st-text-primary)' }}>
                {review.verdict ? verdictLabels[review.verdict] : 'pendiente'}
                {review.verdict === 'valid' && community ? ' — publicado en la comunidad' : ''}
              </span>
            </span>
            <span className="font-mono text-sm" style={{ color: 'var(--st-text-primary)' }}>{review.score}/100</span>
          </div>
          {review.findings && review.findings.length > 0 && (
            <div className="max-h-40 space-y-1.5 overflow-y-auto">
              {review.findings.map((f, i) => {
                const item = typeof f === 'string' ? { message: f } : f;
                return (
                  <p key={i} className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                    <span style={{ color: 'var(--st-text-primary)' }}>[{item.severity || 'info'}]</span> {item.message || 'hallazgo sin descripción'}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={blocked || creating || detectingMetadata || review?.verdict === 'valid'}
          className="flex flex-1 items-center justify-center gap-2 py-2.5 text-xs font-semibold lowercase tracking-wide disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}>
          {creating ? <Loader2 size={14} className="animate-spin" /> : null}
          {creating ? 'verificando…' : review?.verdict === 'valid' ? 'reto creado' : 'verificar y crear'}
        </button>
        {creating && (
          <button
            type="button"
            onClick={() => (jobId ? void cancelReview() : (stopWaiting.current = true))}
            disabled={cancelling}
            className="px-4 py-2.5 text-xs font-semibold lowercase tracking-wide disabled:opacity-60"
            style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
          >
            {cancelling ? 'cancelando…' : 'cancelar revisión'}
          </button>
        )}
        {(review || stillRunning || wasCancelled) && !creating && (
          <button type="button" onClick={resetForm} className="px-4 py-2.5 text-xs font-semibold lowercase tracking-wide" style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}>
            nuevo
          </button>
        )}
      </div>
    </form>
  );
}
