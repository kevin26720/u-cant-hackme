'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, ArrowLeft, Trophy, Settings, Map, Calendar, ShieldCheck, LayoutGrid } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { AdminView } from './admin/admin-view';
import { GlowCard } from '@/components/ui/glow-card';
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

// Same portrait each branch's trunk-root node uses (see data.ts).
const BRANCH_IMAGES: Record<string, string> = {
  forense: '/forense.png',
  web: '/web.png',
  cripto: '/cripto.png',
};

/**
 * Star Wars Jedi: Fallen Order–style skill tree — one unified constellation
 * map (all categories at once, fanned out from a shared trunk, each with
 * its own accent color) instead of category tabs. Dark navy/gray base;
 * red is reserved for real critical alerts elsewhere in the app, never for
 * progress here. Runs on local fixture data (see data.ts) since there's no
 * backend skill-tree model yet.
 */
export function SkillTreeScreen() {
  const [ selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<'map' | 'ranking' | 'eventos' | 'admin'>('map');
  const [layoutMode, setLayoutMode] = useState<'map' | 'grid'>('map');
  const [spotlightBranch, setSpotlightBranch] = useState<Branch | null>(null);
  const { user, loadUser } = useAuth();
  const isAdmin = user?.role === 'admin';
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
          className="relative z-10 flex shrink-0 items-center justify-between border-b px-6 py-3"
          style={{ borderColor: 'var(--st-border)' }}
        >
          <div className="flex items-center gap-3">
            <Image src="/d8d47.png" alt="Pantera" width={20} height={20} className="h-5 w-5 object-contain" />
            <span className="text-sm font-semibold uppercase tracking-[0.24em]" style={{ color: 'var(--st-accent)' }}>
              U CAN&apos;T HACK ME
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="st-led-pulse h-2 w-2 rounded-full" style={{ background: 'var(--st-accent)' }} aria-hidden="true" />
            <span className="text-xs font-medium uppercase tracking-[0.15em]" style={{ color: 'var(--st-text-secondary)' }}>
              status: <span style={{ color: 'var(--st-accent)' }}>online</span>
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
            className="relative z-20 flex w-24 shrink-0 flex-col items-center gap-3 border-r py-5"
            style={{ borderColor: 'var(--st-border)', background: 'rgba(255,255,255,0.02)' }}
          >
            <button
              type="button"
              onClick={() => setView('map')}
              className="flex flex-col items-center gap-1 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wide transition-colors hover:bg-white/5"
              style={{ color: view === 'map' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
            >
              <Map size={22} />
              mapa
            </button>
            <button
              type="button"
              onClick={() => setView('eventos')}
              className="flex flex-col items-center gap-1 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wide transition-colors hover:bg-white/5"
              style={{ color: view === 'eventos' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
            >
              <Calendar size={22} />
              eventos
            </button>
            <button
              type="button"
              onClick={() => setView('ranking')}
              className="flex flex-col items-center gap-1 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wide transition-colors hover:bg-white/5"
              style={{ color: view === 'ranking' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
            >
              <Trophy size={22} />
              ranking
            </button>
            {/* No settings page exists yet for this standalone screen — an
                inert, clearly-disabled placeholder instead of a dead link. */}
            <button
              type="button"
              disabled
              title="Próximamente"
              className="flex cursor-not-allowed flex-col items-center gap-1 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wide opacity-40"
              style={{ color: 'var(--st-text-secondary)' }}
            >
              <Settings size={22} />
              ajustes
            </button>

            {/* Only rendered for real admins — a non-admin never even sees
                this icon, on top of the backend's own RolesGuard rejecting
                the underlying API calls either way. */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className="mt-auto flex flex-col items-center gap-1 rounded-lg px-3 py-2 text-[10px] uppercase tracking-wide transition-colors hover:bg-white/5"
                style={{ color: view === 'admin' ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}
              >
                <ShieldCheck size={22} />
                admin
              </button>
            )}
          </aside>

          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <DotMatrixTexture corner="bottom-right" />

      <main className="relative z-10 min-h-0 flex-1 px-4 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex h-full max-w-6xl flex-col gap-4">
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
          <GlowCard className="!rounded-none flex min-h-0 flex-1 flex-col">
            {activeChallenge ? (
              <ChallengeBriefingCard
                node={activeChallenge}
                allNodes={nodes}
                session={challengeSession}
                onBack={() => setActiveChallengeId(null)}
              />
            ) : (
            <>
            {/* Branch tabs — big filled pills (every inactive tab shares the
                same bright accent fill; only the selected one flips to a
                dark navy chip) instead of a passive color-coded legend.
                Clicking one spotlights that branch's nodes on the map/grid,
                same highlight channel the search bar drives. Search +
                filter share this row, over on the right. */}
            <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                {branches.map((b) => {
                  const active = spotlightBranch === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => toggleBranchSpotlight(b.id)}
                      className="rounded-full px-4 py-1.5 font-terminal text-xs font-bold uppercase tracking-wide transition-all duration-200"
                      style={{
                        color: active ? 'var(--st-accent)' : skillTreeTheme.bgBase,
                        background: active ? 'var(--st-bg-panel)' : 'var(--st-accent)',
                        border: `1.5px solid ${active ? 'var(--st-accent)' : 'transparent'}`,
                        boxShadow: active ? `0 0 14px ${withAlpha(skillTreeTheme.accent, 0.4)}` : `0 0 10px ${withAlpha(skillTreeTheme.accent, 0.35)}`,
                      }}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <SearchFilterBar nodes={nodes} onPickNode={handleSelect} onMatchChange={setHighlightedIds} />
                {/* Map ⇄ grid toggle — same nodes, same detail panel, just a
                    flat scrollable card list instead of the pannable canvas
                    for anyone who'd rather scan a list than navigate a map. */}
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
                  picked. Border/glow pick up the selected node's own
                  branch color, so the panel visibly belongs to it instead
                  of reading as a neutral box next to the map. */}
              <div
                className="hidden w-72 shrink-0 border transition-shadow duration-300 md:block"
                style={{
                  background: 'var(--st-bg-panel)',
                  borderColor: selected ? withAlpha(selected.color, 0.5) : 'var(--st-border)',
                  boxShadow: selected ? `0 0 24px ${withAlpha(selected.color, 0.25)}` : undefined,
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
                  <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
                    {/* A glowing HUD reticle instead of a bare gray arrow —
                        reads as an active "awaiting target" console state,
                        not just idle placeholder text. */}
                    <div
                      className="st-arrow-nudge flex h-16 w-16 items-center justify-center rounded-full"
                      style={{
                        background: withAlpha(skillTreeTheme.accent, 0.1),
                        border: `1.5px solid ${withAlpha(skillTreeTheme.accent, 0.6)}`,
                        boxShadow: `0 0 22px ${withAlpha(skillTreeTheme.accent, 0.35)}`,
                      }}
                    >
                      <ArrowLeft className="h-7 w-7" style={{ color: 'var(--st-accent)' }} aria-hidden="true" />
                    </div>
                    <span
                      className="text-sm font-semibold uppercase tracking-[0.18em]"
                      style={{ color: 'var(--st-accent)', textShadow: `0 0 12px ${withAlpha(skillTreeTheme.accent, 0.5)}` }}
                    >
                      seleccioná un nodo del mapa
                    </span>
                    <span className="max-w-[190px] text-xs lowercase leading-relaxed" style={{ color: 'var(--st-text-secondary)' }}>
                      para ver nivel, duración y requisitos del reto
                    </span>
                  </div>
                )}
              </div>

            </div>
            </>
            )}
          </GlowCard>

          {/* ── One summary card per category — or, with a challenge
              active, this same 3-card row shows that reto's own stats. ── */}
          <div className="grid shrink-0 grid-cols-3 gap-4">
            {activeChallenge ? (
              <ChallengeStatCards node={activeChallenge} session={challengeSession} />
            ) : branches.map((b) => {
              const branchNodes = nodes.filter((n) => n.branch === b.id);
              const done = branchNodes.filter((n) => n.status === 'completed').length;
              const pct = Math.round((done / branchNodes.length) * 100);
              // Same temperature logic as the nodes: under 60% is just the
              // category color (dim while it's still early), 60-89% shifts
              // to amber ("getting close"), 90-100% is the category color
              // again but at full strength, plus a check once it's done.
              const barColor = pct >= 90 ? b.color : pct >= 60 ? 'var(--st-color-warning)' : withAlpha(b.color, 0.5);
              return (
                <GlowCard key={b.id} className="!rounded-none !p-3 font-terminal">
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-sm font-semibold lowercase tracking-[0.15em]" style={{ color: b.color }}>
                      {/* Same root-portrait artwork as the trunk node itself
                          — no circle, no fill, just the transparent PNG —
                          instead of a plain color dot standing in for it.
                          A colored glow stands in for actually recoloring
                          the raster artwork, which a CSS filter can't do
                          cleanly for an arbitrary hue. */}
                      <img
                        src={BRANCH_IMAGES[b.id]}
                        alt=""
                        aria-hidden="true"
                        className="h-5 w-5 object-contain"
                        style={{ filter: `drop-shadow(0 0 3px ${withAlpha(b.color, 0.9)})` }}
                      />
                      <Typewriter text={b.label} speedMs={42} />
                    </p>
                    <p className="text-lg font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                      {b.score}
                    </p>
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs" style={{ color: 'var(--st-text-primary)' }}>
                    <Typewriter text={`${done}/${branchNodes.length} nodos`} speedMs={42} showCursor={false} />
                    {pct === 100 && <CheckCircle2 size={12} style={{ color: b.color }} />}
                  </p>
                  {/* Fills in from empty on mount — a bit of motion
                      instead of a static readout. */}
                  <div className="mt-2 h-1 overflow-hidden" style={{ background: 'var(--st-border)' }}>
                    <div
                      className="st-progress-fill h-full"
                      style={{ background: barColor, width: `${pct}%`, ['--st-progress-target' as string]: `${pct}%` }}
                    />
                  </div>
                </GlowCard>
              );
            })}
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
