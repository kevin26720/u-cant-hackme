export interface MascotRank {
  stage: 1 | 2 | 3 | 4;
  title: string;
  ringColor: string;
  min: number;
  next: number | null;
}

const RANKS: MascotRank[] = [
  { stage: 1, title: 'INICIADO',      ringColor: '#3f8f5e', min: 0,  next: 3 },
  { stage: 2, title: 'OPERADOR',      ringColor: '#4ade80', min: 3,  next: 8 },
  { stage: 3, title: 'ESPECIALISTA',  ringColor: '#22ffa1', min: 8,  next: 16 },
  { stage: 4, title: 'ROOT LEGEND',   ringColor: '#baffd8', min: 16, next: null },
];

/** Maps solved-challenge count to the mascot's current growth stage/rank. */
export function getMascotRank(solvedCount: number): MascotRank {
  let rank = RANKS[0];
  for (const r of RANKS) {
    if (solvedCount >= r.min) rank = r;
  }
  return rank;
}

const STAGE_STYLE: Record<1 | 2 | 3 | 4, { scale: number; hood: string; stroke: string; eye: string; glow: boolean }> = {
  1: { scale: 0.8,  hood: '#0d2a1c', stroke: '#2c5c3f', eye: '#3fae6a', glow: false },
  2: { scale: 0.9,  hood: '#0f3a24', stroke: '#3f8f5e', eye: '#4ade80', glow: false },
  3: { scale: 1.0,  hood: '#124a2c', stroke: '#4ade80', eye: '#7dffb0', glow: true },
  4: { scale: 1.12, hood: '#155c34', stroke: '#00ff78', eye: '#baffd8', glow: true },
};

interface HackerMascotProps {
  stage: 1 | 2 | 3 | 4;
  className?: string;
  animated?: boolean;
}

/** A hooded hacker bust that visually grows/gains detail with `stage` (1-4). */
export function HackerMascot({ stage, className, animated = true }: HackerMascotProps) {
  const s = STAGE_STYLE[stage];

  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label={`Avatar hacker, rango ${stage} de 4`}
    >
      <g transform={`translate(32,34) scale(${s.scale}) translate(-32,-34)`}>
        {/* Halo — legend stage only */}
        {stage === 4 && (
          <circle
            cx="32" cy="30" r="26"
            fill="none"
            stroke={s.eye}
            strokeWidth="1"
            opacity="0.35"
            className={animated ? 'animate-pulse' : undefined}
          />
        )}

        {/* Shoulder spikes — specialist+ */}
        {stage >= 3 && (
          <>
            <polygon points="10,58 4,50 14,52" fill={s.hood} stroke={s.stroke} strokeWidth="1" />
            <polygon points="54,58 60,50 50,52" fill={s.hood} stroke={s.stroke} strokeWidth="1" />
          </>
        )}

        {/* Shoulders / body */}
        <path
          d="M12,60 C12,46 18,40 32,40 C46,40 52,46 52,60 Z"
          fill={s.hood}
          stroke={s.stroke}
          strokeWidth="1.5"
        />

        {/* Antenna — operator+ */}
        {stage >= 2 && (
          <>
            <line x1="32" y1="6" x2="32" y2="14" stroke={s.stroke} strokeWidth="1.5" />
            <circle cx="32" cy="5" r="2.4" fill={s.eye} opacity={s.glow ? 0.95 : 0.6} />
          </>
        )}

        {/* Hood dome */}
        <path
          d="M32,10 C20,10 14,20 14,30 C14,38 18,42 24,44 L24,36 C24,30 27,26 32,26 C37,26 40,30 40,36 L40,44 C46,42 50,38 50,30 C50,20 44,10 32,10 Z"
          fill={s.hood}
          stroke={s.stroke}
          strokeWidth="1.5"
        />

        {/* Face gap */}
        <ellipse cx="32" cy="30" rx="9" ry="10" fill="#020c07" />

        {/* Eyes */}
        <rect x="26" y="29" width="4" height="3" rx="1" fill={s.eye} style={s.glow ? { filter: `drop-shadow(0 0 3px ${s.eye})` } : undefined} />
        <rect x="34" y="29" width="4" height="3" rx="1" fill={s.eye} style={s.glow ? { filter: `drop-shadow(0 0 3px ${s.eye})` } : undefined} />

        {/* Chest circuit chevron — specialist+ */}
        {stage >= 3 && (
          <path
            d="M22,52 L32,46 L42,52"
            fill="none"
            stroke={s.eye}
            strokeWidth="1.4"
            opacity="0.8"
          />
        )}
      </g>
    </svg>
  );
}
