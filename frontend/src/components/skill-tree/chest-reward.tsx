/**
 * Progress towards the challenge's full points and the mystery chest that full score earns. `earned` is
 * what the player has been credited on this challenge (0 until solved; never more than `max`, since a
 * replay only adds the improvement); `max` is what the challenge gives with no hint. Full = chest.
 */
export function ChestReward({ earned, max }: { earned: number; max: number }) {
  const shown = Math.max(0, Math.min(earned, max));
  const pct = max > 0 ? (shown / max) * 100 : 0;

  return (
    <div className="mt-1 w-full space-y-1.5" data-testid="chest-reward">
      <div className="flex items-center gap-3">
        <div
          className="h-2 min-w-0 flex-1 overflow-hidden rounded-full"
          style={{ background: '#2A3350' }}
          role="progressbar"
          aria-label="puntaje del reto"
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={shown}
        >
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: '#9BE801' }} />
        </div>
        <span className="shrink-0 text-xs font-semibold tabular-nums text-white" data-testid="chest-reward-count">
          {shown}/{max}
        </span>
      </div>
      <p className="text-sm font-semibold" style={{ color: '#9BE801' }}>
        cofre misterioso
      </p>
      <p className="text-[11px] leading-snug" style={{ color: '#7B8194' }}>
        Alcanza el puntaje completo para recibir un cofre misterioso
      </p>
    </div>
  );
}
