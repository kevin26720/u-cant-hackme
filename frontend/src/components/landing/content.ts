export type Lang = 'es' | 'en';

// Auth entry points: Next route handlers that redirect to Logto's Sign-in
// Experience (Authorization Code + PKCE). Plain <a> so the browser does a
// full navigation to the redirect instead of a client-side route change.
export const AUTH_LINKS = { login: '/api/auth/sign-in', register: '/api/auth/sign-up' } as const;

export interface LandingCopy {
  navModules: string;
  navHow: string;
  signIn: string;
  getStarted: string;
  heroTag: string;
  heroTitle: [string, string];
  heroBody: string;
  ctaSecondary: string;
  stats: Array<{ value: string; label: string }>;
  modulesTitle: string;
  modulesSub: string;
  modules: Array<{ title: string; desc: string; tag: string }>;
  howTitle: string;
  howSub: string;
  steps: Array<{ title: string; desc: string }>;
  newsTitle: string;
  finalTitle: string;
  finalBody: string;
  footer: string;
}

export const COPY: Record<Lang, LandingCopy> = {
  es: {
    navModules: 'Módulos',
    navHow: 'Cómo funciona',
    signIn: 'Iniciar sesión',
    getStarted: 'Comenzar',
    heroTag: 'CYBER RANGE · SEGURIDAD OFENSIVA',
    heroTitle: ['U CAN’T', 'HACK ME'],
    heroBody:
      'Despliega contenedores Kali aislados, explota vulnerabilidades reales y escala posiciones en el ranking, todo desde tu navegador.',
    ctaSecondary: 'Ver módulos',
    stats: [
      { value: '40+', label: 'Laboratorios' },
      { value: '100%', label: 'Redes aisladas' },
      { value: '24/7', label: 'Disponible' },
      { value: '<10s', label: 'Para desplegar' },
    ],
    modulesTitle: 'Todo lo que necesitas para entrenar',
    modulesSub: 'Cuatro módulos, una sola plataforma.',
    modules: [
      { tag: 'RETOS', title: 'Mapa de retos', desc: 'Un árbol de habilidades con categorías de web, forense, cripto y más. Desbloquea cada nodo resolviendo el anterior.' },
      { tag: 'KALI', title: 'Terminal en el navegador', desc: 'Máquina atacante Kali con Nmap, Python y Netcat listos, sin instalar nada.' },
      { tag: 'EVENTOS', title: 'Competencias y eventos', desc: 'Compite en CTFs y eventos por equipos con puntuación en vivo.' },
      { tag: 'LOOT', title: 'Recompensas', desc: 'Gana cajas de botín, insignias y avatares con cada reto superado.' },
    ],
    howTitle: 'De cero a root en tres pasos',
    howSub: 'Sin infraestructura propia. Sin configuración.',
    steps: [
      { title: 'Crea tu cuenta', desc: 'Acceso seguro con inicio de sesión centralizado.' },
      { title: 'Conecta tu entorno', desc: 'Terminal web o perfil OVPN para usar tus propias herramientas.' },
      { title: 'Rompe, aprende, sube', desc: 'Resuelve retos, gana recompensas y sube en el ranking.' },
    ],
    newsTitle: 'Noticias',
    finalTitle: '¿Listo para entrar al sistema?',
    finalBody: 'Tu primer laboratorio está a un clic.',
    footer: 'Entorno de práctica autorizado. Úsalo solo contra los laboratorios de la plataforma.',
  },
  en: {
    navModules: 'Modules',
    navHow: 'How it works',
    signIn: 'Sign in',
    getStarted: 'Get started',
    heroTag: 'CYBER RANGE · OFFENSIVE SECURITY',
    heroTitle: ['U CAN’T', 'HACK ME'],
    heroBody:
      'Deploy isolated Kali containers, exploit real vulnerabilities, and climb the leaderboard, all from your browser.',
    ctaSecondary: 'See modules',
    stats: [
      { value: '40+', label: 'Labs' },
      { value: '100%', label: 'Isolated networks' },
      { value: '24/7', label: 'Available' },
      { value: '<10s', label: 'To deploy' },
    ],
    modulesTitle: 'Everything you need to train',
    modulesSub: 'Four modules, one platform.',
    modules: [
      { tag: 'CHALLENGES', title: 'Challenge map', desc: 'A skill tree across web, forensics, crypto and more. Unlock each node by solving the previous one.' },
      { tag: 'KALI', title: 'In-browser terminal', desc: 'Kali attacker machine with Nmap, Python and Netcat ready, nothing to install.' },
      { tag: 'EVENTS', title: 'Contests & events', desc: 'Compete in CTFs and team events with live scoring.' },
      { tag: 'LOOT', title: 'Rewards', desc: 'Earn loot boxes, badges and avatars for every challenge cleared.' },
    ],
    howTitle: 'From zero to root in three steps',
    howSub: 'No infrastructure of your own. No setup.',
    steps: [
      { title: 'Create your account', desc: 'Secure access through centralized sign-in.' },
      { title: 'Connect your setup', desc: 'Web terminal or an OVPN profile to use your own tools.' },
      { title: 'Break, learn, rank up', desc: 'Solve challenges, earn rewards and climb the ranking.' },
    ],
    newsTitle: 'News',
    finalTitle: 'Ready to enter the system?',
    finalBody: 'Your first lab is one click away.',
    footer: 'Authorized practice environment. Use it only against the platform’s own labs.',
  },
};

export function resolveLang(input?: string | null): Lang {
  return input === 'en' ? 'en' : 'es';
}
