'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { MatrixBg } from '@/components/matrix-bg';
import { CyberNewsWidget } from '@/components/cyber-news-widget';
import { TerminalTicker } from '@/components/terminal-ticker';
import {
  COPY,
  CtaSection,
  FeatureGrid,
  Hero,
  LandingFooter,
  LandingNav,
  StatsStrip,
  TerminalDemo,
  resolveLang,
} from '@/components/landing';

function HomeContent() {
  const lang = resolveLang(useSearchParams().get('lang'));
  const t = COPY[lang];

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-background font-sans text-foreground">
      <MatrixBg />
      <div className="relative z-10">
        <LandingNav lang={lang} t={t} />
        <main>
          <Hero t={t} />
          <StatsStrip t={t} />
          <FeatureGrid t={t} />
          <TerminalDemo t={t} />
          <div id="news" className="scroll-mt-20">
            <CyberNewsWidget lang={lang} />
          </div>
          <CtaSection t={t} />
        </main>
        <div className="mx-auto max-w-6xl px-6 pb-6">
          <TerminalTicker className="font-terminal text-xs text-muted-foreground" />
        </div>
        <LandingFooter t={t} />
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <HomeContent />
    </Suspense>
  );
}
