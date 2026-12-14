'use client';

import { useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import { ReportModal } from './report-modal';
import type { TicketContext } from './ticket-model';

/**
 * The entry point to the report form. By default a discreet muted text link with a lifebuoy icon (it turns
 * neon green on hover/focus) so it never competes with a screen's main action; `variant="solid"` is the
 * outlined button used in Ajustes. `scaled` enlarges it for the screens that run under the 0.5 zoom
 * (eventos, ranking, recompensas, ajustes), so it reads the same size as in the unscaled ones.
 */
export function ReportButton({
  context,
  label = 'reportar',
  variant = 'link',
  scaled = false,
  className = '',
}: {
  context: TicketContext;
  label?: string;
  variant?: 'link' | 'solid';
  scaled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const size = scaled ? 'text-[clamp(14px,1.25vw,24px)]' : 'text-xs';
  const icon = scaled ? 'clamp(14px,1.25vw,24px)' : 14;
  const look =
    variant === 'solid'
      ? 'rounded-full border-2 px-6 py-2 font-bold hover:bg-[#9BE801] hover:text-[#0C1222]'
      : 'rounded px-1.5 py-0.5 hover:text-[#9BE801]';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title="Reportar un problema o pedir soporte"
        className={`flex w-fit items-center gap-1.5 lowercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] ${size} ${look} ${className}`}
        style={{
          color: variant === 'solid' ? '#9BE801' : '#8E93A3',
          borderColor: variant === 'solid' ? '#9BE801' : undefined,
          fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
          fontWeight: 700,
        }}
      >
        <LifeBuoy size={icon as number} aria-hidden="true" />
        {label}
      </button>
      {open && <ReportModal context={context} onClose={() => setOpen(false)} />}
    </>
  );
}
