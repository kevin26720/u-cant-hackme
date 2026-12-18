'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Github } from 'lucide-react';
import { GoogleIcon } from '@/components/icons/google-icon';
import { FIGMA } from '@/components/skill-tree/app-shell';
import { RecoveryCodeModal } from '@/components/support/recovery-code-modal';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canChangeOwnPassword, canLinkProviders, isStaff } from '@/lib/roles';

const FIELD =
  'h-[64px] w-full max-w-[640px] rounded-none border-2 border-transparent px-5 text-[26px] text-white outline-none placeholder:text-white/40 focus:border-[#9BE801]';
const BTN = 'px-8 py-3 text-[26px] font-bold lowercase transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const SECTION = 'mt-8 max-w-[1800px] border-2 p-10 font-terminal';

// What /ajustes?link_error=<code> reports after a failed link (set by /api/auth/<provider>/callback).
const LINK_ERRORS: Record<string, string> = {
  social_link_taken: 'Esa cuenta del proveedor ya está vinculada a otro usuario, o ya tienes una de ese proveedor.',
  social_link_session: 'Tu sesión cambió durante la vinculación. Inténtalo de nuevo.',
  social_cancelled: 'Cancelaste la vinculación.',
  social_expired: 'La solicitud caducó. Inténtalo de nuevo.',
  social_rate: 'Demasiados intentos. Espera unos minutos.',
};
const PROVIDERS = [
  { id: 'google', label: 'Google', icon: <GoogleIcon className="h-9 w-9" /> },
  { id: 'github', label: 'GitHub', icon: <Github className="h-9 w-9" /> },
] as const;

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <p role={ok ? 'status' : 'alert'} className="mt-4 text-[24px]" style={{ color: ok ? FIGMA.accent : '#ff6b6b' }}>
      {children}
    </p>
  );
}

/**
 * Account security (Phase 13B): change the password, generate a new recovery code and link Google / GitHub.
 * Each block only appears when it applies: an account created through a provider has no password to change,
 * and administrators do not use recovery codes (their password is reset from Logto).
 */
