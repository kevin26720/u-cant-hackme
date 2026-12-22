import type { RoundReward } from './rewards-data';

/**
 * Avatars of the catalog (SVG, flat style). Part of COSMETIC_POOL (cosmetics-catalog.ts). The ids are the same
 * ones the backend seeds in cosmetic_catalog (backend/internal/cosmetics/catalog.go): keep both lists in step
 * (the jest test cosmetics-catalog-sync checks it).
 */
export const AVATAR_CATALOG: RoundReward[] = [
  { id: 'av-m01', imageUrl: '/avatars/avatar-01-visor.svg', label: 'Visor' },
  { id: 'av-m02', imageUrl: '/avatars/avatar-02-mascara-violeta.svg', label: 'Máscara' },
  { id: 'av-m03', imageUrl: '/avatars/avatar-03-robot-ambar.svg', label: 'Robot' },
  { id: 'av-m04', imageUrl: '/avatars/avatar-04-cientifico.svg', label: 'Científico' },
  { id: 'av-m05', imageUrl: '/avatars/avatar-05-terminal-alerta.svg', label: 'Terminal' },
  { id: 'av-m06', imageUrl: '/avatars/avatar-06-estudiante.svg', label: 'Estudiante' },
  { id: 'av-m07', imageUrl: '/avatars/avatar-07-estudiante-coleta.svg', label: 'Estudiante' },
  { id: 'av-m08', imageUrl: '/avatars/avatar-08-pantera.svg', label: 'Pantera' },
  { id: 'av-m09', imageUrl: '/avatars/avatar-09-buho.svg', label: 'Búho' },
  { id: 'av-m10', imageUrl: '/avatars/avatar-10-sombra-roja.svg', label: 'Sombra' },
];
