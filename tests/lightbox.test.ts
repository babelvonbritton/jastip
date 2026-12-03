// Lightbox zoom/pan math (v0.10.1): the shared viewer for the order
// card, product card and Mutasi proof.
import { describe, expect, it } from "vitest";
import {
  DOUBLE_TAP_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  clampPan,
  clampZoom,
  fitSize,
  zoomAtPoint,
  zoomStep,
} from "@/lib/lightbox";

describe("clampZoom", () => {
  it("clamps to 1..4 and treats non-finite as 1x", () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(2.5)).toBe(2.5);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});

describe("zoomStep", () => {
  it("steps through the levels and stays put at the ends", () => {
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1.5, 1)).toBe(2);
    expect(zoomStep(2.5, -1)).toBe(2);
    expect(zoomStep(4, 1)).toBe(4);
    expect(zoomStep(1, -1)).toBe(1);
  });
});

describe("fitSize", () => {
  it("fits a portrait phone photo into 92vw x 82vh", () => {
    // 1080x1440 in a 390x844 viewport: the width binds first.
    const f = fitSize(1080, 1440, 390, 844);
    expect(f.w).toBeCloseTo(390 * 0.92, 0);
    expect(f.h).toBeCloseTo(f.w / 0.75, 0);
    expect(f.h).toBeLessThanOrEqual(844 * 0.82);
  });

  it("never upscales a small image", () => {
    expect(fitSize(100, 80, 390, 844)).toEqual({ w: 100, h: 80 });
  });
});

describe("zoomAtPoint", () => {
  it("keeps the focal point under the cursor when zooming", () => {
    // 1x -> 2x around a focal point 100px right of centre.
    const t = zoomAtPoint(1, 2, { x: 100, y: 0 }, { x: 0, y: 0 });
    expect(t).toEqual({ x: -100, y: 0 });
    // Zooming back out returns to the origin.
    expect(zoomAtPoint(2, 1, { x: 100, y: 0 }, t)).toEqual({ x: 0, y: 0 });
  });

  it("zooming around the centre does not move the image", () => {
    expect(zoomAtPoint(1, 2.5, { x: 0, y: 0 }, { x: 30, y: -20 })).toEqual({
      x: 75,
      y: -50,
    });
  });
});

describe("clampPan", () => {
  it("is 0 on every axis at 1x", () => {
    expect(
      clampPan({ x: 50, y: -80 }, 1, { w: 300, h: 400 }, { w: 390, h: 844 }),
    ).toEqual({ x: 0, y: 0 });
  });

  it("lets a zoomed image reach the viewport edge but no further", () => {
    // 300px image at 2.5x in a 390px viewport: max |x| = (750-390)/2.
    expect(
      clampPan({ x: 500, y: 0 }, DOUBLE_TAP_ZOOM, { w: 300, h: 400 }, { w: 390, h: 844 }),
    ).toEqual({ x: 180, y: 0 });
    expect(
      clampPan({ x: -500, y: 0 }, DOUBLE_TAP_ZOOM, { w: 300, h: 400 }, { w: 390, h: 844 }),
    ).toEqual({ x: -180, y: 0 });
  });

  it("allows the full pan range on the taller axis", () => {
    expect(
      clampPan({ x: 0, y: 900 }, 2, { w: 300, h: 500 }, { w: 390, h: 844 }),
    ).toEqual({ x: 0, y: 78 });
    expect(MIN_ZOOM).toBe(1);
    expect(MAX_ZOOM).toBe(4);
  });
});
