'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { RecoveryCodeModal } from '@/components/support/recovery-code-modal';
import { AuthSeparator, SocialAuthButtons, SocialTermsNotice } from '@/components/auth/social-auth';
import { TERMS_HREF } from '@/components/auth/legal-links';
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
  // Errors shown next to the field while typing (the toast alone vanishes in a few seconds).
  const emailReserved = email.trim().length > 0 && isStaffEmail(email.trim());
  const passwordMismatch = confirmPassword.length > 0 && password !== confirmPassword;
  // The reason the server refused the sign-up, kept above the submit button.
  const [formError, setFormError] = useState<string | null>(null);
  // Acceptance of the terms: required before the account is created (checked again in handleSubmit).
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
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
    if (!acceptedTerms) {
      setTermsError(true);
      document.getElementById('terms')?.focus();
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
      setFormError(message);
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
      
      <p className="mb-14 text-[24px] text-black/60 text-center max-w-[563px]">
        Adéntrate en el mundo de la ciberseguridad y desarrolla habilidades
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
            aria-invalid={emailReserved}
            aria-describedby={emailReserved ? 'email-error' : undefined}
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/60 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801] aria-[invalid=true]:border-red-500"
          />
          {emailReserved && (
            <p id="email-error" role="alert" className="text-[18px] text-red-600">
              Ese dominio de correo está reservado y no se puede usar para registrarse.
            </p>
          )}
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
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/60 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801] aria-[invalid=true]:border-red-500"
          />
          <p
            id="nickname-hint"
            className={`text-[18px] ${nicknameTouched && nicknameError ? 'text-red-600' : 'text-black/60'}`}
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
              placeholder="Mínimo 8 caracteres"
              aria-describedby="password-hint"
              required
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/60 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/60 hover:text-black outline-none"
            >
              {showPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
          {/* The rule stays visible while typing (the placeholder disappears) and says whether it is met. */}
          <p id="password-hint" data-testid="password-hint" className="text-[20px]" style={{ color: password.length >= 8 ? '#15803d' : 'rgba(0,0,0,0.6)' }}>
            {password.length >= 8 ? 'Longitud correcta: 8 o más caracteres.' : `Mínimo 8 caracteres (llevas ${password.length}).`}
          </p>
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
              aria-invalid={passwordMismatch}
              aria-describedby={passwordMismatch ? 'confirm-error' : undefined}
              className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 pr-14 text-[24px] text-black placeholder:text-black/60 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801] aria-[invalid=true]:border-red-500"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              aria-label={showConfirmPassword ? 'Ocultar confirmación de contraseña' : 'Mostrar confirmación de contraseña'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/60 hover:text-black outline-none"
            >
              {showConfirmPassword ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
          {passwordMismatch && (
            <p id="confirm-error" role="alert" className="text-[18px] text-red-600">
              Las contraseñas no coinciden.
            </p>
          )}
        </div>

        {/* Terms and conditions: the box is the only way to accept; the link opens the guide in a new tab so what
            has been typed is not lost, and sits outside the <label> so clicking it never ticks the box. */}
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-4">
            <input
              type="checkbox"
              id="terms"
              name="terms"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                if (e.target.checked) setTermsError(false);
              }}
              aria-required="true"
              aria-invalid={termsError}
              aria-describedby={termsError ? 'terms-error' : undefined}
              className="mt-1 h-8 w-8 shrink-0 cursor-pointer accent-[#0C1222] outline-none focus-visible:ring-4 focus-visible:ring-[#9BE801] aria-[invalid=true]:outline aria-[invalid=true]:outline-2 aria-[invalid=true]:outline-red-500"
            />
            <p className="text-[24px] leading-snug text-black">
              <label htmlFor="terms" className="cursor-pointer">
                Acepto los términos y condiciones de la plataforma
              </label>
              <span aria-hidden="true">. </span>
              <Link
                href={TERMS_HREF}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0C1222] underline decoration-[#9BE801] decoration-2 underline-offset-4 hover:bg-[#9BE801]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
              >
                Leer los términos
              </Link>
            </p>
          </div>
          {termsError && (
            <p id="terms-error" role="alert" data-testid="terms-error" className="text-[20px] text-red-600">
              Debes aceptar los términos y condiciones para crear tu cuenta.
            </p>
          )}
        </div>

        {formError && (
          <p role="alert" data-testid="register-error" className="border-2 border-red-500 bg-red-50 p-4 text-[20px] text-red-700">
            {formError}
          </p>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full h-[63px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 mt-8 flex items-center justify-center gap-3 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-8 w-8 animate-spin" />}
          {loading ? 'Creando cuenta…' : 'Crear cuenta'}
        </button>
      </form>

      {/* Quick registration / access with Google or GitHub: the same buttons as /login (components/auth/social-auth),
          side by side so the form does not grow. The e-mail domain reserved for the staff and the "this e-mail already
          has an account" notice are enforced by the backend and shown on /login, where every failed round trip returns. */}
      <AuthSeparator />
      <SocialAuthButtons redirect={redirect} columns={2} />
      <SocialTermsNotice />

      {recoveryCode && (
        <RecoveryCodeModal code={recoveryCode} email={email.trim()} onDone={() => router.replace('/mapa')} />
      )}

      {/* Login Link */}
      <div className="mt-14 flex items-center gap-2">
        <span className="text-[24px] text-black/60">¿Ya tienes cuenta?</span>
        <Link href="/login" className="text-[24px] font-bold text-[#0C1222] hover:underline">
          Iniciar Sesión
        </Link>
      </div>

      {/* Footer Links: dedicated sections of /documentation */}
      <LegalLinks className="mt-10 flex items-center justify-center gap-4 text-[24px] text-black/60" linkClassName="hover:text-black transition-colors" />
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
