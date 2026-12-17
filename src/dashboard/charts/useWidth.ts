import { useEffect, useState, type RefObject } from 'react';

/** Tracks an element's content width so SVG charts draw at real pixel size (no scaled text). */
export function useWidth(ref: RefObject<HTMLElement | null>, fallback = 560): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setWidth(Math.floor(w));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Rounds a maximum up to a clean axis top (1, 2, 2.5, 5 × 10^n) with `ticks` intervals. */
export function niceScale(max: number, ticks = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / ticks;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * magnitude >= raw) ?? 10) * magnitude;
  const cleanStep = step < 1 ? 1 : step;
  const top = Math.ceil(max / cleanStep) * cleanStep;
  const out: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += cleanStep) out.push(Math.round(v));
  return out;
}
