import { act, render, screen, within } from '@testing-library/react';
import { CyberNewsWidget } from '@/components/cyber-news-widget';
import { api } from '@/lib/api';

// The scroll-reveal wrapper needs IntersectionObserver; here it is just a section.
jest.mock('framer-motion', () => {
  const React = require('react');
  return {
    motion: new Proxy({}, { get: () => ({ children, initial, whileInView, viewport, transition, ...rest }: any) => React.createElement('section', rest, children) }),
  };
});
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, news: { latest: jest.fn() } } };
});
const latest = api.news.latest as jest.Mock;

// jsdom has no 2D canvas: a recording stand-in that accepts every call.
const drawn: string[] = [];
const fakeCtx = () => new Proxy({}, {
  get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: () => {} }) : (...a: unknown[]) => { drawn.push(String(k)); return a; }),
  set: () => true,
});
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = jest.fn(() => fakeCtx()) as never;
});
const item = (n: number) => ({ id: String(n), source: `Fuente ${n}`, url: `https://x.test/${n}`, title: `Noticia ${n}`, summary: 'Resumen' });

beforeEach(() => {
  jest.useFakeTimers();
  document.documentElement.removeAttribute('data-reduce-motion');
  latest.mockReset();
  drawn.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
  document.documentElement.removeAttribute('data-reduce-motion');
});

const mount = async () => {
  const utils = render(<CyberNewsWidget />);
  await act(async () => {});
  return utils;
};

describe('Resumen de amenazas — inaugural post', () => {
  it('is the first entry when there is no news, instead of the empty text; "VER TODO" stays', async () => {
    latest.mockResolvedValue({ items: [] });
    await mount();
    const post = screen.getByTestId('inaugural-post');
    expect(post).toHaveTextContent('U Can’t Hack Me da inicio: laboratorios prácticos donde podrás aprender ciberseguridad.');
    expect(within(post).getByRole('link', { name: /Conocer la plataforma/ })).toHaveAttribute('href', '/documentation');
    expect(screen.queryByText(/tranquilo/i)).toBeNull();
    expect(screen.getByRole('link', { name: 'VER TODO' })).toHaveAttribute('href', '/login');
  });

  it('comes before the news and leaves room for two of them (same block height as four cards)', async () => {
    latest.mockResolvedValue({ items: [1, 2, 3, 4].map(item) });
    await mount();
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveAttribute('data-testid', 'inaugural-post');
    expect(screen.getByText('Noticia 1')).toBeInTheDocument();
    expect(screen.queryByText('Noticia 3')).toBeNull();
  });

  it('keeps the error notice and still shows the inaugural post when the feed fails', async () => {
    latest.mockRejectedValue(new Error('down'));
    await mount();
    expect(screen.getByText(/No se pudo cargar el feed/)).toBeInTheDocument();
    expect(screen.getByTestId('inaugural-post')).toBeInTheDocument();
  });

  const canvas = () => screen.getByTestId('panther-canvas');
  const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  it('rests black, plays the scene once every 20 s, and goes black again until the next play', async () => {
    latest.mockResolvedValue({ items: [] });
    await mount();
    expect(canvas()).toHaveAttribute('data-phase', 'rest'); // black until the first play
    await advance(600 + 2000);
    expect(canvas()).toHaveAttribute('data-phase', 'play');
    expect(drawn).toContain('fillRect');
    await advance(7000); // 9.6 s after mount: the play (8.2 s) is over
    expect(canvas()).toHaveAttribute('data-phase', 'rest');
    await advance(7000); // 16.6 s: still in the rest (the next play starts at 20.6 s)
    expect(canvas()).toHaveAttribute('data-phase', 'rest');
    await advance(6000); // 22.6 s: 20 s after the first play started, plus 2 s of it
    expect(canvas()).toHaveAttribute('data-phase', 'play');
  });

  it('the camera goes through the five nodes in order during a play', async () => {
    latest.mockResolvedValue({ items: [] });
    await mount();
    const seen: number[] = [];
    for (let i = 0; i < 90; i++) {
      await advance(100);
      const n = Number(canvas().dataset.passed);
      if (seen[seen.length - 1] !== n) seen.push(n);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 0]); // 5 nodes passed, then black again (counter reset)
  });

  it('cancels its timeout and its frame on unmount, and nothing fires afterwards', async () => {
    latest.mockResolvedValue({ items: [] });
    const clearT = jest.spyOn(global, 'clearTimeout');
    const cancelF = jest.spyOn(global, 'cancelAnimationFrame');
    const raf = jest.spyOn(global, 'requestAnimationFrame');
    const setT = jest.spyOn(global, 'setTimeout');
    const { unmount } = await mount();
    await advance(1500); // mid-play: a frame is pending
    unmount();
    expect(clearT).toHaveBeenCalled();
    expect(cancelF).toHaveBeenCalled();
    const framesAfter = raf.mock.calls.length;
    const timeoutsAfter = setT.mock.calls.filter(([, ms]) => ms === 20_000).length;
    await advance(90_000); // four more periods: no new frame, no new 20 s timeout
    expect(raf.mock.calls.length).toBe(framesAfter);
    expect(setT.mock.calls.filter(([, ms]) => ms === 20_000).length).toBe(timeoutsAfter);
    raf.mockRestore();
    setT.mockRestore();
    clearT.mockRestore();
    cancelF.mockRestore();
  });

  it('does not play while the tab is hidden', async () => {
    latest.mockResolvedValue({ items: [] });
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await mount();
    await advance(5000);
    expect(canvas()).toHaveAttribute('data-phase', 'rest');
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('under "menos animaciones" it is a still card with the scene drawn once: no timer, no frames, never black', async () => {
    document.documentElement.setAttribute('data-reduce-motion', '');
    latest.mockResolvedValue({ items: [] });
    const setT = jest.spyOn(global, 'setTimeout');
    const raf = jest.spyOn(global, 'requestAnimationFrame');
    await mount();
    expect(setT.mock.calls.filter(([, ms]) => ms === 600 || ms === 20_000)).toHaveLength(0);
    await advance(120_000);
    expect(raf).not.toHaveBeenCalled();
    expect(canvas()).toHaveAttribute('data-phase', 'still');
    expect(drawn.length).toBeGreaterThan(0);
    expect(screen.getByTestId('inaugural-post')).toHaveTextContent('da inicio');
    setT.mockRestore();
    raf.mockRestore();
  });

  it('is a tall card, narrower than the section, with an accessible description of the scene', async () => {
    latest.mockResolvedValue({ items: [] });
    await mount();
    const post = screen.getByTestId('inaugural-post');
    expect(post.className).toMatch(/max-w-\[1080px\]/);
    expect(post.className).toMatch(/\bmx-auto\b/);
    expect(screen.getByTestId('inaugural-stage').className).toMatch(/aspect-\[2\/1\]/);
    expect(canvas()).toHaveAttribute('role', 'img');
    expect(canvas().getAttribute('aria-label')).toMatch(/cinco nodos/);
  });

  it('speaks English with lang="en"', async () => {
    latest.mockResolvedValue({ items: [] });
    render(<CyberNewsWidget lang="en" />);
    await act(async () => {});
    expect(screen.getByTestId('inaugural-post')).toHaveTextContent('kicks off');
  });
});
