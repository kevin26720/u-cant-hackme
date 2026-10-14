import type { Branch, BranchInfo, SkillNode, SkillEdge, TrunkLine } from './types';
import { TREE_TEMPLATE_IDS } from './template-ids';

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
// title/description/status here is still hand-authored fixture content
// (no backend model yet) — only the geometry is extracted, never invented.

export const CANVAS_WIDTH = 1750;
export const CANVAS_HEIGHT = 1550;
// Average of the three trunk stubs' endpoints where they exit arbol3.png's
// bottom edge — the mask is cropped before they actually converge to one
// pixel, so this is the closest real point to that (not a designed value).
export const TRUNK_POINT = { x: 881, y: 989 };

// Hex values mirror --forense-base / --web-base / --cripto-base in
// globals.css — those exist for anything styled via className, these are
// for SVG stroke/fill and inline styles, which need real hex, not var().
export const BRANCH_INFO: Record<Branch, BranchInfo> = {
  // Re-picked to actually read as three distinct categories: the old
  // forense green (#39ff6a) sat almost on top of the app's own lime accent
  // (--st-accent / brand green), so a forense node barely read as "its own
  // color" next to the rest of the UI. This set stays clear of that lime,
  // and of amber/red (reserved for warning/critical states elsewhere).
  forense: { id: 'forense', label: 'forense', color: '#22d3ee', score: 21 }, // cyan — cool/clinical, investigative
  web: { id: 'web', label: 'web', color: '#3b82f6', score: 39 }, // electric blue
  cripto: { id: 'cripto', label: 'cripto', color: '#8b5cf6', score: 17 }, // violet
};

// ── forense — traced from arbol3.png's left cluster ──────────────────────
function forenseNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, status: SkillNode['status'], prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; progress?: { current: number; total: number }; image?: string; templateId?: string },
): SkillNode {
  return {
    id: `forense-${maskId}`, branch: 'forense', color: BRANCH_INFO.forense.color,
    x, y, size, icon, title, description, status,
    prerequisiteIds: prerequisiteIds.map((id) => `forense-${id}`),
    ...extra,
  };
}

const FORENSE_NODES: SkillNode[] = [
  forenseNode(42, 758, 848, 65, 'start', 'Cadena de custodia',
    'Preservar la integridad de la evidencia desde el momento de la recolección.',
    'completed', [], { isRoot: true, image: '/forense.png' }),
  forenseNode(40, 572, 820, 37, 'shield', 'Hash de verificación',
    'MD5/SHA-256 para probar que una copia forense no fue alterada.',
    'completed', [42]),
  forenseNode(34, 591, 712, 37, 'node', 'Imagen bit a bit',
    'Clonado exacto del medio original con dd / FTK Imager.',
    'completed', [40]),
  forenseNode(38, 505, 781, 37, 'eye', 'Metadatos EXIF',
    'Datos ocultos en fotos y documentos que delatan origen y edición.',
    'completed', [40], { templateId: 'f079fe98-1cec-4a75-b8fa-8dda4c6df20a' }),
  forenseNode(28, 591, 634, 37, 'bulb', 'Timestamps del sistema de archivos',
    'MACB times en NTFS/ext4 y qué revelan sobre la actividad real.',
    'in_progress', [34], { progress: { current: 2, total: 4 } }),
  forenseNode(35, 404, 723, 65, 'heart', 'Análisis de memoria RAM',
    'Volcado y extracción de artefactos en vivo desde un dump de memoria.',
    'locked', [38]),
  forenseNode(20, 507, 545, 65, 'gem', 'Análisis de disco',
    'Recuperación de particiones y archivos borrados.',
    'locked', [28]),
  forenseNode(19, 305, 547, 37, 'lock', 'Registro de eventos',
    'Correlacionar logs de Windows/Linux con la línea de tiempo del incidente.',
    'locked', [35, 20]),
  forenseNode(27, 254, 636, 37, 'key', 'Artefactos del registro de Windows',
    'Claves del registro que delatan ejecución, persistencia y USBs conectados.',
    'locked', [35]),
  forenseNode(11, 356, 458, 37, 'skull', 'Detección de anti-forense',
    'Identificar wipers, timestomping y logs alterados.',
    'locked', [20]),
  forenseNode(17, 238, 508, 37, 'node', 'Captura de tráfico (PCAP)',
    'Reconstrucción de sesiones y exfiltración a partir de una captura de red.',
    'locked', [19]),
  forenseNode(26, 187, 597, 37, 'chain', 'Correlación de eventos',
    'Cruzar evidencia de varias fuentes para confirmar una hipótesis.',
    'locked', [27], { isFinal: true, templateId: '1100d723-1d7f-4c5e-b0ea-7fd921b970ec' }),
  forenseNode(10, 289, 419, 37, 'bulb', 'Reconstrucción de la línea de tiempo',
    'Unir toda la evidencia recolectada en una cronología coherente del incidente.',
    'locked', [11, 17], { isFinal: true }),
  forenseNode(5, 138, 331, 65, 'question', 'Análisis de malware',
    'Ingeniería inversa estática y dinámica del binario encontrado en la escena.',
    'locked', [17, 10], { isFinal: true }),
  forenseNode(16, 40, 509, 62, 'gem', 'Informe pericial',
    'Redactar el informe final con validez legal.',
    'locked', [17, 26], { isFinal: true }),
];

