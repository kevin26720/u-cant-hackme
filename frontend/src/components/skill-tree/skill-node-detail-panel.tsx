import { X, Lock, Play, Smile, Timer, Gift } from 'lucide-react';
import type { SkillNode } from './types';
import { toFlagToken, challengeLevel, challengePoints, challengeDuration, EXTRA_COLOR } from './data';
import { Typewriter } from './typewriter';
import { useAuth } from '@/lib/auth';
import { useHintState } from './use-hint-state';
import { unlockHint } from './unlock-hint';
import { ChestReward } from './chest-reward';

export function SkillNodeDetailPanel({
  node,
  allNodes,
  onClose,
  onStart,
}: {
  node: SkillNode;
  allNodes: SkillNode[];
  onClose: () => void;
  onStart: (node: SkillNode) => void;
}) {
  // Real level, points and duration of the node's lab (resolve-templates.ts / community.ts); the
  // illustrative fallbacks in data.ts only apply while the lab is not loaded.
  const level = challengeLevel(node);
  const duration = challengeDuration(node);
  // Points after the hint penalty for a signed-in user (Phase 8G); the template's points otherwise.
  const { user } = useAuth();
  const hints = useHintState(node.templateId, !!user && node.status !== 'locked');
  const reward = hints.state?.points_now ?? challengePoints(node);
  // Points credited so far on this challenge: 0 until solved, then what it gave (later attempts only add
  // the improvement, so it never passes the challenge's full points).
  const earnedPoints = hints.state?.solved ? hints.state.points_now : node.status === 'completed' ? node.pointsAwarded ?? 0 : 0;

  // Extras are never locked by their old prerequisite: it is only a suggestion, shown while that
  // challenge is still unsolved, and it does not stop the player from trying the extra.
  // Like the tree's own rule, solving ANY of them is enough.
  const prereqs = node.isExtra
    ? node.prerequisiteIds.map((id) => allNodes.find((n) => n.id === id)).filter((n): n is SkillNode => n != null)
    : [];
  const suggested = prereqs.some((n) => n.status === 'completed') ? [] : prereqs;

  return (
    <div key={node.id} data-testid="node-detail-scroll" className="flex h-full min-h-0 flex-col overflow-y-auto p-5 font-terminal [&>*]:shrink-0">
      {/* Every direct child is `shrink-0` (the [&>*] on the root): in a scrolling flex column they would
          otherwise shrink to fit — the terminal (overflow-hidden, so it can go down to 0) was squashed to a few
          pixels on short screens instead of letting the panel scroll. */}
      {/* Terminal window from the "Retos Hover (Mapa)" frame: traffic-light
          dots + close "x" in the title bar, black body with the "$ título"
          prompt and the description underneath. */}
      <div data-testid="node-terminal" className="overflow-hidden border border-white/10 bg-black">
        <div className="flex items-center justify-between px-3 py-3" style={{ background: '#3A3D4A' }}>
          <span className="flex items-center gap-2" aria-hidden="true">
            <span className="h-3 w-3 rounded-full" style={{ background: '#FF5F57' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#FEBC2E' }} />
            <span className="h-3 w-3 rounded-full" style={{ background: '#28C840' }} />
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="cerrar"
            className="shrink-0 text-[11px] leading-none"
            style={{ color: '#9CA3AF' }}
          >
            <X size={12} />
          </button>
        </div>
        <div className="min-h-36 p-3">
          <p className="text-[11px] font-semibold normal-case tracking-wide" style={{ color: node.color }}>
            <span style={{ color: '#9BE801' }}>$ </span>
            <Typewriter text={node.title} speedMs={32} />
          </p>
          <p className="mt-3 text-[11px] leading-relaxed text-white">
            <Typewriter text={node.description} speedMs={15} />
          </p>
          {node.isExtra && (
            <p className="mt-3 text-[10px] tracking-wide" style={{ color: EXTRA_COLOR }}>
              reto extra · desbloqueado con un cofre
            </p>
          )}
          {node.author && (
            <p className="mt-3 text-[10px] tracking-wide" style={{ color: '#9CA3AF' }}>
              reto de la comunidad · por {node.author}
            </p>
          )}
        </div>
      </div>

      {/* Primary action — disabled + relabeled while locked instead of
          just hidden, so the button itself confirms why nothing happens. */}
      <button
        type="button"
        disabled={node.status === 'locked'}
        onClick={() => onStart(node)}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-full py-2 text-xs font-bold tracking-wide transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        style={
          node.status === 'locked'
            ? { background: 'var(--st-locked-fill)', color: 'var(--st-text-secondary)' }
            : { background: '#9BE801', color: '#0C1222' }
        }
      >
        {node.status === 'locked' ? (
          <>
            <Lock size={13} strokeWidth={2.2} />
            Bloqueado
          </>
        ) : (
          <>
            <Play size={13} strokeWidth={2.2} />
            {node.status === 'completed' ? 'Volver a jugar' : 'Intentar'}
          </>
        )}
      </button>

      {/* Reto info — level, duration (the lab's time limit) and reward (its
          flag's points), taken from the node's real template. */}
      <ul className="mt-5 flex flex-col gap-4">
        <li className="flex items-center gap-3 text-sm" style={{ color: '#7B8194' }}>
          <Smile size={26} style={{ color: '#9BE801' }} aria-hidden="true" />
          <span>
            Dificultad: <span className="font-semibold text-white">{level}</span>
          </span>
        </li>
        <li className="flex items-center gap-3 text-sm" style={{ color: '#7B8194' }}>
          <Timer size={26} style={{ color: '#9BE801' }} aria-hidden="true" />
          <span>
            Duración: <span className="font-semibold text-white">{duration}</span>
          </span>
        </li>
        <li className="flex items-center gap-3 text-sm" style={{ color: '#7B8194' }}>
          <Gift size={26} className="shrink-0" style={{ color: '#9BE801' }} aria-hidden="true" />
          <span>
            Recompensa: <span className="font-semibold text-white">{reward} ptos</span>
          </span>
        </li>
        {/* Points credited out of the full points; full score earns a mystery chest (see lib/chest-odds.ts). */}
        <li className="pl-[38px]">
          <ChestReward earned={earnedPoints} max={hints.state?.points ?? challengePoints(node)} />
        </li>
      </ul>

      {node.status === 'completed' && (
        <p className="mt-4 font-mono text-xs" style={{ color: node.color }}>
          $ {toFlagToken(node.title)} --resuelto{node.pointsAwarded != null ? ` (+${node.pointsAwarded} ptos)` : ''}
        </p>
      )}

      {suggested.length > 0 && node.status !== 'locked' && (
        <p
          className="mt-4 border-l-2 pl-2 text-[11px] leading-snug"
          style={{ borderColor: EXTRA_COLOR, color: '#7B8194' }}
          data-testid="extra-suggestion"
        >
          Sugerencia: te conviene resolver antes{' '}
          <span className="font-semibold text-white">{suggested.map((n) => n.title).join(' o ')}</span> para
          entender mejor el contexto. No es obligatorio.
        </p>
      )}

      {node.status === 'locked' && (
        <div
          className="mt-4 flex items-start gap-2 border border-dashed p-2 text-xs"
          style={{ borderColor: 'var(--st-locked-border)', color: 'var(--st-text-secondary)' }}
        >
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>{unlockHint(node, allNodes)}</span>
        </div>
      )}
    </div>
  );
}
