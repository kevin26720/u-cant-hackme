/**
 * The world of the inaugural scene, in plain numbers: a curved tunnel that runs from the camera (z = 0) to the
 * panther's mouth (z = Z_END), five challenge nodes hanging inside it, and the perspective projection that turns
 * all of it into canvas pixels. Pure functions, so the geometry can be tested without a browser.
 */
export const Z_END = 100;
export const NODE_COUNT = 5;
/** How far the camera can go: it stops just short of the panther's plane, already inside its mouth. */
export const Z_CAMERA_MAX = Z_END - 1.6;
export const VIEW_DEPTH = 75;
export const TUNNEL_RADIUS = 14;
export const NODE_WORLD_SIZE = 7;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** The bends flatten out towards the end so the tunnel lands exactly on the mouth (the centre of the picture). */
const taper = (z: number) => 1 - smooth(50, Z_END, z);

export const centerX = (z: number) => 16 * Math.sin(z * 0.075) * taper(z);
export const centerY = (z: number) => 8 * Math.sin(z * 0.11 + 0.8) * taper(z);
/** The tunnel narrows into the mouth. */
export const radiusAt = (z: number) => Math.max(5, TUNNEL_RADIUS * (1 - 0.65 * smooth(60, Z_END, z)));

/** The five nodes of the walk, in the order the camera meets them, with the app's own artwork. */
export const NODES: Array<{ z: number; ox: number; oy: number; icon: string }> = [
  { z: 16, ox: -4, oy: -2, icon: '/nodo.png' },
  { z: 32, ox: 5, oy: 3, icon: '/ojo.png' },
  { z: 47, ox: -5, oy: 3, icon: '/candadoLLave.png' },
  { z: 62, ox: 4, oy: -3, icon: '/bandera.png' },
  { z: 77, ox: -2, oy: 3, icon: '/calavera.png' },
];

/** Where the mouth is inside pantera-frontal.svg, as a fraction of the picture (viewBox 256 90 1536 1484). */
export const MOUTH_UV = { u: (1023 - 256) / 1536, v: (1010 - 90) / 1484 };
export const PANTHER_ASPECT = 1484 / 1536;
/** Width of the panther in world units: about 120 px at the far end of a 342 px high stage. */
export const PANTHER_WORLD_WIDTH = 44;

/** Perspective: a point `d` in front of the camera, offset (x, y) from its axis. */
export function project(x: number, y: number, d: number, f: number, cx: number, cy: number) {
  const s = f / d;
  return { x: cx + x * s, y: cy + y * s, s };
}
