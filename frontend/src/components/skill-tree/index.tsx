'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import { TutorialHelp } from '@/components/tutorial/tutorial-help';
import { SurveyIntroBanner } from '@/components/survey/survey-intro-banner';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, ArrowLeft, Map, LayoutGrid, Search, Globe, KeyRound, UploadCloud, FolderOpen, Plus, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useReducedMotionPref } from '@/lib/reduced-motion';
import { AdminView } from './admin/admin-view';
import { TerminalSplash } from '@/components/ui/terminal-splash';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';
import { DotMatrixTexture } from '@/components/ui/dot-matrix-texture';
import { usePreloadImages } from '@/hooks/use-preload-images';
import { SkillMapCanvas } from './skill-map-canvas';
import { SkillGridView } from './skill-grid-view';
import { CommunityMapCanvas } from './community-map-canvas';
import { SkillNodeDetailPanel } from './skill-node-detail-panel';
import { SearchFilterBar } from './search-filter-bar';
import { ChallengeBriefingCard, ChallengeStatCards } from './challenge-detail-view';
import { useChallengeSession } from './use-challenge-session';
import { useVpnConnection } from './use-vpn-connection';
import { VpnModal } from './vpn-modal';
import { Typewriter } from './typewriter';
import { useSkillTree } from './use-skill-tree';
import { useCommunityLabs } from './use-community-labs';
import { ChallengeUploadForm } from './challenge-upload-form';
import { MyChallenges } from './my-challenges';
import { ICON_IMAGES } from './skill-node';
import { BRANCH_INFO, EXTRA_COLOR, TRUNK_LINES } from './data';
import { AppHeader, AppSidebar, FIGMA, userShellInfo } from './app-shell';
import type { SkillNode, Branch } from './types';

