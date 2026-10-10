'use client';

import { useEffect, useRef } from 'react';

// Pixel sampling stride, in sample-canvas pixels — lower = more particles,
// higher = fewer but faster. Sampling happens on a fixed-resolution
// offscreen canvas (DETAIL_W below), not the small on-screen canvas, so
// detail doesn't collapse into visible blocks on a half-width login panel.
// (3 + DETAIL_W 1200 briefly landed here and pushed particle count into the
// tens of thousands — enough fillRect calls per frame to hang the page on
// anything but a high-end machine. This is the tuned-back-down middle
// ground: still noticeably finer than the original STRIDE-6-on-the-small-
// canvas version, without the freeze.)
const STRIDE = 5;
// Offscreen sampling resolution — independent of how big the panel actually
// renders at. Higher = finer/smoother silhouette, more particles.
const DETAIL_W = 800;
// Fills more than the container's natural contain-fit box, so the panther
// reads bigger — the aside it sits in clips overflow, so this just crops
// the edges slightly instead of distorting anything.
const FILL_SCALE = 1.3;
// Animation timing (ms). Both holds got reported as feeling like ~1s even
// after the first slowdown pass — pushed well past that this time so
// "formed" and "scattered" both read as a clear, unhurried pause. Everything
// lands around the same ~3s scale so no leg of the cycle feels rushed next
// to the others.
const HOLD_FORMED = 3200;
const DISINTEGRATE_DUR = 3000;
const HOLD_SCATTERED = 3000;
const INTEGRATE_DUR = 3000;

type Phase = 'formed' | 'disintegrating' | 'scattered' | 'integrating';

interface Particle {
  // Original pixel position on canvas
  ox: number;
  oy: number;
  // Current position
  x: number;
  y: number;
  // Target position (for integration)
  tx: number;
  ty: number;
  // Scattered target position
  sx: number;
  sy: number;
  r: number;
  g: number;
  b: number;
  a: number;
  size: number;
  // Per-particle idle-drift signature — keeps the field alive instead of
  // freezing solid during the formed/scattered holds.
  jPhaseX: number;
  jPhaseY: number;
  jSpeed: number;
}

/**
 * Panther rendered as a particle field sampled from the source image's own
 * pixels (real color per particle, not a colorized silhouette) — it holds
 * formed, disintegrates outward into scattered dust, holds, then
 * reintegrates. Alternative to PantherMatrix's dot-matrix silhouette,
 * gated behind FEATURE_FLAGS.newPantherAnimation in the auth layout.
 */
