'use client';

import { useEffect, useState } from 'react';
import { Trophy, Shield, ChevronUp, Minus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { withAlpha } from '@/lib/skill-tree-theme';
import { GlowCard } from '@/components/ui/glow-card';
import type { RankingEntry } from '@/lib/types';

const MEDALS = ['🥇', '🥈', '🥉'];

/** Same GlowCard shell the map view uses, so switching tabs never feels like
 *  leaving the app — just the skill-tree screen's own leaderboard. */
export function RankingView() {
  const [ranking, setRanking] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();

  useEffect(() => {
    api.ranking.get().then((data) => {
      setRanking(data);
      setLoading(false);
    });
  }, []);

  const ownIndex = ranking.findIndex((e) => e.userId === user?.id);
  const own = ownIndex >= 0 ? ranking[ownIndex] : null;
  const ownName = own?.email?.split('@')[0] || 'unknown';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      {/* Your own standing — pulled out of the list so it's the first thing
          you see, even when you're ranked far below the visible top slots. */}
      {!loading && own && (
        <GlowCard className="!rounded-none shrink-0 font-terminal">
          <div className="flex items-center gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2"
              style={{
                borderColor: 'var(--st-accent)',
                background: withAlpha('#6dff3c', 0.1),
                boxShadow: '0 0 18px rgba(109,255,60,0.35)',
              }}
            >
              <span className="text-lg font-bold" style={{ color: 'var(--st-accent)' }}>
                {ownName.charAt(0).toUpperCase()}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--st-text-primary)' }}>
                {ownName}
              </p>
              <p className="text-xs italic lowercase" style={{ color: 'var(--st-accent)' }}>
                pantera
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--st-accent)' }}>
                top {ownIndex + 1} general
              </p>
              <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                {own.totalPoints.toLocaleString()} pts · {own.solvedCount} retos
              </p>
            </div>
          </div>
        </GlowCard>
      )}

      <GlowCard className="!rounded-none flex min-h-0 flex-1 flex-col overflow-y-auto font-terminal">
      <div className="mb-4 flex shrink-0 items-center gap-2">
        <Trophy size={18} style={{ color: 'var(--st-accent)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: 'var(--st-text-primary)' }}>
          top operators
        </h2>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-14 animate-pulse" style={{ background: 'var(--st-bg-base)', border: '1px solid var(--st-border)' }} />
          ))}
        </div>
      ) : ranking.length === 0 ? (
        <div className="flex flex-col items-center gap-2 border border-dashed p-16 text-center" style={{ borderColor: 'var(--st-border)' }}>
          <Shield size={32} style={{ color: 'var(--st-text-secondary)', opacity: 0.4 }} />
          <p className="text-xs lowercase tracking-wide" style={{ color: 'var(--st-text-secondary)' }}>
            todavía no hay operadores rankeados. sé el primero en puntuar.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {ranking.map((entry, i) => {
            const isTop3 = i < 3;
            const operatorName = entry.email?.split('@')[0] || 'unknown';
            return (
              <div
                key={entry.userId}
                className="flex items-center gap-4 border px-4 py-3 transition-colors"
                style={{
                  borderColor: isTop3 ? withAlpha('#f59e0b', 0.3) : 'var(--st-border)',
                  background: isTop3 ? withAlpha('#f59e0b', 0.06) : 'var(--st-bg-base)',
                }}
              >
                <div className="w-8 shrink-0 text-center">
                  {isTop3 ? (
                    <span className="text-lg">{MEDALS[i]}</span>
                  ) : (
                    <span className="text-sm font-bold" style={{ color: 'var(--st-text-secondary)' }}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                  )}
                </div>

                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
                  style={{
                    borderColor: isTop3 ? '#f59e0b' : 'var(--st-border)',
                    background: isTop3 ? withAlpha('#f59e0b', 0.1) : 'var(--st-bg-panel)',
                  }}
                >
                  <span className="text-sm font-bold" style={{ color: isTop3 ? '#f59e0b' : 'var(--st-text-secondary)' }}>
                    {operatorName.charAt(0).toUpperCase()}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold lowercase tracking-wide" style={{ color: 'var(--st-text-primary)' }}>
                    {operatorName}
                  </p>
                  <p className="text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                    {entry.solvedCount} retos resueltos
                  </p>
                </div>

                <div className="hidden shrink-0 sm:block">
                  {i === 0 ? (
                    <ChevronUp size={18} style={{ color: 'var(--st-accent)' }} />
                  ) : (
                    <Minus size={18} style={{ color: 'var(--st-text-secondary)', opacity: 0.5 }} />
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <span className="text-sm font-bold tracking-widest" style={{ color: isTop3 ? '#f59e0b' : 'var(--st-text-primary)' }}>
                    {entry.totalPoints.toLocaleString()}
                  </span>
                  <span className="ml-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                    pts
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </GlowCard>
    </div>
  );
}
