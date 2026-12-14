'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/reduced-motion';

interface Dot {
  lat: number;
  lng: number;
  size: number;
}

export function GlobeCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    if (!ctx) return;

    // High-DPI support
    const DPR = window.devicePixelRatio || 1;
    const SIZE = 480;
    canvas.width = SIZE * DPR;
    canvas.height = SIZE * DPR;
    canvas.style.width = `${SIZE}px`;
    canvas.style.height = `${SIZE}px`;
    ctx.scale(DPR, DPR);

    const cx = SIZE / 2;
    const cy = SIZE / 2;
    const R = 170;

    // ── Fibonacci sphere — evenly distributed dots ──
    const NUM = 380;
    const dots: Dot[] = [];
    const GOLDEN = Math.PI * (1 + Math.sqrt(5));
    for (let i = 0; i < NUM; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / NUM);   // lat [0, π]
      const theta = GOLDEN * i;                              // lng continuous
      dots.push({ lat: phi - Math.PI / 2, lng: theta, size: Math.random() * 1.4 + 0.4 });
    }

    // ── Floating particles around the globe ──
    const PARTICLES = 18;
    const particles = Array.from({ length: PARTICLES }, () => ({
      angle: Math.random() * Math.PI * 2,
      orbitR: R + 20 + Math.random() * 40,
      orbitTilt: (Math.random() - 0.5) * 0.6,
      speed: 0.0005 + Math.random() * 0.001,
      size: Math.random() * 1.2 + 0.3,
    }));

    let rot = 0;
    let tilt = 0.22; // subtle Y-axis tilt
    let rafId: number;
    let running = !document.hidden;
    const reduceMotion = prefersReducedMotion();

    // Mouse interaction
    let mx = cx, my = cy;
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mx = e.clientX - rect.left;
      my = e.clientY - rect.top;
    };
    canvas.addEventListener('mousemove', onMove);

    function draw() {
      ctx.clearRect(0, 0, SIZE, SIZE);

      // ── Atmospheric glow ──
      const glow = ctx.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 1.3);
      glow.addColorStop(0, 'rgba(0,255,120,0.04)');
      glow.addColorStop(0.7, 'rgba(0,255,120,0.015)');
      glow.addColorStop(1, 'rgba(0,255,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.3, 0, Math.PI * 2);
      ctx.fill();

      // ── Subtle tilt toward mouse ──
      const targetTilt = ((my - cy) / cy) * 0.15;
      tilt += (targetTilt - tilt) * 0.03;

      // ── Project sphere dots ──
      type Proj = { x: number; y: number; z: number; size: number; a: number };
      const pts: Proj[] = [];

      for (const d of dots) {
        // Spherical → Cartesian (with tilt on X axis)
        const cosLat = Math.cos(d.lat);
        const sinLat = Math.sin(d.lat);
        const lngR = d.lng + rot;
        const cosLng = Math.cos(lngR);
        const sinLng = Math.sin(lngR);

        let x3 = R * cosLat * sinLng;
        let y3 = R * sinLat;
        let z3 = R * cosLat * cosLng;

        // Apply X tilt (rotate around X axis by tilt radians)
        const y3t = y3 * Math.cos(tilt) - z3 * Math.sin(tilt);
        const z3t = y3 * Math.sin(tilt) + z3 * Math.cos(tilt);
        y3 = y3t; z3 = z3t;

        const x2 = cx + x3;
        const y2 = cy - y3;
        const depth = (z3 / R + 1) / 2; // 0 → back, 1 → front
        const alpha = depth * 0.85 + 0.04;

        pts.push({ x: x2, y: y2, z: z3, size: d.size, a: alpha });
      }

      // Sort painter's order (back → front)
      pts.sort((a, b) => a.z - b.z);

      // ── Connection lines (front hemisphere only) ──
      ctx.lineWidth = 0.3;
      const FRONT = pts.filter(p => p.z > -R * 0.1);
      for (let i = 0; i < FRONT.length; i++) {
        const a = FRONT[i];
        for (let j = i + 1; j < FRONT.length; j++) {
          const b = FRONT[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 32) {
            const la = Math.min(a.a, b.a) * (1 - dist / 32) * 0.35;
            ctx.strokeStyle = `rgba(0,255,120,${la.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // ── Draw dots ──
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0,255,120,${p.a.toFixed(3)})`;
        ctx.fill();
      }

      // ── Floating orbital particles ──
      for (const p of particles) {
        p.angle += p.speed;
        const px = cx + Math.cos(p.angle) * p.orbitR;
        const py = cy + Math.sin(p.angle) * p.orbitR * (0.3 + Math.abs(p.orbitTilt));
        const pa = 0.2 + Math.abs(Math.sin(p.angle)) * 0.4;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0,255,120,${pa.toFixed(2)})`;
        ctx.fill();
      }

      // ── Equator ring (faint) ──
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, 0.3 + Math.abs(tilt) * 0.2);
      ctx.beginPath();
      ctx.arc(0, 0, R + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,255,120,0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      if (!reduceMotion) {
        rot += 0.0025;
        if (running) rafId = requestAnimationFrame(draw);
      }
    }

    draw();

    const handleVisibility = () => {
      if (reduceMotion) return;
      running = !document.hidden;
      if (running) rafId = requestAnimationFrame(draw);
      else cancelAnimationFrame(rafId);
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('mousemove', onMove);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="select-none"
      aria-hidden="true"
    />
  );
}
