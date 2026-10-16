'use client';

import { useEffect, useRef, useState } from "react";

const PANTHER_SRC = "/d8d47.png"; // Changed from /assets/d8d47.png to match the public directory's actual path used in the project layout

const STRIDE = 5;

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
  r: number; g: number; b: number; a: number;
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

export default function PantherAnimation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [phase, setPhase] = useState<Phase>("showing");
  const animRef = useRef<{ id: number; particles: Particle[]; phase: Phase; start: number }>({
    id: 0, particles: [], phase: "showing", start: 0,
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

    const img = new Image();
    img.src = PANTHER_SRC;

    img.onload = () => {
      const container = canvas.parentElement!;
      const maxW = container.clientWidth * 0.96;
      const maxH = container.clientHeight * 0.96;
      const aspect = img.width / img.height;
      let cw = maxW;
      let ch = cw / aspect;
      if (ch > maxH) { ch = maxH; cw = ch * aspect; }
      canvas.width = Math.round(cw);
      canvas.height = Math.round(ch);

      // Sample pixels
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const particles: Particle[] = [];

      for (let y = 0; y < canvas.height; y += STRIDE) {
        for (let x = 0; x < canvas.width; x += STRIDE) {
          const idx = (y * canvas.width + x) * 4;
          if (data[idx + 3] < 30) continue;
          const dx = x - cx, dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1;
          const spread = dist * (0.55 + Math.random() * 0.85) + (Math.random() - 0.5) * 180;
          const sxVal = cx + Math.cos(angle) * spread;
          const syVal = cy + Math.sin(angle) * spread;
          particles.push({
            ox: x, oy: y, x, y,
            osx: sxVal, osy: syVal,
            sx: sxVal, sy: syVal,
            r: data[idx], g: data[idx + 1], b: data[idx + 2], a: data[idx + 3],
            size: STRIDE * (0.65 + Math.random() * 0.6),
            driftAmpX: 4 + Math.random() * 10,
            driftAmpY: 4 + Math.random() * 10,
            driftFreqX: 0.2 + Math.random() * 0.4,
            driftFreqY: 0.2 + Math.random() * 0.4,
            driftPhaseX: Math.random() * Math.PI * 2,
            driftPhaseY: Math.random() * Math.PI * 2,
          });
        }
      }

      animRef.current.particles = particles;
      animRef.current.phase = "showing";
      animRef.current.start = performance.now();

      function draw(now: number) {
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
          setPhase(nextPhase);
          animRef.current.id = requestAnimationFrame(draw);
          return;
        }

        // Don't paint canvas during "showing"  original image is on top
        if (s.phase === "showing") {
          animRef.current.id = requestAnimationFrame(draw);
          return;
        }

        ctx!.clearRect(0, 0, canvas!.width, canvas!.height);

        for (const p of ps) {
          let px = p.x, py = p.y;
          let alpha = p.a / 255;
          let size = p.size;
          const t01 = clamp(elapsed / DISINTEGRATE_DUR, 0, 1);

          if (s.phase === "blur_out") {
            // Particles are fully formed  static
          } else if (s.phase === "disintegrating") {
            const t = easeInCubic(t01);
            px = p.ox + (p.sx - p.ox) * t;
            py = p.oy + (p.sy - p.oy) * t;
            alpha *= 1 - t * 0.35;
            size = p.size * (1 + t * 0.7);
          } else if (s.phase === "scattered") {
            const sec = now / 1000;
            px = p.sx + Math.sin(sec * p.driftFreqX + p.driftPhaseX) * p.driftAmpX;
            py = p.sy + Math.sin(sec * p.driftFreqY + p.driftPhaseY) * p.driftAmpY;
            alpha *= 0.65;
            size = p.size * 1.7;
          } else if (s.phase === "integrating") {
            const t = easeOutCubic(clamp(elapsed / INTEGRATE_DUR, 0, 1));
            px = p.sx + (p.ox - p.sx) * t;
            py = p.sy + (p.oy - p.sy) * t;
            alpha *= 0.65 + 0.35 * t;
            size = p.size * (1 + (1 - t) * 0.7);
          } else if (s.phase === "blur_in") {
            // Particles fully reassembled  static
          }

          ctx!.globalAlpha = clamp(alpha, 0, 1);
          ctx!.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
          ctx!.fillRect(px - size / 2, py - size / 2, size, size);
        }

        ctx!.globalAlpha = 1;
        animRef.current.id = requestAnimationFrame(draw);
      }

      animRef.current.id = requestAnimationFrame(draw);
    };

    return () => cancelAnimationFrame(animRef.current.id);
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
