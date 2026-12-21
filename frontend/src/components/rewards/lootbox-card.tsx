/* eslint-disable @next/next/no-img-element */
import { MONO_BOLD, TEXT_64, type LootboxDef } from './rewards-data';

const ACTION_BUTTON =
  'flex h-[clamp(52px,3.1vw,68px)] w-full items-center justify-center rounded-full bg-[#9BE801] text-[clamp(24px,1.45vw,30px)] text-[#0C1222] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40';

/** One lootbox: artwork with the accumulated counter on its top-right corner
 *  and the three stacked neon-green actions underneath. */
export function LootboxCard({
  box,
  count,
  points,
  cost,
  disabled = false,
  onOpen,
  onOpenAll,
  onRedeem,
}: {
  box: LootboxDef;
  count: number;
  points: number;
  /** Points one redemption costs (the server's price). */
  cost: number;
  /** An action is in flight, or nobody is signed in. */
  disabled?: boolean;
  onOpen: () => void;
  onOpenAll: () => void;
  onRedeem: () => void;
}) {
  const hasBoxes = count > 0;
  const canRedeem = points >= cost;
  // Why a button is dimmed, in words (a dimmed button alone does not say it). Nothing is said while an action is in flight.
  const reasons = disabled ? [] : [!hasBoxes && 'No tienes cajas para abrir.', !canRedeem && `Te faltan ${cost - points} pts para canjear.`].filter(Boolean);

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center">
      <div className="relative w-full max-w-[700px]">
        <img src={box.imageUrl} alt={box.label} className="block h-auto w-full" />
        <span
          aria-label={`${count} cajas acumuladas`}
          className={`absolute right-[4%] top-0 text-white ${TEXT_64}`}
          style={{ ...MONO_BOLD, textShadow: '0 2px 26px #00ABDD' }}
        >
          #{count}
        </span>
      </div>

      <div className="mt-[clamp(8px,1.4vw,26px)] flex w-[61%] min-w-[150px] flex-col gap-[clamp(8px,1.4vw,26px)]">
        <button type="button" onClick={onOpen} disabled={disabled || !hasBoxes} className={ACTION_BUTTON} style={MONO_BOLD}>
          ABRIR
        </button>
        <button type="button" onClick={onOpenAll} disabled={disabled || !hasBoxes} className={ACTION_BUTTON} style={MONO_BOLD}>
          ABRIR TODOS
        </button>
        <button type="button" onClick={onRedeem} disabled={disabled || !canRedeem} className={ACTION_BUTTON} style={MONO_BOLD}>
          CANJEAR: {cost} PTS
        </button>
        {reasons.length > 0 && (
          <p data-testid={`lootbox-reason-${box.kind}`} className="text-center text-[clamp(14px,0.9vw,18px)] text-white/70">
            {reasons.join(' ')}
          </p>
        )}
      </div>
    </div>
  );
}
