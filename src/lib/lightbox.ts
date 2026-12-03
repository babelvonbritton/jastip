// Pure zoom/pan math for the shared Lightbox (order card, product
// card, Mutasi proof). No DOM access here, so the rules are
// unit-testable on their own. The image is centred in the viewport
// and transformed as translate(tx, ty) scale(s) around its centre;
// a viewport point is an offset from the viewport centre.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
// Step levels for the +/− buttons (double-tap toggles 1 ↔ 2.5).
export const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3, 4];
export const DOUBLE_TAP_ZOOM = 2.5;

export interface Point {
  x: number;
  y: number;
}

export function clampZoom(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

// Next step level in the given direction; stays put at the ends.
export function zoomStep(scale: number, dir: 1 | -1): number {
  const cur = clampZoom(scale);
  if (dir === 1) {
    for (const s of ZOOM_STEPS) if (s > cur + 0.001) return s;
    return MAX_ZOOM;
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < cur - 0.001) return ZOOM_STEPS[i];
  }
  return MIN_ZOOM;
}

// Fit a natural image size into the viewport box (max-w 92vw,
// max-h 82vh), preserving aspect. Small images are never upscaled.
export function fitSize(
  naturalW: number,
  naturalH: number,
  vw: number,
  vh: number,
): { w: number; h: number } {
  const s = Math.min(1, (vw * 0.92) / naturalW, (vh * 0.82) / naturalH);
  return { w: naturalW * s, h: naturalH * s };
}

// Zoom around a viewport focal point (offset from the viewport
// centre): the image point under the focal point stays under it.
export function zoomAtPoint(
  prevScale: number,
  nextScale: number,
  focal: Point,
  prevTranslate: Point,
): Point {
  const k = nextScale / prevScale;
  return {
    x: focal.x - (focal.x - prevTranslate.x) * k,
    y: focal.y - (focal.y - prevTranslate.y) * k,
  };
}

// Clamp the pan so the zoomed image never leaves a gap at the
// viewport edge. At 1x — or when the image is smaller than the
// viewport on an axis — the translate on that axis is 0.
export function clampPan(
  t: Point,
  scale: number,
  img: { w: number; h: number },
  viewport: { w: number; h: number },
): Point {
  const maxX = Math.max(0, (img.w * scale - viewport.w) / 2);
  const maxY = Math.max(0, (img.h * scale - viewport.h) / 2);
  // `|| 0` normalises -0 (Math.max(-80, -0) is -0) to plain 0 so
  // the transform never carries a negative zero.
  return {
    x: Math.min(maxX, Math.max(-maxX, t.x)) || 0,
    y: Math.min(maxY, Math.max(-maxY, t.y)) || 0,
  };
}
