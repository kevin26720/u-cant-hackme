'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Plus, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import type { LabTemplate } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

const difficultyVariant = {
  easy: 'easy' as const,
  medium: 'medium' as const,
  hard: 'hard' as const,
  insane: 'insane' as const,
};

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
  { key: 'queued', label: 'En cola', threshold: 5 },
  { key: 'validacion', label: 'Validación', threshold: 20 },
  { key: 'deepseek', label: 'Análisis DeepSeek', threshold: 50 },
  { key: 'clasificacion', label: 'Clasificación', threshold: 90 },
  { key: 'publishing', label: 'Publicación', threshold: 95 },
] as const;

const verdictLabels: Record<Verdict, string> = {
  valid: 'Válido',
  invalid: 'Inválido',
  insecure: 'Inseguro',
};

export default function AdminTemplatesPage() {
  const [templates, setTemplates] = useState<LabTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);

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

  const [flagDialogOpen, setFlagDialogOpen] = useState(false);
  const [flagTemplateId, setFlagTemplateId] = useState('');
  const [flagValue, setFlagValue] = useState('');
  const [flagPoints, setFlagPoints] = useState('100');
  const [creatingFlag, setCreatingFlag] = useState(false);

  const loadTemplates = () => {
    api.labs.templates().then((data) => {
      setTemplates(data);
      setLoading(false);
    });
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  function resetReview() {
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
      toast.success('Campos completados automáticamente');
    } catch (err) {
      toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'No se pudieron detectar los datos');
    } finally {
      setDetectingMetadata(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeFiles.length) {
      toast.error('Adjunta uno o más archivos del reto');
      return;
    }
    setCreating(true);
    setReview(null);
    setProgress(2);
    setStage('Subiendo archivos del reto…');

    try {
      const formData = new FormData();
      const fields: Record<string, string> = {
        name, description, category, delivery_mode: deliveryMode,
        docker_image: deliveryMode === 'container' ? dockerImage : 'static-artifact', ports: deliveryMode === 'container' ? ports : '', difficulty,
        max_time_minutes: maxTime, cpu_limit: cpuLimit,
        memory_limit: memoryLimit, flag, points,
      };
      Object.entries(fields).forEach(([key, value]) => formData.append(key, value));
      challengeFiles.forEach((file) => {
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        formData.append('files', file, relative);
      });

      const submitted = await api.admin.reviewTemplate(formData);
      let current: TemplateReview = submitted.review;
      setProgress(current.progress);
      setStage(current.message || 'Trabajo en cola…');

      for (let attempt = 0; attempt < 190; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        current = await api.admin.templateReviewStatus(submitted.jobId);
        setProgress(current.progress);
        setStage(current.message || current.stage);
        if (current.status === 'completed' || current.status === 'failed') break;
      }

      setReview(current);
      if (current.status === 'failed') throw new Error(current.error || 'La revisión falló');
      if (current.verdict === 'valid') {
        toast.success('El reto pasó la revisión y fue publicado');
        loadTemplates();
      } else {
        toast.error('El reto no pasó la revisión y no fue publicado');
      }
    } catch (err) {
      setStage(err instanceof Error ? err.message : 'No se pudo revisar el reto');
      toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'No se pudo revisar el reto');
    } finally {
      setCreating(false);
    }
  }

  async function handleCreateFlag(e: React.FormEvent) {
    e.preventDefault();
    setCreatingFlag(true);
    try {
      await api.admin.createFlag(flagTemplateId, flagValue, parseInt(flagPoints, 10));
      toast.success('Flag created');
      setFlagDialogOpen(false);
      setFlagValue('');
      setFlagPoints('100');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create flag');
    } finally {
      setCreatingFlag(false);
    }
  }

  const resultColor =
    review?.verdict === 'valid'
      ? 'border-green-500/30 bg-green-500/5'
      : review?.verdict === 'insecure'
        ? 'border-red-500/30 bg-red-500/5'
        : 'border-amber-500/30 bg-amber-500/5';

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-heading text-2xl font-semibold">Lab Templates</h1>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (!creating) setOpen(next);
          }}
        >
          <DialogTrigger asChild>
            <Button onClick={resetReview}>
              <Plus className="mr-2 h-5 w-5" />
              New Template
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Crear y verificar reto</DialogTitle>
              <DialogDescription>
                El reto se creará únicamente si el worker de DeepSeek lo clasifica como válido.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4">
              <section className="space-y-3 rounded-lg border-2 border-dashed border-primary/50 bg-primary/5 p-5">
                <div>
                  <Label htmlFor="challenge-files" className="text-base">1. Sube los archivos del reto</Label>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Puedes subir un ZIP completo o seleccionar Dockerfile y código. El paquete se descomprime y DeepSeek completa el formulario automáticamente.
                  </p>
                </div>
                <Input
                  id="challenge-files"
                  type="file"
                  multiple
                  required
                  disabled={detectingMetadata || creating}
                  onChange={(event) => void handleFilesSelected(Array.from(event.target.files || []))}
                />
                {detectingMetadata && (
                  <div className="flex items-center gap-2 text-sm text-primary" aria-live="polite">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analizando archivos y detectando los datos del reto…
                  </div>
                )}
                {challengeFiles.length > 0 && !detectingMetadata && (
                  <div className="max-h-28 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                    {challengeFiles.map((file) => (
                      <div key={file.name + file.size} className="flex justify-between gap-3">
                        <span className="truncate">{file.name}</span>
                        <span>{Math.ceil(file.size / 1024)} KB</span>
                      </div>
                    ))}
                  </div>
                )}
                {metadataReady && (
                  <div className="rounded-md border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-400">
                    Datos detectados. Revísalos y pulsa “Verificar y crear”.
                  </div>
                )}
                {metadataWarnings.map((warning, index) => (
                  <p key={index} className="text-xs text-amber-400">Aviso: {warning}</p>
                ))}
              </section>

              <div className="flex items-center gap-3 pt-1">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">2</span>
                <div>
                  <p className="font-medium">Revisa los datos detectados</p>
                  <p className="text-xs text-muted-foreground">Puedes corregir cualquier campo antes de enviarlo.</p>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Nombre</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Descripción</Label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Objetivo, vulnerabilidad prevista y conocimientos que evalúa…"
                  className="flex min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Dominio</Label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="web">Web</option>
                    <option value="crypto">Crypto</option>
                    <option value="forensics">Forense</option>
                    <option value="reversing">Reversing</option>
                    <option value="pwn">Pwn</option>
                    <option value="misc">Misc</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label>Entrega</Label>
                  <select value={deliveryMode} onChange={(e) => setDeliveryMode(e.target.value as 'container' | 'download')}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="container">Contenedor Docker</option>
                    <option value="download">Archivos desde MinIO</option>
                  </select>
                </div>
              </div>
              {deliveryMode === 'container' && (
                <div className="space-y-2">
                  <Label>Imagen Docker</Label>
                  <Input value={dockerImage} onChange={(e) => setDockerImage(e.target.value)}
                    placeholder="ctf/basic-web:1.0.0" required />
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Dificultad</Label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                    <option value="insane">Insane</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label>Tiempo máximo (min)</Label>
                  <Input
                    type="number"
                    value={maxTime}
                    onChange={(e) => setMaxTime(e.target.value)}
                    min="5"
                    max="480"
                  />
                </div>
              </div>
              <div className={deliveryMode === 'container' ? "grid grid-cols-3 gap-4" : "grid grid-cols-2 gap-4"}>
                {deliveryMode === 'container' && (
                  <div className="space-y-2">
                    <Label>Puerto</Label>
                    <Input value={ports} onChange={(e) => setPorts(e.target.value)} placeholder="80" />
                  </div>
                )}
                <div className="space-y-2">
                  <Label>CPU</Label>
                  <Input value={cpuLimit} onChange={(e) => setCpuLimit(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Memoria</Label>
                  <Input value={memoryLimit} onChange={(e) => setMemoryLimit(e.target.value)} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Flag del reto</Label>
                  <Input
                    value={flag}
                    onChange={(e) => setFlag(e.target.value)}
                    placeholder="CTF{flag_del_reto}"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Se almacena como hash y no se envía a DeepSeek.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Puntos</Label>
                  <Input
                    type="number"
                    value={points}
                    onChange={(e) => setPoints(e.target.value)}
                    min="1"
                    max="10000"
                    required
                  />
                </div>
              </div>

              {(creating || progress > 0) && (
                <section className="space-y-2 rounded-lg border p-4" aria-live="polite">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2">
                      {creating ? (
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-primary" />
                      )}
                      {stage}
                    </span>
                    <span className="font-mono">{progress}%</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                    {reviewPhases.map((phase) => {
                      const active = progress >= phase.threshold;
                      return (
                        <div key={phase.key} className={active ? 'text-primary' : 'text-muted-foreground'}>
                          <div className={`mx-auto mb-1 h-1.5 w-full rounded-full ${active ? 'bg-primary' : 'bg-muted'}`} />
                          {phase.label}
                        </div>
                      );
                    })}
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </section>
              )}

              {review && (
                <section className={`space-y-4 rounded-lg border p-4 ${resultColor}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {review.verdict === 'valid' ? (
                        <CheckCircle2 className="h-5 w-5 text-green-400" />
                      ) : review.verdict === 'insecure' ? (
                        <XCircle className="h-5 w-5 text-red-400" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-amber-400" />
                      )}
                      <div>
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Veredicto</p>
                        <p className="font-semibold">{review.verdict ? verdictLabels[review.verdict] : 'Pendiente'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">Puntuación</p>
                      <p className="font-heading text-2xl font-bold">{review.score}<span className="text-sm text-muted-foreground">/100</span></p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-sm font-medium">Hallazgos ({review.findings?.length || 0})</p>
                    {review.findings?.length ? (
                      <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                        {review.findings.map((finding, index) => {
                          const item = typeof finding === 'string' ? { message: finding } : finding;
                          return (
                            <div key={index} className="rounded-md border bg-background/70 p-3 text-sm">
                              <div className="mb-1 flex items-center gap-2">
                                <Badge
                                  variant={item.severity === 'critical' || item.severity === 'high' ? 'destructive' : 'outline'}
                                >
                                  {item.severity || 'info'}
                                </Badge>
                                {item.category && <span className="text-xs text-muted-foreground">{item.category}</span>}
                              </div>
                              <p>{item.message || 'Hallazgo sin descripción'}</p>
                              {item.recommendation && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  Recomendación: {item.recommendation}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No se encontraron observaciones.</p>
                    )}
                  </div>
                </section>
              )}

              <div className="flex gap-2">
                <Button
                  type="submit"
                  className="flex-1"
                  disabled={creating || detectingMetadata || review?.verdict === 'valid'}
                >
                  {creating ? (
                    <>
                      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                      Verificando…
                    </>
                  ) : review?.verdict === 'valid' ? (
                    'Reto creado'
                  ) : (
                    'Verificar y crear'
                  )}
                </Button>
                {review && (
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    Cerrar
                  </Button>
                )}
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Dialog open={flagDialogOpen} onOpenChange={setFlagDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Flag</DialogTitle>
            <DialogDescription>Add a flag to this lab template.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateFlag} className="space-y-4">
            <div className="space-y-2">
              <Label>Flag Value</Label>
              <Input
                value={flagValue}
                onChange={(e) => setFlagValue(e.target.value)}
                placeholder="CTF{my_flag}"
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Points</Label>
              <Input
                type="number"
                value={flagPoints}
                onChange={(e) => setFlagPoints(e.target.value)}
                min="1"
              />
            </div>
            <Button type="submit" className="w-full" disabled={creatingFlag}>
              {creatingFlag ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Add Flag'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Image</TableHead>
                <TableHead>Difficulty</TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Flags</TableHead>
                <TableHead>Shared</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell className="font-mono text-sm">{t.docker_image}</TableCell>
                  <TableCell>
                    <Badge variant={difficultyVariant[t.difficulty]}>{t.difficulty}</Badge>
                  </TableCell>
                  <TableCell>{t.max_time_minutes}m</TableCell>
                  <TableCell>{t.flags?.length || 0}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant={t.shared ? 'default' : 'outline'}
                      title="Shared: one container serves all users. Only enable it for labs that cannot be broken or abused by one user (no RCE, no writes)."
                      onClick={async () => {
                        try {
                          const updated = await api.admin.updateTemplate(t.id, { shared: !t.shared });
                          setTemplates((prev) => prev.map((x) => (x.id === t.id ? { ...x, shared: updated.shared } : x)));
                        } catch (err) {
                          toast.error(err instanceof ApiError ? err.message : 'Could not update the template');
                        }
                      }}
                    >
                      {t.shared ? 'Shared' : 'Dedicated'}
                    </Button>
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setFlagTemplateId(t.id);
                        setFlagDialogOpen(true);
                      }}
                    >
                      Add Flag
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
