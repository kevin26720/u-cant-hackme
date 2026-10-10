/**
 * Decorative centerpiece for the brand panel — illustrative only (no
 * team-selection flow exists yet). Static, no float/motion — sits fixed
 * in place so the dead-center of the panel isn't just empty space behind
 * the silhouette.
 */
export function TeamChoiceCard({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`flex overflow-hidden rounded-md text-[10px] font-bold uppercase tracking-wide shadow-lg ${className ?? ''}`}
    >
      <span className="bg-white px-2.5 py-1 text-black">Black Team</span>
      <span className="px-2.5 py-1 text-white" style={{ backgroundColor: '#0B1220' }}>Blue Team</span>
    </div>
  );
}
