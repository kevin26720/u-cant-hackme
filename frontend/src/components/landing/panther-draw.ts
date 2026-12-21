import {
  MOUTH_UV, NODES, NODE_WORLD_SIZE, PANTHER_ASPECT, PANTHER_WORLD_WIDTH, VIEW_DEPTH, Z_END,
  centerX, centerY, project, radiusAt,
} from './tunnel-geometry';
import type { SceneState } from './panther-timeline';

export interface Assets {
  panther: HTMLImageElement | null;
  icons: Array<HTMLImageElement | null>;
}

const NEON = '155,232,1';
const RINGS_EVERY = 4;
const SIDES = 14;

/** Light streaks (the beam's wake): fixed points of the tunnel, so they rush past the camera as it moves. */
const STREAKS = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 70 }, (_, i) => ({ z: (i / 70) * Z_END + rnd() * 1.4, a: rnd() * Math.PI * 2, r: 0.2 + rnd() * 0.75 }));
})();

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ready = (img: HTMLImageElement | null): img is HTMLImageElement => !!img && img.complete && img.naturalWidth > 0;

/** Draws one frame of the scene on a W × H canvas: black background, then (if visible) the panther at the end of
 *  the tunnel, the tunnel's wireframe, the glowing track the beam follows, the light streaks, the five nodes and
 *  the flash of the impact. Perspective is a plain pinhole camera at depth `st.z` looking down the tunnel. */
