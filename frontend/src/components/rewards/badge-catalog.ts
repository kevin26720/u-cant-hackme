import type { RoundReward } from './rewards-data';

/**
 * Badges of the catalog (SVG, flat style). Part of COSMETIC_POOL (cosmetics-catalog.ts). The ids are the same
 * ones the backend seeds in cosmetic_catalog (backend/internal/cosmetics/catalog.go): keep both lists in step.
 */
export const BADGE_CATALOG: RoundReward[] = [
  { id: 'bd-m01', imageUrl: '/badges/badge-01-ctf-flag.svg', label: 'CTF', sublabel: 'CAPTURA BANDERAS' },
  { id: 'bd-m02', imageUrl: '/badges/badge-02-forensic-lens.svg', label: 'FORENSE', sublabel: 'ANALISTA' },
  { id: 'bd-m03', imageUrl: '/badges/badge-03-crypto.svg', label: 'CRIPTO', sublabel: 'DESCIFRADOR' },
  { id: 'bd-m04', imageUrl: '/badges/badge-04-web-recon.svg', label: 'WEB', sublabel: 'RECONOCIMIENTO' },
  { id: 'bd-m05', imageUrl: '/badges/badge-05-vpn-traffic.svg', label: 'VPN', sublabel: 'TRÁFICO' },
  { id: 'bd-m06', imageUrl: '/badges/badge-06-log-analysis.svg', label: 'LOGS', sublabel: 'ANÁLISIS' },
  { id: 'bd-m07', imageUrl: '/badges/badge-07-patch-defense.svg', label: 'DEFENSA', sublabel: 'PARCHEO' },
  { id: 'bd-m08', imageUrl: '/badges/badge-08-streak.svg', label: 'RACHA', sublabel: 'x7 RETOS' },
  { id: 'bd-m09', imageUrl: '/badges/badge-09-first-blood.svg', label: 'PRIMERA SANGRE', sublabel: 'VELOCIDAD' },
  { id: 'bd-m10', imageUrl: '/badges/badge-10-podium.svg', label: 'PODIO', sublabel: 'TOP 1 · 2 · 3' },
];
