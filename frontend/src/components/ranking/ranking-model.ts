import { avatarUrlFor, bannerUrlFor, nicknameLabelFor } from '@/components/rewards/cosmetics-catalog';
import type { CosmeticsState, RankingEntry } from '@/lib/types';
import { RANKING_FETCH_SIZE, RANKING_SIZE, type RankingPlayer } from './ranking-data';

/** The signed-in player, as the ranking needs to know them. */
export interface RankingViewer {
  id: string;
  nickname?: string | null;
  /** What they wear right now (the shared cosmetics store); it wins over what the server last listed. */
  cosmetics?: CosmeticsState | null;
}

function toPlayer(entry: RankingEntry, rank: number, worn?: { avatar?: string | null; banner?: string | null; apodo?: string | null }): RankingPlayer {
  const avatar = worn ? worn.avatar : entry.avatar;
  const banner = worn ? worn.banner : entry.banner;
  const apodo = worn ? worn.apodo : entry.apodo;
  return {
    id: entry.userId,
    name: entry.nickname.toUpperCase(),
    alias: nicknameLabelFor(apodo),
    points: entry.monthlyPoints,
    rank,
    avatarUrl: avatarUrlFor(avatar),
    bannerUrl: bannerUrlFor(banner),
  };
}

/**
 * The leaderboard shown on screen: players ordered by the points earned this month, highest first, with
 * what each one wears (avatar, estandarte, apodo) resolved to artwork / text. Ties keep the server's order
 * (more lifetime points first). At most RANKING_SIZE places; the screen leaves the rest empty.
 *
 * The signed-in player is always part of it while there is room (a player with no points this month is
 * not in the server's list but still sees themselves, with 0), and their personalization comes from the
 * shared cosmetics store, so equipping in /recompensas shows here at once.
 */
/** Highest monthly points first; ties keep the server's order (stable). */
function sortByMonth(list: RankingEntry[]): RankingEntry[] {
  return list.map((e, i) => ({ e, i })).sort((a, b) => b.e.monthlyPoints - a.e.monthlyPoints || a.i - b.i).map(({ e }) => e);
}

function wornBy(viewer: RankingViewer | null | undefined, e: RankingEntry) {
  const eq = viewer?.cosmetics?.equipped;
  return !!viewer && e.userId === viewer.id && eq ? { avatar: eq.avatar ?? null, banner: eq.banner ?? null, apodo: eq.nickname ?? null } : undefined;
}

/**
 * The signed-in player's own row when they are NOT among the RANKING_SIZE places on screen, so they still see where they
 * stand: same data, same artwork and the same ordering as the rest of the board, just placed under the last place.
 * Null when they are already on the board, when nobody is signed in, or while the board has free places (buildRanking
 * puts the player there itself). A player with no points this month is not in the server's list: they go right after
 * the last listed player, or "100+" when the list read from the server is full.
 */
export function viewerBelowTop(entries: RankingEntry[], viewer?: RankingViewer | null): RankingPlayer | null {
  if (!viewer) return null;
  const sorted = sortByMonth(entries);
  const idx = sorted.findIndex((e) => e.userId === viewer.id);
  if (idx !== -1 && idx < RANKING_SIZE) return null;
  if (idx === -1 && sorted.length < RANKING_SIZE) return null;
  const entry =
    idx !== -1
      ? sorted[idx]
      : ({ userId: viewer.id, nickname: viewer.nickname?.trim() || 'anónimo', totalPoints: 0, monthlyPoints: 0, solvedCount: 0, avatar: null, banner: null, badge: null, apodo: null } as RankingEntry);
  const rank = idx !== -1 ? idx + 1 : sorted.length + 1;
  const player = toPlayer(entry, rank, wornBy(viewer, entry));
  return idx === -1 && sorted.length >= RANKING_FETCH_SIZE ? { ...player, rankLabel: `${RANKING_FETCH_SIZE}+` } : player;
}

export function buildRanking(entries: RankingEntry[], viewer?: RankingViewer | null): RankingPlayer[] {
  const list = [...entries];
  const mine = viewer ? list.findIndex((e) => e.userId === viewer.id) : -1;
  if (viewer && mine === -1 && list.length < RANKING_SIZE) {
    list.push({ userId: viewer.id, nickname: viewer.nickname?.trim() || 'anónimo', totalPoints: 0, monthlyPoints: 0, solvedCount: 0, avatar: null, banner: null, badge: null, apodo: null });
  }
  // Stable sort: equal monthly points keep the server's order.
  return sortByMonth(list)
    .slice(0, RANKING_SIZE)
    .map((e, idx) => toPlayer(e, idx + 1, wornBy(viewer, e)));
}
