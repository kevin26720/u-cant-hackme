import type { EventStatus } from './events-data';

/**
 * The artwork an event can wear on the calendar (and on the hero of its detail). The admin picks one in
 * "nuevo evento"; the event stores only its `id` (`events.banner`), and everything else lives here, so a
 * new banner is one entry in this list plus its image — nothing the database holds can name a file.
 */
export interface BannerOption {
  id: string;
  /** Short name in the picker. */
  label: string;
  description: string;
  /** Image while the event is running. */
  live: string;
  /** Image while it has not started or is over. */
  idle: string;
  /** The idle look is the live image, greyed (the classic one ships its own locked image instead). */
  dimWhenIdle: boolean;
  /** Which part of a wide or narrow banner stays in view: the emblem sits on the left of the new ones. */
  position: 'left' | 'center';
}

/** What an event with no banner (all the ones made before this existed) and an unknown id show. */
export const DEFAULT_BANNER_ID = 'clasico';

export const EVENT_BANNERS: readonly BannerOption[] = [
  {
    id: DEFAULT_BANNER_ID,
    label: 'candado',
    description: 'el clásico: candado y circuitos',
    live: '/evento-banner-activo.png',
    idle: '/evento-banner-bloqueado.png',
    dimWhenIdle: false,
    position: 'center',
  },
  {
    id: 'radar',
    label: 'radar',
    description: 'radar de amenazas con objetivos',
    live: '/eventos/banners/radar.svg',
    idle: '/eventos/banners/radar.svg',
    dimWhenIdle: true,
    position: 'left',
  },
  {
    id: 'bandera',
    label: 'bandera',
    description: 'captura la bandera, en un hexágono',
    live: '/eventos/banners/bandera.svg',
    idle: '/eventos/banners/bandera.svg',
    dimWhenIdle: true,
    position: 'left',
  },
];

export function bannerById(id: string | null | undefined): BannerOption {
  return EVENT_BANNERS.find((b) => b.id === id) ?? EVENT_BANNERS[0];
}

export interface BannerArt {
  /** Resolved id (an unknown one is the classic). */
  id: string;
  src: string;
  position: BannerOption['position'];
  /** Draw the image greyed and softer: the event is not running and the art has no locked version. */
  dimmed: boolean;
}

/** The image to draw for an event's banner, given where the event is in time. */
export function bannerArt(id: string | null | undefined, status: EventStatus): BannerArt {
  const banner = bannerById(id);
  const idle = status !== 'live';
  return {
    id: banner.id,
    src: idle ? banner.idle : banner.live,
    position: banner.position,
    dimmed: idle && banner.dimWhenIdle,
  };
}
