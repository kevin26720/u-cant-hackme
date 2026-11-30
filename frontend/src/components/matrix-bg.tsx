'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/reduced-motion';

export function MatrixBg() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = prefersReducedMotion();

    let animationFrameId: number;
    let running = !document.hidden;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', resize);
    resize();

    // Cyber characters (Katakana + Latin + Tech Symbols)
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$+-*/=%""\'#&_(),.;:?!\\|{}<>[]^~'.split('');
    const fontSize = 14;
    const columns = Math.ceil(canvas.width / fontSize);
    const drops: number[] = [];

    // Initialize drops randomly to avoid a solid wall of text falling at once
    for (let x = 0; x < columns; x++) {
      drops[x] = Math.random() * -100; // Start off-screen
    }

    let lastDrawTime = performance.now();
    const fps = 20; // Matrix runs better at ~20-24fps for that distinct retro feel
    const interval = 1000 / fps;

    // Single static frame for reduced-motion users — same visual language, no rAF loop.
    const drawStaticFrame = () => {
      ctx.fillStyle = 'rgba(3, 10, 6, 1)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = `${fontSize}px monospace`;
      for (let i = 0; i < drops.length; i++) {
        const text = chars[Math.floor(Math.random() * chars.length)];
        ctx.fillStyle = 'rgba(0, 255, 120, 0.35)';
        ctx.fillText(text, i * fontSize, Math.abs(drops[i] % (canvas.height / fontSize)) * fontSize);
      }
    };

    const draw = (currentTime: number) => {
      if (!running) return;
      animationFrameId = requestAnimationFrame(draw);

      const deltaTime = currentTime - lastDrawTime;
      if (deltaTime < interval) return;
      lastDrawTime = currentTime - (deltaTime % interval);

      // Semi-transparent black to create trailing effect (Lower alpha = longer trail)
      ctx.fillStyle = 'rgba(3, 10, 6, 0.15)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.font = `${fontSize}px monospace`;

      for (let i = 0; i < drops.length; i++) {
        const text = chars[Math.floor(Math.random() * chars.length)];

        // Efecto de destellos descartados del diseño final
        // (5% chance for a character to be bright white with a green glow — head of the drop)
        // if (Math.random() > 0.95) {
        //   ctx.fillStyle = '#eaffea';
        //   ctx.shadowBlur = 8;
        //   ctx.shadowColor = '#00ff78';
        // } else {
        //   // Normal matrix-green trail
        //   ctx.fillStyle = 'rgba(0, 255, 120, 0.4)';
        //   ctx.shadowBlur = 0;
        // }

        // Normal matrix-green trail (the only branch left now that the flashes are off)
        ctx.fillStyle = 'rgba(0, 255, 120, 0.4)';
        ctx.shadowBlur = 0;

        ctx.fillText(text, i * fontSize, drops[i] * fontSize);

        // Reset drop to top randomly after it crosses screen
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) {
          drops[i] = 0;
        }

        drops[i]++;
      }
    };

    if (reduceMotion) {
      drawStaticFrame();
    } else {
      animationFrameId = requestAnimationFrame(draw);
    }

    const handleVisibility = () => {
      if (reduceMotion) return;
      running = !document.hidden;
      if (running) {
        lastDrawTime = performance.now();
        animationFrameId = requestAnimationFrame(draw);
      } else {
        cancelAnimationFrame(animationFrameId);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 opacity-40 mix-blend-screen"
    />
  );
}
