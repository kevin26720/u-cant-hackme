'use client';

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/reduced-motion";

const PANTHER_SRC = "/d8d47.png"; // Changed from /assets/d8d47.png to match the public directory's actual path used in the project layout

// Sampling grid, in canvas-bitmap pixels. STRIDE is the base spacing; if that yields more than
// MAX_PARTICLES the spacing is widened (and the squares grow with it) so the silhouette keeps its look
// while the per-frame cost stays bounded no matter how large the container is (hero, login panel...).
const STRIDE = 5;
const MAX_PARTICLES = 14000;
// The bitmap never needs to be larger than this: the canvas is scaled by CSS to fill its container.
const MAX_BITMAP_W = 1600;
// Scattered particles stay at least this far (bitmap px) from the canvas edges, drift included.
const SCATTER_MARGIN = 24;

// Timing (ms)  full cycle = 60 s
const HOLD_FORMED = 20000;
const BLUR_OUT = 3000;
const DISINTEGRATE_DUR = 12000;
const HOLD_SCATTERED = 10000;
const INTEGRATE_DUR = 12000;
const BLUR_IN = 3000;

type Phase =
  | "showing"      // original image, crisp
  | "blur_out"     // original blurs + fades, canvas fades in (formed pixels)
  | "disintegrating"
  | "scattered"
  | "integrating"
  | "blur_in";    // formed pixels  original image fades in sharp

interface Particle {
  ox: number; oy: number;   // original formed position
  osx: number; osy: number; // original scatter destination (constant)
  x: number; y: number;
  sx: number; sy: number;   // current scatter start (may drift-snap on integrate)
  a: number;
  color: string;            // pre-built (and interned) CSS colour: no string work per frame
  size: number;
  driftAmpX: number;
  driftAmpY: number;
  driftFreqX: number;
  driftFreqY: number;
  driftPhaseX: number;
  driftPhaseY: number;
}

const easeInCubic = (t: number) => t * t * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
// Colour channels rounded to multiples of 8: the artwork is flat lime, so this is invisible but leaves a
// handful of distinct colours, and the draw loop only touches fillStyle when the colour changes.
const q8 = (v: number) => Math.min(255, (v + 4) & ~7);

