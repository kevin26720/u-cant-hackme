import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        heading: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        display: ['var(--font-doto)', 'var(--font-inter)', 'sans-serif'],
        code: ['var(--font-fira-code)', 'monospace'],
        mono: ['var(--font-fira-code)', 'monospace'],
        terminal: ['var(--font-jetbrains-mono)', 'monospace'],
      },
      colors: {
        border: 'var(--border)',
        input: 'var(--input)',
        ring: 'var(--ring)',
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        primary: {
          DEFAULT: 'var(--primary)',
          foreground: 'var(--primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--secondary-foreground)',
        },
        destructive: {
          DEFAULT: 'var(--destructive)',
          foreground: 'var(--destructive-foreground)',
        },
        warning: {
          DEFAULT: 'var(--warning)',
          foreground: 'var(--warning-foreground)',
        },
        muted: {
          DEFAULT: 'var(--muted)',
          foreground: 'var(--muted-foreground)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--accent-foreground)',
        },
        popover: {
          DEFAULT: 'var(--popover)',
          foreground: 'var(--popover-foreground)',
        },
        card: {
          DEFAULT: 'var(--card)',
          foreground: 'var(--card-foreground)',
        },
        success: {
          DEFAULT: 'var(--success)',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        ticker: {
          '0%':   { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        'tactical-pulse': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(159,239,0,0)' },
          '50%':       { boxShadow: '0 0 0 4px rgba(159,239,0,0.18)' },
        },
        'scan-line-h': {
          '0%':   { top: '0', opacity: '0.6' },
          '100%': { top: '100%', opacity: '0' },
        },
        flicker: {
          '0%, 98%, 100%': { opacity: '1' },
          '99%':            { opacity: '0.4' },
        },
        'shake-err': {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%':      { transform: 'translateX(-4px)' },
          '40%':      { transform: 'translateX(4px)' },
          '60%':      { transform: 'translateX(-3px)' },
          '80%':      { transform: 'translateX(3px)' },
        },
        'cursor-blink': {
          '0%, 49%':   { opacity: '1' },
          '50%, 100%': { opacity: '0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%':      { transform: 'translateY(-8px)' },
        },
      },
      animation: {
        ticker:           'ticker 25s linear infinite',
        'tactical-pulse': 'tactical-pulse 2s ease-in-out infinite',
        'scan-line-h':    'scan-line-h 4s linear infinite',
        flicker:          'flicker 8s step-end infinite',
        'shake-err':      'shake-err 320ms ease-in-out',
        'cursor-blink':   'cursor-blink 1s step-end infinite',
        float:            'float 4s ease-in-out infinite',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
