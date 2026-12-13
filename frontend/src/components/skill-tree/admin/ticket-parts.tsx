'use client';

import { priorityMeta, TICKET_PRIORITIES, type TicketPriority, type TicketStatus } from '@/components/support/ticket-model';
import { formatDate, formatDateTime, statusLabel } from '@/components/support/ticket-format';
import { withAlpha } from '@/lib/skill-tree-theme';

/** Colors taken from the support prototype: pending = neon green, closed = red, notes = intense yellow. */
export const TICKET_GREEN = '#9BE801';
export const TICKET_RED = '#C8102E';
export const TICKET_YELLOW = '#FAC12E';
export const TICKET_BLUE = '#0A47B0';

export { formatDate, formatDateTime, statusLabel };

/** Pending (green) or closed (red) as a single small chip, for the table. */
export function StatusChip({ status }: { status: TicketStatus }) {
  const color = status === 'closed' ? TICKET_RED : TICKET_GREEN;
  return (
    <span
      className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ background: withAlpha(color, 0.15), color, border: `1px solid ${withAlpha(color, 0.5)}` }}
    >
      {statusLabel(status)}
    </span>
  );
}

/** The two state cards of the modal: the current one is lit, the other dimmed. Read-only; the state changes
 *  with the "Cerrar ticket" / "Reabrir ticket" button. */
export function StatusCards({ status }: { status: TicketStatus }) {
  const cards: { id: TicketStatus; color: string }[] = [
    { id: 'closed', color: TICKET_RED },
    { id: 'open', color: TICKET_GREEN },
  ];
  return (
    <div className="flex items-center gap-2" role="status" aria-label={`Estado: ${statusLabel(status)}`}>
      {cards.map((c) => {
        const on = c.id === status;
        return (
          <span
            key={c.id}
            aria-current={on ? 'true' : undefined}
            className="rounded-lg px-3 py-1 text-xs font-bold transition-opacity"
            style={{
              background: on ? c.color : 'transparent',
              color: on ? (c.id === 'open' ? '#0B1220' : '#fff') : withAlpha(c.color, 0.6),
              border: `1px solid ${on ? c.color : withAlpha(c.color, 0.35)}`,
              opacity: on ? 1 : 0.7,
            }}
          >
            {statusLabel(c.id)}
          </span>
        );
      })}
    </div>
  );
}

/** Priority picker: a native select (keyboard and screen-reader friendly) painted with the priority color.
 *  Alta = red, Media = intense yellow, Baja = neon green. */
export function PrioritySelect({
  value,
  onChange,
  disabled,
  label,
  className = '',
}: {
  value: TicketPriority;
  onChange: (p: TicketPriority) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const meta = priorityMeta(value);
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as TicketPriority)}
      className={`cursor-pointer rounded-md px-2 py-1 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-wait disabled:opacity-60 ${className}`}
      style={{ background: meta.color, color: value === 'alta' ? '#fff' : '#0B1220', border: 'none' }}
    >
      {TICKET_PRIORITIES.map((p) => (
        <option key={p.id} value={p.id} style={{ background: '#0B1220', color: p.color }}>
          {p.label}
        </option>
      ))}
    </select>
  );
}
