'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import { useNotices } from '@/lib/notices.store';
import { TicketHistoryModal } from './ticket-history-modal';

/**
 * "Historial de Tickets": opens the player's ticket history. A red dot says that some answer has not been read yet
 * (the same counter that drives the "!" on AJUSTES). Sized like the report button of the settings screen.
 */
export function TicketHistoryButton({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const unread = useNotices((s) => s.ticketReplies);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={unread > 0 ? `Historial de Tickets (${unread} con respuesta nueva)` : 'Historial de Tickets'}
        className={`relative inline-flex items-center gap-2 rounded-full border-2 px-6 py-2 font-bold lowercase tracking-wide transition-colors hover:bg-[#9BE801] hover:text-[#0B1220] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${className}`}
        style={{ color: '#9BE801', borderColor: '#9BE801', fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace' }}
      >
        <History size={26} aria-hidden="true" />
        Historial de Tickets
        {unread > 0 && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 h-5 w-5 rounded-full" style={{ background: '#C8102E', border: '2px solid #0B1220' }} />
        )}
      </button>
      {open && <TicketHistoryModal onClose={() => setOpen(false)} />}
    </>
  );
}
