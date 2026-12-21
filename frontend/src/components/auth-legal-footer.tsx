import { LegalLinks } from '@/components/auth/legal-links';

export function AuthLegalFooter() {
  return (
    <LegalLinks
      className="mt-8 flex items-center justify-center gap-4 text-xs text-muted-foreground"
      linkClassName="hover:text-foreground hover:underline"
      separator="·"
    />
  );
}
