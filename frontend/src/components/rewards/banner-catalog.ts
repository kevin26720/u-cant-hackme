import type { BannerReward } from './rewards-data';

/**
 * Estandartes of the catalog, for the Ranking cards (SVG, 1440x240, 6:1).
 * Part of COSMETIC_POOL (cosmetics-catalog.ts). The ids are the same ones the backend seeds in
 * cosmetic_catalog (backend/internal/cosmetics/catalog.go): keep both lists in step.
 *
 * Layout contract of every banner (matches ranking-row.tsx, where the banner is the card background
 * under a 40% black scrim): x < ~250 sits under the avatar, x ~280-1030 is the calm text zone (name, alias,
 * TOP n MENSUAL), x > ~1050 is the points pill. The artwork lives in x 780-1040 and the edges, and the
 * essentials stay inside y 40-200 so the 9:1 standard row (which crops top/bottom) still shows them.
 */
export const BANNER_CATALOG: BannerReward[] = [
  { id: 'bn-m01', imageUrl: '/banners/banner-01-zero-day.svg' },
  { id: 'bn-m02', imageUrl: '/banners/banner-02-ciber-forense.svg' },
  { id: 'bn-m03', imageUrl: '/banners/banner-03-cripto.svg' },
  { id: 'bn-m04', imageUrl: '/banners/banner-04-web-explotacion.svg' },
  { id: 'bn-m05', imageUrl: '/banners/banner-05-red-vpn.svg' },
  { id: 'bn-m06', imageUrl: '/banners/banner-06-blue-team.svg' },
  { id: 'bn-m07', imageUrl: '/banners/banner-07-red-team.svg' },
  { id: 'bn-m08', imageUrl: '/banners/banner-08-sigilo-fantasma.svg' },
  { id: 'bn-m09', imageUrl: '/banners/banner-09-evento-prisma.svg' },
  { id: 'bn-m10', imageUrl: '/banners/banner-10-uchm-clasico.svg' },
];
