import type { Branch, BranchInfo, ChallengeLevel, SkillNode, SkillEdge, TrunkLine } from './types';

export type { ChallengeLevel };

// ── One unified map, fanned out from a shared trunk ──────────────────────
// All three branches are traced from public/arbol3.png (a higher-contrast
// successor to the original arbol2.png reference): every node's position,
// radius, and every connecting curve came out of the mask programmatically
// — connected-components + erosion to find the real node blobs (not Hough,
// which hallucinated circles on the connector strokes at forks), then
// skeletonize + a direction-continuation walk to trace each connector's
// actual pixels through crossings, rather than a straight or guessed bow.
// See scripts/extract-nodes-v3.py, extract-edges-final.py, walk_path.py,
// trace_direction.py. Only a uniform scale (×0.635) + canvas offset
// (+15,+20) was applied on top of the raw traced coordinates — no
// repositioning or reinterpretation of the topology itself.
//
// The mask has exactly 15 nodes per branch (45 total) but `web`'s existing
// fixture only had 10 titled challenges — the other 5 web slots got 5 more
// standard web-vuln topics (Path Traversal, Command Injection, CSRF, XXE,
// SSTI) continuing the existing set, same as how every other node's
// title/description here is hand-authored content
// — only the geometry is extracted, never invented. Each node's status is
// computed per user at runtime (Phase 8H, resolve-templates.ts).
//
// Phase 8F added 7 nodes (maskId ≥ 45) for labs that were not on the map:
// 20 web + 17 forense + 15 cripto = 52. Every node names its lab by
// `templateSlug` (docker_image for container labs, the MinIO folder under
// challenges/ for downloads); level, points and duration come from that
// template at runtime (resolve-templates.ts). priv-escalation (linux) fits
// no branch and stays off the map.

/** The traced layout is spread uniformly per axis by these factors (nodes, connectors, trunk and canvas alike),
 *  so discs and labels that sat nearly touching get room without changing the composition or breaking a
 *  connector (the traced curves get the same factors, see skill-tree-svg-layer.tsx). Node sizes are NOT
 *  scaled: only the gaps between them grow. Phase 24: wider on X (the 150 px labels hang below the discs and
 *  collided sideways) and a bit taller on Y (so a label never lands on the disc under it); with these values
 *  no disc or label (up to two lines) of the 52 nodes touches another. */
export const MAP_SPREAD_X = 1.5;
export const MAP_SPREAD_Y = 1.3;
const spreadX = (v: number) => Math.round(v * MAP_SPREAD_X);
const spreadY = (v: number) => Math.round(v * MAP_SPREAD_Y);

export const CANVAS_WIDTH = spreadX(1750);
export const CANVAS_HEIGHT = spreadY(1550);
// Average of the three trunk stubs' endpoints where they exit arbol3.png's
// bottom edge — the mask is cropped before they actually converge to one
// pixel, so this is the closest real point to that (not a designed value).
export const TRUNK_POINT = { x: spreadX(881), y: spreadY(989) };

/** "Retos extras": secret challenges of the official tree that a chest unlocks. Hidden from the tree
 *  until the player owns them (see isExtraOwned in resolve-templates.ts); once owned they are playable
 *  without solving their old prerequisite (which stays as a recommendation, not a lock). All of them are
 *  leaves of their branch, so hiding them leaves no gap or orphan connector. */
export const EXTRA_NODE_IDS: ReadonlySet<string> = new Set([
  'forense-46', // Logs del servidor web
  'forense-45', // Mensaje oculto en un log
  'cripto-1', // ECC mal implementada
  'web-47', // SQLi en un foro
  'web-48', // Extracción con SQLi
  'web-49', // Blind SQLi avanzada
  'web-51', // Prompt injection
  'web-50', // SSTI
]);

/** Neon orange of the extra challenges: the connectors leading to them and their badge. */
export const EXTRA_COLOR = '#F14E23';

