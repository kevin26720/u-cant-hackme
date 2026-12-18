'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { AccessReportModal } from '@/components/support/access-report-modal';
import { GoogleIcon } from '@/components/icons/google-icon';
import { Github, KeyRound, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { sanitizeRedirect } from '@/lib/utils';

function comingSoon(provider: string) {
  toast.info(`${provider} — aún no está conectado`);
}

// What the quick-access callback reports through /login?error=<code>.
const SOCIAL_ERRORS: Record<string, string> = {
  social_cancelled: 'Cancelaste el acceso con el proveedor.',
  social_expired: 'La solicitud de acceso caducó. Inténtalo de nuevo.',
  social_unverified: 'Ya existe una cuenta con ese correo y el proveedor no lo ha verificado. Inicia sesión con tu contraseña primero.',
  social_account_exists: '', // has its own notice with the support link (below)
  social_rejected: 'No pudimos completar el acceso con ese proveedor. Revisa que comparta un correo verificado.',
  social_suspended: 'Tu cuenta está suspendida.',
  social_rate: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
  social_unavailable: 'El acceso con ese proveedor no está disponible por ahora.',
};

const socialButton =
  'flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  // A provider sign-in found an account made with a password for that e-mail: it is not linked automatically.
  const [existing, setExisting] = useState<{ email: string; provider: 'google' | 'github' | undefined } | null>(null);
  const [reporting, setReporting] = useState(false);
  // Providers with credentials configured on the backend; the others are shown disabled.
  const [providers, setProviders] = useState<string[] | null>(null);

  useEffect(() => {
    api.auth.socialProviders().then((r) => setProviders(r.providers)).catch(() => setProviders([]));
  }, []);

  // A failed quick access comes back here with ?error=<code>.
  const errorCode = searchParams.get('error');
  const errorEmail = searchParams.get('email');
  const errorProvider = searchParams.get('provider');
  useEffect(() => {
    if (!errorCode) return;
    if (errorCode === 'social_account_exists' && errorEmail) {
      setExisting({ email: errorEmail, provider: errorProvider === 'google' || errorProvider === 'github' ? errorProvider : undefined });
      setEmail(errorEmail);
    } else if (SOCIAL_ERRORS[errorCode]) {
      toast.error(SOCIAL_ERRORS[errorCode]);
    } else return;
    // The address is not kept in the URL / history.
    window.history.replaceState(null, '', redirect === '/mapa' ? '/login' : `/login?redirect=${encodeURIComponent(redirect)}`);
  }, [errorCode, errorEmail, errorProvider, redirect]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      // The backend signs the user in; the server stores the session in HttpOnly cookies.
      const result = await api.auth.login(email.trim(), password);
      if (result.status === 'needs_nickname' || !result.user) {
        // Old account without a nickname: it must pick one before getting in.
        router.replace(`/auth/nickname?redirect=${encodeURIComponent(redirect)}`);
        return;
      }
      setUser(result.user);
      toast.success('¡Bienvenido de nuevo!');
      router.replace(redirect === '/' ? '/mapa' : redirect);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo iniciar sesión';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-form-zoom w-full flex flex-col items-center font-terminal">
      <h1 className="mb-14 text-[40px] font-bold text-black text-center">
        Iniciar Sesión
      </h1>

      {existing && (
        <div role="alert" data-testid="account-exists-notice" className="mb-10 w-full border-2 border-[#0C1222] bg-[#0C1222]/5 p-6 text-black">
          <p className="text-[24px] font-bold">Ya existe una cuenta con {existing.email}.</p>
          <p className="mt-2 text-[22px] leading-snug">
            Por seguridad no la vinculamos automáticamente con {existing.provider === 'github' ? 'GitHub' : existing.provider === 'google' ? 'Google' : 'tu proveedor'}.
            Inicia sesión con tu contraseña y vincula el proveedor desde <strong>Ajustes</strong>.
          </p>
          <button
            type="button"
            onClick={() => setReporting(true)}
            className="mt-3 text-[20px] text-black/60 underline underline-offset-4 hover:text-black"
            data-testid="account-exists-support"
          >
            ¿No creaste tú una cuenta con este correo? Contacta a soporte
          </button>
        </div>
      )}
      {reporting && existing && (
        <AccessReportModal
          kind="linked_account_email"
          affectedEmail={existing.email}
          provider={existing.provider}
          onClose={() => setReporting(false)}
        />
      )}

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-10">
        
        {/* Email Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-[32px] text-black">
            Email o usuario
          </label>
          <input
            type="text"
            id="email"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
            className="w-full h-[70px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-2xl text-black outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        {/* Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-[32px] text-black">
            Contraseña
          </label>
          <input
            type="password"
            id="password"
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="w-full h-[70px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-2xl text-black outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        <div className="text-center w-full">
          <Link href="/forgot-password" className="text-[24px] text-black/50 hover:text-black transition-colors">
            ¿Olvidaste tu contraseña?
          </Link>
        </div>

        {/* Ingresar Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full h-[61px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 mt-4 flex items-center justify-center gap-3 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-8 w-8 animate-spin" />}
          {loading ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>

      {/* Separator */}
      <div className="my-10 flex w-full items-center gap-4">
        <div className="h-[1px] flex-1 bg-black" />
        <span className="text-[24px] text-black/50 font-normal">ó</span>
        <div className="h-[1px] flex-1 bg-black" />
      </div>

      {/* Federated Auth */}
      <div className="flex w-full flex-col gap-6">
        {/* Quick access: a plain link, so the browser leaves for the provider and comes back through
            /api/auth/<provider>/callback. Without credentials on the backend the button stays disabled. */}
        {(['google', 'github'] as const).map((id) => {
          const enabled = providers?.includes(id) ?? false;
          const label = id === 'google' ? 'Google' : 'GitHub';
          const icon = id === 'google' ? <GoogleIcon className="h-10 w-10" /> : <Github className="h-10 w-10" />;
          return enabled ? (
            <a key={id} href={`/api/auth/${id}/start?redirect=${encodeURIComponent(redirect)}`} className={socialButton} data-testid={`social-${id}`}>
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
              className={`${socialButton} cursor-not-allowed opacity-50 hover:bg-white`}
              data-testid={`social-${id}`}
            >
              {icon}
              {label}
            </button>
          );
        })}
        {/* Próximamente: Inicio de sesión único (SSO). Sin proveedor de identidad institucional conectado,
            el botón se muestra deshabilitado y su lógica queda comentada hasta que exista el IdP. */}
        <button
          type="button"
          disabled
          aria-disabled="true"
          title="Próximamente"
          className={`${socialButton} cursor-not-allowed opacity-50 hover:bg-white`}
          data-testid="social-sso"
        >
          <KeyRound className="h-10 w-10" />
          Inicio de sesión único
        </button>
        {/* Próximamente: versión activa del botón SSO (se reactiva al conectar el IdP).
        <button type="button" onClick={() => comingSoon('SSO')} className={socialButton}>
          <KeyRound className="h-10 w-10" />
          Inicio de sesión único
        </button>
        */}
      </div>

      <div className="mt-14 text-center">
        <span className="text-[24px] text-black/50">¿Eres nuevo en U Can´t Hack Me? </span>
        <Link href="/register" className="text-[24px] font-bold text-[#0C1222] hover:underline">
          Registrarse
        </Link>
      </div>

      <div className="mt-10 flex items-center justify-center gap-4 text-[24px] text-black/50">
        <button type="button" onClick={() => comingSoon('Términos')} className="hover:text-black">Términos</button>
        <span>.</span>
        <button type="button" onClick={() => comingSoon('Privacidad')} className="hover:text-black">Privacidad</button>
        <span>.</span>
        <button type="button" onClick={() => comingSoon('Ayuda')} className="hover:text-black">Ayuda</button>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
