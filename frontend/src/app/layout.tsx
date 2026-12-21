import type { Metadata } from 'next';
import {
  Inter, Fira_Code, Doto, Barlow_Condensed,
  Chakra_Petch, Share_Tech_Mono, JetBrains_Mono,
} from 'next/font/google';
import { Toaster } from 'sonner';
import { MotionProvider } from '@/components/motion-provider';
import { CreatorUnlockHost } from '@/components/creator-unlock/creator-unlock-host';
import { SurveyHost } from '@/components/survey/survey-host';
import { BRAND_NAME } from '@/lib/brand';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-inter',
  display: 'swap',
});

const firaCode = Fira_Code({
  subsets: ['latin'],
  variable: '--font-fira-code',
  display: 'swap',
});

// Character face for the PantherMatrix canvas dither (binary digits); the
// 700 weight is the Figma "JetBrains Mono Bold" used by the eventos screen.
const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  style: ['normal', 'italic'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

// Angular sci-fi face for HUD headings and node labels on the challenge map.
const chakraPetch = Chakra_Petch({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-hud',
  display: 'swap',
});

// Terminal face — the "hacker" readouts (console panel, counters, tags).
const shareTechMono = Share_Tech_Mono({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-term',
  display: 'swap',
});

// Condensed industrial face for the diegetic game-HUD surfaces (challenge map).
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-condensed',
  display: 'swap',
});

// Reserved for HUD numbers/counters and high-impact titles only — see .font-hud
const doto = Doto({
  subsets: ['latin'],
  variable: '--font-doto',
  display: 'swap',
  axes: ['ROND'],
});

export const metadata: Metadata = {
  // Each route adds its own name in front ("Retos · U Can't Hack Me") so several open tabs can be told apart.
  title: { default: BRAND_NAME, template: `%s · ${BRAND_NAME}` },
  description: 'Plataforma de entrenamiento ofensivo con retos aislados en contenedores.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className={`dark ${inter.variable} ${firaCode.variable} ${doto.variable} ${barlowCondensed.variable} ${chakraPetch.variable} ${shareTechMono.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans">
        <MotionProvider>
          {children}
          <CreatorUnlockHost />
          <SurveyHost />
        </MotionProvider>
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#141A21',
              border: '1px solid #1F2937',
              color: '#FFFFFF',
            },
          }}
        />
      </body>
    </html>
  );
}
