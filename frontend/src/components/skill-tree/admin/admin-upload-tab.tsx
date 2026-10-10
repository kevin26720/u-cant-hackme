'use client';

import { useEffect, useState } from 'react';
import { UploadCloud, Loader2, CheckCircle2, XCircle, AlertTriangle, Flag as FlagIcon } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { LabTemplate } from '@/lib/types';
import { withAlpha } from '@/lib/skill-tree-theme';

type Verdict = 'valid' | 'invalid' | 'insecure';

interface ReviewFinding {
  severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category?: string;
  message?: string;
  recommendation?: string;
}

interface TemplateReview {
  id: string;
  job_id: string;
  verdict: Verdict | null;
  score: number;
  status: 'queued' | 'running' | 'completed' | 'failed';
  stage: string;
  progress: number;
  message?: string;
  error?: string;
  template_id?: string;
  findings?: Array<ReviewFinding | string>;
  reviewed_at: string;
}

const reviewPhases = [
  { key: 'queued', label: 'en cola', threshold: 5 },
  { key: 'validacion', label: 'validación', threshold: 20 },
  { key: 'deepseek', label: 'análisis deepseek', threshold: 50 },
  { key: 'clasificacion', label: 'clasificación', threshold: 90 },
  { key: 'publishing', label: 'publicación', threshold: 95 },
] as const;

const verdictLabels: Record<Verdict, string> = { valid: 'válido', invalid: 'inválido', insecure: 'inseguro' };

