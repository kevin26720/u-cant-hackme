// Deterministic checks of an uploaded challenge, run before (and independently of) the LLM review.
// Kept free of side effects (no RabbitMQ, no network) so they can be tested with `node --test`.

const ALLOWLIST = require('./allowed-images.json');

const allowedImages = new Set(ALLOWLIST.images.map((i) => i.image.toLowerCase()));

// Images with no operating system or package manager: nothing in them can be "the vulnerable
// base". Used as the last stage of multi-stage builds.
const ALWAYS_ALLOWED = new Set(['scratch']);

function isDockerfile(path) {
  const base = String(path || '').split('/').pop();
  if (/\.(md|txt|rst|adoc|html)$/i.test(base)) return false; // documentation about a Dockerfile
  return /^dockerfile(\..+)?$/i.test(base) || /\.dockerfile$/i.test(base);
}

// Joins line continuations, drops comments and blank lines, and returns the FROM instructions
// as {line, text} (line = 1-based line where the instruction starts).
function fromInstructions(content) {
  const lines = String(content).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let buf = '';
  let start = 0;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!buf && (line === '' || line.startsWith('#'))) return;
    if (buf && line.startsWith('#')) return; // comment inside a continued instruction
    if (!buf) start = i + 1;
    if (line.endsWith('\\')) {
      buf += `${line.slice(0, -1)} `;
      return;
    }
    const instr = (buf + line).trim();
    buf = '';
    if (/^from\s/i.test(instr)) out.push({ line: start, text: instr });
  });
  return out;
}