// Category glyphs from the summary cards in the Figma frames.
const BRANCH_ICONS: Record<Branch, LucideIcon> = {
  forense: Search,
  web: Globe,
  cripto: KeyRound,
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Star Wars Jedi: Fallen Order–style skill tree — one unified constellation
 * map (all categories at once, fanned out from a shared trunk, each with
 * its own accent color) instead of category tabs. Dark navy/gray base;
 * red is reserved for real critical alerts elsewhere in the app, never for
 * progress here. The layout comes from data.ts; each node's status is the
 * signed-in user's real one (Phase 8H, use-skill-tree.ts).
 */
export function SkillTreeScreen() {
  const [ selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<'map' | 'admin'>('map');
  const [layoutMode, setLayoutMode] = useState<'map' | 'grid'>('map');
  const [spotlightBranch, setSpotlightBranch] = useState<Branch | 'extras' | null>(null);
  const { user, loadUser } = useAuth();
  const { isAdmin, userInitial } = userShellInfo(user);
  const router = useRouter();
  useEffect(() => {
    loadUser();
    // "subir mi primer reto" (creator unlock celebration) lands straight on the upload form.
    if (new URLSearchParams(window.location.search).get('subir') === '1') {
      setSource('comunidad');
      setCommunityPanel('upload');
    }
    // A Foro post links here (?reto=<template id>): open the community tab with that challenge selected.
    const reto = new URLSearchParams(window.location.search).get('reto');
    if (reto) {
      setSource('comunidad');
      setPendingReto(reto);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [highlightedIds, setHighlightedIds] = useState<Set<string> | null>(null);
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  // Phase 8H: each node's status is the signed-in user's real one (GET /labs/templates/unlocks).
  const tree = useSkillTree(!!user);
  const { nodes, edges } = tree;
  const branches = Object.values(BRANCH_INFO);

  // "Oficiales" is the skill tree; "Comunidad" the challenges users uploaded (Phase 8E), shown as a
  // grid with the same cards, detail panel and briefing card. Not the /foro route: that one is
  // the posts feed.
  const [source, setSource] = useState<'oficiales' | 'comunidad'>('oficiales');
  // What the community slot shows: the grid, the upload form or the user's own challenges (9B).
  const [communityPanel, setCommunityPanel] = useState<'grid' | 'upload' | 'mine'>('grid');
  const togglePanel = (p: 'upload' | 'mine') => setCommunityPanel((cur) => (cur === p ? 'grid' : p));
  // Community filters come from the same SearchFilterBar as the official tree (category, difficulty).
  const [communityMatch, setCommunityMatch] = useState<Set<string> | null>(null);
  const community = useCommunityLabs(source === 'comunidad' && !!user);
  const [pendingReto, setPendingReto] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingReto || community.loading) return;
    const node = community.nodes.find((n) => n.templateId === pendingReto);
    if (node) setSelectedId(node.id);
    if (node || community.error || community.nodes.length > 0) setPendingReto(null);
  }, [pendingReto, community.nodes, community.loading, community.error]);
  // A solved community challenge reads "completed" too (same unlock list as the tree).
  const communityNodes = useMemo(
    () => community.nodes.map((n) => (tree.byTemplateId.get(n.templateId ?? '')?.solved
      ? { ...n, status: 'completed' as const, pointsAwarded: tree.byTemplateId.get(n.templateId ?? '')?.points_awarded ?? undefined }
      : n)),
    [community.nodes, tree.byTemplateId],
  );
  const communityShown = useMemo(
    () => (communityMatch ? communityNodes.filter((n) => communityMatch.has(n.id)) : communityNodes),
    [communityNodes, communityMatch],
  );
  const allNodes = useMemo(() => [...nodes, ...communityNodes], [nodes, communityNodes]);

  const selected = allNodes.find((n) => n.id === selectedId) ?? null;
  const activeChallenge = allNodes.find((n) => n.id === activeChallengeId) ?? null;

  const switchSource = (next: 'oficiales' | 'comunidad') => {
    setSource(next);
    setSelectedId(null);
    setHighlightedIds(null);
    setCommunityMatch(null);
    setSpotlightBranch(null);
    setCommunityPanel('grid');
  };
  // A correct flag reloads the unlocks: the solved node turns completed and its children open.
  const challengeSession = useChallengeSession(activeChallenge, tree.reload, (templateId) =>
    allNodes.find((n) => n.templateId === templateId)?.title);
  const vpn = useVpnConnection();

  const handleSelect = (node: SkillNode) => setSelectedId(node.id);

  const toggleBranchSpotlight = (id: Branch | 'extras') => {
    if (spotlightBranch === id) {
      setSpotlightBranch(null);
      setHighlightedIds(null);
    } else {
      setSpotlightBranch(id);
      // A branch lights its regular nodes; "extras" lights the owned extra challenges (any branch).
      setHighlightedIds(new Set(nodes.filter((n) => (id === 'extras' ? n.isExtra : n.branch === id && !n.isExtra)).map((n) => n.id)));
    }
  };

  // "Extras" summary: the extra challenges the player owns (a chest gave them) and how many of those are
  // solved. Hidden extras do not count, so it reads 0/0 until the first one is won.
  const ownedExtras = nodes.filter((n) => n.isExtra);
  const extrasDone = ownedExtras.filter((n) => n.status === 'completed');
  const extrasEarned = extrasDone.reduce((sum, n) => sum + (n.pointsAwarded ?? n.points ?? 0), 0);
  const extrasPct = ownedExtras.length > 0 ? Math.round((extrasDone.length / ownedExtras.length) * 100) : 0;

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

  // The splash is a brand beat, not a loading step: it holds for a short floor the first time the map opens in a
  // browser session (so a warm cache does not read as a flicker) and, after that, the map shows as soon as its
  // images are in — /mapa is where every login and reload lands, so a fixed wait there is paid on each visit.
  const SPLASH_MIN_MS = 800;
  const SPLASH_SEEN_KEY = 'uchm:splash-seen';
  // With "menos animaciones" (account or OS, Phase 9B) there is no floor either.
  const reducedMotion = useReducedMotionPref();
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  useEffect(() => {
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(SPLASH_SEEN_KEY) === '1';
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
    } catch {
      /* storage blocked: behave as the first visit */
    }
    if (reducedMotion || seen) {
      setMinTimeElapsed(true);
      return;
    }
    const id = setTimeout(() => setMinTimeElapsed(true), SPLASH_MIN_MS);
    return () => clearTimeout(id);
  }, [reducedMotion]);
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
      <VpnModal
        open={vpn.isVpnModalOpen}
        onClose={vpn.closeVpnModal}
        onDownload={vpn.connectVpn}
        downloading={vpn.downloading}
        downloaded={vpn.downloaded}
        status={vpn.vpnStatus}
        tunnelIp={vpn.tunnelIp}
        error={vpn.error}
      />
      <div
        className="relative flex h-screen flex-col overflow-hidden font-terminal"
        style={{ background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' }}
      >
        <AppHeader userInitial={userInitial} />

        {/* Everything below the top bar: the icon rail on the left, the
            rest of the screen on the right — the rail only takes the
            leftover height under the header, not the header's own row. */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <AppSidebar
            active={view === 'map' ? 'retos' : view}
            isAdmin={isAdmin}
            onNavigate={(key) => {
              // Eventos, ranking, foro, recompensas and ajustes are their own routes; admin
              // stays an in-page view of /mapa.
              if (key === 'eventos') router.push('/eventos');
              else if (key === 'ranking') router.push('/ranking');
              else if (key === 'foro') router.push('/foro');
              else if (key === 'recompensas') router.push('/recompensas');
              else if (key === 'ayuda') router.push('/documentation');
              else if (key === 'ajustes') router.push('/ajustes');
              else setView(key === 'retos' ? 'map' : key);
            }}
          />

          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <DotMatrixTexture corner="bottom-right" />

      <main className="relative z-10 min-h-0 flex-1 px-4 py-3 sm:px-8">
        <div className="flex h-full w-full flex-col gap-3">
        {view === 'admin' ? (
          isAdmin ? <AdminView /> : null
        ) : (
        <>
          {/* ── Map + selection detail, side by side — or, when a challenge
              is active, the briefing card takes over this exact same slot
              instead of navigating anywhere. ── */}
          {/* Title + controls. The title takes the width of its longest text (both texts share one
              grid cell, the inactive one invisible), so the selector and the search bar stay in the
              same place when switching between "oficiales" and "comunidad"; the controls that differ
              go last. */}
          <div className="map-zoom flex shrink-0 flex-col gap-3">
            <SurveyIntroBanner />
            <div className="flex items-center gap-3">
              <ModuleTitle className="grid">
                <span className={`col-start-1 row-start-1 ${source === 'comunidad' ? 'invisible' : ''}`}>retos disponibles</span>
                <span className={`col-start-1 row-start-1 ${source === 'comunidad' ? '' : 'invisible'}`}>retos de la comunidad</span>
              </ModuleTitle>
              <TutorialHelp topics={['retos']} />
            </div>
            {/* Controls row, always below the title: three zones — source toggle (left), search + filter
                (centre), view switch / community actions (right). On wide screens the outer zones share the
                free space equally so the middle one is truly centred; on narrow ones everything wraps. */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              {/* Oficiales ⇄ Comunidad — the skill tree, or the challenges users uploaded. */}
              <div className="flex shrink-0 lg:flex-1">
              <div
                role="tablist"
                aria-label="origen de los retos"
                className="flex shrink-0"
                style={{ border: `1.5px solid ${withAlpha(skillTreeTheme.accent, 0.4)}` }}
              >
                {(['oficiales', 'comunidad'] as const).map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={source === s}
                    onClick={() => switchSource(s)}
                    className={`px-3 py-1.5 text-xs font-terminal lowercase tracking-wide transition-colors ${i ? 'border-l' : ''}`}
                    style={{
                      borderColor: withAlpha(skillTreeTheme.accent, 0.4),
                      background: source === s ? withAlpha(skillTreeTheme.accent, 0.18) : 'var(--st-bg-panel)',
                      color: 'var(--st-accent)',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              </div>
              {/* Same search + filter bar on both tabs (same design, same place); the community one
                  filters the grid by category and difficulty and also searches by author. Keyed by
                  tab so switching clears the other tab's filters. */}
              <div className="flex min-w-0 flex-wrap items-center justify-center gap-3">
              {source === 'comunidad' ? (
                <SearchFilterBar
                  key="comunidad"
                  nodes={communityNodes}
                  onPickNode={handleSelect}
                  onMatchChange={setCommunityMatch}
                  showStatus={false}
                  placeholder="buscar por título o autor..."
                />
              ) : (
                <SearchFilterBar key="oficiales" nodes={nodes} onPickNode={handleSelect} onMatchChange={setHighlightedIds} />
              )}
              </div>
              {/* Right zone: community actions, or the map ⇄ grid switch. */}
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 lg:flex-1">
              {source === 'comunidad' ? (
                user && (
                  <>
                    {/* "subir reto" and, on its right, "mis retos" (9B): same pill; the open one turns
                        outlined and reads "ver retos" to go back to the grid. */}
                    {([
                      { panel: 'upload', label: 'subir reto', Icon: UploadCloud },
                      { panel: 'mine', label: 'mis retos', Icon: FolderOpen },
                    ] as const).map(({ panel, label, Icon }) => {
                      const open = communityPanel === panel;
                      return (
                        <button
                          key={panel}
                          type="button"
                          aria-pressed={open}
                          onClick={() => togglePanel(panel)}
                          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold font-terminal lowercase tracking-wide"
                          style={{ background: open ? 'var(--st-bg-panel)' : 'var(--st-accent)', color: open ? 'var(--st-accent)' : 'var(--st-bg-base)', border: '1.5px solid var(--st-accent)' }}
                        >
                          <Icon size={13} />
                          {open ? 'ver retos' : label}
                        </button>
                      );
                    })}
                  </>
                )
              ) : (
              <>
              {/* Map ⇄ grid toggle — same nodes, same detail panel, just a
                  flat scrollable card list instead of the pannable canvas
                  for anyone who'd rather scan a list than navigate a map. */}
              <span className="hidden text-xs font-semibold uppercase tracking-wide sm:inline" style={{ color: FIGMA.muted }}>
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
              </>
              )}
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
                allNodes={allNodes}
                session={challengeSession}
                vpn={vpn}
                onBack={() => setActiveChallengeId(null)}
              />
            ) : source === 'comunidad' && communityPanel === 'upload' ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-1">
                <ChallengeUploadForm
                  mode="community"
                  onPublished={() => { community.reload(); tree.reload(); }}
                  onShowMine={() => setCommunityPanel('mine')}
                />
              </div>
            ) : source === 'comunidad' && communityPanel === 'mine' ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-1">
                <MyChallenges
                  isAdmin={isAdmin}
                  onChanged={() => { community.reload(); tree.reload(); }}
                  onUpload={() => setCommunityPanel('upload')}
                />
              </div>
            ) : (
            <>
            <div className="flex min-h-0 flex-1 gap-4">
              <div
                className="relative min-h-0 flex-1 overflow-hidden"
                style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }}
              >
                {source === 'comunidad' ? (
                  <CommunityMapCanvas
                    nodes={communityNodes}
                    selectedId={selectedId}
                    highlightedIds={communityMatch ? new Set(communityShown.map((n) => n.id)) : null}
                    onSelect={handleSelect}
                    emptyText={
                      !user
                        ? 'Inicia sesión para ver los retos de la comunidad.'
                        : community.error
                          ? community.error
                          : community.loading
                            ? 'Cargando retos de la comunidad…'
                            : 'Todavía no hay retos de la comunidad: ¡sube el primero!'
                    }
                    noMatchText="Ningún reto coincide con los filtros."
                  />
                ) : layoutMode === 'map' ? (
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
                data-testid="node-detail-slot"
                className="hidden min-h-0 w-[29%] min-w-72 max-w-[calc(454px*var(--map-scale))] shrink-0 overflow-hidden border transition-colors duration-300 md:block"
                style={{
                  background: FIGMA.panel,
                  borderColor: selected ? FIGMA.gold : 'transparent',
                  boxShadow: selected ? `0 0 14px ${withAlpha(FIGMA.gold, 0.25)}` : undefined,
                }}
              >
                <div className="map-zoom-fill">
                {selected ? (
                  <SkillNodeDetailPanel
                    node={selected}
                    allNodes={allNodes}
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
                      {source === 'comunidad' ? 'selecciona un reto' : 'selecciona un nodo del mapa'}
                    </span>
                    <span className="max-w-[210px] text-xs leading-relaxed" style={{ color: FIGMA.muted }}>
                      Para ver el nivel, la duración y requisitos del reto
                    </span>
                  </div>
                )}
                </div>
              </div>

            </div>
            </>
            )}
          </div>

          {/* ── One summary card per category — or, with a challenge
              active, this same 3-card row shows that reto's own stats. ──
              Each category card doubles as the branch spotlight toggle that
              the old pill row used to be. */}
          <div className={`map-zoom grid shrink-0 gap-3 ${activeChallenge ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
            {activeChallenge ? (
              <ChallengeStatCards node={activeChallenge} session={challengeSession} />
            ) : (
              <>
                {branches.map((b) => {
                  // Phase 8H: the user's real progress in the branch — solved nodes over all its nodes,
                  // and the points those solves gave (after the hint penalty).
                  const branchNodes = nodes.filter((n) => n.branch === b.id && !n.isExtra);
                  const solvedNodes = branchNodes.filter((n) => n.status === 'completed');
                  const done = solvedNodes.length;
                  const earned = solvedNodes.reduce((sum, n) => sum + (n.pointsAwarded ?? n.points ?? 0), 0);
                  const pct = branchNodes.length > 0 ? Math.round((done / branchNodes.length) * 100) : 0;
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
                      className="flex flex-col items-stretch gap-2 border p-2.5 text-left font-terminal transition-shadow"
                      style={{
                        background: FIGMA.base,
                        borderColor: active ? b.color : FIGMA.edge,
                        boxShadow: active ? `0 0 14px ${withAlpha(b.color, 0.4)}` : undefined,
                      }}
                    >
                      <div className="flex w-full items-center justify-between">
                        <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide" style={{ color: b.color }}>
                          <BranchIcon size={16} aria-hidden="true" />
                          <Typewriter text={capitalize(b.label)} speedMs={42} />
                        </p>
                        <p className="text-xs font-semibold" style={{ color: '#fff' }} title="puntos ganados en la rama">
                          {earned} pts
                        </p>
                      </div>
                      <p className="mt-3 flex items-center gap-1 text-xs" style={{ color: '#fff' }}>
                        <Typewriter text={`${done}/${branchNodes.length} retos`} speedMs={42} showCursor={false} />
                        {pct === 100 && <CheckCircle2 size={12} style={{ color: b.color }} />}
                      </p>
                      {/* Fills in from empty on mount — a bit of motion
                          instead of a static readout. Keyed by the value: the
                          fill animation (fill-mode both, to a CSS variable)
                          would otherwise keep its first width after a solve. */}
                      <div
                        className="h-2 w-full overflow-hidden rounded-full"
                        style={{ background: '#E5E7EB' }}
                        role="progressbar"
                        aria-label={`progreso en ${b.label}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                      >
                        <div
                          key={pct}
                          className="st-progress-fill h-full rounded-full"
                          style={{ background: barColor, width: `${pct}%`, ['--st-progress-target' as string]: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
                {/* Extras: the secret challenges won from chests, in neon orange. Starts at 0/0. */}
                <button
                  type="button"
                  aria-pressed={spotlightBranch === 'extras'}
                  disabled={ownedExtras.length === 0}
                  onClick={() => toggleBranchSpotlight('extras')}
                  className="flex flex-col items-stretch gap-2 border p-2.5 text-left font-terminal transition-shadow disabled:cursor-default"
                  style={{
                    background: FIGMA.base,
                    borderColor: spotlightBranch === 'extras' ? EXTRA_COLOR : FIGMA.edge,
                    boxShadow: spotlightBranch === 'extras' ? `0 0 14px ${withAlpha(EXTRA_COLOR, 0.4)}` : undefined,
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide" style={{ color: EXTRA_COLOR }}>
                      <Plus size={16} aria-hidden="true" />
                      <Typewriter text="Extras" speedMs={42} />
                    </p>
                    <p className="text-xs font-semibold" style={{ color: '#fff' }} title="puntos ganados en retos extra">
                      {extrasEarned} pts
                    </p>
                  </div>
                  <p className="mt-3 flex items-center gap-1 text-xs" style={{ color: '#fff' }}>
                    <Typewriter text={`${extrasDone.length}/${ownedExtras.length} retos`} speedMs={42} showCursor={false} />
                    {extrasPct === 100 && ownedExtras.length > 0 && <CheckCircle2 size={12} style={{ color: EXTRA_COLOR }} />}
                  </p>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full"
                    style={{ background: '#E5E7EB' }}
                    role="progressbar"
                    aria-label="progreso en extras"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={extrasPct}
                  >
                    <div
                      key={extrasPct}
                      className="st-progress-fill h-full rounded-full"
                      style={{ background: EXTRA_COLOR, width: `${extrasPct}%`, ['--st-progress-target' as string]: `${extrasPct}%` }}
                    />
                  </div>
                </button>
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
