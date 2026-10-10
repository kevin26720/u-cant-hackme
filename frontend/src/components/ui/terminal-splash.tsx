import { PantherDisintegrate } from '@/components/panther-disintegrate';

/**
 * Full-screen terminal-style splash — shared by the /mapa route's
 * App Router `loading.tsx` (covers the JS-chunk gap) and by
 * SkillTreeScreen's own image-preload gate (covers the "icons popping in
 * one by one" gap once the JS has already loaded). Same look either way,
 * so there's no visual seam between the two. Uses the same particle
 * disintegrate/reform panther as the login screen instead of a static logo.
 */
export function TerminalSplash({ label = 'cargando' }: { label?: string }) {
  return (
    <div
      className="flex h-screen w-screen flex-col items-center justify-center gap-4 font-terminal"
      style={{ background: '#0B1220' }}
    >
      <div className="h-40 w-40">
        <PantherDisintegrate src="/d8d47.png" />
      </div>
      <p className="text-xs uppercase tracking-[0.2em]" style={{ color: '#6dff3c' }}>
        <span style={{ color: '#8b93a1' }}>$</span> {label}
        <span className="term-cursor" style={{ background: '#6dff3c' }} />
      </p>
    </div>
  );
}
