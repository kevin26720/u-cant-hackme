import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Typewriter } from '@/components/skill-tree/typewriter';
import { SkillTreeSvgLayer } from '@/components/skill-tree/skill-tree-svg-layer';
import { MotionProvider } from '@/components/motion-provider';
import { SettingsScreen } from '@/components/settings/settings-screen';
import { AppSidebar } from '@/components/skill-tree/app-shell';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import {
  REDUCE_MOTION_ATTR, REDUCE_MOTION_STORAGE_KEY, applyReduceMotion, prefersReducedMotion,
} from '@/lib/reduced-motion';
import type { SkillNode } from '@/components/skill-tree/types';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: { ...actual.api, auth: { ...actual.api.auth, me: jest.fn(), updateSettings: jest.fn() } },
  };
});

const html = () => document.documentElement;

beforeEach(() => {
  jest.clearAllMocks();
  html().removeAttribute(REDUCE_MOTION_ATTR);
  window.localStorage.clear();
  useAuth.setState({ user: null, isLoading: true });
});

describe('reduced-motion helpers (Phase 9B)', () => {
  it('the account attribute alone is enough (jsdom has no OS preference)', () => {
    expect(prefersReducedMotion()).toBe(false);
    applyReduceMotion(true);
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(true);
    expect(window.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBe('1');
    expect(prefersReducedMotion()).toBe(true);
    applyReduceMotion(false);
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(false);
    expect(window.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY)).toBeNull();
  });

  it('the OS preference counts too', () => {
    const original = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() });
    try {
      expect(prefersReducedMotion()).toBe(true);
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('MotionProvider mirrors the account setting on <html>', () => {
  it('sets the attribute for a user with reduce_motion and removes it for one without', () => {
    render(<MotionProvider><span>x</span></MotionProvider>);
    act(() => useAuth.setState({ user: { id: '1', email: 'a@b.c', role: 'user', reduce_motion: true }, isLoading: false }));
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(true);
    act(() => useAuth.setState({ user: { id: '1', email: 'a@b.c', role: 'user', reduce_motion: false }, isLoading: false }));
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(false);
  });

  it('applies the value remembered on this browser before /auth/me answers', () => {
    window.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, '1');
    render(<MotionProvider><span>x</span></MotionProvider>);
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(true);
  });
});

describe('Typewriter', () => {
  it('types with a blinking cursor by default', () => {
    const { container } = render(<Typewriter text="hola mundo" />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('');
    expect(container.querySelector('.term-cursor')).not.toBeNull();
  });

  it('with "menos animaciones" shows the whole text at once and no cursor', () => {
    applyReduceMotion(true);
    const { container } = render(<Typewriter text="hola mundo" />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('hola mundo');
    expect(container.querySelector('.term-cursor')).toBeNull();
  });

  it('reacts when the setting changes while it is on screen', async () => {
    const { container } = render(<Typewriter text="hola mundo" />);
    // The MutationObserver reports in a microtask: async act flushes it.
    await act(async () => applyReduceMotion(true));
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('hola mundo');
    expect(container.querySelector('.term-cursor')).toBeNull();
  });
});

describe('SkillTreeSvgLayer light pulses', () => {
  const node = (id: string, status: SkillNode['status'], x: number): SkillNode =>
    ({ id, status, x, y: 50, color: '#9BE801', branch: 'web' } as unknown as SkillNode);
  const props = {
    nodes: [node('a', 'completed', 10), node('b', 'available', 200)],
    edges: [{ from: 'a', to: 'b' }],
    trunkLines: [],
    width: 300,
    height: 100,
  };

  it('lit branches carry the animateMotion lights', () => {
    const { container } = render(<SkillTreeSvgLayer {...props} />);
    expect(container.querySelectorAll('animateMotion').length).toBe(2);
  });

  it('with "menos animaciones" no light travels along the branches', () => {
    applyReduceMotion(true);
    const { container } = render(<SkillTreeSvgLayer {...props} />);
    expect(container.querySelectorAll('animateMotion').length).toBe(0);
    expect(container.querySelector('path[id^="st-edge-path-"]')).not.toBeNull();
  });
});

describe('SettingsScreen (/ajustes)', () => {
  const signedIn = (reduce_motion: boolean) => {
    const user = { id: '1', email: 'a@b.c', role: 'user', nickname: 'ana', reduce_motion };
    (api.auth.me as jest.Mock).mockResolvedValue(user);
    useAuth.setState({ user, isLoading: false });
  };

  it('the switch shows the account value and saves the new one', async () => {
    const user = userEvent.setup();
    signedIn(false);
    (api.auth.updateSettings as jest.Mock).mockResolvedValue({ id: '1', email: 'a@b.c', role: 'user', reduce_motion: true });
    render(<MotionProvider><SettingsScreen /></MotionProvider>);
    const sw = await screen.findByRole('switch', { name: 'Menos animaciones' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    expect(api.auth.updateSettings).toHaveBeenCalledWith({ reduce_motion: true });
    expect(await screen.findByText('Guardado.')).toBeInTheDocument();
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(useAuth.getState().user?.reduce_motion).toBe(true);
    expect(html().hasAttribute(REDUCE_MOTION_ATTR)).toBe(true);
  });

  it('keeps the old value and shows the error when saving fails', async () => {
    const user = userEvent.setup();
    signedIn(true);
    const { ApiError } = jest.requireActual('@/lib/api');
    (api.auth.updateSettings as jest.Mock).mockRejectedValue(new ApiError(500, 'Error interno'));
    render(<SettingsScreen />);
    const sw = await screen.findByRole('switch', { name: 'Menos animaciones' });
    await user.click(sw);
    expect(await screen.findByText('Error interno')).toBeInTheDocument();
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });
});

describe('AppSidebar', () => {
  it('"ajustes" is a working entry now', async () => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={onNavigate} />);
    const btn = screen.getByRole('button', { name: /ajustes/ });
    expect(btn).toBeEnabled();
    await user.click(btn);
    expect(onNavigate).toHaveBeenCalledWith('ajustes');
  });

  it('sets its own typeface (JetBrains Mono) instead of inheriting it from the screen that hosts it', () => {
    // /mapa sets font-terminal on its root and the other screens do not: the rail must look the same everywhere.
    render(<AppSidebar active="eventos" isAdmin={false} onNavigate={jest.fn()} />);
    const rail = screen.getByRole('button', { name: /retos/ }).closest('aside');
    expect(rail).toHaveClass('font-terminal');
  });
});

describe('SettingsScreen (/ajustes) — layout and sentence case', () => {
  const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  const Wrapped = () => <MotionProvider><SettingsScreen /></MotionProvider>;
  const me = { id: '1', email: 'a@b.c', role: 'user', nickname: 'ana', reduce_motion: false, has_password: true };
  beforeEach(() => {
    (api.auth.me as jest.Mock).mockResolvedValue(me);
    useAuth.setState({ user: me as never, isLoading: false });
  });

  it('every card title starts with a capital letter and none uses the lowercase class', async () => {
    render(<Wrapped />);
    await screen.findByRole('switch', { name: 'Menos animaciones' });
    const expected = ['Menos animaciones', 'Documentación y ayuda', 'Cambiar contraseña', 'Código de recuperación', 'Cuentas vinculadas', 'Soporte'];
    for (const t of expected) expect(titles()).toContain(t);
    for (const h of screen.getAllByRole('heading', { level: 2 })) {
      expect(h.textContent?.[0]).toBe(h.textContent?.[0].toUpperCase());
      expect(h.className).not.toMatch(/\blowercase\b/);
    }
  });

  it('the cards sit in one two-column grid, in pairs, with the documentation link and the support actions inside', async () => {
    render(<Wrapped />);
    await screen.findByRole('switch', { name: 'Menos animaciones' });
    const grid = screen.getByText('Menos animaciones').closest('section')!.parentElement!;
    expect(grid.className).toMatch(/grid-cols-2/);
    expect(grid.className).toMatch(/gap-8/);
    const cards = [...grid.children].filter((c) => c.tagName === 'SECTION');
    expect(cards).toHaveLength(6);
    expect(cards.map((c) => c.querySelector('h2')?.textContent)).toEqual([
      'Menos animaciones', 'Documentación y ayuda', 'Cambiar contraseña', 'Código de recuperación', 'Cuentas vinculadas', 'Soporte',
    ]);
    expect(within(cards[1] as HTMLElement).getByTestId('ajustes-documentation-link')).toHaveAttribute('href', '/documentation');
    expect(within(cards[5] as HTMLElement).getByRole('button', { name: /reportar un problema/i })).toBeInTheDocument();
  });

  it('an odd number of cards leaves no half-empty row: the last one takes the whole row', async () => {
    const social = { ...me, has_password: false }; // signed up with Google: no password card
    (api.auth.me as jest.Mock).mockResolvedValue(social);
    useAuth.setState({ user: social as never, isLoading: false });
    render(<Wrapped />);
    await screen.findByRole('switch', { name: 'Menos animaciones' });
    const grid = screen.getByText('Menos animaciones').closest('section')!.parentElement!;
    expect([...grid.children].filter((c) => c.tagName === 'SECTION')).toHaveLength(5);
    expect(grid.className).toContain('[&>section:last-of-type:nth-of-type(odd)]:col-span-2');
  });
});
