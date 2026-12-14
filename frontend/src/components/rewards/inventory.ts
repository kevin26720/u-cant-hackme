import type { CosmeticsState, CosmeticCategory } from '@/lib/types';
import { COSMETIC_POOL, CREATOR_BADGE, DEFAULT_NICKNAMES, type CosmeticCatalog } from './cosmetics-catalog';
import type { BannerReward, NicknameReward, RoundReward } from './rewards-data';

/** What one player has, per category. Extra challenges are separate (they come from the unlock list). */
export interface Inventory {
  banners: BannerReward[];
  badges: RoundReward[];
  avatars: RoundReward[];
  nicknames: NicknameReward[];
}

/** One equipped cosmetic per category (`null` = none). */
export type Equipped = Record<keyof Inventory, string | null>;

export const NOTHING_EQUIPPED: Equipped = { banners: null, badges: null, avatars: null, nicknames: null };

/**
 * Builds a player's inventory. A brand-new player gets exactly two things:
 *  - the "Pantera" apodo (every account has it);
 *  - the Creador badge, only while `isCreator` (they reached the milestone).
 * Everything else is what they obtained from chests: `ownedIds` are the ids of the cosmetics of the pool
 * they own (empty until the chests give cosmetics; the backend will provide them). Ids that are not in
 * the catalog are ignored.
 */
export function buildInventory(opts: { isCreator: boolean; ownedIds?: readonly string[]; pool?: CosmeticCatalog }): Inventory {
  const pool = opts.pool ?? COSMETIC_POOL;
  const owned = new Set(opts.ownedIds ?? []);
  const mine = <T extends { id: string }>(list: T[]) => list.filter((item) => owned.has(item.id));
  return {
    banners: mine(pool.banners),
    badges: [...(opts.isCreator ? [CREATOR_BADGE] : []), ...mine(pool.badges)],
    avatars: mine(pool.avatars),
    nicknames: [...DEFAULT_NICKNAMES, ...mine(pool.nicknames)],
  };
}

/** The backend's name of each inventory category. */
export const CATEGORY_OF: Record<keyof Equipped, CosmeticCategory> = {
  banners: 'banner',
  badges: 'badge',
  avatars: 'avatar',
  nicknames: 'nickname',
};

/** What the server says the player wears, in the inventory's shape. */
export function equippedFromServer(state: Pick<CosmeticsState, 'equipped'> | null): Equipped {
  const e = state?.equipped ?? {};
  return { banners: e.banner ?? null, badges: e.badge ?? null, avatars: e.avatar ?? null, nicknames: e.nickname ?? null };
}

/** Click on a cosmetic: equips it, or unequips it when it is the one already equipped. */
export function toggleEquipped(current: string | null, id: string): string | null {
  return current === id ? null : id;
}
