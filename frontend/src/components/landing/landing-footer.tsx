import type { LandingCopy } from './content';

export function LandingFooter({ t }: { t: LandingCopy }) {
  return (
    <footer className="border-t border-border py-6">
      <p className="mx-auto max-w-6xl px-6 text-center font-terminal text-xs text-muted-foreground">
        © {new Date().getFullYear()} U can&apos;t hackme · {t.footer} ·{' '}
        <a href="/documentation" className="underline-offset-2 transition-colors hover:text-primary hover:underline">
          {t.navDocs}
        </a>
      </p>
    </footer>
  );
}