// Normalises an image reference to "name:tag" in Docker Hub's short form, or explains why it
// cannot be verified. Accepts docker.io/library/, docker.io/, library/ prefixes and an extra
// @sha256 digest after the tag (the tag is what the allowlist names).
function normaliseRef(ref) {
  let r = ref.trim().toLowerCase();
  if (r.includes('$')) return { error: 'usa una variable (ARG); la imagen base debe ser fija' };
  const at = r.indexOf('@');
  let digest = '';
  if (at >= 0) {
    digest = r.slice(at);
    r = r.slice(0, at);
  }
  r = r.replace(/^(docker\.io|index\.docker\.io|registry-1\.docker\.io)\//, '').replace(/^library\//, '');
  const lastSlash = r.lastIndexOf('/');
  const colon = r.lastIndexOf(':');
  if (colon <= lastSlash) {
    return { error: digest ? 'solo indica un digest; añade la etiqueta (p. ej. python:3.11-slim-bookworm@sha256:...)' : 'no indica etiqueta (equivale a latest)' };
  }
  const tag = r.slice(colon + 1);
  if (tag === 'latest') return { error: 'usa la etiqueta mutable latest' };
  return { image: r };
}

// Checks every FROM of one Dockerfile. Returns a list of problems (strings).
function checkDockerfile(content) {
  const problems = [];
  const stages = new Set();
  const froms = fromInstructions(content);
  if (froms.length === 0) problems.push('no tiene ninguna instrucción FROM');
  for (const { line, text } of froms) {
    const tokens = text.split(/\s+/).slice(1);
    while (tokens.length && tokens[0].startsWith('--')) {
      const flag = tokens.shift();
      if (!/^--platform=/i.test(flag)) {
        problems.push(`línea ${line}: opción de FROM no permitida (${flag})`);
      }
    }
    const ref = tokens[0];
    if (!ref) {
      problems.push(`línea ${line}: FROM sin imagen`);
      continue;
    }
    const lower = ref.toLowerCase();
    const earlierStage = stages.has(lower); // checked before this stage's own name is recorded
    if (tokens.length >= 3 && tokens[1].toLowerCase() === 'as') stages.add(tokens[2].toLowerCase());
    if (earlierStage || ALWAYS_ALLOWED.has(lower)) continue;
    const n = normaliseRef(ref);
    if (n.error) {
      problems.push(`línea ${line}: "${ref}" ${n.error}`);
    } else if (!allowedImages.has(n.image)) {
      problems.push(`línea ${line}: "${ref}" no está en la lista de imágenes base permitidas`);
    }
  }
  return problems;
}

// Base-image rule (task 16): every FROM of every Dockerfile must name an allowlisted image:tag.
// A violation is blocking: the worker answers "invalid" without calling the LLM.
function baseImageFindings(artifact) {
  const files = Array.isArray(artifact.files) ? artifact.files : [];
  const dockerfiles = files.filter((f) => isDockerfile(f.path));
  const container = (artifact.delivery_mode || 'container') === 'container';
  const allowedText = ALLOWLIST.images.map((i) => i.image).join(', ');
  const findings = [];

  if (container && dockerfiles.length === 0) {
    findings.push({
      severity: 'high',
      category: 'imagen_base',
      blocking: true,
      message: 'El reto se despliega en contenedor pero no incluye ningún Dockerfile: no se puede verificar su imagen base.',
      recommendation: `Incluye el Dockerfile del reto, basado en una imagen permitida: ${allowedText}.`,
    });
  }
  for (const f of dockerfiles) {
    const problems = typeof f.content === 'string'
      ? checkDockerfile(f.content)
      : ['no se pudo leer su contenido (binario o demasiado grande)'];
    if (problems.length === 0) continue;
    findings.push({
      severity: 'high',
      category: 'imagen_base',
      blocking: true,
      message: `${f.path}: ${problems.join('; ')}.`,
      recommendation: `Usa solo imágenes base permitidas (versionadas y revisadas sin vulnerabilidades corregibles HIGH/CRITICAL): ${allowedText}. Las vulnerabilidades del reto deben estar en su propio código, no en la imagen base.`,
    });
  }
  return findings;
}

function localChecks(artifact) {
  const findings = [];
  const required = ['name', 'difficulty', 'max_time_minutes'];
  if ((artifact.delivery_mode || 'container') === 'container') required.push('docker_image');
  const missing = required.filter((key) => !artifact[key]);

  if (missing.length) {
    findings.push({
      severity: 'high',
      category: 'estructura',
      message: `Faltan campos obligatorios: ${missing.join(', ')}`,
      recommendation: 'Completa todos los metadatos requeridos.',
    });
  }

  if (!artifact.description || String(artifact.description).trim().length < 20) {
    findings.push({
      severity: 'medium',
      category: 'documentacion',
      message: 'La descripcion no explica suficientemente el objetivo del reto.',
      recommendation: 'Describe la vulnerabilidad, el objetivo y los conocimientos esperados.',
    });
  }

  if (String(artifact.docker_image || '').endsWith(':latest')) {
    findings.push({
      severity: 'medium',
      category: 'reproducibilidad',
      message: 'La imagen Docker usa la etiqueta mutable latest.',
      recommendation: 'Fija una version o digest reproducible.',
    });
  }

  const serialized = JSON.stringify(artifact);
  if (/(api[_-]?key|password|secret)\s*[:=]\s*["'][^"']{6,}/i.test(serialized)) {
    findings.push({
      severity: 'critical',
      category: 'secretos',
      message: 'Se detecto un posible secreto incrustado en la definicion.',
      recommendation: 'Mueve credenciales y secretos a variables protegidas.',
    });
  }

  findings.push(...baseImageFindings(artifact));
  findings.push(...guideFindings(artifact));
  return findings;
}

// Hints and writeup (Phase 8G): a community upload (artifact.require_guides, set by the backend for
// non-admin uploads) must bring HINTS.json (a JSON array with at least one non-empty string) and a
// non-empty SOLUTION.md at its root. Missing or invalid guides are blocking: no AI review is spent.
function guideFindings(artifact) {
  if (!artifact.require_guides) return [];
  const files = Array.isArray(artifact.files) ? artifact.files : [];
  const at = (name) => files.find((f) => String(f.path || '').toLowerCase() === name.toLowerCase());
  const problems = [];
  const hints = at('HINTS.json');
  if (!hints) {
    problems.push('falta HINTS.json');
  } else {
    let list = null;
    try {
      list = JSON.parse(String(hints.content || ''));
    } catch {
      list = null;
    }
    const ok = Array.isArray(list) && list.every((h) => typeof h === 'string') && list.some((h) => h.trim() !== '');
    if (!ok) problems.push('HINTS.json no es un array JSON de textos con al menos una pista');
  }
  const solution = at('SOLUTION.md');
  if (!solution || String(solution.content || '').trim() === '') problems.push('falta SOLUTION.md o está vacío');
  if (problems.length === 0) return [];
  return [{
    severity: 'high',
    category: 'documentacion',
    blocking: true,
    message: `Pistas y guía obligatorias en retos de la comunidad: ${problems.join('; ')}.`,
    recommendation: 'Incluye en la raíz HINTS.json (array de pistas, de orientación a casi solución) y SOLUTION.md (la guía de resolución, sin la flag literal).',
  }];
}

// blockingVerdict returns the final verdict when a deterministic check alone decides the review
// (no LLM call), or null when the review must go on.
function blockingVerdict(findings) {
  const blocking = findings.filter((f) => f.blocking);
  if (blocking.length === 0) return null;
  return {
    verdict: 'invalid',
    score: 0,
    findings,
    classification_reason: `Rechazado sin revisión por IA: ${blocking.map((f) => f.message).join(' ')}`,
  };
}

module.exports = {
  localChecks,
  baseImageFindings,
  guideFindings,
  blockingVerdict,
  checkDockerfile,
  fromInstructions,
  normaliseRef,
  isDockerfile,
  ALLOWLIST,
};
