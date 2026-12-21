export interface ScrollEdges {
  atStart: boolean;
  atEnd: boolean;
}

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