const inputStyle = { border: '1px solid var(--st-border)', background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' } as const;
const labelStyle = { color: 'var(--st-text-secondary)' } as const;

/**
 * Same real create-and-review pipeline the old `(admin)/templates` dashboard
 * page already had (file upload → DeepSeek auto-fills the fields → you
 * confirm/edit them → submit → DeepSeek review worker validates it →
 * published only if the verdict is "valid") — just restyled into the new
 * terminal design system instead of rebuilt, since the underlying flow was
 * already real and working.
 */
export function AdminUploadTab() {
  const [templates, setTemplates] = useState<LabTemplate[]>([]);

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
  const [challengeFiles, setChallengeFiles] = useState<File[]>([]);
  const [detectingMetadata, setDetectingMetadata] = useState(false);
  const [metadataReady, setMetadataReady] = useState(false);
  const [metadataWarnings, setMetadataWarnings] = useState<string[]>([]);
  const [review, setReview] = useState<TemplateReview | null>(null);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [creating, setCreating] = useState(false);

  const [addFlagFor, setAddFlagFor] = useState<string | null>(null);
  const [flagValue, setFlagValue] = useState('');
  const [flagPoints, setFlagPoints] = useState('100');
  const [creatingFlag, setCreatingFlag] = useState(false);

  function loadTemplates() {
    api.labs.templates().then(setTemplates);
  }

  useEffect(() => {
    loadTemplates();
  }, []);

  function resetForm() {
    setReview(null);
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
    setMetadataReady(false);
    setMetadataWarnings([]);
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
      const formData = new FormData();
      files.forEach((file) => {
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        formData.append('files', file, relative);
      });
      const detected = await api.admin.inferTemplateMetadata(formData);
      if (detected.name) setName(String(detected.name));
      if (detected.description) setDescription(String(detected.description));
      setDockerImage(detected.docker_image ? String(detected.docker_image) : '');
      if (detected.category) setCategory(String(detected.category));
      if (detected.delivery_mode === 'download' || detected.delivery_mode === 'container') setDeliveryMode(detected.delivery_mode);
      if (detected.ports) setPorts(String(detected.ports));
      if (['easy', 'medium', 'hard', 'insane'].includes(detected.difficulty)) setDifficulty(detected.difficulty);
      if (detected.max_time_minutes) setMaxTime(String(detected.max_time_minutes));
      if (detected.cpu_limit) setCpuLimit(String(detected.cpu_limit));
      if (detected.memory_limit) setMemoryLimit(String(detected.memory_limit));
      if (detected.flag) setFlag(String(detected.flag));
      if (detected.points) setPoints(String(detected.points));
      setMetadataWarnings(Array.isArray(detected.warnings) ? detected.warnings.map(String) : []);
      setMetadataReady(true);
    } catch {
      setMetadataWarnings(['no se pudieron detectar los datos automáticamente — completa el formulario a mano.']);
    } finally {
      setDetectingMetadata(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeFiles.length) return;
    setCreating(true);
    setReview(null);
    setProgress(2);
    setStage('subiendo archivos del reto…');

    try {
      const formData = new FormData();
      const fields: Record<string, string> = {
        name, description, category, delivery_mode: deliveryMode,
        docker_image: deliveryMode === 'container' ? dockerImage : 'static-artifact',
        ports: deliveryMode === 'container' ? ports : '', difficulty,
        max_time_minutes: maxTime, cpu_limit: cpuLimit, memory_limit: memoryLimit, flag, points,
      };
      Object.entries(fields).forEach(([key, value]) => formData.append(key, value));
      challengeFiles.forEach((file) => {
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        formData.append('files', file, relative);
      });

      const submitted = await api.admin.reviewTemplate(formData);
      let current: TemplateReview = submitted.review;
      setProgress(current.progress);
      setStage(current.message || 'trabajo en cola…');

      for (let attempt = 0; attempt < 190; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        current = await api.admin.templateReviewStatus(submitted.jobId);
        setProgress(current.progress);
        setStage(current.message || current.stage);
        if (current.status === 'completed' || current.status === 'failed') break;
      }

      setReview(current);
      if (current.status === 'failed') throw new Error(current.error || 'la revisión falló.');
      if (current.verdict === 'valid') loadTemplates();
    } catch (err) {
      setStage(err instanceof ApiError || err instanceof Error ? err.message : 'no se pudo revisar el reto.');
    } finally {
      setCreating(false);
    }
  }

  async function handleAddFlag(e: React.FormEvent) {
    e.preventDefault();
    if (!addFlagFor) return;
    setCreatingFlag(true);
    try {
      await api.admin.createFlag(addFlagFor, flagValue, parseInt(flagPoints, 10));
      setAddFlagFor(null);
      setFlagValue('');
      setFlagPoints('100');
      loadTemplates();
    } finally {
      setCreatingFlag(false);
    }
  }

  const resultColor =
    review?.verdict === 'valid' ? '#22c55e' : review?.verdict === 'insecure' ? '#ef4444' : '#f59e0b';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto font-terminal">
      <form onSubmit={handleCreate} className="space-y-4">
        <div className="flex items-center gap-2">
          <UploadCloud size={18} style={{ color: 'var(--st-accent)' }} />
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
            subir reto
          </h2>
        </div>

        <div className="space-y-2 border border-dashed p-4" style={{ borderColor: 'var(--st-accent)', background: withAlpha('#6dff3c', 0.05) }}>
          <p className="text-xs lowercase" style={{ color: 'var(--st-text-primary)' }}>
            1. sube los archivos del reto (zip, Dockerfile + código) — la IA completa el resto de los campos.
          </p>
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
            <p className="flex items-center gap-2 text-xs lowercase" style={{ color: 'var(--st-accent)' }}>
              <Loader2 size={13} className="animate-spin" />
              analizando archivos…
            </p>
          )}
          {metadataReady && (
            <p className="text-xs lowercase" style={{ color: 'var(--st-accent)' }}>
              datos detectados — revísalos abajo.
            </p>
          )}
          {metadataWarnings.map((w, i) => (
            <p key={i} className="text-xs lowercase" style={{ color: 'var(--st-color-warning)' }}>aviso: {w}</p>
          ))}
        </div>

        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="nombre del reto" required
          className="w-full px-3 py-2 text-sm outline-none" style={inputStyle} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="descripción del reto"
          required className="min-h-20 w-full px-3 py-2 text-sm outline-none" style={inputStyle} />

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
              <option value="container">contenedor docker</option>
              <option value="download">archivos (minio)</option>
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
            <input type="number" value={maxTime} onChange={(e) => setMaxTime(e.target.value)} min="5" max="480" className="px-3 py-2 text-sm outline-none" style={inputStyle} />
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
            <input type="text" value={cpuLimit} onChange={(e) => setCpuLimit(e.target.value)} className="px-3 py-2 text-sm outline-none" style={inputStyle} />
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
            <input type="number" value={points} onChange={(e) => setPoints(e.target.value)} min="1" max="10000" required
              className="px-3 py-2 text-sm outline-none" style={inputStyle} />
          </label>
        </div>

        {(creating || progress > 0) && (
          <div className="space-y-2 border p-3" style={{ borderColor: 'var(--st-border)' }}>
            <div className="flex items-center justify-between text-xs lowercase">
              <span className="flex items-center gap-2" style={{ color: 'var(--st-text-primary)' }}>
                {creating ? <Loader2 size={13} className="animate-spin" style={{ color: 'var(--st-accent)' }} /> : <CheckCircle2 size={13} style={{ color: 'var(--st-accent)' }} />}
                {stage}
              </span>
              <span className="font-mono" style={{ color: 'var(--st-text-secondary)' }}>{progress}%</span>
            </div>
            <div className="grid grid-cols-5 gap-1 text-center text-[9px] lowercase">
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
                <span className="lowercase" style={{ color: 'var(--st-text-primary)' }}>{review.verdict ? verdictLabels[review.verdict] : 'pendiente'}</span>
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
          <button type="submit" disabled={creating || detectingMetadata || review?.verdict === 'valid'}
            className="flex flex-1 items-center justify-center gap-2 py-2.5 text-xs font-semibold lowercase tracking-wide disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}>
            {creating ? <Loader2 size={14} className="animate-spin" /> : null}
            {creating ? 'verificando…' : review?.verdict === 'valid' ? 'reto creado' : 'verificar y crear'}
          </button>
          {review && (
            <button type="button" onClick={resetForm} className="px-4 py-2.5 text-xs font-semibold lowercase tracking-wide" style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}>
              nuevo
            </button>
          )}
        </div>
      </form>

      <div className="border-t pt-4" style={{ borderColor: 'var(--st-border)' }}>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--st-text-secondary)' }}>
          retos existentes ({templates.length})
        </h3>
        <div className="space-y-2">
          {templates.map((t) => (
            <div key={t.id} className="border" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)' }}>
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>{t.name}</p>
                  <p className="truncate font-mono text-xs" style={{ color: 'var(--st-text-secondary)' }}>{t.docker_image} · {t.difficulty} · {t.flags?.length || 0} flag(s)</p>
                </div>
                <button type="button" onClick={() => setAddFlagFor(addFlagFor === t.id ? null : t.id)}
                  className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide"
                  style={{ border: '1px solid var(--st-accent)', color: 'var(--st-accent)' }}>
                  <FlagIcon size={12} />
                  + flag
                </button>
              </div>
              {addFlagFor === t.id && (
                <form onSubmit={handleAddFlag} className="flex items-center gap-2 border-t px-4 py-2.5" style={{ borderColor: 'var(--st-border)' }}>
                  <input type="text" value={flagValue} onChange={(e) => setFlagValue(e.target.value)} placeholder="CTF{...}" required
                    className="flex-1 px-2 py-1.5 font-mono text-xs outline-none" style={inputStyle} />
                  <input type="number" value={flagPoints} onChange={(e) => setFlagPoints(e.target.value)} min="1" className="w-20 px-2 py-1.5 text-xs outline-none" style={inputStyle} />
                  <button type="submit" disabled={creatingFlag} className="px-3 py-1.5 text-xs font-semibold lowercase disabled:opacity-60" style={{ background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}>
                    {creatingFlag ? <Loader2 size={12} className="animate-spin" /> : 'guardar'}
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
