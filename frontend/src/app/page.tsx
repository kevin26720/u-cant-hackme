'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  ClipboardList,
  Search,
  Menu,
  X,
  ArrowRight,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { GlobeCanvas } from '@/components/globe-canvas';
import { CyberNewsWidget } from '@/components/cyber-news-widget';

type Lang = 'es' | 'en';

const CONTENT: Record<Lang, {
  navAbout: string;
  navSolutions: string;
  navPlatform: string;
  navEnter: string;
  heroTitle: string[];
  heroBody: string;
  ctaJoin: string;
  ctaAbout: string;
  solutionsTitle: string;
  aboutTag: string;
  aboutBody: string;
  missionLabel: string;
  missionBody: string;
  visionLabel: string;
  visionBody: string;
  finalTitle: string;
  createAccount: string;
  signIn: string;
  ticker: string[];
  solutions: Array<{ title: string; desc: string }>;
}> = {
  es: {
    navAbout: 'Nosotros',
    navSolutions: 'Módulos',
    navPlatform: 'Plataforma',
    navEnter: 'Entrar',
    heroTitle: ['Practica seguridad', 'ofensiva de verdad'],
    heroBody:
      'Despliega contenedores Kali aislados, explota vulnerabilidades reales y aprende a romper perímetros directamente desde el navegador.',
    ctaJoin: 'Crear cuenta',
    ctaAbout: 'Conocer más',
    solutionsTitle: 'Qué incluye',
    aboutTag: 'Sobre la plataforma',
    aboutBody:
      'Un entorno de laboratorios aislados pensado para operadores de seguridad ofensiva.',
    missionLabel: 'Misión',
    missionBody:
      'Ofrecer entornos aislados donde practicar y mejorar tácticas ofensivas sin la carga de mantener infraestructura propia.',
    visionLabel: 'Visión',
    visionBody:
      'Ser el cyber range de referencia, con acceso directo, VPN y terminales embebidas en un solo lugar.',
    finalTitle: '¿Listo para empezar?',
    createAccount: 'Crear cuenta',
    signIn: 'Iniciar sesión',
    ticker: [
      'Sistema activo',
      'Monitoreo de red',
      'Enlace cifrado',
      'Sandbox listo',
      'Retos nuevos cada semana',
    ],
    solutions: [
      {
        title: 'Aislamiento total',
        desc: 'Cada usuario o equipo trabaja en su propia red Docker dedicada.',
      },
      {
        title: 'Terminal Kali',
        desc: 'Máquina atacante en el navegador con Nmap, Python y Netcat preinstalados.',
      },
      {
        title: 'Acceso híbrido',
        desc: 'Conéctate por puertos públicos o descarga tu perfil OVPN para usar tus herramientas locales.',
      },
    ],
  },
  en: {
    navAbout: 'About',
    navSolutions: 'Modules',
    navPlatform: 'Platform',
    navEnter: 'Sign in',
    heroTitle: ['Practice real', 'offensive security'],
    heroBody:
      'Deploy isolated Kali containers, exploit real vulnerabilities, and learn to break perimeters directly from your browser.',
    ctaJoin: 'Create account',
    ctaAbout: 'Learn more',
    solutionsTitle: "What's included",
    aboutTag: 'About the platform',
    aboutBody:
      'An isolated lab environment built for offensive security practitioners.',
    missionLabel: 'Mission',
    missionBody:
      'Provide isolated environments to practice and refine offensive tactics without the overhead of maintaining your own infrastructure.',
    visionLabel: 'Vision',
    visionBody:
      'Become the go-to cyber range, bringing direct access, VPN routing, and embedded terminals together in one place.',
    finalTitle: 'Ready to get started?',
    createAccount: 'Create account',
    signIn: 'Sign in',
    ticker: [
      'System online',
      'Network monitoring',
      'Encrypted channel',
      'Sandbox ready',
      'New challenges every week',
    ],
    solutions: [
      {
        title: 'Full isolation',
        desc: 'Every user or team works in its own dedicated Docker network.',
      },
      {
        title: 'Kali terminal',
        desc: 'Browser-native attacker machine with Nmap, Python, and Netcat preinstalled.',
      },
      {
        title: 'Hybrid access',
        desc: 'Connect over public ports or download an OVPN profile to use your local tools.',
      },
    ],
  },
};

function resolveLang(input?: string | string[]): Lang {
  const raw = Array.isArray(input) ? input[0] : input;
  return raw === 'en' ? 'en' : 'es';
}

