import { MONO_BOLD } from './events-data';

/** "PROGRESO" label, percentage on the right and a pill track that fills with
 *  the light-blue (#00abdd) bar up to `value` (0–100). */
export function ProgressBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div className="shrink-0">
      <div className="flex items-end justify-between">
        <span
          className="text-[clamp(24px,2.7vw,52px)] leading-none text-white"
          style={{ ...MONO_BOLD, textShadow: '0 2px 10px #0147AD' }}
        >
          PROGRESO
        </span>
        <span
          className="text-[clamp(18px,2.1vw,40px)] leading-none text-white"
          style={{ ...MONO_BOLD, textShadow: '0 2px 4px rgba(0,171,221,0.5)' }}
        >
          {pct}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Progreso del evento"
        className="mt-[clamp(6px,0.9vh,12px)] h-[clamp(13px,2.1vh,24px)] w-full overflow-hidden rounded-full"
        style={{ background: '#F1F5F9' }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${pct}%`, background: '#00ABDD', boxShadow: '0 4px 4px 0 rgba(0,171,221,0.25)' }}
        />
      </div>
    </div>
  );
}
