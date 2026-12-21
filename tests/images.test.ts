import { describe, expect, it } from "vitest";
import {
  fitWithin,
  ORDER_PHOTO_MAX_BYTES,
  PHOTO_TARGET_BYTES,
} from "@/lib/orders/images";

describe("fitWithin", () => {
  it("caps the longest side for landscape photos", () => {
    expect(fitWithin(4000, 3000, 1200)).toEqual({ w: 1200, h: 900 });
  });

  it("caps the longest side for portrait photos", () => {
    expect(fitWithin(3000, 4000, 1200)).toEqual({ w: 900, h: 1200 });
  });

  it("caps tall narrow screenshots by height", () => {
    expect(fitWithin(1080, 2400, 1200)).toEqual({ w: 540, h: 1200 });
  });

  it("never upscales small images", () => {
    expect(fitWithin(400, 300, 1200)).toEqual({ w: 400, h: 300 });
  });
});

describe("photo size budget", () => {
  it("keeps 1000 compressed photos well under object storage quota", () => {
    expect(PHOTO_TARGET_BYTES * 1000).toBeLessThan(1024 * 1024 * 1024);
  });

  it("accepts large phone photos for compression instead of rejecting", () => {
    expect(ORDER_PHOTO_MAX_BYTES).toBeGreaterThanOrEqual(20 * 1024 * 1024);
  });
});
