'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { AUTH_LINKS, type Lang, type LandingCopy } from './content';

export function LandingNav({ lang, t }: { lang: Lang; t: LandingCopy }) {
  const [open, setOpen] = useState(false);
  const links = [
    { href: '#modules', label: t.navModules },
    { href: '#how', label: t.navHow },
    { href: '#news', label: t.newsTitle },
    { href: '/documentation', label: t.navDocs },
  ];

  return (
    <nav className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href={`/?lang=${lang}`} aria-label="Inicio" className="flex h-full items-center">
          <Image
            src="/logo-pantera-cabeza.png"
            alt="Pantera"
            width={63}
            height={52}
            priority
            className="h-10 w-auto object-contain"
          />
        </Link>

        <div className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="transition-colors hover:text-primary">{l.label}</a>
          ))}
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <div className="flex items-center gap-1 rounded-full border border-border p-0.5 text-xs">
            {(['es', 'en'] as const).map((l) => (
              <Link
                key={l}
                href={`/?lang=${l}`}
                className={`rounded-full px-2 py-1 uppercase ${lang === l ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {l}
              </Link>
            ))}
          </div>
          <a href={AUTH_LINKS.login} className="rounded-full border border-border px-4 py-2 text-sm font-semibold transition-colors hover:border-primary hover:text-primary">
            {t.signIn}
          </a>
          <a href={AUTH_LINKS.register} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-85">
            {t.getStarted}
          </a>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
          className="-m-2 rounded-lg p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div id="mobile-nav" className="flex flex-col gap-4 border-t border-border bg-background px-6 py-4 text-sm text-muted-foreground md:hidden">
          {links.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="hover:text-foreground">{l.label}</a>
          ))}
          <a href={AUTH_LINKS.login} className="rounded-full border border-border px-4 py-2 text-center font-semibold text-foreground">{t.signIn}</a>
          <a href={AUTH_LINKS.register} className="rounded-full bg-primary px-4 py-2 text-center font-semibold text-primary-foreground">{t.getStarted}</a>
        </div>
      )}
    </nav>
  );
}
