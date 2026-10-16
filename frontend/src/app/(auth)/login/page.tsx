'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { GoogleIcon } from '@/components/icons/google-icon';
import { Github, KeyRound, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { sanitizeRedirect } from '@/lib/utils';

function comingSoon(provider: string) {
  toast.info(`${provider} — aún no está conectado, solo GitHub funciona por ahora`);
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuth } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);

  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  const githubToken = searchParams.get('github_token');
  const githubUserId = searchParams.get('github_user_id');
  const githubEmail = searchParams.get('github_email');
  const githubRole = searchParams.get('github_role') as 'user' | 'admin' | null;

  // The backend's GitHub callback lands back here with the session in the
  // query string — store it and continue to wherever the user was headed.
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
      setAuth(user as any, access_token, true);
      toast.success('¡Bienvenido de nuevo!');
      router.push(redirect);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo iniciar sesión';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full flex flex-col items-center font-terminal">
      <h1 className="mb-14 text-[40px] font-bold text-black text-center">
        Iniciar Sesión
      </h1>

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-10">
        
        {/* Email Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-[32px] text-black">
            Email
          </label>
          <input
            type="email"
            id="email"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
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
          <button
            type="button"
            onClick={() => comingSoon('Recuperación de contraseña')}
            className="text-[24px] text-black/50 hover:text-black transition-colors"
          >
            ¿Olvidaste tu contraseña?
          </button>
        </div>

        {/* Ingresar Button */}
        <button
          type="submit"
          disabled={loading || oauthLoading}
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
        <button
          type="button"
          onClick={() => comingSoon('Google')}
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <GoogleIcon className="h-10 w-10" />
          Google
        </button>
        {/* Full-page navigation, not fetch — the backend redirects to
            GitHub and then back to this page with the session. */}
        <a
          href="/api/auth/github"
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <Github className="h-10 w-10" />
          GitHub
        </a>
        <button
          type="button"
          onClick={() => comingSoon('SSO')}
          className="flex w-full h-[70px] items-center justify-center gap-4 bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[32px] text-black hover:bg-gray-50 transition-colors"
        >
          <KeyRound className="h-10 w-10" />
          Inicio de sesión único
        </button>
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
