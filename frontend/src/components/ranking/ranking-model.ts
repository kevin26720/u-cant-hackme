import { avatarUrlFor, bannerUrlFor, nicknameLabelFor } from '@/components/rewards/cosmetics-catalog';
import type { CosmeticsState, RankingEntry } from '@/lib/types';
import { RANKING_SIZE, type RankingPlayer } from './ranking-data';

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
export function buildRanking(entries: RankingEntry[], viewer?: RankingViewer | null): RankingPlayer[] {
  const list = [...entries];
  const mine = viewer ? list.findIndex((e) => e.userId === viewer.id) : -1;
  if (viewer && mine === -1 && list.length < RANKING_SIZE) {
    list.push({ userId: viewer.id, nickname: viewer.nickname?.trim() || 'anónimo', totalPoints: 0, monthlyPoints: 0, solvedCount: 0, avatar: null, banner: null, badge: null, apodo: null });
  }
  // Stable sort: equal monthly points keep the server's order.
  const sorted = list.map((e, i) => ({ e, i })).sort((a, b) => b.e.monthlyPoints - a.e.monthlyPoints || a.i - b.i);
  return sorted.slice(0, RANKING_SIZE).map(({ e }, idx) => {
    const isMe = !!viewer && e.userId === viewer.id;
    const eq = viewer?.cosmetics?.equipped;
    const worn = isMe && eq ? { avatar: eq.avatar ?? null, banner: eq.banner ?? null, apodo: eq.nickname ?? null } : undefined;
    return toPlayer(e, idx + 1, worn);
  });
}