// ── cripto — traced from arbol3.png's center cluster ─────────────────────
function criptoNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, status: SkillNode['status'], prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; progress?: { current: number; total: number }; image?: string; templateId?: string },
): SkillNode {
  return {
    id: `cripto-${maskId}`, branch: 'cripto', color: BRANCH_INFO.cripto.color,
    x, y, size, icon, title, description, status,
    prerequisiteIds: prerequisiteIds.map((id) => `cripto-${id}`),
    ...extra,
  };
}

const CRIPTO_NODES: SkillNode[] = [
  criptoNode(39, 881, 781, 66, 'start', 'Fundamentos de cifrado',
    'Conceptos base: claves, modos de operación y primitivas criptográficas.',
    'completed', [], { isRoot: true, image: '/cripto.png' }),
  criptoNode(29, 744, 636, 37, 'bulb', 'César y sustitución',
    'Cifrados clásicos y por qué ceden ante análisis de frecuencias.',
    'completed', [39], { templateId: 'ab8fc177-63ca-445b-aadc-a2779f22eb4d' }),
  criptoNode(30, 1017, 636, 37, 'node', 'XOR y operaciones a nivel de bit',
    'Debilidades de un cifrado XOR con clave corta o reutilizada.',
    'completed', [39]),
  criptoNode(21, 744, 563, 37, 'eye', 'Análisis de frecuencias',
    'Explotar la distribución estadística del lenguaje para romper una sustitución.',
    'completed', [29], { templateId: 'e890ca00-de09-4b38-8fae-432f88c5429d' }),
  criptoNode(22, 1017, 563, 37, 'question', 'Cifrado de Vigenère',
    'Recuperar la longitud de clave y romper una polialfabética.',
    'in_progress', [30], { progress: { current: 1, total: 3 } }),
  criptoNode(13, 812, 489, 66, 'key', 'RSA: fundamentos',
    'Claves públicas/privadas, exponentes y por qué un mal parámetro lo rompe todo.',
    'locked', [21]),
  criptoNode(14, 949, 490, 65, 'heart', 'Hashing y colisiones',
    'Funciones hash, ataques de cumpleaños y por qué MD5 ya no alcanza.',
    'locked', [22]),
  criptoNode(6, 744, 344, 37, 'chain', 'Módulos RSA compartidos',
    'Factorizar por MCD cuando dos claves comparten un primo.',
    'locked', [13, 14]),
  criptoNode(8, 1017, 344, 37, 'node', 'AES en modo ECB',
    'Patrones filtrados por un modo de operación sin encadenamiento.',
    'locked', [14], { templateId: '404b26af-d1bd-4946-ac9c-25b1d0914646' }),
  criptoNode(2, 743, 270, 37, 'lock', 'Padding oracle',
    'Descifrar byte a byte abusando de los errores de relleno del servidor.',
    'locked', [6]),
  criptoNode(7, 880, 344, 37, 'gem', 'Factorización de claves débiles',
    'Módulos pequeños o generados con poca entropía.',
    'locked', [6]),
  criptoNode(4, 1017, 270, 37, 'bulb', 'Curvas elípticas: fundamentos',
    'La aritmética detrás de ECC y su ventaja de clave corta.',
    'locked', [8]),
  criptoNode(0, 811, 125, 67, 'key', 'Longitud de clave insuficiente',
    'Cuándo un tamaño de clave seguro deja de serlo.',
    'locked', [2], { isFinal: true }),
  criptoNode(3, 880, 270, 38, 'skull', 'Ruptura de RSA real',
    'Recuperar la clave privada de una implementación RSA real.',
    'locked', [7], { isFinal: true }),
  criptoNode(1, 949, 125, 67, 'gem', 'ECC mal implementada',
    'Ataque práctico contra una curva elíptica mal parametrizada.',
    'locked', [4, 3, 0], { isFinal: true }),
];

