'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useReducedMotionPref } from '@/lib/reduced-motion';
import { useTimedLoop } from '@/lib/use-timed-loop';
import { drawScene, type Assets } from './panther-draw';
import { BLACK, SCENE_MS, SCENE_PERIOD_MS, STILL, sceneAt, type SceneState } from './panther-timeline';
import { NODES } from './tunnel-geometry';

/** Fallback size when the canvas has no layout yet (first paint, tests). */
const FALLBACK = { w: 716, h: 358 };

/** Wide stage of the inaugural post: a camera flies down a curved tunnel of light through five challenge nodes
 *  and dives into the panther's mouth, then the canvas goes black until the next play (every 20 s). It is a 2D
 *  canvas with a perspective projection (see tunnel-geometry.ts / panther-draw.ts). Frames come from
 *  lib/use-timed-loop.ts; with "menos animaciones" nothing runs and the still picture is drawn once. */
export function PantherScene({ label }: { label: string }) {
  const reduced = useReducedMotionPref();
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef<SceneState>(BLACK);
  const assets = useRef<Assets>({ panther: null, icons: NODES.map(() => null) });
  const phase = useRef('rest');

  const paint = useCallback((st: SceneState, mode?: string) => {
    const el = canvas.current;
    if (!el) return;
    state.current = st;
    if (mode && phase.current !== mode) {
      phase.current = mode;
      el.dataset.phase = mode;
    }
    if (el.dataset.passed !== String(st.passed)) el.dataset.passed = String(st.passed);
    const ctx = el.getContext?.('2d');
    if (ctx) drawScene(ctx, el.width, el.height, st, assets.current);
  }, []);

  // Pictures: the panther and the five node icons (the map's own artwork). Repaint when each one arrives.
  useEffect(() => {
    const load = (src: string, set: (img: HTMLImageElement) => void) => {
      const img = new Image();
      img.onload = () => {
        set(img);
        paint(state.current);
      };
      img.src = src;
    };
    load('/pantera-frontal.svg', (img) => (assets.current.panther = img));
    NODES.forEach((n, i) => load(n.icon, (img) => (assets.current.icons[i] = img)));
  }, [paint]);

  // Size of the backing store follows the box (sharp on dense screens, capped at 2×).
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round((el.clientWidth || FALLBACK.w) * dpr);
      el.height = Math.round((el.clientHeight || FALLBACK.h) * dpr);
      paint(state.current);
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paint]);

  // Reduced motion: the still picture. Otherwise: black until the first play.
  useEffect(() => {
    if (reduced) paint(STILL, 'still');
    else paint(BLACK, 'rest');
  }, [reduced, paint]);

  useTimedLoop(
    (t) => {
      if (t >= SCENE_MS) paint(BLACK, 'rest');
      else paint(sceneAt(t), 'play');
    },
    { periodMs: SCENE_PERIOD_MS, durationMs: SCENE_MS, enabled: !reduced },
  );

  return <canvas ref={canvas} role="img" aria-label={label} data-testid="panther-canvas" data-phase="rest" data-passed="0" className="block h-full w-full" />;
}
