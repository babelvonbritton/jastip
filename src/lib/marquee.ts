// Marquee timing ported from the old app (v18.16.9 initTableMarquee):
// the scroll phase runs at ~40px/s and is 60% of the total animation
// (pause 18% + hold + snap-back take the rest), clamped to 5–14s.
export const MARQUEE_MIN_OVERFLOW_PX = 2;
export const MARQUEE_SCROLL_PX_PER_S = 40;

export function marqueeDuration(overflowPx: number): number {
  const scrollTime = Math.max(1.8, overflowPx / MARQUEE_SCROLL_PX_PER_S);
  return Math.min(14, Math.max(5, scrollTime / 0.6));
}