// ── web — traced from arbol3.png's right cluster ──────────────────────────
// The mask has 15 nodes here but the existing fixture only had 10 titled
// challenges — the other 5 continue the same OWASP-style topic set (Path
// Traversal, Command Injection, CSRF, XXE, SSTI) rather than leaving
// unlabeled nodes on the map.
function webNode(
  maskId: number, x: number, y: number, size: number, icon: string, title: string,
  description: string, status: SkillNode['status'], prerequisiteIds: number[],
  extra?: { isRoot?: boolean; isFinal?: boolean; progress?: { current: number; total: number }; image?: string; templateId?: string },
): SkillNode {
  return {
    id: `web-${maskId}`, branch: 'web', color: BRANCH_INFO.web.color,
    x, y, size, icon, title, description, status,
    prerequisiteIds: prerequisiteIds.map((id) => `web-${id}`),
    ...extra,
  };
}

const WEB_NODES: SkillNode[] = [
  webNode(44, 1054, 880, 66, 'start', 'Reconocimiento',
    'El punto de partida: mapear la superficie de ataque de una app web.',
    'completed', [], { isRoot: true, image: '/web.png', templateId: '9671a40c-5c9a-4c0e-a85d-80b17fa5dde2' }),
  webNode(36, 1221, 743, 37, 'shield', 'Cabeceras y cookies',
    'Auditoría de cabeceras de seguridad y flags de cookies.',
    'completed', [44], { templateId: '0fd8820e-a5c8-4521-9563-b3f0fd0853ae' }),
  webNode(43, 1239, 852, 37, 'eye', 'Enumeración',
    'Descubrir rutas, parámetros y endpoints ocultos.',
    'completed', [44, 36], { progress: { current: 5, total: 5 }, templateId: '39fe570f-cd8e-40f6-92a3-60748e44f211' }),
  webNode(32, 1221, 664, 37, 'question', 'IDOR',
    'Acceso indebido a recursos ajenos manipulando IDs.',
    'available', [36], { templateId: 'e46131dd-3c89-4c75-b5a8-74f50203b2f3' }),
  webNode(41, 1307, 813, 37, 'gem', 'Inyección SQL',
    'Extracción de datos vía consultas SQL manipuladas.',
    'in_progress', [43], { progress: { current: 3, total: 5 }, templateId: '1d014cd3-b91c-43b3-8561-8241895a9593' }),
  webNode(24, 1305, 577, 66, 'flag', 'XSS almacenado',
    'Persistencia de payload malicioso en la app.',
    'locked', [32], { templateId: '9e454b99-be96-4801-b6d6-474afeb2c7bd' }),
  webNode(37, 1407, 755, 65, 'node', 'Path Traversal',
    'Escapar del directorio esperado para leer archivos arbitrarios del servidor.',
    'locked', [41, 24], { templateId: '72a7d272-ca6e-4912-9fa5-e25462f53ece' }),
  webNode(15, 1456, 490, 37, 'skull', 'Command Injection',
    'Ejecutar comandos del sistema operativo a través de un input mal saneado.',
    'locked', [24], { templateId: '934a9e6d-baeb-4e54-a1c3-f943f2e00eb1' }),
  webNode(25, 1507, 578, 37, 'key', 'JWT / sesiones',
    'Forjar o manipular tokens de sesión.',
    'locked', [37], { progress: { current: 0, total: 3 }, templateId: 'd54f126d-36be-4704-9313-67ace26e4262' }),
  webNode(33, 1558, 668, 37, 'node', 'SSRF (opcional)',
    'Forzar al servidor a hacer peticiones internas.',
    'locked', [37], { templateId: 'e27cb6b6-f8dc-434a-bc16-25108ab9b61b' }),
  webNode(12, 1522, 451, 37, 'shield', 'CSRF',
    'Forzar al navegador de una víctima autenticada a ejecutar una acción sin su consentimiento.',
    'locked', [15], { templateId: '3d58d52c-a20f-4b57-9e02-7a6b3b84a239' }),
  webNode(18, 1574, 539, 37, 'question', 'XXE (XML External Entity)',
    'Abusar de un parser XML para leer archivos locales o hacer SSRF.',
    'locked', [25, 12], { templateId: '6260608e-dc59-489a-b70c-6fc98a28ac6a' }),
  webNode(31, 1625, 629, 37, 'chain', 'Deserialización',
    'Ejecución remota de código vía objetos deserializados.',
    'locked', [33, 18], { isFinal: true, templateId: 'eceed66a-fe11-4140-b18a-113966670836' }),
  webNode(9, 1672, 365, 66, 'bulb', 'SSTI',
    'Inyectar sintaxis de motor de plantillas del lado del servidor para lograr RCE.',
    'locked', [12, 18], { isFinal: true, templateId: '586fdb88-f0f0-4cc8-97ea-28801a85c792' }),
  webNode(23, 1744, 543, 26, 'skull', 'Cadena de RCE',
    'Encadenar todo lo anterior para lograr RCE completo.',
    'locked', [18], { isFinal: true, templateId: 'b5464ff1-a792-450b-8a5b-301a71dba0ec' }),
];