// Hex values mirror --forense-base / --web-base / --cripto-base in
// globals.css — those exist for anything styled via className, these are
// for SVG stroke/fill and inline styles, which need real hex, not var().
export const BRANCH_INFO: Record<Branch, BranchInfo> = {
  // Re-picked to actually read as three distinct categories: the old
  // forense green (#39ff6a) sat almost on top of the app's own lime accent
  // (--st-accent / brand green), so a forense node barely read as "its own
  // color" next to the rest of the UI. This set stays clear of that lime,
  // and of amber/red (reserved for warning/critical states elsewhere).
  forense: { id: 'forense', label: 'forense', color: '#22d3ee' }, // cyan — cool/clinical, investigative
  web: { id: 'web', label: 'web', color: '#3b82f6' }, // electric blue
  cripto: { id: 'cripto', label: 'cripto', color: '#8b5cf6' }, // violet
};

// ── forense — traced from arbol3.png's left cluster ──────────────────────
function forenseNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; image?: string; templateId?: string; templateSlug?: string },
): SkillNode {
  return {
    id: `forense-${maskId}`, branch: 'forense', color: BRANCH_INFO.forense.color,
    x, y, size, icon, title, description, status: 'locked',
    prerequisiteIds: prerequisiteIds.map((id) => `forense-${id}`),
    ...extra,
  };
}

// Phase 8F: the positions (maskId, x, y, size, prerequisites) and the
// prerequisites stay where they were traced; only the content
// (icon, title, description, templateSlug) was moved between positions so
// that no reto is easier than any of its prerequisites (difficulty first,
// then points; checked by __tests__/lib/tree-order.test.ts). Nodes with
// maskId ≥ 45 are new (labs that were not on the map): they sit close to
// their prerequisite and their connector is drawn with the computed curve.
const FORENSE_NODES: SkillNode[] = [
  forenseNode(42, 758, 848, 65, 'start', 'Cadena de custodia',
    'Preservar la integridad de la evidencia desde el momento de la recolección.',
    [], { isRoot: true, image: '/forense.png', templateSlug: 'tree-cadena-de-custodia' }),
  forenseNode(40, 572, 820, 37, 'shield', 'Hash de verificación',
    'MD5/SHA-256 para probar que una copia forense no fue alterada.',
    [42], { templateSlug: 'tree-hash-de-verificacion' }),
  forenseNode(34, 591, 712, 37, 'chain', 'Correlación de eventos',
    'Cruzar evidencia de varias fuentes para confirmar una hipótesis.',
    [40], { templateSlug: 'forensic-file-analysis' }),
  forenseNode(38, 505, 781, 37, 'eye', 'Metadatos EXIF',
    'Datos ocultos en fotos y documentos que delatan origen y edición.',
    [40], { templateSlug: 'digital-footprint' }),
  forenseNode(45, 690, 765, 37, 'node', 'Mensaje oculto en un log',
    'Revisar un fichero de log línea a línea hasta dar con el mensaje escondido.',
    [34], { templateSlug: 'test-dup-a' }),
  forenseNode(46, 440, 850, 37, 'lock', 'Logs del servidor web',
    'Detectar la actividad sospechosa en los logs de un servidor web y extraer la flag.',
    [38], { templateSlug: 'test-dup-b' }),
  forenseNode(28, 591, 634, 37, 'node', 'Imagen bit a bit',
    'Clonado exacto del medio original con dd / FTK Imager.',
    [34], { templateSlug: 'tree-imagen-bit-a-bit' }),
  forenseNode(35, 404, 723, 65, 'bulb', 'Timestamps del sistema de archivos',
    'MACB times en NTFS/ext4 y qué revelan sobre la actividad real.',
    [38], { templateSlug: 'tree-timestamps-del-sistema' }),
  forenseNode(20, 507, 545, 65, 'heart', 'Análisis de memoria RAM',
    'Volcado y extracción de artefactos en vivo desde un dump de memoria.',
    [28], { templateSlug: 'tree-analisis-de-memoria-ram' }),
  forenseNode(19, 305, 547, 37, 'lock', 'Registro de eventos',
    'Correlacionar logs de Windows/Linux con la línea de tiempo del incidente.',
    [35, 20], { templateSlug: 'tree-registro-de-eventos' }),
  forenseNode(27, 254, 636, 37, 'gem', 'Análisis de disco',
    'Recuperación de particiones y archivos borrados.',
    [35], { templateSlug: 'tree-analisis-de-disco' }),
  forenseNode(11, 356, 458, 37, 'key', 'Artefactos del registro de Windows',
    'Claves del registro que delatan ejecución, persistencia y USBs conectados.',
    [20], { templateSlug: 'tree-artefactos-registro-windows' }),
  forenseNode(17, 238, 508, 37, 'node', 'Captura de tráfico (PCAP)',
    'Reconstrucción de sesiones y exfiltración a partir de una captura de red.',
    [19], { templateSlug: 'tree-captura-de-trafico' }),
  forenseNode(26, 187, 597, 37, 'skull', 'Detección de anti-forense',
    'Identificar wipers, timestomping y logs alterados.',
    [27], { isFinal: true, templateSlug: 'tree-deteccion-anti-forense' }),
  forenseNode(10, 289, 419, 37, 'bulb', 'Reconstrucción de la línea de tiempo',
    'Unir toda la evidencia recolectada en una cronología coherente del incidente.',
    [11, 17], { isFinal: true, templateSlug: 'tree-reconstruccion-linea-de-tiempo' }),
  forenseNode(5, 138, 331, 65, 'question', 'Análisis de malware',
    'Ingeniería inversa estática y dinámica del binario encontrado en la escena.',
    [17, 10], { isFinal: true, templateSlug: 'tree-analisis-de-malware' }),
  forenseNode(16, 40, 509, 62, 'gem', 'Informe pericial',
    'Redactar el informe final con validez legal.',
    [17, 26], { isFinal: true, templateSlug: 'tree-informe-pericial' }),
];

