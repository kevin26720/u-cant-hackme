'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NICKNAME_MAX, NICKNAME_MIN, sanitizeNickname, validateNickname } from '@/lib/nickname';
import { sanitizeRedirect } from '@/lib/utils';

type Availability = 'idle' | 'checking' | 'free' | 'taken';

/**
 * Mandatory nickname. Reached after a quick access (Google / GitHub) of a new account, after a password
 * sign-in of an old account that has none, or when the backend answers NICKNAME_REQUIRED to an open
 * session. The nickname is public (ranking), so it is chosen here and never copied from the provider.
 * The server re-checks everything and only opens the session once the nickname is saved.
 */
function NicknameForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser } = useAuth();
  const [nickname, setNickname] = useState('');
  const [touched, setTouched] = useState(false);
  const [availability, setAvailability] = useState<Availability>('idle');
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const checkId = useRef(0);

  const redirect = sanitizeRedirect(searchParams.get('redirect'));
  const formatError = validateNickname(nickname);

  // Debounced "is it free?" check; only worth asking once the format is valid.
  useEffect(() => {
    setServerMessage(null);
    if (!nickname || formatError) {
      setAvailability('idle');
      return;
    }
    setAvailability('checking');
    const id = ++checkId.current;
    const timer = setTimeout(() => {
      api.auth
        .nicknameAvailable(nickname)
        .then((r) => {
          if (id === checkId.current) setAvailability(r.available ? 'free' : 'taken');
        })
        .catch(() => {
          if (id === checkId.current) setAvailability('idle'); // the server decides on submit
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [nickname, formatError]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = sanitizeNickname(nickname);
    const problem = validateNickname(clean);
    if (problem) {
      setTouched(true);
      toast.error(problem);
      return;
    }
    setLoading(true);
    try {
      const { user } = await api.auth.setNickname(clean);
      setUser(user);
      toast.success('¡Nickname guardado! Bienvenido.');
      router.replace(redirect === '/' ? '/mapa' : redirect);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo guardar el nickname';
      if (err instanceof ApiError && err.status === 409 && /en uso/i.test(message)) {
        setAvailability('taken');
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 409)) {
        // The ticket expired or was already used: the sign-in has to be repeated.
        toast.error(message);
        router.replace('/login');
        return;
      }
      setServerMessage(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  const problem =
    (touched && formatError) || (availability === 'taken' ? 'Ese nickname ya está en uso' : null) || serverMessage;
  const canSubmit = !loading && !formatError && availability !== 'taken' && availability !== 'checking';

  return (
    <div className="auth-form-zoom w-full flex flex-col items-center font-terminal">
      <h1 className="mb-4 text-[40px] font-bold text-black text-center">Elige tu nickname</h1>
      <p className="mb-14 text-[24px] text-black/60 text-center max-w-[563px]">
        Es tu nombre público en el ranking y en la comunidad. Lo necesitas para entrar a la plataforma.
      </p>

      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-10" noValidate>
        <div className="flex flex-col gap-2">
          <label htmlFor="nickname" className="text-[32px] text-black">
            Nickname
          </label>
          <input
            type="text"
            id="nickname"
            name="nickname"
            autoFocus
            autoComplete="nickname"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={NICKNAME_MAX}
            value={nickname}
            onChange={(e) => setNickname(sanitizeNickname(e.target.value))}
            onBlur={() => setTouched(true)}
            placeholder="Tu apodo en la plataforma"
            aria-invalid={!!problem}
            aria-describedby="nickname-hint"
            className="w-full h-[72px] bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-6 text-[24px] text-black placeholder:text-black/60 outline-none border-2 border-transparent transition-colors focus:border-[#9BE801] aria-[invalid=true]:border-red-500"
          />
          <p
            id="nickname-hint"
            role={problem ? 'alert' : undefined}
            data-testid="nickname-hint"
            className={`text-[18px] ${problem ? 'text-red-600' : availability === 'free' ? 'text-green-700' : 'text-black/60'}`}
          >
            {problem ||
              (availability === 'checking'
                ? 'Comprobando disponibilidad…'
                : availability === 'free'
                  ? '¡Disponible!'
                  : `De ${NICKNAME_MIN} a ${NICKNAME_MAX} caracteres: letras, números, _ y -`)}
          </p>
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full h-[61px] rounded-[20px] bg-[#0C1222] text-[#9BE801] text-[32px] font-bold transition-opacity hover:opacity-90 flex items-center justify-center gap-3 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Loader2 className="h-8 w-8 animate-spin" />}
          {loading ? 'Guardando…' : 'Continuar'}
        </button>
      </form>
    </div>
  );
}

export default function NicknamePage() {
  return (
    <Suspense>
      <NicknameForm />
    </Suspense>
  );
}
