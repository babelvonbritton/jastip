// Pure scroll-edge math for the horizontal strips (status subtabs,
// bulk-action bar): given a scroll container's measurements, say
// whether either end is reachable. No DOM access here, so the rule
// is unit-testable on its own.

export interface ScrollEdges {
  atStart: boolean;
  atEnd: boolean;
}

// A few px of slack: fractional scrollLeft and sub-pixel rounding
// must not flicker the chevron at either end.
export const SCROLL_EDGE_TOLERANCE_PX = 4;

export function scrollEdgeState({
  scrollLeft,
  scrollWidth,
  clientWidth,
}: {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}): ScrollEdges {
  const max = scrollWidth - clientWidth;
  return {
    atStart: scrollLeft <= SCROLL_EDGE_TOLERANCE_PX,
    atEnd: scrollLeft >= max - SCROLL_EDGE_TOLERANCE_PX,
  };
}