const FANNED_NODES: Record<Branch, SkillNode[]> = {
  forense: FORENSE_NODES,
  cripto: CRIPTO_NODES,
  web: WEB_NODES,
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
  return (Object.keys(FANNED_NODES) as Branch[])
    .flatMap((b) => FANNED_NODES[b])
    .map((n) => (n.templateId ? n : { ...n, templateId: TREE_TEMPLATE_IDS[n.id] }));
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

export type ChallengeLevel = 'básico' | 'intermedio' | 'avanzado' | 'experto';

const LEVEL_FALLBACK_SIZE = 64;
const LEVEL_FALLBACK_FINAL_SIZE = 96;

/** Node size already reflects the reto's weight — bigger disc, bigger
 *  challenge — so level is derived from it instead of being a separate
 *  field to keep in sync by hand across every node. Single source of truth
 *  shared by the detail panel and the search/filter bar. */
export function challengeLevel(node: SkillNode): ChallengeLevel {
  const size = node.size ?? (node.isFinal ? LEVEL_FALLBACK_FINAL_SIZE : LEVEL_FALLBACK_SIZE);
  if (size < 55) return 'básico';
  if (size < 65) return 'intermedio';
  if (size < 100) return 'avanzado';
  return 'experto';
}

/** Illustrative point value per level — same 100-500 range the real lab
 *  templates award, so a node's badge reads consistently with the rest of
 *  the platform even though the map's own fixture nodes aren't wired to a
 *  real template yet (see ChallengeDetailView's header comment). */
export const REWARD_BY_LEVEL: Record<ChallengeLevel, number> = {
  'básico': 100,
  intermedio: 200,
  avanzado: 350,
  experto: 500,
};