export default function PantherAnimation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [phase, setPhase] = useState<Phase>("showing");
  const animRef = useRef<{ id: number; particles: Particle[]; phase: Phase; start: number; painted: boolean }>({
    id: 0, particles: [], phase: "showing", start: 0, painted: false,
  });

  // Derived CSS for the original-image overlay
  const imgStyle = (() => {
    if (phase === "showing")      return { opacity: 1, filter: "blur(0px)" };
    if (phase === "blur_out")     return { opacity: 0, filter: "blur(18px)" };
    if (phase === "disintegrating" || phase === "scattered" || phase === "integrating")
                                  return { opacity: 0, filter: "blur(18px)" };
    if (phase === "blur_in")      return { opacity: 1, filter: "blur(0px)" };
    return { opacity: 1, filter: "blur(0px)" };
  })();

  const canvasStyle = (() => {
    if (phase === "showing")      return { opacity: 0 };
    if (phase === "blur_out")     return { opacity: 1 };
    if (phase === "blur_in")      return { opacity: 0 };
    return { opacity: 1 };
  })();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // "Menos animaciones" (account) or the OS preference: keep the crisp silhouette, run no canvas loop.
    if (prefersReducedMotion()) return;

    let cancelled = false;   // effect cleaned up (also covers React strict-mode's double mount)
    let ready = false;       // particles sampled
    let running = false;     // rAF loop active
    let tabHidden = document.hidden;
    let offscreen = false;   // canvas outside the viewport
    let pausedAt: number | null = null;
    let observer: IntersectionObserver | null = null;
    // Assigned once the image has loaded (it closes over the sampled particles); start() only calls it after `ready`.
    let draw: (now: number) => void = () => {};

    const img = new Image();
    img.src = PANTHER_SRC;

    // The loop only runs while the tab is visible and the panther is on screen. The phase clock is shifted by
    // the time spent paused, so phases keep their durations instead of jumping ahead on resume.
    const stop = () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(animRef.current.id);
      pausedAt = performance.now();
    };
    const start = () => {
      if (running || cancelled || !ready) return;
      running = true;
      if (pausedAt !== null) {
        animRef.current.start += performance.now() - pausedAt;
        pausedAt = null;
      }
      animRef.current.id = requestAnimationFrame(draw);
    };
    const sync = () => (tabHidden || offscreen ? stop() : start());

    const onVisibility = () => { tabHidden = document.hidden; sync(); };
    document.addEventListener("visibilitychange", onVisibility);

    // Interned colour strings, so draw() can compare by reference-equal value cheaply.
    const colors = new Map<string, string>();
    const colorOf = (r: number, g: number, b: number) => {
      const key = `rgb(${q8(r)},${q8(g)},${q8(b)})`;
      let c = colors.get(key);
      if (!c) { c = key; colors.set(key, c); }
      return c;
    };

    // Samples the artwork and prepares the loop. Returns false while the container has no size (e.g. the brand
    // panel is `display: none` below 1024 px): there is nothing to sample yet, so it is retried when the
    // container gets one (see the ResizeObserver below) instead of throwing in getImageData.
    const init = (): boolean => {
      if (cancelled) return true;
      const container = canvas.parentElement!;
      const maxW = Math.min(container.clientWidth * 0.96, MAX_BITMAP_W);
      const maxH = container.clientHeight * 0.96;
      const aspect = img.width / img.height;
      let cw = maxW;
      let ch = cw / aspect;
      if (ch > maxH) { ch = maxH; cw = ch * aspect; }
      if (Math.round(cw) < 1 || Math.round(ch) < 1) return false;
      canvas.width = Math.round(cw);
      canvas.height = Math.round(ch);

      // Sample pixels
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      const sample = (step: number): Particle[] => {
        const out: Particle[] = [];
        for (let y = 0; y < canvas.height; y += step) {
          for (let x = 0; x < canvas.width; x += step) {
            const idx = (y * canvas.width + x) * 4;
            if (data[idx + 3] < 30) continue;
            const dx = x - cx, dy = y - cy;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1;
            const spread = dist * (0.55 + Math.random() * 0.85) + (Math.random() - 0.5) * 180;
            // Keep the scatter destination inside the canvas (same direction, shorter vector if needed): the
            // canvas is a box, and a cloud that spills past it shows up as a hard straight cut.
            const vx = Math.cos(angle) * spread;
            const vy = Math.sin(angle) * spread;
            const fit = Math.min(1, (cx - SCATTER_MARGIN) / (Math.abs(vx) || 1e-6), (cy - SCATTER_MARGIN) / (Math.abs(vy) || 1e-6));
            const sxVal = cx + vx * fit;
            const syVal = cy + vy * fit;
            out.push({
              ox: x, oy: y, x, y,
              osx: sxVal, osy: syVal,
              sx: sxVal, sy: syVal,
              a: data[idx + 3],
              color: colorOf(data[idx], data[idx + 1], data[idx + 2]),
              size: step * (0.65 + Math.random() * 0.6),
              driftAmpX: 4 + Math.random() * 10,
              driftAmpY: 4 + Math.random() * 10,
              driftFreqX: 0.2 + Math.random() * 0.4,
              driftFreqY: 0.2 + Math.random() * 0.4,
              driftPhaseX: Math.random() * Math.PI * 2,
              driftPhaseY: Math.random() * Math.PI * 2,
            });
          }
        }
        return out;
      };

      let particles = sample(STRIDE);
      if (particles.length > MAX_PARTICLES) {
        // Too dense for a large canvas: widen the grid in proportion (count ~ 1/step²), squares grow with it.
        particles = sample(Math.ceil(STRIDE * Math.sqrt(particles.length / MAX_PARTICLES)));
      }

      animRef.current.particles = particles;
      animRef.current.phase = "showing";
      animRef.current.start = performance.now();
      animRef.current.painted = false;
      ready = true;

      let lastAlpha = -1;
      let lastColor = "";

      draw = function draw(now: number) {
        if (!running) return;
        const s = animRef.current;
        const elapsed = now - s.start;
        const ps = s.particles;

        // Phase transitions
        let nextPhase: Phase | null = null;
        if (s.phase === "showing"       && elapsed >= HOLD_FORMED)       nextPhase = "blur_out";
        if (s.phase === "blur_out"      && elapsed >= BLUR_OUT)          nextPhase = "disintegrating";
        if (s.phase === "disintegrating"&& elapsed >= DISINTEGRATE_DUR)  nextPhase = "scattered";
        if (s.phase === "scattered"     && elapsed >= HOLD_SCATTERED)    nextPhase = "integrating";
        if (s.phase === "integrating"   && elapsed >= INTEGRATE_DUR)     nextPhase = "blur_in";
        if (s.phase === "blur_in"       && elapsed >= BLUR_IN)           nextPhase = "showing";

        if (nextPhase) {
          if (nextPhase === "scattered") for (const p of ps) { p.x = p.sx; p.y = p.sy; }
          if (nextPhase === "integrating") {
            // Start integration from the current drifted position
            const sec = now / 1000;
            for (const p of ps) {
              p.sx = p.osx + Math.sin(sec * p.driftFreqX + p.driftPhaseX) * p.driftAmpX;
              p.sy = p.osy + Math.sin(sec * p.driftFreqY + p.driftPhaseY) * p.driftAmpY;
            }
          }
          if (nextPhase === "blur_in") {
            // Snap to formed position so blur_in shows assembled pixels
            for (const p of ps) { p.x = p.ox; p.y = p.oy; }
          }
          if (nextPhase === "showing") {
            // Restore original scatter destinations for next cycle
            for (const p of ps) { p.sx = p.osx; p.sy = p.osy; p.x = p.ox; p.y = p.oy; }
          }
          s.phase = nextPhase;
          s.start = now;
          s.painted = false;
          setPhase(nextPhase);
          animRef.current.id = requestAnimationFrame(draw);
          return;
        }

        // Don't paint canvas during "showing"  original image is on top
        if (s.phase === "showing") {
          animRef.current.id = requestAnimationFrame(draw);
          return;
        }

        // blur_out / blur_in: the particles are fully formed and don't move, only the CSS opacity changes.
        // Paint them once per phase instead of every frame.
        if ((s.phase === "blur_out" || s.phase === "blur_in") && s.painted) {
          animRef.current.id = requestAnimationFrame(draw);
          return;
        }

        // Per-frame values, hoisted out of the particle loop.
        const sec = now / 1000;
        const tDis = easeInCubic(clamp(elapsed / DISINTEGRATE_DUR, 0, 1));
        const tInt = easeOutCubic(clamp(elapsed / INTEGRATE_DUR, 0, 1));
        const phaseNow = s.phase;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (const p of ps) {
          let px = p.x, py = p.y;
          let alpha = p.a / 255;
          let size = p.size;

          if (phaseNow === "disintegrating") {
            px = p.ox + (p.sx - p.ox) * tDis;
            py = p.oy + (p.sy - p.oy) * tDis;
            alpha *= 1 - tDis * 0.35;
            size = p.size * (1 + tDis * 0.7);
          } else if (phaseNow === "scattered") {
            px = p.sx + Math.sin(sec * p.driftFreqX + p.driftPhaseX) * p.driftAmpX;
            py = p.sy + Math.sin(sec * p.driftFreqY + p.driftPhaseY) * p.driftAmpY;
            alpha *= 0.65;
            size = p.size * 1.7;
          } else if (phaseNow === "integrating") {
            px = p.sx + (p.ox - p.sx) * tInt;
            py = p.sy + (p.oy - p.sy) * tInt;
            alpha *= 0.65 + 0.35 * tInt;
            size = p.size * (1 + (1 - tInt) * 0.7);
          }
          // blur_out / blur_in: formed, static

          const ga = clamp(alpha, 0, 1);
          if (ga !== lastAlpha) { ctx.globalAlpha = ga; lastAlpha = ga; }
          if (p.color !== lastColor) { ctx.fillStyle = p.color; lastColor = p.color; }
          ctx.fillRect(px - size / 2, py - size / 2, size, size);
        }

        ctx.globalAlpha = 1;
        lastAlpha = 1;
        s.painted = true;
        animRef.current.id = requestAnimationFrame(draw);
      };

      return true;
    };

    let sizeObserver: ResizeObserver | null = null;
    img.onload = () => {
      if (init()) { sync(); return; }
      if (typeof ResizeObserver === "undefined") return;
      sizeObserver = new ResizeObserver(() => {
        if (cancelled || init()) {
          sizeObserver?.disconnect();
          sizeObserver = null;
          sync();
        }
      });
      sizeObserver.observe(canvas.parentElement!);
    };

    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        offscreen = !entries[entries.length - 1].isIntersecting;
        sync();
      });
      observer.observe(canvas.parentElement ?? canvas);
    }

    return () => {
      cancelled = true;
      running = false;
      cancelAnimationFrame(animRef.current.id);
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
      sizeObserver?.disconnect();
    };
  }, []);

  return (
    <div className="size-full flex items-center justify-center bg-transparent overflow-hidden">
      <div className="relative w-full h-full flex items-center justify-center" style={{ lineHeight: 0 }}>
        {/* Canvas: pixel animation */}
        <canvas
          ref={canvasRef}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "left center",
            display: "block",
            opacity: canvasStyle.opacity,
            transition: `opacity ${phase === "blur_out" ? BLUR_OUT : BLUR_IN}ms ease`,
          }}
        />
        {/* Original image overlay */}
        <img
          ref={imgRef}
          src={PANTHER_SRC}
          alt="Panther silhouette"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "left center",
            opacity: imgStyle.opacity,
            filter: imgStyle.filter,
            transition: `opacity ${phase === "blur_out" ? BLUR_OUT : BLUR_IN}ms ease, filter ${phase === "blur_out" ? BLUR_OUT : BLUR_IN}ms ease`,
          }}
        />
      </div>
    </div>
  );
}
