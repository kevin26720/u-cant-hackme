'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Award, Calendar, LogOut, Map, MessagesSquare, Settings, ShieldCheck, Trophy } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { nicknameInitial } from '@/lib/nickname';
import { isStaff } from '@/lib/roles';
import { NOTICES_POLL_MS, useNotices } from '@/lib/notices.store';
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

export type NavKey = 'retos' | 'eventos' | 'ranking' | 'foro' | 'recompensas' | 'ajustes' | 'admin';

/** Route behind each sidebar entry. Admin is an in-page view of /mapa. */
const NAV_ROUTES: Record<NavKey, string> = {
  retos: '/mapa',
  eventos: '/eventos',
  ranking: '/ranking',
  foro: '/foro',
  recompensas: '/recompensas',
  ajustes: '/ajustes',
  admin: '/mapa',
};

/** Sidebar `onNavigate` for the standalone route screens: stays put when the
 *  clicked entry is the screen you're already on, otherwise pushes its route. */
export function useShellNavigate(current: NavKey) {
  const router = useRouter();
  return (key: NavKey) => {
    if (key !== current) router.push(NAV_ROUTES[key]);
  };
}

/** Keeps the sidebar's red "!" badges up to date: asks the server once when the shell appears for a signed-in
 *  user and then every minute. Screens that change a counter (opening a chest, reading an answer) tell the
 *  `useNotices` store themselves so the badge does not wait for the next poll. */
function useNoticesPolling() {
  const signedIn = useAuth((s) => !!s.user);
  useEffect(() => {
    if (!signedIn) return;
    void useNotices.getState().refresh();
    const id = window.setInterval(() => void useNotices.getState().refresh(), NOTICES_POLL_MS);
    return () => window.clearInterval(id);
  }, [signedIn]);
}

/** Figma's red "!" over a sidebar icon. Rendered only while there is something to attend to. */
function AlertBadge({ label }: { label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="absolute -right-2 -top-2 text-xl font-bold leading-none"
      style={{ color: 'red', fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace' }}
    >
      !
    </span>
  );
}

/** Session bits the shell needs. The avatar shows the first letter of the
 *  user's nickname (chosen at sign-up), or "U" while there is none — signed-out
 *  visitors and accounts created before nicknames existed. */
export function userShellInfo(user: { role?: string; nickname?: string | null } | null) {
  return {
    // `isAdmin` keeps its name through the shell, but it means "staff": moderador and admin both get the Admin entry.
    isAdmin: isStaff(user),
    userInitial: nicknameInitial(user?.nickname),
  };
}

/** Tells the server every minute that the signed-in user is on the platform (feeds "MODERADORES ACTIVOS").
 *  Best effort: a failed beat is ignored. */
function usePresenceHeartbeat(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    const beat = () => {
      if (document.visibilityState === 'hidden') return;
      Promise.resolve(api.community?.presence?.()).catch(() => {});
    };
    beat();
    const timer = setInterval(beat, 60_000);
    return () => clearInterval(timer);
  }, [signedIn]);
}

/** For screens that don't already own the auth lifecycle (e.g. /eventos). */
export function useShellUser() {
  const { user, loadUser } = useAuth();
  useEffect(() => {
    loadUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  usePresenceHeartbeat(!!user);
  return userShellInfo(user);
}

/** Avatar button with its sign-out dropdown. Closes on an outside click or Escape. */
function UserMenu({ userInitial }: { userInitial: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // A full navigation (not next/link): the route revokes the refresh token and
  // clears the HttpOnly cookies, then answers with a redirect to /login.
  const signOut = () => {
    window.location.href = '/api/auth/sign-out';
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Menú de usuario"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-11 items-center justify-center rounded-full text-2xl font-bold leading-none transition-shadow hover:shadow-[0_0_0_3px_rgba(155,232,1,0.35)] focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_rgba(155,232,1,0.6)]"
        style={{ background: FIGMA.accent, color: FIGMA.base }}
      >
        {userInitial}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 min-w-[190px] overflow-hidden rounded-md border shadow-lg"
          style={{ background: FIGMA.base, borderColor: FIGMA.edge }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={signOut}
            className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-200 transition-colors hover:bg-[#9BE801]/10 hover:text-[#9BE801] focus-visible:bg-[#9BE801]/10 focus-visible:text-[#9BE801] focus-visible:outline-none"
          >
            <LogOut size={18} />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

/** Top bar spans the full width — pantera head + wordmark on the left,
 *  status and the session avatar on the right. */
export function AppHeader({ userInitial }: { userInitial: string }) {
  return (
    // z-40: above every page's content (the /mapa main panel is z-10 and comes later in the DOM, so with
    // an equal z-index it covered the user menu, which can only stack inside the header's own context).
    // Modals (VPN, z-60) and the splash (z-50) still go over it.
    <header
      className="relative z-40 flex h-[72px] shrink-0 items-center justify-between border-b px-4"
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
        <UserMenu userInitial={userInitial} />
      </div>
    </header>
  );
}

/** Left icon rail. Ajustes opens /ajustes (Phase 9B: the "menos animaciones" setting). */
export function AppSidebar({
  active,
  isAdmin,
  onNavigate,
}: {
  active: NavKey;
  isAdmin: boolean;
  onNavigate: (key: NavKey) => void;
}) {
  useNoticesPolling();
  // RECOMPENSAS: only chests waiting to be opened (points never light it). AJUSTES: an unread ticket answer.
  const chests = useNotices((s) => s.chests);
  const ticketReplies = useNotices((s) => s.ticketReplies);
  const forumUnread = useNotices((s) => s.forumUnread);
  const color = (key: NavKey) => (active === key ? FIGMA.accent : FIGMA.muted);
  return (
    // font-terminal (JetBrains Mono) is set here, not inherited: /mapa sets it on its root, the other screens do
    // not, and the rail used to fall back to Inter there.
    <aside
      className="relative z-20 flex w-[120px] shrink-0 flex-col items-center gap-3 py-4 font-terminal"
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
      <button type="button" onClick={() => onNavigate('foro')} className={SIDEBAR_ITEM} style={{ color: color('foro') }}>
        <span className="relative">
          <MessagesSquare size={30} />
          {forumUnread && <AlertBadge label="Hay publicaciones nuevas en el Foro" />}
        </span>
        foro
      </button>
      <button type="button" onClick={() => onNavigate('recompensas')} className={SIDEBAR_ITEM} style={{ color: color('recompensas') }}>
        <span className="relative">
          <Trophy size={30} />
          {chests > 0 && <AlertBadge label="Tienes cofres por abrir" />}
        </span>
        recompensas
      </button>
      <button
        type="button"
        onClick={() => onNavigate('ajustes')}
        className={`${SIDEBAR_ITEM} ${isAdmin ? '' : 'mt-auto'}`}
        style={{ color: color('ajustes') }}
      >
        <span className="relative">
          <Settings size={30} />
          {ticketReplies > 0 && <AlertBadge label="Tienes respuestas nuevas en tus tickets" />}
        </span>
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
