'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import { TutorialHelp } from '@/components/tutorial/tutorial-help';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { RankingPodium } from './ranking-podium';
import { RankingRow } from './ranking-row';
import { MONO_BOLD, RANKING_SIZE, cq, fs } from './ranking-data';
import { useRanking } from './use-ranking';
import { ReportButton } from '@/components/support/report-button';

/** /ranking — "Ranking" frame of PROTOTIPOS DE BAJA FIDELIDAD. Standalone like
 *  /mapa. The board is the real one of the month (GET /ranking, useRanking), ordered by the points earned
 *  this month, with what each player wears (avatar, estandarte, apodo). */
export function RankingScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const navigate = useShellNavigate('ranking');

  // One slot per place: the player holding that rank, or null while it's vacant.
  // Matching by `rank` means every place that isn't filled stays an empty slot.
  const { players, mine, loading, error } = useRanking();
  const places = Array.from({ length: RANKING_SIZE }, (_, i) => players.find((p) => p.rank === i + 1) ?? null);

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="ranking" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          <div className="flex items-end justify-between gap-4">
            <div className="flex min-w-0 items-center gap-[0.8vw]">
              <ModuleTitle>
                TOP GLOBALES
              </ModuleTitle>
              <TutorialHelp topics={['ranking', 'puntos']} />
            </div>
            <ReportButton scaled className="mb-2 shrink-0" context={{ module: 'ranking', moduleLabel: 'Ranking' }} />
          </div>

          {loading && (
            <p role="status" data-testid="ranking-loading" className="mt-1 text-sm" style={{ ...MONO_BOLD, color: '#C8CBD3' }}>
              Cargando el ranking…
            </p>
          )}
          {error && (
            <p role="alert" className="mt-1 text-sm" style={{ ...MONO_BOLD, color: '#ff6b6b' }}>
              No se pudo cargar el ranking.
            </p>
          )}

          {/* Below ~820px the layout stops shrinking and scrolls sideways
              instead of squashing the podium. */}
          <div className="overflow-x-auto">
            <div className="mx-auto min-w-[820px] max-w-[2000px] [container-type:inline-size]">
              <RankingPodium top3={places.slice(0, 3)} />

              <ol className="flex flex-col" style={{ rowGap: cq(16) }} aria-label="Top 10">
                {places.map((player, i) => (
                  <RankingRow key={i + 1} rank={i + 1} player={player} />
                ))}
              </ol>

              {/* A player outside the top 10 still sees where they stand: their own row under the last place,
                  with the same card, artwork and order as everyone else. */}
              {mine && (
                <section aria-label="Tu posición" data-testid="ranking-mine" style={{ marginTop: cq(24) }}>
                  <p
                    className="text-center uppercase tracking-[0.3em] text-white/70"
                    style={{ ...MONO_BOLD, fontSize: fs(28), marginBottom: cq(16) }}
                  >
                    · · · tu posición · · ·
                  </p>
                  <ol className="flex flex-col">
                    <RankingRow rank={mine.rank} player={mine} />
                  </ol>
                </section>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
