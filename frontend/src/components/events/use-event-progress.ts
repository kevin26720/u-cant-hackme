import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import type { EventProgress } from '@/lib/types';

/** How often the player's task progress is read again while the event screen is open. */
const POLL_MS = 20_000;

/**
 * The signed-in player's progress on an event's tasks. The server holds it (and clears it when the event
 * ends); this only reads it: on mount, every 20 s, when the tab regains focus and after a flag is
 * accepted anywhere in the app (`ctf:progress`). A failed read keeps what is on screen.
 */
export function useEventProgress(eventId: string, enabled: boolean) {
  const [progress, setProgress] = useState<EventProgress | null>(null);

  const refresh = useCallback(async () => {
    try {
      setProgress(await api.events.progress(eventId));
    } catch {
      /* keep the last known progress */
    }
  }, [eventId]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void refresh();
    window.addEventListener(PROGRESS_EVENT, onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener(PROGRESS_EVENT, onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);

  return { progress, setProgress, refresh };
}
