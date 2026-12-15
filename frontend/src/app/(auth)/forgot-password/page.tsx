'use client';

import { Suspense, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { AccessReportModal } from '@/components/support/access-report-modal';
import { RecoveryCodeModal } from '@/components/support/recovery-code-modal';

const FIELD =
  'w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/50 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801]';

/**
 * Forgot password WITHOUT e-mail: the platform has no mail server, so the way back is the one-time recovery
 * code shown at sign-up (or generated in Settings). Whatever fails, the server answers with the same sentence:
 * the page never reveals whether an e-mail is registered. Lost the code? → the support report.
 */
function ForgotPasswordForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  const mismatch = confirm !== '' && password !== confirm;
  const tooShort = password !== '' && password.length < 8;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('La contraseña nueva debe tener al menos 8 caracteres.');
    if (password !== confirm) return setError('Las contraseñas no coinciden.');
    setLoading(true);
    try {
      const res = await api.auth.resetPassword(email.trim(), code.trim(), password);
      if (res.recovery_code) setNewCode(res.recovery_code);
      else finish('Contraseña actualizada. Genera un código de recuperación nuevo en Ajustes.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo restablecer la contraseña. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }

  function finish(message = 'Contraseña actualizada. Inicia sesión con la nueva.') {
    toast.success(message);
    router.replace('/login');
  }

  return (
    <div className="auth-form-zoom w-full flex flex-col items-center font-terminal">
      <h1 className="mb-4 text-[40px] font-bold text-black text-center">Recuperar contraseña</h1>
      <p className="mb-10 max-w-[620px] text-center text-[24px] text-black/60">
        Escribe el correo de tu cuenta y el código de recuperación que recibiste al registrarte. No enviamos correos:
        el código es la llave.
      </p>

      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-8" noValidate>
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-[32px] text-black">Correo de la cuenta</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="tucorreo@email.com" />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="code" className="text-[32px] text-black">Código de recuperación</label>
          <input
            id="code"
            type="text"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${FIELD} tracking-widest`}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            aria-describedby="code-hint"
          />
          <p id="code-hint" className="text-[18px] text-black/50">
            Puedes escribirlo en minúsculas o sin guiones. Cada código sirve una sola vez.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="new-password" className="text-[32px] text-black">Contraseña nueva</label>
          <div className="relative">
            <input
              id="new-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${FIELD} pr-14`}
              placeholder="Mínimo 8 caracteres"
              aria-invalid={tooShort}
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-black/50 hover:text-black outline-none"
            >
              {show ? <EyeOff className="h-8 w-8" /> : <Eye className="h-8 w-8" />}
            </button>
          </div>
          {tooShort && <p className="text-[18px] text-red-600">Mínimo 8 caracteres.</p>}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="confirm-password" className="text-[32px] text-black">Confirmar contraseña</label>
          <input
            id="confirm-password"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={FIELD}
            placeholder="Repite la contraseña"
            aria-invalid={mismatch}
          />
          {mismatch && <p className="text-[18px] text-red-600">Las contraseñas no coinciden.</p>}
        </div>

        {error && (
          <p role="alert" data-testid="reset-error" className="border-2 border-red-500 bg-red-50 p-4 text-[20px] text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-2 flex h-[63px] w-full items-center justify-center gap-3 rounded-[20px] bg-[#0C1222] text-[32px] font-bold text-[#9BE801] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-8 w-8 animate-spin" />}
          {loading ? 'Restableciendo…' : 'Restablecer contraseña'}
        </button>
      </form>

      <div className="mt-10 flex flex-col items-center gap-3 text-center">
        <button
          type="button"
          onClick={() => setReporting(true)}
          className="text-[22px] text-black/60 underline underline-offset-4 hover:text-black"
          data-testid="lost-code"
        >
          No tengo mi código · pedir ayuda a soporte
        </button>
        <p className="max-w-[560px] text-[18px] text-black/40">
          Las cuentas de administrador y las creadas con Google o GitHub no usan código: soporte las restablece.
        </p>
        <Link href="/login" className="mt-2 text-[24px] font-bold text-[#0C1222] hover:underline">
          Volver a iniciar sesión
        </Link>
      </div>

      {reporting && <AccessReportModal kind="lost_recovery_code" affectedEmail="" onClose={() => setReporting(false)} />}
      {newCode && (
        <RecoveryCodeModal
          code={newCode}
          email={email.trim()}
          title="Contraseña actualizada"
          intro="Tu código anterior ya no sirve. Este es el nuevo: guárdalo, lo necesitarás si vuelves a olvidar la contraseña. Se muestra una sola vez."
          doneLabel="Ir a iniciar sesión"
          onDone={() => finish()}
        />
      )}
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPasswordForm />
    </Suspense>
  );
}
