import { cn } from '@/lib/utils';

/**
 * The dark panel/card chrome from the terminal-hacker design system: flat
 * dark background, a subtle 1px border, moderate corner radius. No glow —
 * glow is reserved for active-state elements (a lit node, the status LED),
 * never the general panel chrome, per the "quiet operator console" brief.
 */
export function GlowCard({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn('rounded-[var(--st-radius-card)] border p-4 sm:p-6', className)}
      style={{
        background: 'var(--st-bg-panel)',
        borderColor: 'var(--st-border)',
      }}
    >
      {children}
    </div>
  );
}
