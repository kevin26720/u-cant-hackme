import Link from 'next/link';

/** The three legal/help entries and the section of /documentation each one opens (ids in documentation/doc-data.ts). */
export const LEGAL_LINKS = [
  { label: 'Términos', href: '/documentation#terminos' },
  { label: 'Privacidad', href: '/documentation#privacidad' },
  { label: 'Ayuda', href: '/documentation#ayuda' },
] as const;

/** Where the terms of use live (the section of the guide the "Términos" links open). */
export const TERMS_HREF = '/documentation#terminos';

/**
 * "Términos · Privacidad · Ayuda" of the sign-in screens and the auth footer. Plain links to the dedicated sections of
 * the user guide: no notices of "not connected yet", no modal to keep in sync with the page. Each screen passes its own
 * classes (the white form panels of /login and /register, the dark footer), so the look stays where it was.
 */
export function LegalLinks({
  className,
  linkClassName,
  separator = '.',
}: {
  className: string;
  linkClassName: string;
  separator?: string;
}) {
  return (
    <nav aria-label="Información legal y ayuda" className={className}>
      {LEGAL_LINKS.map((l, i) => (
        <span key={l.href} className="contents">
          {i > 0 && <span aria-hidden="true">{separator}</span>}
          <Link href={l.href} className={linkClassName}>
            {l.label}
          </Link>
        </span>
      ))}
    </nav>
  );
}
