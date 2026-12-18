import { CalendarDays, Coins, Compass, Flag, Gift, Lightbulb, Lock, MessageSquare, Play, Medal, Megaphone, Bell, Package, Sparkles, Trophy, type LucideIcon } from 'lucide-react';

/**
 * Quick usability tutorials. Each topic is a short, ordered list of steps; a screen mounts <TutorialHelp topics=[…]>
 * (components/tutorial/tutorial-help.tsx) and the modal chains the topics it is given. Content only lives here:
 * to change a text or add a step, edit this file. The admin module deliberately has none.
 */
export type TutorialTopic = 'retos' | 'eventos' | 'ranking' | 'puntos' | 'usoPuntos' | 'foro';

export interface TutorialStep {
  title: string;
  body: string;
  icon: LucideIcon;
}

export const TUTORIALS: Record<TutorialTopic, { label: string; steps: TutorialStep[] }> = {
  retos: {
    label: 'retos',
    steps: [
      { icon: Compass, title: 'elige un reto', body: 'toca un nodo del mapa para ver su detalle. puedes alternar entre retos oficiales y retos de la comunidad con el selector de arriba.' },
      { icon: Play, title: 'lanza tu laboratorio', body: 'pulsa «iniciar reto» para desplegar tu entorno y conéctate por VPN. cuando termines, «detener reto» lo apaga.' },
      { icon: Flag, title: 'valida tu flag', body: 'al encontrar la flag, escríbela en el campo del reto y envíala. si es correcta, el reto se marca como resuelto y ganas sus puntos.' },
      { icon: Lightbulb, title: 'pide apoyo si lo necesitas', body: 'cada reto tiene pistas y una solución. las pistas cuestan puntos (te pedimos confirmar antes); una vez resuelto el reto, son gratis.' },
    ],
  },
  eventos: {
    label: 'eventos',
    steps: [
      { icon: CalendarDays, title: 'lee la semana', body: 'el calendario muestra de lunes a domingo; el día de hoy aparece resaltado. a la izquierda tienes la lista de eventos.' },
      { icon: Lock, title: 'activo, bloqueado o finalizado', body: 'un evento activo está en curso y puedes entrar. «bloqueado» significa que aún no empieza; «finalizado», que ya terminó.' },
      { icon: Flag, title: 'participa', body: 'abre un evento activo para ver sus tareas y resolverlas. el avance se guarda en tu cuenta.' },
    ],
  },
  ranking: {
    label: 'ranking',
    steps: [
      { icon: Trophy, title: 'una clasificación mensual', body: 'el ranking ordena a los jugadores por los puntos ganados durante el mes. los tres primeros ocupan el podio.' },
      { icon: Medal, title: 'qué refleja cada posición', body: 'subes de puesto al sumar puntos resolviendo retos. los estandartes, avatares y apodos que equipas se muestran junto a tu nombre.' },
    ],
  },
  puntos: {
    label: 'sistema de puntos',
    steps: [
      { icon: Coins, title: 'qué son los puntos', body: 'los puntos son la moneda de la plataforma: miden tu progreso y definen tu lugar en el ranking.' },
      { icon: Sparkles, title: 'cómo se obtienen', body: 'los ganas al resolver retos con la flag correcta. tu saldo disponible se ve arriba en recompensas.' },
    ],
  },
  usoPuntos: {
    label: 'uso de puntos',
    steps: [
      { icon: Gift, title: 'canjea cofres', body: 'cada cofre tiene su precio en puntos. usa «canjear» para comprarlo y «abrir» (o «abrir todos») para descubrir su contenido.' },
      { icon: Package, title: 'tu inventario', body: 'los premios aparecen en el inventario: retos extras, estandartes, insignias, avatares y apodos que puedes equipar.' },
      { icon: Lightbulb, title: 'otros gastos', body: 'también puedes gastar puntos en las pistas de un reto. revisa tu saldo antes de decidir.' },
    ],
  },
  foro: {
    label: 'foro',
    steps: [
      { icon: Megaphone, title: 'comunicados oficiales', body: 'el foro es el canal de la plataforma para avisos, novedades y anuncios oficiales del equipo.' },
      { icon: MessageSquare, title: 'retos de la comunidad', body: 'cuando un usuario sube un reto comunitario, el foro lo anuncia automáticamente con su creador.' },
      { icon: Bell, title: 'novedades en el ícono', body: 'si hay publicaciones nuevas, verás un signo de admiración rojo sobre el ícono del foro en la barra lateral.' },
    ],
  },
};

const PREFIX = 'tutorial';
/** "No mostrar de nuevo" / finished: remembered per account on this browser. */
export const tutorialSeenKey = (userId: string, topic: TutorialTopic) => `${PREFIX}:${userId}:${topic}`;
/** "Saltar": only silences the auto-open for this browser session. */
export const tutorialSkipKey = (userId: string, topic: TutorialTopic) => `${PREFIX}-skip:${userId}:${topic}`;

function read(store: 'localStorage' | 'sessionStorage', key: string): boolean {
  try {
    return window[store].getItem(key) === '1';
  } catch {
    return false;
  }
}
function write(store: 'localStorage' | 'sessionStorage', key: string) {
  try {
    window[store].setItem(key, '1');
  } catch {
    // private mode: the tutorial simply opens again next time
  }
}

export const isTutorialSeen = (userId: string, topic: TutorialTopic) => read('localStorage', tutorialSeenKey(userId, topic));
export const markTutorialSeen = (userId: string, topic: TutorialTopic) => write('localStorage', tutorialSeenKey(userId, topic));
export const isTutorialSkipped = (userId: string, topic: TutorialTopic) => read('sessionStorage', tutorialSkipKey(userId, topic));
export const markTutorialSkipped = (userId: string, topic: TutorialTopic) => write('sessionStorage', tutorialSkipKey(userId, topic));

/** Topics of a screen that should open on their own now (not seen for good, not skipped this session). */
export function pendingTopics(userId: string, topics: TutorialTopic[]): TutorialTopic[] {
  return topics.filter((t) => !isTutorialSeen(userId, t) && !isTutorialSkipped(userId, t));
}
