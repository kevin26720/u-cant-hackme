'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, ArrowLeft, Trophy, Settings, Map, Calendar, ShieldCheck, LayoutGrid, Award, Users, Search, Globe, KeyRound, Syringe, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { AdminView } from './admin/admin-view';
import { TerminalSplash } from '@/components/ui/terminal-splash';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';
import { DotMatrixTexture } from '@/components/ui/dot-matrix-texture';
import { usePreloadImages } from '@/hooks/use-preload-images';
import { SkillMapCanvas } from './skill-map-canvas';
import { SkillGridView } from './skill-grid-view';
import { SkillNodeDetailPanel } from './skill-node-detail-panel';
import { SearchFilterBar } from './search-filter-bar';
import { RankingView } from './ranking-view';
import { EventsView } from './events-view';
import { ChallengeBriefingCard, ChallengeStatCards } from './challenge-detail-view';
import { useChallengeSession } from './use-challenge-session';
import { Typewriter } from './typewriter';
import { useSkillTree } from './use-skill-tree';
import { ICON_IMAGES } from './skill-node';
import { BRANCH_INFO, TRUNK_LINES } from './data';
import type { SkillNode, Branch } from './types';

// Category glyphs from the summary cards in the Figma frames.
const BRANCH_ICONS: Record<Branch, LucideIcon> = {
  forense: Search,
  web: Globe,
  cripto: KeyRound,
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Palette from the "PROTOTIPOS DE BAJA FIDELIDAD" frames (Retos (Mapa) /
// Retos Hover (Mapa)): `accent` and `base` are the Figma tokens
// (tokens/colors/categories, tokens/colors/primary); the rest are
// sampled/estimated from the frame renders.
const FIGMA = {
  accent: '#9BE801',
  base: '#0C1222',
  panel: '#1F2842',
  edge: '#2A3350',
  muted: '#7B8194',
  gold: '#C9A227',
} as const;

const SIDEBAR_ITEM =
  'flex w-full flex-col items-center gap-1 px-2 py-2 text-xs font-semibold uppercase tracking-wide transition-colors hover:bg-white/5';

/** Fourth category in the design with no skill-tree branch behind it yet —
 *  rendered as an empty 0/0 card so the row matches the frame. */
const INJECTION_PLACEHOLDER = { label: 'injection', color: '#f97316' } as const;

/**
 * Star Wars Jedi: Fallen Order–style skill tree — one unified constellation
 * map (all categories at once, fanned out from a shared trunk, each with
 * its own accent color) instead of category tabs. Dark navy/gray base;
 * red is reserved for real critical alerts elsewhere in the app, never for
 * progress here. Runs on local fixture data (see data.ts) since there's no
 * backend skill-tree model yet.
 */
export function SkillTreeScreen() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<'map' | 'ranking' | 'eventos' | 'admin'>('map');
  const [layoutMode, setLayoutMode] = useState<'map' | 'grid'>('map');
  const [spotlightBranch, setSpotlightBranch] = useState<Branch | null>(null);
  const { user, loadUser } = useAuth();
  const isAdmin = user?.role === 'admin';
  // AuthUser has no `name` yet — read it defensively so this lights up as
  // soon as the backend/model adds one, and stays "K" until then.
  const displayName = (user as { name?: string } | null)?.name;
  const userInitial = displayName ? displayName.charAt(0).toUpperCase() : 'K';
  useEffect(() => {
    loadUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [highlightedIds, setHighlightedIds] = useState<Set<string> | null>(null);
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const { nodes, edges } = useSkillTree();
  const branches = Object.values(BRANCH_INFO);

  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const activeChallenge = nodes.find((n) => n.id === activeChallengeId) ?? null;
  const challengeSession = useChallengeSession(activeChallenge);

  const handleSelect = (node: SkillNode) => setSelectedId(node.id);

  const toggleBranchSpotlight = (id: Branch) => {
    if (spotlightBranch === id) {
      setSpotlightBranch(null);
      setHighlightedIds(null);
    } else {
      setSpotlightBranch(id);
      setHighlightedIds(new Set(nodes.filter((n) => n.branch === id).map((n) => n.id)));
    }
  };

  // Every image the map could possibly show — root portraits, every node's
  // concept icon, the header isotype — fetched up front and gated behind a
  // splash instead of letting each one pop in individually as the browser
  // gets around to it, which read as the map loading in laggy pieces.
  const imageSrcs = useMemo(() => {
    const set = new Set<string>(['/d8d47.png', '/reto-bloqueado.gif', '/reto-disponible.gif']);
    nodes.forEach((n) => {
      if (n.image) set.add(n.image);
      const iconSrc = ICON_IMAGES[n.icon];
      if (iconSrc) set.add(iconSrc);
    });
    return Array.from(set);
  }, [nodes]);
  const imagesReady = usePreloadImages(imageSrcs);

  // Floors the splash at 2.5s regardless of how fast the images actually
  // load — on a warm cache imagesReady can flip true almost immediately,
  // which reads as a flicker rather than an intentional splash beat.
  const SPLASH_MIN_MS = 2500;
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setMinTimeElapsed(true), SPLASH_MIN_MS);
    return () => clearTimeout(id);
  }, []);
  const dataReady = imagesReady && minTimeElapsed;

  // Once ready, the map mounts immediately (underneath) and the splash
  // cross-fades out on top of it instead of the two hard-swapping — a plain
  // `dataReady ? map : splash` ternary replaces one tree with the other in
  // the same instant, which read as an abrupt cut.
  const [fadeOut, setFadeOut] = useState(false);
  const [splashMounted, setSplashMounted] = useState(true);
  useEffect(() => {
    if (!dataReady) return;
    // One frame late so the splash still paints at opacity:1 first — flip
    // it in the very same tick that mounts it and there's nothing for the
    // CSS transition to animate from.
    const raf = requestAnimationFrame(() => setFadeOut(true));
    const unmountId = setTimeout(() => setSplashMounted(false), 700);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(unmountId);
    };
  }, [dataReady]);

  if (!dataReady) {
    return <TerminalSplash />;
  }

  return (
    <>
      {splashMounted && (
        <div
          className="fixed inset-0 z-50 transition-opacity duration-500 ease-out"
          style={{ opacity: fadeOut ? 0 : 1, pointerEvents: fadeOut ? 'none' : 'auto' }}
        >
          <TerminalSplash />
        </div>
      )}
      <div
        className="relative flex h-screen flex-col overflow-hidden font-terminal"
        style={{ background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' }}
      >
        {/* ── Top bar spans the full width — window chrome + logo on the
            left, status LED on the right ── */}
        <header
          className="relative z-10 flex h-[72px] shrink-0 items-center justify-between border-b px-4"
          style={{ borderColor: '#2A3350', background: FIGMA.base }}
        >
          <div className="flex items-center gap-3">
            <Image src="/logo-pantera-cabeza.png" alt="Pantera" width={63} height={52} className="h-[52px] w-[63px] object-contain" />
            <span
              className="text-[22px] font-bold uppercase leading-none tracking-[0.08em]"
              style={{ color: FIGMA.accent, textShadow: `0 0 10px ${withAlpha(FIGMA.accent, 0.35)}` }}
            >
              U CAN&apos;T HACK ME
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-xl font-bold uppercase leading-none tracking-[0.08em]" style={{ color: '#fff' }}>
              status: <span style={{ color: FIGMA.accent }}>online</span>
            </span>
            {/* Simulated session avatar — initial of the logged-in user,
                falling back to "K" until the auth model carries a name. */}
            <span
              aria-label="Usuario"
              className="flex h-11 w-11 items-center justify-center rounded-full text-2xl font-bold leading-none"
              style={{ background: FIGMA.accent, color: FIGMA.base }}
            >
              {userInitial}
            </span>
          </div>
        </header>

        {/* Everything below the top bar: the icon rail on the left, the
            rest of the screen on the right — the rail only takes the
            leftover height under the header, not the header's own row. */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Slim icon rail — just the two things that live outside this
              standalone screen's own scope (ranking, account settings),
              not a full dashboard nav. */}
          <aside
            className="relative z-20 flex w-[120px] shrink-0 flex-col items-center gap-3 py-4"
            style={{ background: FIGMA.panel }}
          >
            <button
              type="button"
              onClick={() => setView('map')}
              className={SIDEBAR_ITEM}
              style={{ color: view === 'map' ? FIGMA.accent : FIGMA.muted }}
            >
              <Map size={30} />
              retos
            </button>
            <button
              type="button"
              onClick={() => setView('eventos')}
              className={SIDEBAR_ITEM}
              style={{ color: view === 'eventos' ? FIGMA.accent : FIGMA.muted }}
            >
              <Calendar size={30} />
              eventos
            </button>
            <button
              type="button"
              onClick={() => setView('ranking')}
              className={SIDEBAR_ITEM}
              style={{ color: view === 'ranking' ? FIGMA.accent : FIGMA.muted }}
            >
              <Award size={30} />
              ranking
            </button>
            {/* Comunidad / recompensas / ajustes have no screen behind them
                in this standalone view yet — inert, clearly-disabled
                placeholders instead of dead links. */}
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

            {/* Only rendered for real admins — a non-admin never even sees
                this icon, on top of the backend's own RolesGuard rejecting
                the underlying API calls either way. */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={SIDEBAR_ITEM}
                style={{ color: view === 'admin' ? FIGMA.accent : FIGMA.muted }}
              >
                <ShieldCheck size={30} />
                admin
              </button>
            )}
          </aside>

          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <DotMatrixTexture corner="bottom-right" />

      <main className="relative z-10 min-h-0 flex-1 px-4 py-3 sm:px-8">
        <div className="flex h-full w-full flex-col gap-3">
        {view === 'ranking' ? (
          <RankingView />
        ) : view === 'eventos' ? (
          <EventsView />
        ) : view === 'admin' ? (
          isAdmin ? <AdminView /> : null
        ) : (
        <>
          {/* ── Map + selection detail, side by side — or, when a challenge
              is active, the briefing card takes over this exact same slot
              instead of navigating anywhere. ── */}
          <div className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <h1
              className="text-4xl font-bold uppercase leading-none tracking-[0.04em] sm:text-5xl"
              style={{ color: FIGMA.accent, textShadow: `0 0 14px ${withAlpha(FIGMA.accent, 0.35)}` }}
            >
              retos disponibles
            </h1>
            <div className="flex items-center gap-3">
              <SearchFilterBar nodes={nodes} onPickNode={handleSelect} onMatchChange={setHighlightedIds} />
              {/* Map ⇄ grid toggle — same nodes, same detail panel, just a
                  flat scrollable card list instead of the pannable canvas
                  for anyone who'd rather scan a list than navigate a map. */}
              <span className="hidden text-[11px] font-semibold uppercase tracking-wide sm:inline" style={{ color: FIGMA.muted }}>
                cambiar vista: {layoutMode === 'map' ? 'mapa' : 'lista'}
              </span>
              <div
                className="flex shrink-0"
                style={{
                  border: `1.5px solid ${withAlpha(skillTreeTheme.accent, 0.4)}`,
                  boxShadow: `0 0 12px ${withAlpha(skillTreeTheme.accent, 0.25)}`,
                }}
              >
                <button
                  type="button"
                  onClick={() => setLayoutMode('map')}
                  title="vista de mapa"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-terminal lowercase tracking-wide transition-colors"
                  style={{
                    background: layoutMode === 'map' ? withAlpha(skillTreeTheme.accent, 0.18) : 'var(--st-bg-panel)',
                    color: 'var(--st-accent)',
                  }}
                >
                  <Map size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('grid')}
                  title="vista de grilla"
                  className="flex items-center gap-1.5 border-l px-2.5 py-1.5 text-xs font-terminal lowercase tracking-wide transition-colors"
                  style={{
                    borderColor: withAlpha(skillTreeTheme.accent, 0.4),
                    background: layoutMode === 'grid' ? withAlpha(skillTreeTheme.accent, 0.18) : 'var(--st-bg-panel)',
                    color: 'var(--st-accent)',
                  }}
                >
                  <LayoutGrid size={13} />
                </button>
              </div>
            </div>
          </div>

          <div
            className="flex min-h-0 flex-1 flex-col border p-3"
            style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}
          >
            {activeChallenge ? (
              <ChallengeBriefingCard
                node={activeChallenge}
                allNodes={nodes}
                session={challengeSession}
                onBack={() => setActiveChallengeId(null)}
              />
            ) : (
            <>
            <div className="flex min-h-0 flex-1 gap-4">
              <div
                className="relative min-h-0 flex-1 overflow-hidden"
                style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }}
              >
                {layoutMode === 'map' ? (
                  <SkillMapCanvas
                    nodes={nodes}
                    edges={edges}
                    trunkLines={TRUNK_LINES}
                    branches={branches}
                    selectedId={selectedId}
                    onSelect={handleSelect}
                    highlightedIds={highlightedIds}
                  />
                ) : (
                  <SkillGridView nodes={nodes} selectedId={selectedId} highlightedIds={highlightedIds} onSelect={handleSelect} />
                )}
              </div>

              {/* Selection detail — fixed panel, not a floating overlay,
                  so it doesn't cover part of the map when a node is
                  picked. Once a node is selected the border turns gold, as
                  in the "Retos Hover (Mapa)" frame. */}
              <div
                className="hidden w-[29%] min-w-72 max-w-[454px] shrink-0 border transition-colors duration-300 md:block"
                style={{
                  background: FIGMA.panel,
                  borderColor: selected ? FIGMA.gold : 'transparent',
                  boxShadow: selected ? `0 0 14px ${withAlpha(FIGMA.gold, 0.25)}` : undefined,
                }}
              >
                {selected ? (
                  <SkillNodeDetailPanel
                    node={selected}
                    allNodes={nodes}
                    onClose={() => setSelectedId(null)}
                    onStart={(n) => setActiveChallengeId(n.id)}
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
                    {/* Glowing lime reticle with a left arrow — "awaiting
                        target" state from the "Retos (Mapa)" frame. */}
                    <div
                      className="st-arrow-nudge flex h-[76px] w-[76px] items-center justify-center rounded-full"
                      style={{
                        background: withAlpha(FIGMA.accent, 0.12),
                        border: `1.5px solid ${withAlpha(FIGMA.accent, 0.7)}`,
                        boxShadow: `0 0 22px ${withAlpha(FIGMA.accent, 0.35)}`,
                      }}
                    >
                      <ArrowLeft className="h-9 w-9" style={{ color: FIGMA.accent }} strokeWidth={3} aria-hidden="true" />
                    </div>
                    <span
                      className="max-w-[200px] text-sm font-bold uppercase leading-snug tracking-wide"
                      style={{ color: FIGMA.accent }}
                    >
                      selecciona un nodo del mapa
                    </span>
                    <span className="max-w-[210px] text-[11px] leading-relaxed" style={{ color: FIGMA.muted }}>
                      para ver el nivel, la duración y requisitos del reto
                    </span>
                  </div>
                )}
              </div>

            </div>
            </>
            )}
          </div>

          {/* ── One summary card per category — or, with a challenge
              active, this same 3-card row shows that reto's own stats. ──
              Each category card doubles as the branch spotlight toggle that
              the old pill row used to be. */}
          <div className={`grid shrink-0 grid-cols-2 gap-3 ${activeChallenge ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
            {activeChallenge ? (
              <ChallengeStatCards node={activeChallenge} session={challengeSession} />
            ) : (
              <>
                {branches.map((b) => {
                  const branchNodes = nodes.filter((n) => n.branch === b.id);
                  const done = branchNodes.filter((n) => n.status === 'completed').length;
                  const pct = Math.round((done / branchNodes.length) * 100);
                  // Same temperature logic as the nodes: under 60% is just the
                  // category color (dim while it's still early), 60-89% shifts
                  // to amber ("getting close"), 90-100% is the category color
                  // again but at full strength, plus a check once it's done.
                  const barColor = pct >= 90 ? b.color : pct >= 60 ? 'var(--st-color-warning)' : withAlpha(b.color, 0.5);
                  const BranchIcon = BRANCH_ICONS[b.id];
                  const active = spotlightBranch === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleBranchSpotlight(b.id)}
                      className="flex flex-col gap-2 border p-2.5 text-left font-terminal transition-shadow"
                      style={{
                        background: FIGMA.base,
                        borderColor: active ? b.color : FIGMA.edge,
                        boxShadow: active ? `0 0 14px ${withAlpha(b.color, 0.4)}` : undefined,
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide" style={{ color: b.color }}>
                          <BranchIcon size={16} aria-hidden="true" />
                          <Typewriter text={capitalize(b.label)} speedMs={42} />
                        </p>
                        <p className="text-xs font-semibold" style={{ color: '#fff' }}>
                          {b.score}
                        </p>
                      </div>
                      <p className="mt-3 flex items-center gap-1 text-xs" style={{ color: '#fff' }}>
                        <Typewriter text={`${done}/${branchNodes.length} retos`} speedMs={42} showCursor={false} />
                        {pct === 100 && <CheckCircle2 size={12} style={{ color: b.color }} />}
                      </p>
                      {/* Fills in from empty on mount — a bit of motion
                          instead of a static readout. */}
                      <div className="h-2 overflow-hidden rounded-full" style={{ background: '#E5E7EB' }}>
                        <div
                          className="st-progress-fill h-full rounded-full"
                          style={{ background: barColor, width: `${pct}%`, ['--st-progress-target' as string]: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
                {/* Fourth category from the design — no skill-tree branch
                    behind it yet, so it renders empty and inert. */}
                <div
                  className="hidden flex-col gap-2 border p-2.5 font-terminal lg:flex"
                  style={{ background: FIGMA.base, borderColor: FIGMA.edge }}
                >
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide" style={{ color: INJECTION_PLACEHOLDER.color }}>
                      <Syringe size={16} aria-hidden="true" />
                      {capitalize(INJECTION_PLACEHOLDER.label)}
                    </p>
                    <p className="text-xs font-semibold" style={{ color: '#fff' }}>0</p>
                  </div>
                  <p className="mt-3 text-xs" style={{ color: '#fff' }}>0/0 retos</p>
                  <div className="h-2 rounded-full" style={{ background: '#E5E7EB' }} />
                </div>
              </>
            )}
          </div>
        </>
        )}
        </div>
      </main>
          </div>
        </div>
      </div>
    </>
  );
}
