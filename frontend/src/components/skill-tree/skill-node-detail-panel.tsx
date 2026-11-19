import { X, Lock, Play, Smile, Timer, Gift } from 'lucide-react';
import type { SkillNode } from './types';
import { toFlagToken, challengeLevel, REWARD_BY_LEVEL, type ChallengeLevel } from './data';
import { Typewriter } from './typewriter';

const DURATION_BY_LEVEL: Record<ChallengeLevel, string> = {
  'básico': '15 min',
  intermedio: '25 min',
  avanzado: '35 min',
  experto: '50 min',
};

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
  const missing = node.prerequisiteIds
    .map((id) => allNodes.find((n) => n.id === id))
    .filter((n): n is SkillNode => n != null && n.status !== 'completed');
  // Community nodes carry their real level and points (community.ts); the tree's own nodes still
  // derive them from the disc size until Phase 8F.
  const level = node.level ?? challengeLevel(node);
  const duration = DURATION_BY_LEVEL[level];
  const reward = node.points ?? REWARD_BY_LEVEL[level];

  return (
    <div key={node.id} className="flex h-full flex-col overflow-y-auto p-5 font-terminal">
      {/* Terminal window from the "Retos Hover (Mapa)" frame: traffic-light
          dots + close "x" in the title bar, black body with the "$ título"
          prompt and the description underneath. */}
      <div className="overflow-hidden border border-white/10 bg-black">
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
            {node.status === 'in_progress' ? 'Continuar' : 'Intentar'}
          </>
        )}
      </button>

      {/* Reto info — level, duration and reward, derived from the node's own
          size so it stays consistent with how "important" it already reads
          on the map, instead of being a separate value to author per node. */}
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
            Recompensa: <span className="font-semibold text-white">{reward} ptos + cofre misterioso</span>
          </span>
        </li>
      </ul>

      {node.progress && (
        <p className="mt-4 font-mono text-xs" style={{ color: node.color }}>
          $ {toFlagToken(node.title)} --progreso={node.progress.current}/{node.progress.total}
        </p>
      )}

      {node.status === 'locked' && (
        <div
          className="mt-4 flex items-start gap-2 border border-dashed p-2 text-xs"
          style={{ borderColor: 'var(--st-locked-border)', color: 'var(--st-text-secondary)' }}
        >
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>
            {missing.length > 0
              ? `requiere completar: ${missing.map((n) => n.title).join(', ')}.`
              : 'requisito pendiente.'}
          </span>
        </div>
      )}
    </div>
  );
}
