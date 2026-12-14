'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchMyTickets } from './ticket-service';
import type { MyTicket } from './ticket-model';

/**
 * The signed-in player's tickets, for the history screen. It is NOT mounted anywhere yet: where the history
 * lives in the interface is still to be decided, and this hook is all that screen will need.
 */
export function useMyTickets() {
  const [tickets, setTickets] = useState<MyTicket[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    fetchMyTickets()
      .then((list) => {
        setTickets(list);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudieron cargar tus tickets'));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { tickets, error, reload };
}
