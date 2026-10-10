'use client';

import { toast } from 'sonner';

function comingSoon(label: string) {
  toast.info(`${label} — página aún no disponible`);
}

export function AuthLegalFooter() {
  return (
    <div className="mt-8 flex items-center justify-center gap-4 text-xs text-muted-foreground">
      <button type="button" onClick={() => comingSoon('Términos')} className="hover:text-foreground hover:underline">
        Términos
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={() => comingSoon('Privacidad')} className="hover:text-foreground hover:underline">
        Privacidad
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={() => comingSoon('Ayuda')} className="hover:text-foreground hover:underline">
        Ayuda
      </button>
    </div>
  );
}
