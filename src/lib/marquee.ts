export const MARQUEE_MIN_OVERFLOW_PX = 2;
export const MARQUEE_SCROLL_PX_PER_S = 40;

export function marqueeDuration(overflowPx: number): number {
  const scrollTime = Math.max(1.8, overflowPx / MARQUEE_SCROLL_PX_PER_S);
  return Math.min(14, Math.max(5, scrollTime / 0.6));
}
