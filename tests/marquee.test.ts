import { describe, expect, it } from "vitest";
import { marqueeDuration } from "@/lib/marquee";

// Ported from the old app's initTableMarquee: scroll phase at
// ~40px/s is 60% of the total animation, clamped to 5–14s.
describe("marqueeDuration", () => {
  it("floors at 5s for tiny overflow", () => {
    expect(marqueeDuration(0)).toBe(5);
    expect(marqueeDuration(100)).toBe(5);
  });
  it("scales with overflow", () => {
    // 240px / 40px-per-s = 6s scroll, / 0.6 = 10s total.
    expect(marqueeDuration(240)).toBe(10);
  });
  it("caps at 14s for huge overflow", () => {
    expect(marqueeDuration(400)).toBe(14);
    expect(marqueeDuration(2000)).toBe(14);
  });
});
