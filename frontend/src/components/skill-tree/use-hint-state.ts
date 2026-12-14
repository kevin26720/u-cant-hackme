import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { HintState } from '@/lib/types';

/**
 * The signed-in user's hint progress on one challenge (Phase 8G): how many hints it has, the ones
 * already revealed and the points solving it would give now. `enabled` must be false for guests (the
 * endpoint needs a session; a 401 would end it).
 */
export function useHintState(templateId: string | undefined, enabled: boolean) {
  const [state, setState] = useState<HintState | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!templateId || !enabled) return;
    try {
      setState(await api.labs.hints(templateId));
    } catch {
      /* keeps the last state: the block simply does not change */
    }
  }, [templateId, enabled]);

  useEffect(() => {
    setState(null);
    setError(null);
    if (!templateId || !enabled) return;
    let cancelled = false;
    api.labs
      .hints(templateId)
      .then((s) => {
        if (!cancelled) setState(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [templateId, enabled]);

  const reveal = useCallback(async () => {
    if (!templateId || !enabled) return;
    setRevealing(true);
    setError(null);
    try {
      setState(await api.labs.nextHint(templateId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'no se pudo revelar la pista.');
    } finally {
      setRevealing(false);
    }
  }, [templateId, enabled]);

  return { state, revealing, error, reveal, refresh };
}

export type HintControls = ReturnType<typeof useHintState>;
