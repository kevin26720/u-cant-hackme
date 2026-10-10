import { X, Lock, Clock, Gauge, Play } from 'lucide-react';
import type { SkillNode } from './types';
import { toFlagToken, challengeLevel, type ChallengeLevel } from './data';
import { Typewriter } from './typewriter';
import { withAlpha } from '@/lib/skill-tree-theme';

// Console chrome (border, ASCII corners, title bar) reads as a neutral
// off-white terminal frame — not tinted green like the accent color, which
// looked too matrix-y for the window frame itself.
const CONSOLE_CHROME = '#e5e9f0';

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
  const level = challengeLevel(node);
  const duration = DURATION_BY_LEVEL[level];

  return (
    // Keyed by node id so switching selection remounts everything below —
    // the typewriter effect restarts from zero for the newly picked node
    // instead of jumping straight to its final text.
    <div key={node.id} className="h-full overflow-y-auto p-4 font-terminal">
      {/* Same vintage bash/xterm chrome as the login screen's terminal
          ticker — ASCII box-drawing corners, a real "bash — user@host: ~"
          title, a faint scanline texture, an actual shell prompt — instead
          of the generic macOS three-dot window this used to borrow. */}
      <div className="relative border bg-black" style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.4) }}>
        <span aria-hidden="true" className="absolute -top-[10px] -left-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┌</span>
        <span aria-hidden="true" className="absolute -top-[10px] -right-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┐</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -left-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>└</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -right-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┘</span>

        {/* Faint scanlines — texture, not glow. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, #fff 0px, #fff 1px, transparent 1px, transparent 3px)',
          }}
        />

        <div
          className="relative flex items-center justify-between border-b px-4 py-1.5 text-[10px] uppercase tracking-widest"
          style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.25), color: withAlpha(CONSOLE_CHROME, 0.7) }}
        >
          <span>bash — root@cibersistema: ~</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="cerrar"
            className="shrink-0 normal-case tracking-normal"
            style={{ color: withAlpha(CONSOLE_CHROME, 0.7) }}
          >
            <X size={12} />
          </button>
        </div>
        <div className="relative p-3">
          <p className="text-sm font-semibold normal-case tracking-wide" style={{ color: node.color }}>
            <span style={{ color: 'var(--st-accent)' }}>root@cibersistema:~# </span>
            <Typewriter text={node.title} speedMs={32} />
          </p>
          <p className="mt-2 text-xs leading-relaxed" style={{ color: '#8fb98f' }}>
            <Typewriter text={node.description} speedMs={15} />
          </p>
        </div>
      </div>

      {/* Feedback strip, right under the console — a different animated gif
          per state (locked vs actually playable). Both files are cropped to
          the exact same 698×133 box so the panel doesn't jump in height
          switching between them. */}
      <img
        src={node.status === 'locked' ? '/reto-bloqueado.gif' : '/reto-disponible.gif'}
        alt=""
        aria-hidden="true"
        className="mt-3 block h-auto w-full opacity-80"
      />

      {/* Primary action — disabled + relabeled while locked instead of
          just hidden, so the button itself confirms why nothing happens. */}
      <button
        type="button"
        disabled={node.status === 'locked'}
        onClick={() => onStart(node)}
        className="mt-3 flex w-full items-center justify-center gap-2 py-2 text-xs font-semibold lowercase tracking-wide transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        style={
          node.status === 'locked'
            ? { background: 'var(--st-locked-fill)', color: 'var(--st-text-secondary)' }
            : { background: node.color, color: 'var(--st-bg-base)' }
        }
      >
        {node.status === 'locked' ? (
          <>
            <Lock size={13} strokeWidth={2.2} />
            bloqueado
          </>
        ) : (
          <>
            <Play size={13} strokeWidth={2.2} fill="currentColor" />
            {node.status === 'completed' ? 'repasar reto' : node.status === 'in_progress' ? 'continuar reto' : 'empezar reto'}
          </>
        )}
      </button>

      {/* Reto info — level and duration, derived from the node's own size
          so it stays consistent with how "important" it already reads on
          the map, instead of being a separate value to author per node. */}
      <div className="mt-3 flex items-center gap-4 border-t pt-3" style={{ borderColor: 'var(--st-border)' }}>
        <span className="flex items-center gap-1.5 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          <Gauge size={13} style={{ color: node.color }} />
          nivel: <span style={{ color: 'var(--st-text-primary)' }}>{level}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
          <Clock size={13} style={{ color: node.color }} />
          duración: <span style={{ color: 'var(--st-text-primary)' }}>{duration}</span>
        </span>
      </div>

      {node.progress && (
        <p className="mt-2 font-mono text-xs" style={{ color: node.color }}>
          $ {toFlagToken(node.title)} --progreso={node.progress.current}/{node.progress.total}
        </p>
      )}

      {node.status === 'locked' && (
        <div
          className="mt-3 flex items-start gap-2 border border-dashed p-2 text-xs"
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
