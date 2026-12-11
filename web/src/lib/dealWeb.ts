// The deal loader's web-only helpers (screens/deck/DealLoader.tsx, lib/dealLoader.ts).
import { useEffect, useState } from 'react';
import { photoUrl } from '../components/ui.tsx';

/** A photo fetched and decoded, so the reveal's flip never shows an empty card. */
export function preloadPhoto(path: string | null): Promise<void> {
  const url = photoUrl(path);
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => void (img.decode?.() ?? Promise.resolve()).then(() => resolve(), () => resolve());
    img.onerror = () => resolve();
    img.src = url;
  });
}

export function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}