// ── cripto — traced from arbol3.png's center cluster ─────────────────────
function criptoNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; image?: string; templateId?: string; templateSlug?: string },
): SkillNode {
  return {
    id: `cripto-${maskId}`, branch: 'cripto', color: BRANCH_INFO.cripto.color,
    x, y, size, icon, title, description, status: 'locked',
    prerequisiteIds: prerequisiteIds.map((id) => `cripto-${id}`),
    ...extra,
  };
}

const CRIPTO_NODES: SkillNode[] = [
  criptoNode(39, 881, 781, 66, 'start', 'Fundamentos de cifrado',
    'Conceptos base: claves, modos de operación y primitivas criptográficas.',
    [], { isRoot: true, image: '/cripto.png', templateSlug: 'tree-fundamentos-de-cifrado' }),
  criptoNode(29, 744, 636, 37, 'bulb', 'César y sustitución',
    'Cifrados clásicos y por qué ceden ante análisis de frecuencias.',
    [39], { templateSlug: 'caesars-cipher' }),
  criptoNode(30, 1017, 636, 37, 'node', 'XOR y operaciones a nivel de bit',
    'Debilidades de un cifrado XOR con clave corta o reutilizada.',
    [39], { templateSlug: 'tree-xor-bit-a-bit' }),
  criptoNode(21, 744, 563, 37, 'eye', 'Análisis de frecuencias',
    'Explotar la distribución estadística del lenguaje para romper una sustitución.',
    [29], { templateSlug: 'crypto-starter' }),
  criptoNode(22, 1017, 563, 37, 'question', 'Cifrado de Vigenère',
    'Recuperar la longitud de clave y romper una polialfabética.',
    [30], { templateSlug: 'tree-cifrado-de-vigenere' }),
  criptoNode(13, 812, 489, 66, 'key', 'RSA: fundamentos',
    'Claves públicas/privadas, exponentes y por qué un mal parámetro lo rompe todo.',
    [21], { templateSlug: 'tree-rsa-fundamentos' }),
  criptoNode(14, 949, 490, 65, 'heart', 'Hashing y colisiones',
    'Funciones hash, ataques de cumpleaños y por qué MD5 ya no alcanza.',
    [22], { templateSlug: 'tree-hashing-y-colisiones' }),
  criptoNode(6, 744, 344, 37, 'chain', 'Módulos RSA compartidos',
    'Factorizar por MCD cuando dos claves comparten un primo.',
    [13, 14], { templateSlug: 'tree-modulos-rsa-compartidos' }),
  criptoNode(8, 1017, 344, 37, 'node', 'AES en modo ECB',
    'Patrones filtrados por un modo de operación sin encadenamiento.',
    [14], { templateSlug: 'broken-aes' }),
  criptoNode(2, 743, 270, 37, 'lock', 'Padding oracle',
    'Descifrar byte a byte abusando de los errores de relleno del servidor.',
    [6], { templateSlug: 'tree-padding-oracle' }),
  criptoNode(7, 880, 344, 37, 'gem', 'Factorización de claves débiles',
    'Módulos pequeños o generados con poca entropía.',
    [6], { templateSlug: 'tree-factorizacion-claves-debiles' }),
  criptoNode(4, 1017, 270, 37, 'bulb', 'Curvas elípticas: fundamentos',
    'La aritmética detrás de ECC y su ventaja de clave corta.',
    [8], { templateSlug: 'tree-curvas-elipticas-fundamentos' }),
  criptoNode(0, 811, 125, 67, 'key', 'Longitud de clave insuficiente',
    'Cuándo un tamaño de clave seguro deja de serlo.',
    [2], { isFinal: true, templateSlug: 'tree-longitud-de-clave-insuficiente' }),
  criptoNode(3, 880, 270, 38, 'skull', 'Ruptura de RSA real',
    'Recuperar la clave privada de una implementación RSA real.',
    [7], { isFinal: true, templateSlug: 'tree-ruptura-de-rsa-real' }),
  criptoNode(1, 949, 125, 67, 'gem', 'ECC mal implementada',
    'Ataque práctico contra una curva elíptica mal parametrizada.',
    [4, 3, 0], { isFinal: true, templateSlug: 'tree-ecc-mal-implementada' }),
];

