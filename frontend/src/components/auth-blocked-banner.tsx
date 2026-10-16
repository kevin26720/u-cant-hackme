'use client';

import { useEffect, useState } from 'react';
import { AUTH_BLOCKED_EVENT } from '@/lib/api';

/**
 * Shown when the loop breaker in api.ts stops auto-redirecting to sign-in
 * because the backend keeps rejecting an otherwise valid Logto session.
 */
export function AuthBlockedBanner() {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const onBlocked = () => setBlocked(true);
    window.addEventListener(AUTH_BLOCKED_EVENT, onBlocked);
    return () => window.removeEventListener(AUTH_BLOCKED_EVENT, onBlocked);
  }, []);

  if (!blocked) return null;

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[100] flex flex-wrap items-center justify-center gap-3 border-b border-destructive/50 bg-[#1a0d0d] px-4 py-3 font-terminal text-sm text-foreground"
    >
      <span>No se pudo validar tu sesión con el servidor. Inténtalo de nuevo en unos minutos o contacta al administrador.</span>
      <a href="/api/auth/sign-out" className="rounded-full border border-border px-3 py-1 hover:border-primary hover:text-primary">
        Cerrar sesión
      </a>
      <button type="button" onClick={() => setBlocked(false)} className="text-muted-foreground hover:text-foreground">
        Cerrar
      </button>
    </div>
  );
}
