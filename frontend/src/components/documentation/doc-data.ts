/**
 * Content of /documentation that is data rather than layout: the side index and the three challenge categories.
 * The prose of each section lives in doc-sections.tsx; the colours of the categories come from the map itself
 * (BRANCH_INFO), so the page never repeats a hex the tree already defines.
 */
import { BRANCH_INFO } from '@/components/skill-tree/data';
import type { Branch } from '@/components/skill-tree/types';

export interface DocIndexEntry {
  id: string;
  /** Short label in the side index. */
  label: string;
}

/** Order of the side index = order of the sections on the page. */
export const DOC_INDEX: readonly DocIndexEntry[] = [
  { id: 'ciberseguridad', label: 'Ciberseguridad educativa' },
  { id: 'laboratorios', label: 'Laboratorios y CTF' },
  { id: 'categorias', label: 'Forense, cripto y web' },
  { id: 'mapa', label: 'El mapa de retos' },
  { id: 'gamificacion', label: 'Puntos, ranking y cofres' },
  { id: 'eventos', label: 'Eventos' },
  { id: 'vpn', label: 'Conexión OpenVPN' },
  { id: 'foro', label: 'Foro' },
  { id: 'soporte', label: 'Soporte y tickets' },
  { id: 'subir-retos', label: 'Subir retos comunitarios' },
  { id: 'terminos', label: 'Términos de uso' },
  { id: 'privacidad', label: 'Privacidad y datos' },
  { id: 'ayuda', label: 'Ayuda y soporte' },
];

export interface DocCategory {
  branch: Branch;
  title: string;
  color: string;
  image: string;
  /** One sentence: what the challenge is. */
  summary: string;
  /** Skills a player practises by solving it. */
  skills: string[];
}

export const DOC_CATEGORIES: readonly DocCategory[] = [
  {
    branch: 'forense',
    title: 'Forense',
    color: BRANCH_INFO.forense.color,
    image: '/forense.png',
    summary:
      'Se te entrega evidencia digital (archivos, capturas de tráfico, registros) y debes reconstruir qué ocurrió hasta encontrar la flag.',
    skills: ['Análisis de archivos y metadatos', 'Lectura de registros y tráfico de red', 'Recuperación de información oculta', 'Cadena de custodia'],
  },
  {
    branch: 'cripto',
    title: 'Cripto',
    color: BRANCH_INFO.cripto.color,
    image: '/cripto.png',
    summary:
      'Hay un mensaje o un sistema protegido con criptografía mal usada o débil, y tu tarea es romperlo o descifrarlo para obtener la flag.',
    skills: ['Cifrados clásicos y modernos', 'Codificaciones y hashes', 'Detección de implementaciones débiles', 'Razonamiento matemático aplicado'],
  },
  {
    branch: 'web',
    title: 'Web',
    color: BRANCH_INFO.web.color,
    image: '/web.png',
    summary:
      'Atacas una aplicación web vulnerable, desplegada solo para ti, y explotas la falla para llegar a la flag.',
    skills: ['Inyección y XSS', 'Control de acceso (IDOR)', 'Revisión de peticiones HTTP', 'Explotación y mitigación de fallas'],
  },
];