export function PantherDisintegrate({ src = '/d8d47.png' }: { src?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<{
    particles: Particle[];
    phase: Phase;
    phaseStart: number;
    animId: number;
    gen: number;
  }>({
    particles: [],
    phase: 'formed',
    phaseStart: 0,
    animId: 0,
    gen: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Identifies this mount's setup/draw pair. If React (Strict Mode,
    // Fast Refresh) ever re-runs this effect while an older run's async
    // image-load → rAF chain is still in flight, the stale run's draw loop
    // checks this and quits instead of drawing a second, out-of-sync
    // particle field on top of the current one — that double-draw was
    // reading as a glitch/flash right as the panther loads in.
    const myGen = ++stateRef.current.gen;
    canvas.style.opacity = '0';

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;

    let setupRaf = 0;
    let cancelled = false;

    img.onload = () => {
      // The container can still measure 0×0 on the very first paint (the
      // grid/flex layout that gives the aside its real size hasn't run
      // yet), which made getImageData throw "source width is 0". Retry
      // on the next frame instead of assuming layout is ready.
      const trySetup = () => {
        if (cancelled || stateRef.current.gen !== myGen) return;
        const container = canvas.parentElement!;
        const maxW = container.clientWidth;
        const maxH = container.clientHeight;
        if (maxW === 0 || maxH === 0) {
          setupRaf = requestAnimationFrame(trySetup);
          return;
        }
        setup(maxW, maxH);
      };
      setupRaf = requestAnimationFrame(trySetup);
    };

    function setup(maxW: number, maxH: number) {
      // Size canvas to fill container, preserving image aspect ratio
      const aspect = img.width / img.height;
      let cw = maxW;
      let ch = cw / aspect;
      if (ch > maxH) {
        ch = maxH;
        cw = ch * aspect;
      }
      cw *= FILL_SCALE;
      ch *= FILL_SCALE;
      // On-screen canvas: backing store at full device-pixel density so
      // squares render crisp instead of blurry-upscaled on HiDPI/retina
      // displays; everything drawn to it afterward uses CSS-pixel (cw×ch)
      // coordinates via the ctx.scale below.
      const dpr = window.devicePixelRatio || 1;
      canvas!.width = cw * dpr;
      canvas!.height = ch * dpr;
      canvas!.style.width = `${cw}px`;
      canvas!.style.height = `${ch}px`;
      ctx!.scale(dpr, dpr);

      // Sample from a fixed-resolution offscreen canvas rather than the
      // (often much smaller) on-screen one, so particle density — and thus
      // how fine the silhouette looks — doesn't depend on how big the
      // login panel happens to render at.
      const dw = Math.min(DETAIL_W, img.width);
      const dh = dw / aspect;
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = dw;
      sampleCanvas.height = dh;
      const sctx = sampleCanvas.getContext('2d')!;
      // Mirrored for the same reason as before — source panther faces
      // left, this reads left-to-right — sampled post-flip so particles
      // scatter/reform in the mirrored orientation.
      sctx.save();
      sctx.scale(-1, 1);
      sctx.drawImage(img, -dw, 0, dw, dh);
      sctx.restore();
      const imgData = sctx.getImageData(0, 0, dw, dh);
      const data = imgData.data;

      // Maps sample-space coordinates to the display's CSS-pixel space.
      const toDisplay = cw / dw;

      const particles: Particle[] = [];
      const cxCenter = cw / 2;
      const cyCenter = ch / 2;

      for (let sy = 0; sy < dh; sy += STRIDE) {
        for (let sx0 = 0; sx0 < dw; sx0 += STRIDE) {
          const idx = (sy * dw + sx0) * 4;
          const a = data[idx + 3];
          if (a < 30) continue; // skip transparent/near-transparent

          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];

          const x = sx0 * toDisplay;
          const y = sy * toDisplay;

          // Scattered position: radiate outward from center with some randomness
          const dx = x - cxCenter;
          const dy = y - cyCenter;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const scatter = 0.6 + Math.random() * 0.8;
          const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.2;
          const spreadDist = dist * scatter + Math.random() * 200 - 100;

          particles.push({
            ox: x,
            oy: y,
            x,
            y,
            tx: x,
            ty: y,
            sx: cxCenter + Math.cos(angle) * spreadDist,
            sy: cyCenter + Math.sin(angle) * spreadDist,
            r,
            g,
            b,
            a,
            size: STRIDE * toDisplay * (0.7 + Math.random() * 0.6),
            jPhaseX: Math.random() * Math.PI * 2,
            jPhaseY: Math.random() * Math.PI * 2,
            jSpeed: 0.6 + Math.random() * 0.8,
          });
        }
      }

      if (stateRef.current.gen !== myGen) return; // superseded mid-setup

      stateRef.current.particles = particles;
      stateRef.current.phase = 'formed';
      stateRef.current.phaseStart = performance.now();
      // Fully assembled and about to draw its first frame — fade in
      // instead of popping straight from blank to the full silhouette.
      canvas!.style.transition = 'opacity 500ms ease';
      canvas!.style.opacity = '1';

      // Both transitions start from a hold (zero velocity) and end at the
      // next hold (also zero velocity) — an ease-in-out is the only curve
      // that matches both boundaries. Plain ease-in/ease-out here meant one
      // end of the motion still had full velocity right as it hit a static
      // hold, reading as a sudden stop or a jerky start — not a smooth loop.
      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      function draw(now: number) {
        if (stateRef.current.gen !== myGen) return; // a newer mount took over

        const state = stateRef.current;
        const ps = state.particles;

        // Elapsed time since the CURRENT phase started, used only to decide
        // whether it's time to advance to the next one.
        const holdElapsed = now - state.phaseStart;

        // Phase transitions
        if (state.phase === 'formed' && holdElapsed >= HOLD_FORMED) {
          state.phase = 'disintegrating';
          state.phaseStart = now;
        } else if (state.phase === 'disintegrating' && holdElapsed >= DISINTEGRATE_DUR) {
          state.phase = 'scattered';
          state.phaseStart = now;
          // Snap particles to scattered positions
          for (const p of ps) { p.x = p.sx; p.y = p.sy; }
        } else if (state.phase === 'scattered' && holdElapsed >= HOLD_SCATTERED) {
          state.phase = 'integrating';
          state.phaseStart = now;
        } else if (state.phase === 'integrating' && holdElapsed >= INTEGRATE_DUR) {
          state.phase = 'formed';
          state.phaseStart = now;
          // Snap to formed positions
          for (const p of ps) { p.x = p.ox; p.y = p.oy; }
        }

        // Recomputed AFTER the block above — phaseStart may have just been
        // reset to `now` this same frame. Reusing the pre-transition
        // `holdElapsed` here (both were the same variable in an earlier
        // version) fed the just-started phase a stale elapsed time carried
        // over from whichever phase just ended, so its very first rendered
        // frame jumped straight to ~50-80% through the transition curve
        // and snapped back to 0% the frame after — a real, visible pop
        // twice per cycle, not just a rounding blip.
        const elapsed = now - state.phaseStart;

        // cw/ch, not canvas.width/height — the context is already scaled
        // by devicePixelRatio, so drawing math stays in CSS-pixel space.
        ctx!.clearRect(0, 0, cw, ch);

        // Idle-drift amplitude: constant 1.6px through formed, constant 6px
        // through scattered, and interpolated between the two across each
        // transition (using the same t as the position/alpha/size lerp) so
        // it matches whichever hold it's leaving and whichever it's
        // approaching — no jump in wander amount right as a hold begins.
        let driftAmp = 1.6;

        for (const p of ps) {
          let px = p.x;
          let py = p.y;
          let alpha = p.a / 255;
          let size = p.size;

          if (state.phase === 'disintegrating') {
            const t = easeInOutCubic(Math.min(elapsed / DISINTEGRATE_DUR, 1));
            px = p.ox + (p.sx - p.ox) * t;
            py = p.oy + (p.sy - p.oy) * t;
            // Fade slightly and grow
            alpha *= 0.5 + 0.5 * (1 - t);
            size = p.size * (1 + t * 0.8);
            driftAmp = 1.6 + (6 - 1.6) * t;
          } else if (state.phase === 'scattered') {
            // Held at exactly the values disintegrating ends on (t=1 above)
            // and integrating starts from (t=0 below) — otherwise the hold
            // pops to full-size/full-opacity for its duration and snaps
            // back down, reading as a glitch/flash at both boundaries.
            alpha *= 0.5;
            size = p.size * 1.8;
            driftAmp = 6;
          } else if (state.phase === 'integrating') {
            const t = easeInOutCubic(Math.min(elapsed / INTEGRATE_DUR, 1));
            px = p.sx + (p.ox - p.sx) * t;
            py = p.sy + (p.oy - p.sy) * t;
            alpha *= 0.5 + 0.5 * t;
            size = p.size * (1 + (1 - t) * 0.8);
            driftAmp = 6 + (1.6 - 6) * t;
          }

          // Applied last, on top of whatever position the phase above
          // settled on — every phase (including mid-transition) shares the
          // same drift basis, so there's no snap when a hold begins/ends.
          const dt = now / 1000;
          px += Math.sin(dt * p.jSpeed + p.jPhaseX) * driftAmp;
          py += Math.cos(dt * p.jSpeed * 0.85 + p.jPhaseY) * driftAmp;

          ctx!.globalAlpha = Math.min(alpha, 1);
          ctx!.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
          ctx!.fillRect(px - size / 2, py - size / 2, size, size);
        }

        ctx!.globalAlpha = 1;
        state.animId = requestAnimationFrame(draw);
      }

      stateRef.current.animId = requestAnimationFrame(draw);
    };

    return () => {
      cancelled = true;
      cancelAnimationFrame(setupRaf);
      cancelAnimationFrame(stateRef.current.animId);
    };
  }, [src]);

  return (
    <div className="flex h-full w-full items-center justify-center">
      <canvas ref={canvasRef} style={{ display: 'block' }} />
    </div>
  );
}
