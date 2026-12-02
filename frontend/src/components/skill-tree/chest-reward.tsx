/**
 * Progress towards the challenge's full points (hints lower them) and the mystery chest that full
 * score earns. The bar is `earned / max`: while unsolved, `earned` is what solving it now would give
 * (after the hint penalty); once solved, what it gave. Full points = 100 % = the chest is earned.
 */
export function ChestReward({ earned, max }: { earned: number; max: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (earned / max) * 100)) : 0;

  return (
    <div className="mt-1 w-full space-y-1.5" data-testid="chest-reward">
      <div
        className="h-2 w-full overflow-hidden rounded-full"
        style={{ background: '#2A3350' }}
        role="progressbar"
        aria-label="puntaje del reto"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={earned}
      >
        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: '#9BE801' }} />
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
