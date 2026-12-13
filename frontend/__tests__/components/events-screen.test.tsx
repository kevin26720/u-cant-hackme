import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventsScreen } from '@/components/events/events-screen';
import { gridRows } from '@/components/events/event-calendar-grid';
import { api } from '@/lib/api';
import type { EventItem } from '@/lib/types';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      auth: { ...actual.api.auth, me: jest.fn() },
      events: { ...actual.api.events, list: jest.fn() },
    },
  };
});

// Saturday 12-12-2026, 10:00 in Quito (15:00 UTC).
const NOW = Date.parse('2026-12-12T15:00:00Z');

const ev = (over: Partial<EventItem>): EventItem => ({
  id: 'e1', title: 'Reto Relámpago', description: 'Resuelve los retos antes de que acabe.', category: null,
  starts_at: '2026-12-10T15:00:00Z', ends_at: '2026-12-14T15:00:00Z', is_active: true, created_at: '2026-12-01T00:00:00Z', ...over,
});

const MOCK_TEXTS = [/TITULO EVENTO/i, /Título evento/i, /DD-MM-AAAA/, /inicio - fin/, /nombre_reto/, /2d\/ 4h34m/];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  (api.auth.me as jest.Mock).mockRejectedValue(new Error('sin sesión'));
});
afterEach(() => jest.restoreAllMocks());

