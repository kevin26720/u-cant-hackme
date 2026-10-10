import Link from 'next/link';
import Image from 'next/image';
import { PantherMatrix } from '@/components/panther-matrix';
import { PantherDisintegrate } from '@/components/panther-disintegrate';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { AuthLegalFooter } from '@/components/auth-legal-footer';
// Team pill, MVP tagline, and the secondary status line stay commented out
// (not deleted) below — pulled off the login panel per feedback, easy to
// bring back by uncommenting both the import and its JSX block. The ticker
// is back in, moved to the bottom and restyled off macOS-style chrome.
// import { TeamChoiceCard } from '@/components/team-choice-card';
import { TerminalTicker } from '@/components/terminal-ticker';
import { HackerText } from '@/components/hacker-text';
import { CornerParticles } from '@/components/corner-particles';

// Deliberately not the brand lime here — a saturated yellow-green reads as
// neon/garish against a photoreal cutout. A cooler, less yellow green
// matches the classic phosphor/matrix look instead.
const PANTHER_FG = '#2ECC71';
const PANTHER_BG = '#0B1220';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen bg-background font-terminal lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* ── Brand panel ── */}
      <aside
        className="relative hidden overflow-hidden lg:flex lg:items-center lg:justify-center"
        style={{ background: PANTHER_BG }}
      >
        <div className="absolute inset-0">
          {/* Old dot-matrix silhouette kept in place behind a flag, not
              deleted — flip FEATURE_FLAGS.newPantherAnimation back to
              false to roll back to it instantly. */}
          {FEATURE_FLAGS.newPantherAnimation ? (
            <PantherDisintegrate src="/d8d47.png" />
          ) : (
            <PantherMatrix
              src="/pantera2.png"
              color={PANTHER_FG}
              background={PANTHER_BG}
              cellSize={2.5}
              scale={0.98}
            />
          )}
        </div>

        {/* Vertical taunt running up the left edge, book-spine style — high-
            contrast so it reads clearly in front of the particle silhouette.
            The wrapper is pinned between the isotype (top-14, just under it)
            and the terminal box (bottom-32, clear above it) with `top`+
            `bottom` instead of a height, so its size IS exactly that gap —
            centered and clipped inside it, so it can never be hidden behind
            or spill into the console below. Periodically "decodes" itself
            for a bit of hacker-terminal motion. */}
        <div className="pointer-events-none absolute left-2 top-14 bottom-32 flex items-center justify-center overflow-hidden">
          <HackerText
            text="U CAN'T HACK ME"
            className="select-none whitespace-nowrap [writing-mode:vertical-rl] rotate-180 text-[min(5.5vh,3.75rem)] font-bold uppercase leading-none tracking-[0.15em] text-white/90"
          />
        </div>

        {/* Isotype — the top strip was dead black with nothing to anchor it */}
        <Image
          src="/d8d47.png"
          alt="Pantera"
          width={28}
          height={28}
          className="absolute left-8 top-8 h-7 w-7 object-contain opacity-80"
        />

        {/* Illustrative live-feeling terminal line — left-aligned, sitting
            below where the vertical CIBERSISTEMA wordmark trails off. */}
        <TerminalTicker className="absolute bottom-10 left-8 w-96 text-xs text-slate-300" />

        {/*
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B1220] via-[#0B1220]/90 to-transparent px-8 pb-8 pt-16">
          <p className="text-sm font-semibold tracking-[0.3em] text-primary">MVP</p>
          <p className="mt-1 text-sm text-slate-300">
            Entrena. Explota. Documenta.
          </p>
        </div>
        */}

        {/* The particle burst off the nose already drifts this way — this
            just gives it somewhere dimmer and further to dissipate into,
            instead of leaving that corner dead. */}
        <CornerParticles
          color={PANTHER_FG}
          className="pointer-events-none absolute bottom-14 right-10 h-36 w-48"
        />

        {/* A second, quieter status readout — diagonal counterpart to the
            ticker up top, dim enough not to compete with it.
        <p
          aria-hidden="true"
          className="pointer-events-none absolute bottom-8 right-8 text-[11px] text-slate-500"
        >
          <span className="text-slate-500/70">$</span> STATUS: ONLINE<span className="term-cursor" />
        </p>
        */}
      </aside>

      {/* ── Form panel ── */}
      <main className="auth-panel-light flex min-h-screen items-center justify-center overflow-y-auto bg-background px-6 py-6 text-foreground">
        <div className="w-full max-w-[400px]">
          <Link href="/" className="mb-5 flex items-center justify-center gap-3">
            <Image src="/d8d47.png" alt="Pantera" width={44} height={44} className="h-11 w-11 object-contain" />
            <span className="text-xl font-semibold tracking-[0.24em] text-primary">U CAN&apos;T HACK ME</span>
          </Link>
          {children}
          <AuthLegalFooter />
        </div>
      </main>

      {/* Straddles the seam between the two columns — centered on the
          whole page, not just the illustration panel. Pointer-events are
          off so it never blocks the form underneath it.
      <div className="pointer-events-none absolute inset-0 hidden items-center justify-center lg:flex">
        <TeamChoiceCard />
      </div>
      */}
    </div>
  );
}