export function drawScene(ctx: CanvasRenderingContext2D, W: number, H: number, st: SceneState, assets: Assets) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (st.fade <= 0.001) return;

  const u = W / 700; // line widths and glows scale with the stage
  const f = H * 0.8;
  const cx = W / 2;
  const cy = H / 2;
  const zc = st.z;
  const camX = centerX(zc);
  const camY = centerY(zc);

  ctx.save();
  ctx.globalAlpha = st.fade;
  // The camera banks into the bends (snake feeling) and trembles a little after the impact.
  const roll = -(centerX(zc + 6) - camX) * 0.008;
  ctx.translate(cx + st.shake * Math.sin(zc * 40) * 5 * u, cy);
  ctx.rotate(roll);
  ctx.translate(-cx, -cy);

  // 1. The panther, at the end of the tunnel, its mouth on the axis.
  const dP = Math.max(1.2, Z_END - zc);
  if (ready(assets.panther)) {
    const w = (PANTHER_WORLD_WIDTH * f) / dP;
    const h = w * PANTHER_ASPECT;
    const m = project(centerX(Z_END) - camX, centerY(Z_END) - camY, dP, f, cx, cy);
    ctx.globalAlpha = st.fade * (0.45 + 0.55 * st.approach);
    ctx.drawImage(assets.panther, m.x - MOUTH_UV.u * w, m.y - MOUTH_UV.v * h, w, h);
    ctx.globalAlpha = st.fade;
  }

  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 2. The tunnel: rings every few units, joined by lines.
  const zStart = Math.ceil((zc + 1) / RINGS_EVERY) * RINGS_EVERY;
  let prev: Array<{ x: number; y: number }> | null = null;
  let prevAlpha = 0;
  for (let z = zStart; z <= Math.min(Z_END, zc + VIEW_DEPTH); z += RINGS_EVERY) {
    const d = z - zc;
    const alpha = Math.pow(clamp01(1 - d / VIEW_DEPTH), 1.3) * 0.6 * clamp01(d / 3);
    const R = radiusAt(z);
    const pts = Array.from({ length: SIDES }, (_, k) => {
      const a = (k / SIDES) * Math.PI * 2;
      const p = project(centerX(z) + R * Math.cos(a) - camX, centerY(z) + R * Math.sin(a) - camY, d, f, cx, cy);
      return { x: p.x, y: p.y };
    });
    ctx.strokeStyle = `rgba(${NEON},${alpha})`;
    ctx.lineWidth = 1.3 * u;
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    if (prev) {
      ctx.strokeStyle = `rgba(${NEON},${(alpha + prevAlpha) / 2 * 0.55})`;
      ctx.beginPath();
      pts.forEach((p, k) => {
        ctx.moveTo(prev![k].x, prev![k].y);
        ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
    }
    prev = pts;
    prevAlpha = alpha;
  }

  // 3. The glowing track along the axis: the way the beam goes, ending in the mouth.
  ctx.shadowColor = `rgba(${NEON},0.9)`;
  ctx.shadowBlur = 10 * u;
  ctx.lineWidth = 2.6 * u;
  let last: { x: number; y: number } | null = null;
  for (let z = Math.max(zc + 1, 1); z <= Math.min(Z_END, zc + VIEW_DEPTH); z += 1.5) {
    const d = z - zc;
    const p = project(centerX(z) - camX, centerY(z) - camY, d, f, cx, cy);
    if (last) {
      ctx.strokeStyle = `rgba(${NEON},${Math.pow(clamp01(1 - d / VIEW_DEPTH), 0.8) * 0.9})`;
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    last = p;
  }
  ctx.shadowBlur = 0;

  // 4. Light streaks: longer the faster the camera goes.
  ctx.lineWidth = 1.4 * u;
  for (const s of STREAKS) {
    const d = s.z - zc;
    if (d < 1.2 || d > 60) continue;
    const R = radiusAt(s.z) * s.r;
    const x = centerX(s.z) + R * Math.cos(s.a) - camX;
    const y = centerY(s.z) + R * Math.sin(s.a) - camY;
    const a = project(x, y, d, f, cx, cy);
    const b = project(x, y, d + 0.5 + st.speed * 2.4, f, cx, cy);
    ctx.strokeStyle = `rgba(${NEON},${(1 - d / 60) * (0.25 + 0.6 * st.speed)})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // 5. The five nodes, lit as the camera reaches them, with a burst as it goes through.
  ctx.globalCompositeOperation = 'source-over';
  NODES.map((_, i) => NODES.length - 1 - i).forEach((i) => {
    const n = NODES[i];
    const d = n.z - zc;
    if (d < 0.8 || d > VIEW_DEPTH) return;
    const p = project(centerX(n.z) + n.ox - camX, centerY(n.z) + n.oy - camY, d, f, cx, cy);
    const size = Math.min(NODE_WORLD_SIZE * p.s, H * 0.9);
    const lit = clamp01(1 - d / 14);
    const far = Math.pow(clamp01(1 - d / VIEW_DEPTH), 0.5);
    ctx.globalAlpha = st.fade * far;
    const g = ctx.createRadialGradient(p.x, p.y, size * 0.2, p.x, p.y, size * 1.3);
    g.addColorStop(0, `rgba(${NEON},${0.12 + 0.6 * lit})`);
    g.addColorStop(1, `rgba(${NEON},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, size * 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0C1222';
    ctx.strokeStyle = `rgba(${NEON},${0.35 + 0.65 * lit})`;
    ctx.lineWidth = Math.max(1, size * 0.07);
    ctx.beginPath();
    ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const icon = assets.icons[i];
    if (ready(icon)) {
      ctx.globalAlpha = st.fade * far * (0.5 + 0.5 * lit);
      ctx.drawImage(icon, p.x - size * 0.32, p.y - size * 0.32, size * 0.64, size * 0.64);
    }
    if (d < 3) {
      const burst = 1 - d / 3;
      ctx.globalAlpha = st.fade * burst;
      ctx.strokeStyle = `rgba(${NEON},0.9)`;
      ctx.lineWidth = Math.max(1, size * 0.05);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (size / 2) * (1 + burst * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = st.fade;

  // 6. The flash of the impact.
  if (st.flash > 0) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.7);
    g.addColorStop(0, `rgba(235,255,170,${st.flash})`);
    g.addColorStop(0.5, `rgba(${NEON},${st.flash * 0.6})`);
    g.addColorStop(1, `rgba(${NEON},0)`);
    ctx.fillStyle = g;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillRect(-W, -H, W * 3, H * 3);
  }
  ctx.restore();
}