describe('/eventos — real data, Quito time', () => {
  it('starts empty: no example events, and says so', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([]);
    render(<EventsScreen />);

    expect(await screen.findByText('no hay eventos por ahora')).toBeInTheDocument();
    expect(screen.getByText('sin eventos')).toBeInTheDocument();
    for (const text of MOCK_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    // The side list keeps only the calendar card.
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
  });

  it('draws the current week of Quito and marks today', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([]);
    render(<EventsScreen />);
    await screen.findByText('no hay eventos por ahora');

    ['07-12-2026', '08-12-2026', '09-12-2026', '10-12-2026', '11-12-2026', '12-12-2026', '13-12-2026'].forEach((d) =>
      expect(screen.getByText(d)).toBeInTheDocument(),
    );
    const today = document.querySelector('[aria-current="date"]') as HTMLElement;
    expect(within(today).getByText('SÁB')).toBeInTheDocument();
    expect(within(today).getByText('12-12-2026')).toBeInTheDocument();
  });

  it('still shows Saturday as today late at night in Quito, when UTC is already Sunday', async () => {
    (Date.now as jest.Mock).mockReturnValue(Date.parse('2026-12-13T03:00:00Z')); // Sat 22:00 Quito
    (api.events.list as jest.Mock).mockResolvedValue([]);
    render(<EventsScreen />);
    await screen.findByText('no hay eventos por ahora');
    const today = document.querySelector('[aria-current="date"]') as HTMLElement;
    expect(within(today).getByText('SÁB')).toBeInTheDocument();
  });

  it('keeps the day columns to the bottom of the screen (the last row takes the free space)', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({}), ev({ id: 'e2', title: 'Otro' })]);
    render(<EventsScreen />);
    await screen.findAllByRole('article');
    const grid = document.querySelector('.grid-cols-7') as HTMLElement;
    expect(grid.style.gridTemplateRows).toMatch(/^auto repeat\(2, auto\) minmax\(.*, 1fr\)$/);
    expect(grid.className).toContain('flex-1');
  });

  it('keeps a valid row template with no events (repeat(0) would drop it and collapse the columns)', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([]);
    render(<EventsScreen />);
    await screen.findByText('no hay eventos por ahora');
    const grid = document.querySelector('.grid-cols-7') as HTMLElement;
    expect(grid.style.gridTemplateRows).toMatch(/^auto minmax\(.*, 1fr\)$/);
    expect(grid.style.gridTemplateRows).not.toContain('repeat(0');
    expect(gridRows(0)).not.toContain('repeat');
    expect(gridRows(3)).toContain('repeat(3, auto)');
  });

  it('shows a real event in the list and on its banner, with dates in Quito time', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({})]);
    render(<EventsScreen />);

    const banner = await screen.findByRole('article');
    expect(within(banner).getByText('Reto Relámpago')).toBeInTheDocument();
    expect(within(banner).getByText('10-12 10:00 - 14-12 10:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'RETO RELÁMPAGO' })).toBeInTheDocument();
    expect(screen.queryByText('sin eventos')).not.toBeInTheDocument();
  });

  it('labels an event that has not started as bloqueado and one that is over as finalizado', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([
      ev({ id: 'soon', title: 'Pronto', starts_at: '2026-12-13T15:00:00Z', ends_at: '2026-12-13T20:00:00Z' }),
      ev({ id: 'old', title: 'Pasado', starts_at: '2026-12-07T15:00:00Z', ends_at: '2026-12-08T15:00:00Z' }),
    ]);
    render(<EventsScreen />);
    await screen.findAllByRole('article');
    expect(screen.getByRole('article', { name: 'Pronto (bloqueado)' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Pasado (finalizado)' })).toBeInTheDocument();
  });

  it('lists an event of another week but says the week is empty', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({ starts_at: '2026-12-21T15:00:00Z', ends_at: '2026-12-22T15:00:00Z' })]);
    render(<EventsScreen />);
    expect(await screen.findByText('no hay eventos esta semana')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'RETO RELÁMPAGO' })).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('opens an event with its real data and no invented tasks, and goes back to the calendar', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({})]);
    render(<EventsScreen />);
    await screen.findByRole('article');

    await userEvent.click(screen.getByRole('button', { name: 'RETO RELÁMPAGO' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('RETO RELÁMPAGO');
    expect(screen.getByText('El evento terminará en:')).toBeInTheDocument();
    expect(screen.getByText('2d 00h 00m 00s')).toBeInTheDocument(); // 14-12 10:00 − 12-12 10:00
    expect(screen.getByText('Resuelve los retos antes de que acabe.')).toBeInTheDocument();
    expect(screen.getByText('este evento todavía no tiene tareas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /RECOGER TODO/ })).toBeDisabled();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    for (const text of MOCK_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'CALENDARIO DE EVENTOS' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('CALENDARIO DE EVENTOS');
    expect(screen.getByRole('article')).toBeInTheDocument();
  });

  it('counts down to the start of an event that has not begun', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({ starts_at: '2026-12-13T16:00:00Z', ends_at: '2026-12-14T16:00:00Z' })]);
    render(<EventsScreen />);
    await screen.findByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'RETO RELÁMPAGO' }));
    expect(screen.getByText('El evento comenzará en:')).toBeInTheDocument();
    expect(screen.getByText('1d 01h 00m 00s')).toBeInTheDocument();
  });

  it('draws the banner each event was given, the classic one for none or an unknown one', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([
      ev({ id: 'a', title: 'Con radar', banner: 'radar' }),
      ev({ id: 'b', title: 'Con bandera', banner: 'bandera' }),
      ev({ id: 'c', title: 'Sin banner', banner: null }),
      ev({ id: 'd', title: 'Desconocido', banner: 'no-existe' }),
    ]);
    render(<EventsScreen />);
    await screen.findAllByRole('article');
    const art = (name: string) => screen.getByRole('article', { name }).querySelector('img') as HTMLImageElement;
    expect(art('Con radar').getAttribute('src')).toBe('/eventos/banners/radar.svg');
    expect(art('Con bandera').getAttribute('src')).toBe('/eventos/banners/bandera.svg');
    expect(art('Sin banner').getAttribute('src')).toBe('/evento-banner-activo.png');
    expect(art('Desconocido').getAttribute('src')).toBe('/evento-banner-activo.png');
    expect(art('Con radar').className).not.toContain('grayscale'); // running: full colour
  });

  it('greys a new banner while the event has not started, and swaps the classic one for its locked image', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([
      ev({ id: 'a', title: 'Radar luego', banner: 'radar', starts_at: '2026-12-13T15:00:00Z', ends_at: '2026-12-13T20:00:00Z' }),
      ev({ id: 'b', title: 'Clasico luego', banner: null, starts_at: '2026-12-13T15:00:00Z', ends_at: '2026-12-13T20:00:00Z' }),
    ]);
    render(<EventsScreen />);
    await screen.findAllByRole('article');
    const radar = screen.getByRole('article', { name: 'Radar luego (bloqueado)' }).querySelector('img') as HTMLImageElement;
    const classic = screen.getByRole('article', { name: 'Clasico luego (bloqueado)' }).querySelector('img') as HTMLImageElement;
    expect(radar.getAttribute('src')).toBe('/eventos/banners/radar.svg');
    expect(radar.className).toContain('grayscale');
    expect(classic.getAttribute('src')).toBe('/evento-banner-bloqueado.png');
    expect(classic.className).not.toContain('grayscale');
  });

  it('puts the same banner on the hero of the detail', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([ev({ banner: 'bandera' })]);
    render(<EventsScreen />);
    await screen.findByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'RETO RELÁMPAGO' }));
    const hero = screen.getByRole('region', { name: 'Cuenta regresiva del evento' }).querySelector('img') as HTMLImageElement;
    expect(hero.getAttribute('src')).toBe('/eventos/banners/bandera.svg');
  });

  it('says so when the events cannot be loaded', async () => {
    (api.events.list as jest.Mock).mockRejectedValue(new Error('red'));
    render(<EventsScreen />);
    await waitFor(() => expect(screen.getByText('no se pudieron cargar los eventos')).toBeInTheDocument());
    for (const text of MOCK_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument();
  });
});

describe('/eventos — report point', () => {
  it('has one general report link for the whole module', async () => {
    (api.events.list as jest.Mock).mockResolvedValue([]);
    render(<EventsScreen />);
    await screen.findByText('no hay eventos por ahora');
    expect(screen.getAllByRole('button', { name: /reportar/i })).toHaveLength(1);
  });
});
