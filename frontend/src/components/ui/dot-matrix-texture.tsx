/**
 * Generative dot-matrix brand texture — a tiled grid of small accent-colored
 * dots, pinned to one corner and radially masked so it fades toward the
 * center instead of ending in a hard edge. Pure CSS (no canvas/JS), so it's
 * cheap enough to drop on any screen without competing with real content —
 * capped at 12% opacity per the design brief.
 */
export function DotMatrixTexture({
  corner = 'bottom-right',
  className = '',
}: {
  corner?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  className?: string;
}) {
  const cornerClass = {
    'top-left': 'left-0 top-0',
    'top-right': 'right-0 top-0',
    'bottom-left': 'left-0 bottom-0',
    'bottom-right': 'right-0 bottom-0',
  }[corner];

  const maskOrigin = {
    'top-left': '0% 0%',
    'top-right': '100% 0%',
    'bottom-left': '0% 100%',
    'bottom-right': '100% 100%',
  }[corner];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute h-[60vmin] w-[60vmin] ${cornerClass} ${className}`}
      style={{
        opacity: 0.12,
        backgroundImage: 'radial-gradient(var(--st-accent) 1px, transparent 1.5px)',
        backgroundSize: '14px 14px',
        maskImage: `radial-gradient(circle at ${maskOrigin}, black 0%, transparent 70%)`,
        WebkitMaskImage: `radial-gradient(circle at ${maskOrigin}, black 0%, transparent 70%)`,
      }}
    />
  );
}