// ── web — traced from arbol3.png's right cluster ──────────────────────────
// The mask has 15 nodes here but the existing fixture only had 10 titled
// challenges — the other 5 continue the same OWASP-style topic set (Path
// Traversal, Command Injection, CSRF, XXE, SSTI) rather than leaving
// unlabeled nodes on the map.
function webNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; image?: string; templateId?: string; templateSlug?: string },
): SkillNode {
  return {
    id: `web-${maskId}`, branch: 'web', color: BRANCH_INFO.web.color,
    x, y, size, icon, title, description, status: 'locked',
    prerequisiteIds: prerequisiteIds.map((id) => `web-${id}`),
    ...extra,
  };
}

const WEB_NODES: SkillNode[] = [
  webNode(44, 1054, 880, 66, 'start', 'Reconocimiento',
    'El punto de partida: mapear la superficie de ataque de una app web.',
    [], { isRoot: true, image: '/web.png', templateSlug: 'basic-web' }),
  webNode(36, 1221, 743, 37, 'shield', 'Cabeceras y cookies',
    'Auditoría de cabeceras de seguridad y flags de cookies.',
    [44], { templateSlug: 'security-headers-audit' }),
  webNode(43, 1239, 852, 37, 'eye', 'Enumeración',
    'Descubrir rutas, parámetros y endpoints ocultos.',
    [44, 36], { templateSlug: 'endpoint-enumeration' }),
  webNode(32, 1221, 664, 37, 'question', 'IDOR',
    'Acceso indebido a recursos ajenos manipulando IDs.',
    [36], { templateSlug: 'idor-user-vault' }),
  webNode(41, 1307, 813, 37, 'gem', 'Inyección SQL',
    'Extracción de datos vía consultas SQL manipuladas.',
    [43], { templateSlug: 'sql-injection' }),
  webNode(24, 1305, 577, 66, 'flag', 'XSS almacenado',
    'Persistencia de payload malicioso en la app.',
    [32], { templateSlug: 'xss-attack' }),
  webNode(47, 1270, 935, 37, 'gem', 'SQLi en un foro',
    'Saltarse el login de un foro con una inyección SQL sobre SQLite.',
    [43], { templateSlug: 'hackers-haven-sqli' }),
  webNode(48, 1430, 935, 37, 'key', 'Extracción con SQLi',
    'Extraer la contraseña del admin de un login que concatena la entrada en la consulta.',
    [43], { templateSlug: 'sqli-lab' }),
  webNode(37, 1407, 755, 65, 'eye', 'Blind SQLi',
    'Extraer datos de la base de datos a partir de respuestas de verdadero o falso.',
    [41, 24], { templateSlug: 'blind-sqli-1' }),
  webNode(51, 1330, 470, 37, 'question', 'Prompt injection',
    'Manipular a un asistente de soporte para que revele un token de diagnóstico oculto.',
    [24], { templateSlug: 'prompt-injection-01' }),
  webNode(15, 1456, 490, 37, 'skull', 'Command Injection',
    'Ejecutar comandos del sistema operativo a través de un input mal saneado.',
    [24], { templateSlug: 'command-injection' }),
  webNode(50, 1400, 410, 37, 'bulb', 'SSTI',
    'Inyectar sintaxis de motor de plantillas del lado del servidor para lograr RCE.',
    [15], { templateSlug: 'ssti-template-vault' }),
  webNode(49, 1480, 830, 37, 'skull', 'Blind SQLi avanzada',
    'Descubrir a ciegas el esquema de la base de datos y extraer la flag.',
    [37], { templateSlug: 'blind-sqli-dark-side' }),
  webNode(25, 1507, 578, 37, 'key', 'JWT / sesiones',
    'Forjar o manipular tokens de sesión.',
    [37], { templateSlug: 'jwt-bypass' }),
  webNode(33, 1558, 668, 37, 'node', 'SSRF (opcional)',
    'Forzar al servidor a hacer peticiones internas.',
    [37], { templateSlug: 'ssrf-internal-probe' }),
  webNode(12, 1522, 451, 37, 'shield', 'CSRF',
    'Forzar al navegador de una víctima autenticada a ejecutar una acción sin su consentimiento.',
    [15], { templateSlug: 'csrf-account-takeover' }),
  webNode(18, 1574, 539, 37, 'question', 'XXE (XML External Entity)',
    'Abusar de un parser XML para leer archivos locales o hacer SSRF.',
    [25, 12], { templateSlug: 'xxe-file-disclosure' }),
  webNode(31, 1625, 629, 37, 'chain', 'Deserialización',
    'Ejecución remota de código vía objetos deserializados.',
    [33, 18], { isFinal: true, templateSlug: 'insecure-deserialization' }),
  webNode(9, 1672, 365, 66, 'node', 'Subida de archivos y Path Traversal',
    'Escapar del directorio esperado para leer archivos arbitrarios del servidor.',
    [12, 18], { isFinal: true, templateSlug: 'file-upload' }),
  webNode(23, 1744, 543, 26, 'skull', 'Cadena de RCE',
    'Encadenar todo lo anterior para lograr RCE completo.',
    [18], { isFinal: true, templateSlug: 'rce-chain-final' }),
];

