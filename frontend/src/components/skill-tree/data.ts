import type { Branch, BranchInfo, ChallengeLevel, SkillNode, SkillEdge, TrunkLine } from './types';
import { introDescription } from './challenge-intros';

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
    'Verifica el registro de custodia de una evidencia digital y localiza dónde se perdió su integridad.',
    [], { isRoot: true, image: '/forense.png', templateSlug: 'tree-cadena-de-custodia' }),
  forenseNode(40, 572, 820, 37, 'shield', 'Hash de verificación',
    'Compara copias de una evidencia con sus huellas originales para descubrir cuál ya no es idéntica.',
    [42], { templateSlug: 'tree-hash-de-verificacion' }),
  forenseNode(34, 591, 712, 37, 'chain', 'Mensaje cifrado en un registro',
    'Revisa un registro de actividad, encuentra la línea que no se lee como las demás y descífrala.',
    [40], { templateSlug: 'forensic-file-analysis' }),
  forenseNode(38, 505, 781, 37, 'eye', 'Metadatos de un documento',
    'Examina las propiedades ocultas de un documento filtrado: allí quedó escrito lo que no se ve en sus páginas.',
    [40], { templateSlug: 'digital-footprint' }),
  forenseNode(45, 690, 765, 37, 'node', 'Mensaje oculto en un log',
    'Revisa un archivo de registro línea a línea hasta dar con un mensaje escondido.',
    [34], { templateSlug: 'test-dup-a' }),
  forenseNode(46, 440, 850, 37, 'lock', 'Logs del servidor web',
    'Analiza los registros de un servidor web para detectar actividad sospechosa y el dato que esconde.',
    [38], { templateSlug: 'test-dup-b' }),
  forenseNode(28, 591, 634, 37, 'node', 'Imagen bit a bit',
    'Examina una imagen de disco en busca de datos que quedaron fuera de los archivos visibles.',
    [34], { templateSlug: 'tree-imagen-bit-a-bit' }),
  forenseNode(35, 404, 723, 65, 'bulb', 'Timestamps del sistema de archivos',
    'Analiza las marcas de tiempo de un listado de archivos para detectar cuál no cuenta la verdad.',
    [38], { templateSlug: 'tree-timestamps-del-sistema' }),
  forenseNode(20, 507, 545, 65, 'heart', 'Análisis de memoria RAM',
    'Investiga el volcado de memoria de un equipo comprometido para encontrar lo que intentaba esconderse.',
    [28], { templateSlug: 'tree-analisis-de-memoria-ram' }),
  forenseNode(19, 305, 547, 37, 'lock', 'Registro de eventos',
    'Examina el registro de eventos de un servidor para reconstruir cómo se produjo un acceso no autorizado.',
    [35, 20], { templateSlug: 'tree-registro-de-eventos' }),
  forenseNode(27, 254, 636, 37, 'gem', 'Análisis de disco',
    'Inspecciona la información recuperada de un disco en el que se eliminó una partición.',
    [35], { templateSlug: 'tree-analisis-de-disco' }),
  forenseNode(11, 356, 458, 37, 'key', 'Artefactos del registro de Windows',
    'Revisa un export del registro de Windows para descubrir cómo un programa logra mantenerse activo.',
    [20], { templateSlug: 'tree-artefactos-registro-windows' }),
  forenseNode(17, 238, 508, 37, 'node', 'Captura de tráfico (PCAP)',
    'Analiza una captura de red para descubrir qué información se estaba sacando de un equipo.',
    [19], { templateSlug: 'tree-captura-de-trafico' }),
  forenseNode(26, 187, 597, 37, 'skull', 'Detección de anti-forense',
    'Busca señales de que alguien intentó borrar sus huellas en el registro de un servidor.',
    [27], { isFinal: true, templateSlug: 'tree-deteccion-anti-forense' }),
  forenseNode(10, 289, 419, 37, 'bulb', 'Reconstrucción de la línea de tiempo',
    'Ordena eventos de distintas fuentes para reconstruir cómo se desarrolló un incidente.',
    [11, 17], { isFinal: true, templateSlug: 'tree-reconstruccion-linea-de-tiempo' }),
  forenseNode(5, 138, 331, 65, 'question', 'Análisis de malware',
    'Analiza un programa malicioso, sin ejecutarlo, para entender cómo protege su configuración.',
    [17, 10], { isFinal: true, templateSlug: 'tree-analisis-de-malware' }),
  forenseNode(16, 40, 509, 62, 'gem', 'Informe pericial',
    'Revisa la lista de hallazgos de un caso y resume su gravedad como lo haría un perito.',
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
    'Descifra un mensaje protegido con una transformación elemental aplicada byte a byte.',
    [], { isRoot: true, image: '/cripto.png', templateSlug: 'tree-fundamentos-de-cifrado' }),
  criptoNode(29, 744, 636, 37, 'bulb', 'César y sustitución',
    'Un servicio de cifrado cuyo método parece demasiado débil: ponlo a prueba.',
    [39], { templateSlug: 'caesars-cipher' }),
  criptoNode(30, 1017, 636, 37, 'node', 'XOR y operaciones a nivel de bit',
    'Recupera un mensaje cifrado con una operación a nivel de bit y una clave corta.',
    [39], { templateSlug: 'tree-xor-bit-a-bit' }),
  criptoNode(21, 744, 563, 37, 'eye', 'Cifrado por rotación',
    'Un servicio cifra moviendo cada letra unas posiciones en el alfabeto: averigua cuántas y lee el mensaje secreto.',
    [29], { templateSlug: 'crypto-starter' }),
  criptoNode(22, 1017, 563, 37, 'question', 'Cifrado de Vigenère',
    'Descifra un texto en español protegido con un cifrado clásico que usa una clave de varias letras.',
    [30], { templateSlug: 'tree-cifrado-de-vigenere' }),
  criptoNode(13, 812, 489, 66, 'key', 'RSA: fundamentos',
    'Descifra un mensaje protegido con RSA a pequeña escala.',
    [21], { templateSlug: 'tree-rsa-fundamentos' }),
  criptoNode(14, 949, 490, 65, 'heart', 'Hashing y colisiones',
    'Investiga qué ocurre cuando la huella de una firma digital se reduce demasiado.',
    [22], { templateSlug: 'tree-hashing-y-colisiones' }),
  criptoNode(6, 744, 344, 37, 'chain', 'Módulos RSA compartidos',
    'Analiza dos claves RSA que fueron generadas con poco cuidado.',
    [13, 14], { templateSlug: 'tree-modulos-rsa-compartidos' }),
  criptoNode(8, 1017, 344, 37, 'node', 'AES en modo ECB',
    'Unos datos sensibles cifrados quedaron expuestos: determina si el cifrado realmente los protege.',
    [14], { templateSlug: 'broken-aes' }),
  criptoNode(2, 743, 270, 37, 'lock', 'Padding oracle',
    'Interpreta las respuestas de un servidor para entender qué información revelan sin querer.',
    [6], { templateSlug: 'tree-padding-oracle' }),
  criptoNode(7, 880, 344, 37, 'gem', 'Factorización de claves débiles',
    'Evalúa una clave RSA y determina si es lo bastante fuerte.',
    [6], { templateSlug: 'tree-factorizacion-claves-debiles' }),
  criptoNode(4, 1017, 270, 37, 'bulb', 'Curvas elípticas: fundamentos',
    'Practica la aritmética de las curvas elípticas, base de la criptografía moderna de clave corta.',
    [8], { templateSlug: 'tree-curvas-elipticas-fundamentos' }),
  criptoNode(0, 811, 125, 67, 'key', 'Longitud de clave insuficiente',
    'Comprueba por qué una clave demasiado pequeña no protege un mensaje.',
    [2], { isFinal: true, templateSlug: 'tree-longitud-de-clave-insuficiente' }),
  criptoNode(3, 880, 270, 38, 'skull', 'Ruptura de RSA real',
    'Recupera un mensaje cifrado con RSA usado sin las protecciones habituales.',
    [7], { isFinal: true, templateSlug: 'tree-ruptura-de-rsa-real' }),
  criptoNode(1, 949, 125, 67, 'gem', 'ECC mal implementada',
    'Ataca una curva elíptica mal elegida para recuperar una clave privada.',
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
    'El primer contacto con una aplicación web: averigua qué expone un portal corporativo.',
    [], { isRoot: true, image: '/web.png', templateSlug: 'basic-web' }),
  webNode(36, 1221, 743, 37, 'shield', 'Cabeceras y cookies',
    'Audita las respuestas de un panel web y evalúa si su manejo de sesiones es realmente seguro.',
    [44], { templateSlug: 'security-headers-audit' }),
  webNode(43, 1239, 852, 37, 'eye', 'Enumeración',
    'Descubre qué partes de un sitio corporativo no están pensadas para verse.',
    [44, 36], { templateSlug: 'endpoint-enumeration' }),
  webNode(32, 1221, 664, 37, 'question', 'IDOR',
    'Una aplicación de notas privadas promete que cada usuario solo ve lo suyo: verifica si es cierto.',
    [36], { templateSlug: 'idor-user-vault' }),
  webNode(41, 1307, 813, 37, 'gem', 'Inyección SQL',
    'Un portal corporativo protege información reservada: pon a prueba su inicio de sesión.',
    [43], { templateSlug: 'sql-injection' }),
  webNode(24, 1305, 577, 66, 'flag', 'XSS almacenado',
    'Una aplicación de libro de visitas muestra los mensajes de sus usuarios: comprueba si hacerlo es seguro.',
    [32], { templateSlug: 'xss-attack' }),
  webNode(47, 1270, 935, 37, 'gem', 'SQLi en un foro',
    'Un foro oscuro fue comprometido y su acceso es vulnerable: intenta llegar a la cuenta del administrador.',
    [43], { templateSlug: 'hackers-haven-sqli' }),
  webNode(48, 1430, 935, 37, 'key', 'Extracción con SQLi',
    'Una aplicación con inicio de sesión podría estar revelando más de lo que debe.',
    [43], { templateSlug: 'sqli-lab' }),
  webNode(37, 1407, 755, 65, 'eye', 'Blind SQLi',
    'Una aplicación que no muestra datos directamente, pero cuyas respuestas pueden contar más de lo que parece.',
    [41, 24], { templateSlug: 'blind-sqli-1' }),
  webNode(51, 1330, 470, 37, 'question', 'Prompt injection',
    'Conversa con un asistente de soporte e intenta lograr que revele lo que debería mantener en secreto.',
    [24], { templateSlug: 'prompt-injection-01' }),
  webNode(15, 1456, 490, 37, 'skull', 'Command Injection',
    'Una herramienta interna de diagnóstico de red trabaja con el sistema operativo: comprueba hasta dónde llega.',
    [24], { templateSlug: 'command-injection' }),
  webNode(50, 1400, 410, 37, 'bulb', 'SSTI',
    'Una aplicación que genera reportes personalizados podría dejar que el usuario decida más de lo previsto.',
    [15], { templateSlug: 'ssti-template-vault' }),
  webNode(49, 1480, 830, 37, 'skull', 'Blind SQLi avanzada',
    'Un blog de tema oscuro fue comprometido: descubre cómo está organizada su base de datos y qué guarda.',
    [37], { templateSlug: 'blind-sqli-dark-side' }),
  webNode(25, 1507, 578, 37, 'key', 'JWT / sesiones',
    'Una API usa tokens para identificar a sus usuarios: verifica si se puede confiar en ellos.',
    [37], { templateSlug: 'jwt-bypass' }),
  webNode(33, 1558, 668, 37, 'node', 'SSRF (opcional)',
    'Una herramienta que comprueba si un sitio está en línea hace peticiones por ti: descubre hasta dónde llegan.',
    [37], { templateSlug: 'ssrf-internal-probe' }),
  webNode(12, 1522, 451, 37, 'shield', 'CSRF',
    'Un panel de cuenta permite cambiar datos sensibles: evalúa qué tan bien comprueba que el cambio es voluntario.',
    [15], { templateSlug: 'csrf-account-takeover' }),
  webNode(18, 1574, 539, 37, 'question', 'XXE (XML External Entity)',
    'Una API que importa documentos XML procesa más de lo que parece.',
    [25, 12], { templateSlug: 'xxe-file-disclosure' }),
  webNode(31, 1625, 629, 37, 'chain', 'Deserialización',
    'Un servicio restaura perfiles guardados: examina qué tan seguro es recuperar esos datos.',
    [33, 18], { isFinal: true, templateSlug: 'insecure-deserialization' }),
  webNode(9, 1672, 365, 66, 'node', 'Subida de archivos y Path Traversal',
    'Un sistema de archivos permite subir y descargar documentos: ponlo a prueba.',
    [12, 18], { isFinal: true, templateSlug: 'file-upload' }),
  webNode(23, 1744, 543, 26, 'skull', 'Cadena de RCE',
    'El reto final de la rama web: combina lo aprendido para tomar el control de un panel de administración.',
    [18], { isFinal: true, templateSlug: 'rce-chain-final' }),
];

/** Applies MAP_SPREAD_X / MAP_SPREAD_Y to the traced coordinates and tags the extra challenges. */
const arrange = (nodes: SkillNode[]): SkillNode[] =>
  nodes.map((n) => ({
    ...n,
    x: spreadX(n.x),
    y: spreadY(n.y),
    introDescription: introDescription(n.templateSlug),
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
