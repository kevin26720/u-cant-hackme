import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { CommunityLab } from '@/lib/types';
import { templateToNode } from './community';

/**
 * The community challenges (GET /labs/community) as SkillNodes. Only fetched while `enabled` (the
 * "Comunidad" tab is open and there is a signed-in user: the route needs a session).
 */
export function useCommunityLabs(enabled: boolean) {
  const [labs, setLabs] = useState<CommunityLab[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    api.labs
      .community()
      .then((list) => {
        if (cancelled) return;
        setLabs(list);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'no se pudieron cargar los retos de la comunidad.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, version]);

  const nodes = useMemo(() => labs.map(templateToNode), [labs]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { nodes, loading, error, reload };
}