function HomeContent() {
  const searchParams = useSearchParams();
  const lang = resolveLang(searchParams.get('lang') ?? undefined);
  const t = CONTENT[lang];
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const withLang = (path: string) => `${path}${path.includes('?') ? '&' : '?'}lang=${lang}`;
  const toSection = (section: string) => `/?lang=${lang}${section}`;

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-sans overflow-x-hidden relative">
      <nav className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold">CiberSistema</span>
          </Link>
          <div className="hidden md:flex items-center gap-8 text-sm text-muted-foreground">
            <Link href={toSection('#about')} className="hover:text-foreground transition-colors">{t.navAbout}</Link>
            <Link href={toSection('#solutions')} className="hover:text-foreground transition-colors">{t.navSolutions}</Link>
            <Link href={toSection('#mission')} className="hover:text-foreground transition-colors">{t.navPlatform}</Link>
          </div>
          <div className="hidden md:flex items-center gap-3">
            <div className="flex items-center gap-1 rounded-full border border-border p-0.5 text-xs">
              <Link href="/?lang=es" className={`rounded-full px-2 py-1 ${lang === 'es' ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                ES
              </Link>
              <Link href="/?lang=en" className={`rounded-full px-2 py-1 ${lang === 'en' ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                EN
              </Link>
            </div>
            <Link
              href={withLang('/login')}
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-85 transition-opacity"
            >
              {t.navEnter}
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-nav"
            aria-label={mobileNavOpen ? 'Cerrar menú' : 'Abrir menú'}
            className="md:hidden p-2 -m-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
        {mobileNavOpen && (
          <div id="mobile-nav" className="md:hidden border-t border-border bg-background px-6 py-4 flex flex-col gap-4 text-sm text-muted-foreground">
            <Link href={toSection('#about')} onClick={() => setMobileNavOpen(false)} className="hover:text-foreground">{t.navAbout}</Link>
            <Link href={toSection('#solutions')} onClick={() => setMobileNavOpen(false)} className="hover:text-foreground">{t.navSolutions}</Link>
            <Link href={toSection('#mission')} onClick={() => setMobileNavOpen(false)} className="hover:text-foreground">{t.navPlatform}</Link>
            <Link href={withLang('/login')} className="rounded-full bg-primary px-4 py-2 text-center font-semibold text-primary-foreground">
              {t.navEnter}
            </Link>
          </div>
        )}
      </nav>

      <section className="pt-20 pb-20 px-6 max-w-6xl mx-auto min-h-[85vh] flex flex-col justify-center relative">
        <motion.div
          className="relative z-10 max-w-2xl"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <h1 className="font-heading text-4xl md:text-6xl font-semibold leading-[1.05] text-foreground mb-6">
            {t.heroTitle[0]}<br />
            <span className="text-primary">{t.heroTitle[1]}</span>
          </h1>
          <p className="text-base md:text-lg text-muted-foreground max-w-lg mb-10 leading-relaxed">
            {t.heroBody}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href={withLang('/register')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-85 transition-opacity"
            >
              {t.ctaJoin}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href={toSection('#about')}
              className="inline-flex items-center gap-2 rounded-full border border-border px-6 py-3 text-sm font-semibold text-foreground hover:bg-secondary transition-colors"
            >
              {t.ctaAbout}
            </Link>
          </div>
        </motion.div>

        <div className="absolute right-0 top-1/2 -translate-y-1/2 hidden lg:flex items-center justify-center pointer-events-none opacity-60">
          <GlobeCanvas />
        </div>
      </section>

      <section id="solutions" className="px-6 pb-24 max-w-6xl mx-auto">
        <p className="text-sm font-medium text-muted-foreground mb-8">{t.solutionsTitle}</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { icon: <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />, ...t.solutions[0] },
            { icon: <ClipboardList className="w-5 h-5" strokeWidth={1.75} />, ...t.solutions[1] },
            { icon: <Search className="w-5 h-5" strokeWidth={1.75} />, ...t.solutions[2] },
          ].map((s, i) => (
            <motion.div
              key={s.title}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-50px' }}
              transition={{ delay: i * 0.08, duration: 0.35 }}
              className="rounded-2xl border border-border bg-card p-6"
            >
              <div className="mb-5 flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-primary">
                {s.icon}
              </div>
              <h3 className="text-base font-semibold text-foreground mb-2">{s.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{s.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section id="about" className="px-6 pb-24 max-w-6xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-100px' }}
          transition={{ duration: 0.35 }}
          className="rounded-2xl border border-border bg-card p-8 md:p-10"
        >
          <p className="text-sm font-medium text-primary mb-3">{t.aboutTag}</p>
          <h2 className="font-heading text-2xl md:text-3xl font-semibold leading-snug text-foreground max-w-2xl">
            {t.aboutBody}
          </h2>
        </motion.div>
      </section>

      <section id="mission" className="px-6 pb-24 max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
        {[
          { label: t.missionLabel, text: t.missionBody },
          { label: t.visionLabel, text: t.visionBody },
        ].map((item, i) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.08, duration: 0.35 }}
            className="rounded-2xl border border-border bg-card p-8 flex flex-col justify-between min-h-[220px]"
          >
            <h3 className="text-sm font-semibold text-foreground">{item.label}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed mt-8">{item.text}</p>
          </motion.div>
        ))}
      </section>

      <CyberNewsWidget lang={lang} />

      <section className="px-6 pb-24 pt-4 max-w-6xl mx-auto text-center">
        <div className="rounded-2xl border border-border bg-card p-12 md:p-16">
          <h2 className="font-heading text-2xl md:text-3xl font-semibold text-foreground mb-8">
            {t.finalTitle}
          </h2>
          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <Link
              href={withLang('/register')}
              className="rounded-full bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground hover:opacity-85 transition-opacity"
            >
              {t.createAccount}
            </Link>
            <Link
              href={withLang('/login')}
              className="rounded-full border border-border px-8 py-3 text-sm font-semibold text-foreground hover:bg-secondary transition-colors"
            >
              {t.signIn}
            </Link>
          </div>
        </div>
      </section>

      <div className="border-t border-border py-4 overflow-hidden bg-card relative">
        <div aria-hidden="true" className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-card to-transparent z-10" />
        <div aria-hidden="true" className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-card to-transparent z-10" />
        <motion.div
          className="flex whitespace-nowrap"
          animate={{ x: [0, -2000] }}
          transition={{ ease: 'linear', duration: 30, repeat: Infinity }}
        >
          {[...t.ticker, ...t.ticker, ...t.ticker].map((word, i) => (
            <span key={i} className="text-sm text-muted-foreground mx-6">
              {word}
            </span>
          ))}
        </motion.div>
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
