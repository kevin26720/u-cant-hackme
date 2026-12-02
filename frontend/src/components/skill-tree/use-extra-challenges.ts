import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { getAllNodes } from './data';
import { resolveTemplateIds, type TemplateRef } from './resolve-templates';
import type { SkillNode } from './types';

/**
 * The extra challenges the signed-in player owns (their inventory in /recompensas): the extras of the
 * official tree (data.ts EXTRA_NODE_IDS) whose lab a chest unlocked for them, with the real data of the
 * lab. Reads the same per-user unlock list as the map (GET /labs/templates/unlocks), so both always
 * agree; `reload()` asks again (after opening a chest). Empty when signed out.
 */
export function useExtraChallenges(signedIn: boolean) {
  const [templates, setTemplates] = useState<TemplateRef[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!signedIn) {
      setTemplates([]);
      return;
    }
    let cancelled = false;
    api.labs
      .templatesWithUnlocks()
      .then((list) => {
        if (!cancelled) setTemplates(list as TemplateRef[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [signedIn, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const items: SkillNode[] = useMemo(
    () => resolveTemplateIds(getAllNodes().filter((n) => n.isExtra), templates).filter((n) => n.extraOwned),
    [templates],
  );
  return { items, reload };
}
