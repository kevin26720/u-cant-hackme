'use client';

import { useEffect, useState } from 'react';
import { useLabsNavigation } from '@/lib/labs-navigation.store';

export function LabsTopProgress() {
  const { isNavigating } = useLabsNavigation();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!isNavigating) {
      setProgress(0);
      return;
    }

    setProgress(12);
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) return prev;
        const step = prev < 35 ? 8 : prev < 60 ? 5 : prev < 80 ? 3 : 1;
        return Math.min(90, prev + step);
      });
    }, 140);

    return () => clearInterval(interval);
  }, [isNavigating]);

  if (!isNavigating) return null;

  return (
    <div
      role="progressbar"
      aria-valuenow={progress}
      aria-valuemin={0}
      aria-valuemax={100}
      className="fixed inset-x-0 top-0 z-[72] h-1 bg-green-950/60"
    >
      <div
        className="h-full bg-gradient-to-r from-green-300 via-green-400 to-emerald-400 shadow-[0_0_20px_rgba(0,255,120,0.7)] transition-[width] duration-150"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
