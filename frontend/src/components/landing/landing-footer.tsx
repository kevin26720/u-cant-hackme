import type { LandingCopy } from './content';
import { BRAND_NAME } from '@/lib/brand';
import { ContactUs } from '@/components/support/contact-us';

export function LandingFooter({ t }: { t: LandingCopy }) {
  return (
    <footer className="border-t border-border py-6">
      <p className="mx-auto max-w-6xl px-6 text-center font-terminal text-xs text-muted-foreground">
        © {new Date().getFullYear()} {BRAND_NAME} · {t.footer} ·{' '}
        <a href="/documentation" className="underline-offset-2 transition-colors hover:text-primary hover:underline">
          {t.navDocs}
        </a>{' '}
        ·{' '}
        <ContactUs className="underline-offset-2 transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {t.contact}
        </ContactUs>
      </p>
    </footer>
  );
}
