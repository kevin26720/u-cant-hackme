import { useId } from 'react';

const GOLD_LIGHT = '#FFE08A';
const GOLD = '#FDB813';
const GOLD_DARK = '#9A6A00';
const GREEN = '#9BE801';
const CYAN = '#00ABDD';

const TICKS = Array.from({ length: 48 }, (_, i) => i);
const MONO = { fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace', fontWeight: 700 } as const;

/**
 * Emblem of the "Creador" status, for the INSIGNIAS inventory. Same medal language as the TOP 1 badge
 * (round, gold bezel, neon ring, circuit traces, curved lettering) in the colours of the unlock
 * celebration: the gold hexagon with the green upload arrow, i.e. "the one who contributes challenges".
 * Vector, so it stays sharp at any slot size. Its only motion is one slow shine across the coin (class
 * `cb-shine`, switched off by "menos animaciones" in globals.css).
 */
export function CreatorBadgeArt({ className = '' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `cb-${name}-${uid}`;

  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label="insignia de Creador">
      <defs>
        <linearGradient id={id('gold')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={GOLD_LIGHT} />
          <stop offset="0.45" stopColor={GOLD} />
          <stop offset="0.7" stopColor={GOLD_DARK} />
          <stop offset="1" stopColor={GOLD_LIGHT} />
        </linearGradient>
        <radialGradient id={id('coin')} cx="0.5" cy="0.42" r="0.65">
          <stop offset="0" stopColor="#173F44" />
          <stop offset="0.7" stopColor="#0A1B24" />
          <stop offset="1" stopColor="#060E18" />
        </radialGradient>
        <linearGradient id={id('shine')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={id('glow')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id={id('clip')}>
          <circle cx="100" cy="100" r="94" />
        </clipPath>
        <path id={id('top')} d="M 27 100 A 73 73 0 0 1 173 100" />
        <path id={id('bottom')} d="M 18 100 A 82 82 0 0 0 182 100" />
      </defs>

      {/* Bezel: gold ring, then the dark lettering band with a neon line on each side. */}
      <circle cx="100" cy="100" r="96" fill={`url(#${id('gold')})`} />
      <circle cx="100" cy="100" r="88" fill="#07131B" />
      <circle cx="100" cy="100" r="88" fill="none" stroke={GREEN} strokeWidth="2" opacity="0.9" filter={`url(#${id('glow')})`} />

      {/* Lettering on the band. */}
      <text fontSize="12" letterSpacing="3.2" fill="#fff" style={MONO} textAnchor="middle">
        <textPath href={`#${id('top')}`} startOffset="50%">CREADOR</textPath>
      </text>
      <text fontSize="9" letterSpacing="2.4" fill={GREEN} style={MONO} textAnchor="middle">
        <textPath href={`#${id('bottom')}`} startOffset="50%">SUBE TUS RETOS</textPath>
      </text>

      {/* Coin: dark teal disc with a fine tick ring. */}
      <circle cx="100" cy="100" r="66" fill={`url(#${id('coin')})`} stroke={GOLD} strokeWidth="2.5" />
      {TICKS.map((i) => (
        <line
          key={i}
          x1="100"
          y1="38"
          x2="100"
          y2={i % 4 === 0 ? 44 : 41}
          stroke={CYAN}
          strokeWidth="1"
          opacity={i % 4 === 0 ? 0.85 : 0.4}
          transform={`rotate(${(360 / TICKS.length) * i} 100 100)`}
        />
      ))}

      {/* Circuit traces left and right of the hexagon. */}
      <g fill="none" stroke={GREEN} strokeWidth="1.5" strokeLinecap="round" opacity="0.85">
        <path d="M58 92 H46 M58 100 H42 M58 108 H46" />
        <path d="M142 92 H154 M142 100 H158 M142 108 H154" />
      </g>
      <g fill={GREEN}>
        <circle cx="45" cy="92" r="2" />
        <circle cx="41" cy="100" r="2" />
        <circle cx="45" cy="108" r="2" />
        <circle cx="155" cy="92" r="2" />
        <circle cx="159" cy="100" r="2" />
        <circle cx="155" cy="108" r="2" />
      </g>

      {/* The mark: gold hexagon with the upload arrow (the same one the unlock celebration draws). */}
      <path
        d="M100 60 L134 80 L134 120 L100 140 L66 120 L66 80 Z"
        fill="#0C1222"
        stroke={`url(#${id('gold')})`}
        strokeWidth="4"
        strokeLinejoin="round"
        filter={`url(#${id('glow')})`}
      />
      <g fill="none" stroke={GREEN} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" filter={`url(#${id('glow')})`}>
        <path d="M100 118 V86" />
        <path d="M87 98 L100 85 L113 98" />
        <path d="M86 124 H114" />
      </g>
      <text x="100" y="156" fontSize="9" letterSpacing="3" fill={GREEN} textAnchor="middle" style={MONO} opacity="0.9">
        01010
      </text>

      {/* One slow shine across the coin. */}
      <g clipPath={`url(#${id('clip')})`}>
        <rect className="cb-shine" x="-70" y="0" width="46" height="200" fill={`url(#${id('shine')})`} />
      </g>
    </svg>
  );
}
