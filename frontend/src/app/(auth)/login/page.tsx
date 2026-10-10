'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Github, Apple, KeyRound, Loader2, Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { sanitizeRedirect } from '@/lib/utils';
import { GoogleIcon } from '@/components/icons/google-icon';
import { useTypewriter } from '@/hooks/use-typewriter';

function comingSoon(provider: string) {
  toast.info(`${provider} — aún no está conectado, solo GitHub funciona por ahora`);
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuth } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);

  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  const githubToken = searchParams.get('github_token');
  const githubUserId = searchParams.get('github_user_id');
  const githubEmail = searchParams.get('github_email');
  const githubRole = searchParams.get('github_role') as 'user' | 'admin' | null;
  const githubLoginUrl = useMemo(() => `/api/auth/github`, []);

  useEffect(() => {
    if (!githubToken || oauthLoading) return;

    setOauthLoading(true);
    setAuth(
      {
        id: githubUserId || 'oauth-user',
        email: githubEmail || 'github-user@ops.range',
        role: githubRole === 'admin' ? 'admin' : 'user',
      },
      githubToken,
    );
    toast.success('Autenticado con GitHub');
    router.push(redirect);
  }, [githubToken, githubUserId, githubEmail, githubRole, oauthLoading, setAuth, router, redirect]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { access_token, user } = await api.auth.login(email, password);
      setAuth(user as any, access_token, remember);
      toast.success('¡Bienvenido de nuevo!');
      router.push(redirect);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo iniciar sesión';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  const typedTitle = useTypewriter('Iniciar sesión', 35);

  return (
    <div>
      <h1 className="mb-1.5 text-center text-3xl font-bold text-foreground">
        <span aria-hidden="true">
          {typedTitle}
          <span className="term-cursor" />
        </span>
        <span className="sr-only">Iniciar sesión</span>
      </h1>
      <p className="mb-5 text-center text-sm text-muted-foreground">
        Accede a tu panel de seguridad y monitoreo en tiempo real.
      </p>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => comingSoon('Google')}
          aria-label="Continuar con Google"
          className="flex items-center justify-center rounded-lg border border-border py-2 transition-colors hover:bg-secondary"
        >
          <GoogleIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => comingSoon('Apple')}
          aria-label="Continuar con Apple"
          className="flex items-center justify-center rounded-lg border border-border py-2 transition-colors hover:bg-secondary"
        >
          <Apple className="h-5 w-5" />
        </button>
        <a
          href={githubLoginUrl}
          aria-label="Continuar con GitHub"
          className="flex items-center justify-center rounded-lg border border-border py-2 transition-colors hover:bg-secondary"
        >
          <Github className="h-5 w-5" />
        </a>
      </div>

      <button
        type="button"
        onClick={() => comingSoon('SSO')}
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-lg border border-border py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
      >
        <KeyRound className="h-4 w-4" />
        Continuar con SSO
      </button>

      <div className="mb-4 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        O
        <div className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="email" className="text-sm font-medium text-foreground">
            Correo electrónico
          </label>
          <input
            type="email"
            id="email"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            placeholder="tucorreo@ejemplo.com"
            className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground transition-all focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="text-sm font-medium text-foreground">
            Contraseña
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="w-full rounded-lg border border-input bg-background px-4 py-2.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground transition-all focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-pressed={showPassword}
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-input text-primary focus:outline-none focus:ring-2 focus:ring-ring"
            />
            Recuérdame
          </label>
          <button
            type="button"
            onClick={() => comingSoon('Recuperación de contraseña')}
            className="text-sm font-medium text-primary hover:underline"
          >
            ¿Olvidaste tu contraseña?
          </button>
        </div>

        <button
          type="submit"
          disabled={loading || oauthLoading}
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-85 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading && <Loader2 className="h-4.5 w-4.5 animate-spin" />}
          {loading ? 'Iniciando sesión…' : 'Iniciar sesión'}
        </button>
      </form>

      <div className="mt-5 border-t border-border pt-5 text-center">
        <p className="text-sm text-muted-foreground">
          ¿No tienes cuenta?{' '}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Regístrate
          </Link>
        </p>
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
