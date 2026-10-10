import { useEffect, useState } from 'react';

/**
 * Preloads a list of image URLs and reports `true` once every one of them
 * has either loaded or failed — used to gate rendering behind a splash
 * screen instead of letting each node's PNG pop in individually as the
 * browser happens to fetch it, which reads as the map loading in laggy
 * pieces.
 */
export function usePreloadImages(srcs: string[]): boolean {
  const [ready, setReady] = useState(false);
  const key = srcs.join('|');

  useEffect(() => {
    const unique = Array.from(new Set(key ? key.split('|') : []));
    if (unique.length === 0) {
      setReady(true);
      return;
    }

    setReady(false);
    let cancelled = false;
    let remaining = unique.length;

    const settle = () => {
      remaining -= 1;
      if (remaining <= 0 && !cancelled) setReady(true);
    };

    unique.forEach((src) => {
      const img = new Image();
      img.onload = settle;
      // A broken path shouldn't hang the splash forever — count it as
      // settled either way.
      img.onerror = settle;
      img.src = src;
    });

    return () => { cancelled = true; };
  }, [key]);

  return ready;
}
