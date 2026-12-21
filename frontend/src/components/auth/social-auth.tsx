'use client';

import { useEffect, useState } from 'react';
import { Github } from 'lucide-react';
import { GoogleIcon } from '@/components/icons/google-icon';
import Link from 'next/link';
import { api } from '@/lib/api';
import { TERMS_HREF } from '@/components/auth/legal-links';

/**
 * The federated quick access (Google and GitHub) shared by /login and /register: one provider list, one look and
 * one link per provider, so both screens stay identical. The same button signs in and registers: the backend creates
 * the account (base role `user`) when the e-mail is new. Every failure of the round trip comes back through
 * /login?error=<code> (api/auth/[provider]/callback), so the login screen is the one that explains it — including the
 * "an account with this e-mail already exists" notice with the support report — and /register needs no copy of that.
 */

/** Shared look of the buttons (white block, soft shadow, 70 px high). */
export const SOCIAL_BUTTON_CLASS =
  'flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors';

/** Providers with credentials on the backend (null while loading); the others are drawn disabled. */
export function useSocialProviders(): string[] | null {
  const [providers, setProviders] = useState<string[] | null>(null);
  useEffect(() => {
    // The call is wrapped so that a failure to even start the request (not only a rejected one) leaves them all disabled.
    Promise.resolve()
      .then(() => api.auth.socialProviders())
      .then((r) => setProviders(r.providers))
      .catch(() => setProviders([]));
  }, []);
  return providers;
}

/** "──── o ────" between the e-mail form and the providers. */
export function AuthSeparator({ className = 'my-10' }: { className?: string }) {
  return (
    <div className={`${className} flex w-full items-center gap-4`}>
      <div className="h-[1px] flex-1 bg-black" />
      <span className="text-[24px] font-normal text-black/60">o</span>
      <div className="h-[1px] flex-1 bg-black" />
    </div>
  );
}

/**
 * Google and GitHub buttons. A plain link when the provider is configured (the browser leaves for it and comes back
 * through /api/auth/<provider>/callback, with `redirect` sanitized by the route handlers), a disabled button otherwise.
 * `columns` 2 puts them side by side with the same width (`min-w-0` + a smaller gap keep the row inside its container).
 */
export function SocialAuthButtons({ redirect, columns = 1 }: { redirect: string; columns?: 1 | 2 }) {
  const providers = useSocialProviders();
  const unavailable = providers !== null && (['google', 'github'] as const).some((id) => !providers.includes(id));
  return (
    <div className="w-full">
    <div className={columns === 2 ? 'grid w-full grid-cols-2 gap-6' : 'flex w-full flex-col gap-6'}>
      {(['google', 'github'] as const).map((id) => {
        const enabled = providers?.includes(id) ?? false;
        const label = id === 'google' ? 'Google' : 'GitHub';
        const icon = id === 'google' ? <GoogleIcon className="h-10 w-10 shrink-0" /> : <Github className="h-10 w-10 shrink-0" />;
        return enabled ? (
          <a
            key={id}
            href={`/api/auth/${id}/start?redirect=${encodeURIComponent(redirect)}`}
            className={`${SOCIAL_BUTTON_CLASS} min-w-0`}
            data-testid={`social-${id}`}
          >
            {icon}
            {label}
          </a>
        ) : (
          <button
            key={id}
            type="button"
            disabled
            aria-disabled="true"
            title={providers === null ? 'Cargando…' : `${label} no está configurado`}
            className={`${SOCIAL_BUTTON_CLASS} min-w-0 cursor-not-allowed opacity-50 hover:bg-white`}
            data-testid={`social-${id}`}
          >
            {icon}
            {label}
          </button>
        );
      })}
    </div>
      {unavailable && (
        <p className="mt-3 text-[20px] text-black/60" data-testid="social-unavailable">
          El acceso con un proveedor atenuado no está disponible por ahora: entra con tu correo y contraseña.
        </p>
      )}
    </div>
  );
}

/**
 * Notice under the Google / GitHub buttons. The same button signs in an existing account and creates a new one, and
 * the terms checkbox of the e-mail form cannot apply to a round trip through the provider, so the acceptance is stated
 * here before the click: "Al continuar con Google o GitHub aceptas los términos y condiciones de la plataforma."
 * (the link opens in a new tab). Informational only: the buttons, their links and the backend flow are untouched.
 */
export function SocialTermsNotice({ className = 'mt-6' }: { className?: string }) {
  return (
    <p className={`${className} w-full text-center text-[20px] leading-snug text-black/60`} data-testid="social-terms-notice">
      Al continuar con Google o GitHub aceptas los{' '}
      <Link href={TERMS_HREF} target="_blank" rel="noopener noreferrer" className="font-bold text-[#0C1222] underline decoration-[#9BE801] decoration-2 underline-offset-4 hover:bg-[#9BE801]/30">
        términos y condiciones
      </Link>{' '}
      de la plataforma.
    </p>
  );
}
