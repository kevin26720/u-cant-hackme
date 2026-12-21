import { NODES, NODE_COUNT, Z_CAMERA_MAX } from './tunnel-geometry';

/**
 * The script of the inaugural scene as a pure function of time (ms since the play began): the camera moves along
 * the curved tunnel, accelerating, meets five nodes, dives into the panther's mouth, a flash, and black. The loop
 * itself (one play every 20 s) is driven by lib/use-timed-loop.ts.
 */
export { NODE_COUNT };
/** One play of the scene; the rest of each 20 s cycle the canvas stays black. */
export const SCENE_MS = 8200;
export const SCENE_PERIOD_MS = 20_000;

const FADE_IN = 500;
const TRAVEL: [number, number] = [500, 7000];
export const IMPACT_MS = TRAVEL[1];
const FLASH_MS = 700;
const FADE_OUT: [number, number] = [7500, 8200];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Camera position along the tunnel: starts slow and keeps accelerating towards the mouth. */
const zAt = (s: number) => Z_CAMERA_MAX * (0.3 * s + 0.7 * Math.pow(s, 2.2));

export interface SceneState {
  /** Opacity of the whole picture: 0 = black canvas. */
  fade: number;
  /** Camera depth. */
  z: number;
  /** 0..1, how fast the camera goes (stretches the light streaks). */
  speed: number;
  /** Nodes already passed. */
  passed: number;
  /** How close the panther is, 0..1 (its opacity grows with it). */
  approach: number;
  /** Flash of the impact, 0..1. */
  flash: number;
  /** Little tremor right after the impact (0..1). */
  shake: number;
}

/** The picture at rest for people who asked for less motion: the whole scene, still, camera at the start. */
export const STILL: SceneState = { fade: 1, z: 0, speed: 0, passed: 0, approach: 1, flash: 0, shake: 0 };
/** Black canvas (the rest of the cycle). */
export const BLACK: SceneState = { fade: 0, z: 0, speed: 0, passed: 0, approach: 0, flash: 0, shake: 0 };

export function sceneAt(t: number): SceneState {
  const s = clamp01((t - TRAVEL[0]) / (TRAVEL[1] - TRAVEL[0]));
  const z = zAt(s);
  const sinceImpact = t - IMPACT_MS;
  return {
    fade: Math.min(clamp01(t / FADE_IN), 1 - clamp01((t - FADE_OUT[0]) / (FADE_OUT[1] - FADE_OUT[0]))),
    z,
    speed: t < TRAVEL[0] || t >= TRAVEL[1] ? 0 : clamp01((0.3 + 1.54 * Math.pow(s, 1.2)) / 1.84),
    passed: NODES.filter((n) => n.z < z + 0.5).length,
    approach: clamp01(z / Z_CAMERA_MAX),
    flash: sinceImpact < 0 || sinceImpact > FLASH_MS ? 0 : Math.sin((sinceImpact / FLASH_MS) * Math.PI),
    shake: sinceImpact < 0 || sinceImpact > 500 ? 0 : 1 - sinceImpact / 500,
  };
}