export function SecuritySection() {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const params = useSearchParams();

  async function refreshProfile() {
    const fresh = await api.auth.me();
    setUser({ ...fresh });
  }

  // ----- change password -----
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (next.length < 8) return setPwMsg({ ok: false, text: 'La contraseña nueva debe tener al menos 8 caracteres.' });
    if (next !== again) return setPwMsg({ ok: false, text: 'Las contraseñas nuevas no coinciden.' });
    setPwBusy(true);
    try {
      await api.auth.changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      setPwMsg({ ok: true, text: 'contraseña actualizada. cerramos tus otras sesiones.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.' });
    } finally {
      setPwBusy(false);
    }
  }

  // ----- recovery code -----
  const [codePassword, setCodePassword] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeMsg, setCodeMsg] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  async function regenerate(e: React.FormEvent) {
    e.preventDefault();
    setCodeMsg(null);
    setCodeBusy(true);
    try {
      const res = await api.auth.regenerateRecoveryCode(codePassword);
      setCodePassword('');
      setNewCode(res.recovery_code);
    } catch (err) {
      setCodeMsg(err instanceof ApiError ? err.message : 'No se pudo generar el código.');
    } finally {
      setCodeBusy(false);
    }
  }

  // ----- linked providers -----
  const [enabled, setEnabled] = useState<string[]>([]);
  useEffect(() => {
    api.auth.socialProviders().then((r) => setEnabled(r.providers)).catch(() => setEnabled([]));
  }, []);
  const linkedNow = params.get('linked');
  const linkError = params.get('link_error');
  useEffect(() => {
    if (linkedNow) void refreshProfile().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedNow]);

  if (!user) return null;
  const hasPassword = user.has_password !== false;
  const isAdmin = isStaff(user);
  const linked = user.linked_providers ?? [];
  const mayChangePassword = canChangeOwnPassword(user);
  const mayLink = canLinkProviders(user);

  return (
    <>
      {!mayChangePassword && (
        <section aria-labelledby="ajustes-password" className={SECTION} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
          <h2 id="ajustes-password" className="text-[36px] font-bold lowercase text-white">contraseña</h2>
          <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }} data-testid="password-managed">
            las cuentas de moderador no cambian la contraseña desde aquí: la gestiona un administrador.
          </p>
        </section>
      )}

      {mayChangePassword && hasPassword && (
        <section aria-labelledby="ajustes-password" className={SECTION} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
          <h2 id="ajustes-password" className="text-[36px] font-bold lowercase text-white">cambiar contraseña</h2>
          <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }}>
            necesitamos tu contraseña actual. al cambiarla cerramos tus sesiones en otros navegadores; en este sigues dentro.
          </p>
          <form onSubmit={changePassword} className="mt-6 flex flex-col gap-4" noValidate>
            <label className="sr-only" htmlFor="pw-current">contraseña actual</label>
            <input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="contraseña actual" className={FIELD} style={{ background: FIGMA.base }} />
            <label className="sr-only" htmlFor="pw-new">contraseña nueva</label>
            <input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="contraseña nueva (mínimo 8)" className={FIELD} style={{ background: FIGMA.base }} />
            <label className="sr-only" htmlFor="pw-again">repite la contraseña nueva</label>
            <input id="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="repite la contraseña nueva" className={FIELD} style={{ background: FIGMA.base }} />
            <div>
              <button type="submit" disabled={pwBusy || !current || !next || !again} className={BTN} style={{ background: FIGMA.accent, color: FIGMA.base }}>
                {pwBusy ? 'guardando…' : 'cambiar contraseña'}
              </button>
            </div>
          </form>
          {pwMsg && <Status ok={pwMsg.ok}>{pwMsg.text}</Status>}
        </section>
      )}

      <section aria-labelledby="ajustes-recovery" className={SECTION} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
        <h2 id="ajustes-recovery" className="text-[36px] font-bold lowercase text-white">código de recuperación</h2>
        {isAdmin ? (
          <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }} data-testid="recovery-admin">
            las cuentas de moderador y administrador no usan código: si olvidas tu contraseña, un administrador la restablece desde Logto.
          </p>
        ) : !hasPassword ? (
          <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }}>
            tu cuenta entra con Google o GitHub y no tiene contraseña propia, así que no necesita código de recuperación.
          </p>
        ) : (
          <>
            <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }}>
              sin correo electrónico, este código es la forma de recuperar tu contraseña olvidada. sirve una sola vez y se muestra una sola vez.{' '}
              <strong style={{ color: user.has_recovery_code ? FIGMA.accent : '#ffb454' }}>
                {user.has_recovery_code ? 'ya tienes uno activo.' : 'todavía no tienes uno: genéralo ahora.'}
              </strong>{' '}
              generar uno nuevo invalida el anterior.
            </p>
            <form onSubmit={regenerate} className="mt-6 flex flex-col gap-4" noValidate>
              <label className="sr-only" htmlFor="code-password">tu contraseña</label>
              <input id="code-password" type="password" autoComplete="current-password" value={codePassword} onChange={(e) => setCodePassword(e.target.value)} placeholder="confirma con tu contraseña" className={FIELD} style={{ background: FIGMA.base }} />
              <div>
                <button type="submit" disabled={codeBusy || !codePassword} className={BTN} style={{ background: FIGMA.accent, color: FIGMA.base }}>
                  {codeBusy ? 'generando…' : user.has_recovery_code ? 'generar un código nuevo' : 'generar mi código'}
                </button>
              </div>
            </form>
            {codeMsg && <Status ok={false}>{codeMsg}</Status>}
          </>
        )}
      </section>

      {!mayLink ? (
        <section aria-labelledby="ajustes-linked" className={SECTION} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
          <h2 id="ajustes-linked" className="text-[36px] font-bold lowercase text-white">cuentas vinculadas</h2>
          <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }} data-testid="linked-disabled">
            las cuentas de moderador no se vinculan con Google ni GitHub.
          </p>
        </section>
      ) : (
      <section aria-labelledby="ajustes-linked" className={SECTION} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
        <h2 id="ajustes-linked" className="text-[36px] font-bold lowercase text-white">cuentas vinculadas</h2>
        <p className="mt-3 text-[26px] leading-relaxed" style={{ color: '#C8CBD3' }}>
          vincula Google o GitHub para entrar con un clic. por seguridad nunca vinculamos una cuenta creada con contraseña de forma automática: se hace aquí, con tu sesión abierta.
        </p>
        <ul className="mt-6 flex flex-col gap-4">
          {PROVIDERS.map((p) => {
            const isLinked = linked.includes(p.id);
            const available = enabled.includes(p.id);
            return (
              <li key={p.id} className="flex items-center gap-5 text-[28px] text-white" data-testid={`linked-${p.id}`}>
                <span className="flex w-[220px] items-center gap-3">{p.icon}{p.label}</span>
                {isLinked ? (
                  <span style={{ color: FIGMA.accent }}>vinculada</span>
                ) : available ? (
                  <a href={`/api/auth/${p.id}/start?link=1`} className={BTN} style={{ background: FIGMA.accent, color: FIGMA.base }}>
                    vincular
                  </a>
                ) : (
                  <span style={{ color: FIGMA.muted }}>no disponible</span>
                )}
              </li>
            );
          })}
        </ul>
        {linkedNow && <Status ok>{`cuenta de ${linkedNow} vinculada.`}</Status>}
        {linkError && <Status ok={false}>{LINK_ERRORS[linkError] ?? 'No se pudo vincular la cuenta.'}</Status>}
      </section>
      )}

      {newCode && (
        <RecoveryCodeModal
          code={newCode}
          email={user.email}
          title="Tu código nuevo"
          intro="El anterior ya no sirve. Guarda este: se muestra una sola vez."
          doneLabel="Listo"
          onDone={() => {
            setNewCode(null);
            void refreshProfile().catch(() => {});
          }}
        />
      )}
    </>
  );
}