/** Applies MAP_SPREAD_X / MAP_SPREAD_Y to the traced coordinates and tags the extra challenges. */
const arrange = (nodes: SkillNode[]): SkillNode[] =>
  nodes.map((n) => ({
    ...n,
    x: spreadX(n.x),
    y: spreadY(n.y),
    ...(EXTRA_NODE_IDS.has(n.id) ? { isExtra: true } : {}),
  }));

const FANNED_NODES: Record<Branch, SkillNode[]> = {
  forense: arrange(FORENSE_NODES),
  cripto: arrange(CRIPTO_NODES),
  web: arrange(WEB_NODES),
};

/** The connectors from the shared trunk point up to each branch's root —
 *  tinted with that branch's own color (not one neutral gray for all
 *  three), same idea as the reference image's single trunk splitting into
 *  labeled, colored sub-trees. */
export const TRUNK_LINES: TrunkLine[] = (Object.keys(FANNED_NODES) as Branch[]).map((branch) => {
  const root = FANNED_NODES[branch].find((n) => n.isRoot)!;
  return { x1: TRUNK_POINT.x, y1: TRUNK_POINT.y, x2: root.x, y2: root.y, color: BRANCH_INFO[branch].color, branch };
});

export function getAllNodes(): SkillNode[] {
  return (Object.keys(FANNED_NODES) as Branch[]).flatMap((b) => FANNED_NODES[b]);
}

