'use client';

import { useEffect } from 'react';
import Image from 'next/image';
import { Award, Calendar, Map, Settings, ShieldCheck, Trophy, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { withAlpha } from '@/lib/skill-tree-theme';

// Palette from the "PROTOTIPOS DE BAJA FIDELIDAD" frames: `accent`, `base`,
// `panel` and `muted` are read straight from the Figma nodes (categories /
// primary tokens, #222b42 panels, #686b76 inactive text); `edge` and `gold`
// are estimated from the frame renders.
export const FIGMA = {
  accent: '#9BE801',
  base: '#0C1222',
  panel: '#222B42',
  edge: '#2A3350',
  muted: '#686B76',
  gold: '#C9A227',
} as const;

const SIDEBAR_ITEM =
  'flex w-full flex-col items-center gap-1 px-2 py-2 text-xs font-semibold uppercase tracking-wide transition-colors hover:bg-white/5';

export type NavKey = 'retos' | 'eventos' | 'ranking' | 'admin';

/** Session bits the shell needs. AuthUser has no `name` yet — read it
 *  defensively so the avatar lights up as soon as the model gains one, and
 *  stays "K" until then. */
export function userShellInfo(user: { role?: string } | null) {
  const displayName = (user as { name?: string } | null)?.name;
  return {
    isAdmin: user?.role === 'admin',
    userInitial: displayName ? displayName.charAt(0).toUpperCase() : 'K',
  };
}

/** For screens that don't already own the auth lifecycle (e.g. /eventos). */
export function useShellUser() {
  const { user, loadUser } = useAuth();
  useEffect(() => {
    loadUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return userShellInfo(user);
}

/** Top bar spans the full width — pantera head + wordmark on the left,
 *  status and the session avatar on the right. */
export function AppHeader({ userInitial }: { userInitial: string }) {
  return (
    <header
      className="relative z-10 flex h-[72px] shrink-0 items-center justify-between border-b px-4"
      style={{ borderColor: FIGMA.edge, background: FIGMA.base }}
    >
      <div className="flex items-center gap-3">
        <Image src="/logo-pantera-cabeza.png" alt="Pantera" width={63} height={52} className="h-[52px] w-[63px] object-contain" />
        <span
          className="text-[clamp(18px,2.08vw,40px)] uppercase leading-none"
          style={{
            fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace',
            fontWeight: 700,
            color: FIGMA.accent,
            textShadow: '0 4px 4px #0147AD',
          }}
        >
          U CAN&apos;T HACK ME
        </span>
      </div>

      <div className="flex items-center gap-4">
        <span className="text-xl font-bold uppercase leading-none tracking-[0.08em]" style={{ color: '#fff' }}>
          status: <span style={{ color: FIGMA.accent }}>online</span>
        </span>
        {/* Simulated session avatar — initial of the logged-in user. */}
        <span
          aria-label="Usuario"
          className="flex h-11 w-11 items-center justify-center rounded-full text-2xl font-bold leading-none"
          style={{ background: FIGMA.accent, color: FIGMA.base }}
        >
          {userInitial}
        </span>
      </div>
    </header>
  );
}

/** Left icon rail. Comunidad / recompensas / ajustes have no screen behind
 *  them yet — inert, clearly-disabled placeholders instead of dead links. */
export function AppSidebar({
  active,
  isAdmin,
  onNavigate,
}: {
  active: NavKey;
  isAdmin: boolean;
  onNavigate: (key: NavKey) => void;
}) {
  const color = (key: NavKey) => (active === key ? FIGMA.accent : FIGMA.muted);
  return (
    <aside
      className="relative z-20 flex w-[120px] shrink-0 flex-col items-center gap-3 py-4"
      style={{ background: FIGMA.panel }}
    >
      <button type="button" onClick={() => onNavigate('retos')} className={SIDEBAR_ITEM} style={{ color: color('retos') }}>
        <Map size={30} />
        retos
      </button>
      <button type="button" onClick={() => onNavigate('eventos')} className={SIDEBAR_ITEM} style={{ color: color('eventos') }}>
        <Calendar size={30} />
        eventos
      </button>
      <button type="button" onClick={() => onNavigate('ranking')} className={SIDEBAR_ITEM} style={{ color: color('ranking') }}>
        <Award size={30} />
        ranking
      </button>
      <button type="button" disabled title="Próximamente" className={`${SIDEBAR_ITEM} cursor-not-allowed opacity-60`} style={{ color: FIGMA.muted }}>
        <Users size={30} />
        comunidad
      </button>
      <button type="button" disabled title="Próximamente" className={`${SIDEBAR_ITEM} cursor-not-allowed opacity-60`} style={{ color: FIGMA.muted }}>
        <Trophy size={30} />
        recompensas
      </button>
      <button
        type="button"
        disabled
        title="Próximamente"
        className={`${SIDEBAR_ITEM} ${isAdmin ? '' : 'mt-auto'} cursor-not-allowed opacity-60`}
        style={{ color: FIGMA.muted }}
      >
        <Settings size={30} />
        ajustes
      </button>

      {/* Only rendered for real admins — a non-admin never even sees this
          icon, on top of the backend's own RolesGuard rejecting the
          underlying API calls either way. */}
      {isAdmin && (
        <button type="button" onClick={() => onNavigate('admin')} className={SIDEBAR_ITEM} style={{ color: color('admin') }}>
          <ShieldCheck size={30} />
          admin
        </button>
      )}
    </aside>
  );
}
