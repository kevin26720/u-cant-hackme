import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCosmetics } from '@/lib/cosmetics-store';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import type { RankingEntry } from '@/lib/types';
import { RANKING_FETCH_SIZE, type RankingPlayer } from './ranking-data';
import { buildRanking, viewerBelowTop } from './ranking-model';

/** How often the board is read again while the screen stays open. */
const REFRESH_MS = 30_000;

/**
 * The leaderboard of the month for /ranking: read from GET /ranking each time the screen opens, again every
 * 30 s, when the tab comes back and when the player earns points (PROGRESS_EVENT); mixed with the signed-in
 * player's live cosmetics (the shared store /recompensas edits) and their nickname. `loading` is true until
 * the first answer, `error` when the board could not be read. `mine` is the player's own row when they are outside the
 * places on screen (see viewerBelowTop), null otherwise.
 */
export function useRanking(): { players: RankingPlayer[]; mine: RankingPlayer | null; loading: boolean; error: boolean } {
  const user = useAuth((s) => s.user);
  const cosmetics = useCosmetics((s) => s.state);
  const [entries, setEntries] = useState<RankingEntry[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    api.ranking
      .get(RANKING_FETCH_SIZE, 'month')
      .then((rows) => {
        setEntries(rows);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(PROGRESS_EVENT, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener(PROGRESS_EVENT, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  // Make sure the shared cosmetics are loaded when the player lands here first (a reload on /ranking).
  useEffect(() => {
    if (user && useCosmetics.getState().forUser !== user.id) useCosmetics.getState().load(user.id).catch(() => {});
  }, [user]);

  const viewer = user ? { id: user.id, nickname: user.nickname, cosmetics } : null;
  const players = entries ? buildRanking(entries, viewer) : [];
  const mine = entries ? viewerBelowTop(entries, viewer) : null;
  return { players, mine, loading: entries === null && !error, error };
}
