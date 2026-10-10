// A fixed (not random-per-render) scatter of dots that reads as the
// silhouette's particle tail dissipating further into an otherwise-empty
// corner. Hand-placed rather than Math.random() so it's stable across
// server/client renders and doesn't need any JS at all.
const DOTS: { x: number; y: number; size: number; opacity: number; delay: number; duration: number }[] = [
  { x: 4, y: 10, size: 2.5, opacity: 0.55, delay: 0, duration: 2.6 },
  { x: 18, y: 4, size: 2, opacity: 0.4, delay: 0.4, duration: 3.1 },
  { x: 30, y: 16, size: 1.5, opacity: 0.35, delay: 0.9, duration: 2.4 },
  { x: 12, y: 26, size: 1.5, opacity: 0.3, delay: 1.3, duration: 2.9 },
  { x: 45, y: 8, size: 1.5, opacity: 0.3, delay: 0.2, duration: 3.4 },
  { x: 55, y: 22, size: 1, opacity: 0.25, delay: 1.6, duration: 2.7 },
  { x: 38, y: 32, size: 1, opacity: 0.22, delay: 0.7, duration: 3.6 },
  { x: 68, y: 14, size: 1, opacity: 0.2, delay: 2.1, duration: 3.0 },
  { x: 62, y: 40, size: 1, opacity: 0.18, delay: 0.5, duration: 3.8 },
  { x: 80, y: 28, size: 1, opacity: 0.15, delay: 1.9, duration: 3.2 },
  { x: 25, y: 44, size: 1, opacity: 0.2, delay: 1.1, duration: 2.8 },
  { x: 90, y: 46, size: 1, opacity: 0.12, delay: 2.4, duration: 3.5 },
  { x: 8, y: 40, size: 1, opacity: 0.18, delay: 0.3, duration: 3.3 },
  { x: 72, y: 52, size: 1, opacity: 0.1, delay: 1.5, duration: 4.0 },
];

/**
 * Extends the source image's particle tail toward an otherwise-dead
 * corner — not a new effect, just a few more of the same dots, thinning
 * out and dimming the further they drift from the silhouette.
 */
export function CornerParticles({ className, color }: { className?: string; color: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {DOTS.map((d, i) => (
        <span
          key={i}
          className="absolute animate-pulse rounded-full"
          style={{
            left: `${d.x}%`,
            top: `${d.y}%`,
            width: d.size,
            height: d.size,
            opacity: d.opacity,
            backgroundColor: color,
            animationDelay: `${d.delay}s`,
            animationDuration: `${d.duration}s`,
          }}
        />
      ))}
    </div>
  );
}