export function getAllEdges(): SkillEdge[] {
  return getAllNodes().flatMap((n) => n.prerequisiteIds.map((from) => ({ from, to: n.id })));
}

/** `cadena de custodia` → `cadena_de_custodia`, for the terminal-flag readouts. */
const COMBINING_MARKS = new RegExp('[̀-ͯ]', 'g');

export function toFlagToken(label: string): string {
  return label
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '') // strip accents (á → a)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Backend difficulty → the level names the map shows. */
export const DIFFICULTY_LEVEL: Record<'easy' | 'medium' | 'hard' | 'insane', ChallengeLevel> = {
  easy: 'básico',
  medium: 'intermedio',
  hard: 'avanzado',
  insane: 'experto',
};

const LEVEL_FALLBACK_SIZE = 64;
const LEVEL_FALLBACK_FINAL_SIZE = 96;

/** The reto's level: the real one from its template (resolve-templates.ts,
 *  community.ts). Only a node whose lab is not loaded (yet) falls back to
 *  its disc size (bigger disc, bigger challenge). Single source of truth for
 *  the detail panel, the session cards and the search/filter bar. */
export function challengeLevel(node: SkillNode): ChallengeLevel {
  if (node.level) return node.level;
  const size = node.size ?? (node.isFinal ? LEVEL_FALLBACK_FINAL_SIZE : LEVEL_FALLBACK_SIZE);
  if (size < 55) return 'básico';
  if (size < 65) return 'intermedio';
  if (size < 100) return 'avanzado';
  return 'experto';
}

/** Fallback point value per level, only for a node without a loaded lab —
 *  same 100-500 range the real lab templates award. */
export const REWARD_BY_LEVEL: Record<ChallengeLevel, number> = {
  'básico': 100,
  intermedio: 200,
  avanzado: 350,
  experto: 500,
};

/** Fallback duration per level, only for a node without a loaded lab. */
export const DURATION_BY_LEVEL: Record<ChallengeLevel, string> = {
  'básico': '15 min',
  intermedio: '25 min',
  avanzado: '35 min',
  experto: '50 min',
};

/** Points of the reto's flag, or the level's fallback when the lab is not loaded. */
export function challengePoints(node: SkillNode): number {
  return node.points ?? REWARD_BY_LEVEL[challengeLevel(node)];
}

/** The lab's time limit (max_time_minutes), or the level's fallback when the lab is not loaded. */
export function challengeDuration(node: SkillNode): string {
  return node.durationMinutes != null ? `${node.durationMinutes} min` : DURATION_BY_LEVEL[challengeLevel(node)];
}
