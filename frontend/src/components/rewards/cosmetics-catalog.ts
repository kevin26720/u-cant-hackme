import { AVATAR_CATALOG } from './avatar-catalog';
import { BADGE_CATALOG } from './badge-catalog';
import { BANNER_CATALOG } from './banner-catalog';
import type { BannerReward, NicknameReward, RoundReward } from './rewards-data';

/**
 * The cosmetics that exist in the game, by category. Nobody owns one just by having an account: these
 * are the POSSIBLE REWARDS of the chests. The server draws them (backend/internal/cosmetics, table
 * cosmetic_catalog, seeded from catalog.go) and answers with the id; this list gives the frontend the artwork
 * and labels to draw it, so both lists must have the same ids (the jest test cosmetics-catalog-sync checks
 * it). The inventory shows only what a player has obtained (inventory.ts).
 */
export interface CosmeticCatalog {
  banners: BannerReward[];
  badges: RoundReward[];
  avatars: RoundReward[];
  nicknames: NicknameReward[];
}

export const COSMETIC_POOL: CosmeticCatalog = {
  banners: [{ id: 'bn-1', imageUrl: '/recompensas/estandarte.png' }, ...BANNER_CATALOG],
  badges: [{ id: 'bd-1', imageUrl: '/recompensas/insignia-top1.png', label: 'TOP 1', sublabel: 'ENERO 2026' }, ...BADGE_CATALOG],
  avatars: [{ id: 'av-1', imageUrl: '/recompensas/avatar-1.png', label: 'Hacker' }, ...AVATAR_CATALOG],
  nicknames: [
    { id: 'nk-buho', label: 'BÚHO' },
    { id: 'nk-decodificador', label: 'EL DECODIFICADOR' },
    { id: 'nk-investigador', label: 'INVESTIGADOR' },
    { id: 'nk-whitehat', label: 'WHITEHAT HACKER' },
    { id: 'nk-flag-catcher', label: 'FLAG CATCHER' },
    { id: 'nk-unknown', label: 'THE UNKNOWN' },
    { id: 'nk-maestro', label: 'EL MAESTRO' },
    { id: 'nk-xor-oracle', label: 'XOR ORACLE' },
    { id: 'nk-entropy-hunter', label: 'ENTROPY HUNTER' },
    { id: 'nk-trace-tracker', label: 'TRACE TRACKER' },
    { id: 'nk-fantasma-root', label: 'FANTASMA DEL ROOT' },
    { id: 'nk-centinela', label: 'CENTINELA' },
    { id: 'nk-endpointer', label: 'ENDPOINTER' },
    { id: 'nk-zero-day-agent', label: 'ZERO-DAY AGENT' },
  ],
};

/** Artwork of the avatar with this id (what Comunidad / Ranking draw for a player who wears it), or undefined
 *  when the id is empty or unknown: the screens then show the default green circle with the initial. */
export function avatarUrlFor(id: string | null | undefined): string | undefined {
  return COSMETIC_POOL.avatars.find((a) => a.id === id)?.imageUrl;
}

/** Artwork of the estandarte with this id, or undefined (no estandarte worn: the card stays plain). */
export function bannerUrlFor(id: string | null | undefined): string | undefined {
  return COSMETIC_POOL.banners.find((b) => b.id === id)?.imageUrl;
}

/** Text of the apodo with this id ("PANTERA"), or undefined (no apodo worn: nothing is shown). */
export function nicknameLabelFor(id: string | null | undefined): string | undefined {
  return [...DEFAULT_NICKNAMES, ...COSMETIC_POOL.nicknames].find((n) => n.id === id)?.label;
}

/**
 * Not part of the pool: given to every account. "Pantera" is the only apodo a brand-new player has; it
 * is never dropped by a chest (so it is not in COSMETIC_POOL) and it cannot be lost.
 */
export const DEFAULT_NICKNAMES: NicknameReward[] = [{ id: 'nk-pantera', label: 'PANTERA' }];

/**
 * The Creador badge: NOT in the pool either. It belongs to the milestone (300 points or 3 solved
 * challenges, useCreatorStatus), so it appears in the inventory exactly while the player has that status.
 */
export const CREATOR_BADGE: RoundReward = { id: 'bd-creador', imageUrl: '', label: 'CREADOR', sublabel: 'RETOS PROPIOS' };
