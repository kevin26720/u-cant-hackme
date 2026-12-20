'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RecoveryCodeModal } from '@/components/support/recovery-code-modal';
import { AuthSeparator, SocialAuthButtons } from '@/components/auth/social-auth';
import { LegalLinks } from '@/components/auth/legal-links';
import { isStaffEmail } from '@/lib/roles';
import { NICKNAME_MAX, NICKNAME_MIN, sanitizeNickname, validateNickname } from '@/lib/nickname';
import { sanitizeRedirect } from '@/lib/utils';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser } = useAuth();
  // Where a quick access (Google / GitHub) lands after signing up; the same sanitized `redirect` the login uses.
  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  const [email, setEmail] = useState('');
  const [nickname, setNickname] = useState('');
  const [nicknameTouched, setNicknameTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  // The one-time recovery code: shown before leaving the page (the platform sends no e-mail).
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  const nicknameError = validateNickname(nickname);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Same cleanup the field applies while typing, repeated here so nothing
    // unsanitized (autofill, paste) can reach the request.
    const cleanNickname = sanitizeNickname(nickname);
    const nicknameProblem = validateNickname(cleanNickname);
    if (nicknameProblem) {
      setNicknameTouched(true);
      toast.error(nicknameProblem);
      document.getElementById('nickname')?.focus();
      return;
    }
    if (isStaffEmail(email)) {
      toast.error('Ese dominio de correo está reservado y no se puede usar para registrarse');
      document.getElementById('email')?.focus();
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Las contraseñas no coinciden');
      return;
    }
    setLoading(true);
    try {
      // The backend creates the account and signs the user in.
      const { user, recovery_code } = await api.auth.register(email.trim(), password, cleanNickname);
      setUser(user);
      toast.success('¡Cuenta creada! Bienvenido.');
      if (recovery_code) setRecoveryCode(recovery_code);
      else router.replace('/mapa');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo crear la cuenta';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-form-zoom w-full flex flex-col items-center font-terminal">
      <h1 className="mb-4 text-[40px] font-bold text-black text-center">
        Crear cuenta
      </h1>
      
      <p className="mb-14 text-[24px] text-black/50 text-center max-w-[563px]">
        Adentrate en el mundo de la ciberseguridad y desarrolla habilidades
      </p>

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-8">
        
        {/* Email Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-[32px] text-black">
            Email
          </label>
          <input
            type="email"
            id="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tucorreo@email.com"
            required
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
          />
        </div>

        {/* Nickname Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="nickname" className="text-[32px] text-black">
            Nickname
          </label>
          <input
            type="text"
            id="nickname"
            name="nickname"
            autoComplete="nickname"
            autoCapitalize="none"
            spellCheck={false}
            minLength={NICKNAME_MIN}
            maxLength={NICKNAME_MAX}
            value={nickname}
            onChange={(e) => setNickname(sanitizeNickname(e.target.value))}
            onBlur={() => setNicknameTouched(true)}
            placeholder="Tu apodo en la plataforma"
            required
            aria-invalid={nicknameTouched && nicknameError !== null}
            aria-describedby="nickname-hint"
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801] aria-[invalid=true]:border-red-500"
          />
          <p
            id="nickname-hint"
            className={`text-[18px] ${nicknameTouched && nicknameError ? 'text-red-600' : 'text-black/50'}`}
          >
            {nicknameTouched && nicknameError
              ? nicknameError
              : `De ${NICKNAME_MIN} a ${NICKNAME_MAX} caracteres: letras, números, _ y -`}
          </p>
        </div>

        {/* Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-[32px] text-black">
            Contraseña
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              name="password"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caractéres"
              required
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/50 hover:text-black outline-none"
            >
              {showPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
        </div>

        {/* Confirm Password Field */}
        <div className="flex flex-col gap-2">
          <label htmlFor="confirmPassword" className="text-[32px] text-black">
            Confirmar contraseña
          </label>
          <div className="relative">
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite la contraseña"
              required
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/50 hover:text-black outline-none"
            >
              {showConfirmPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full h-[63px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 mt-8 flex items-center justify-center gap-3 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-8 w-8 animate-spin" />}
          {loading ? 'Creando cuenta…' : 'Ingresar'}
        </button>
      </form>

      {/* Quick registration / access with Google or GitHub: the same buttons as /login (components/auth/social-auth),
          side by side so the form does not grow. The e-mail domain reserved for the staff and the "this e-mail already
          has an account" notice are enforced by the backend and shown on /login, where every failed round trip returns. */}
      <AuthSeparator />
      <SocialAuthButtons redirect={redirect} columns={2} />

      {recoveryCode && (
        <RecoveryCodeModal code={recoveryCode} email={email.trim()} onDone={() => router.replace('/mapa')} />
      )}

      {/* Login Link */}
      <div className="mt-14 flex items-center gap-2">
        <span className="text-[24px] text-black/50">¿Ya tienes cuenta?</span>
        <Link href="/login" className="text-[24px] font-bold text-[#0C1222] hover:underline">
          Iniciar Sesión
        </Link>
      </div>

      {/* Footer Links: dedicated sections of /documentation */}
      <LegalLinks className="mt-10 flex items-center justify-center gap-4 text-[24px] text-black/50" linkClassName="hover:text-black transition-colors" />
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
