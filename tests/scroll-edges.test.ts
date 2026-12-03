import { describe, expect, it } from "vitest";
import { scrollEdgeState } from "@/lib/scroll-edges";

describe("scrollEdgeState", () => {
  it("starts at the start with more content to the right", () => {
    expect(scrollEdgeState({ scrollLeft: 0, scrollWidth: 600, clientWidth: 350 })).toEqual({
      atStart: true,
      atEnd: false,
    });
  });

  it("reaches the end after scrolling right", () => {
    expect(scrollEdgeState({ scrollLeft: 250, scrollWidth: 600, clientWidth: 350 })).toEqual({
      atStart: false,
      atEnd: true,
    });
  });

  it("is mid-way when scrolled a little", () => {
    expect(scrollEdgeState({ scrollLeft: 100, scrollWidth: 600, clientWidth: 350 })).toEqual({
      atStart: false,
      atEnd: false,
    });
  });

  it("reports both ends when nothing overflows", () => {
    expect(scrollEdgeState({ scrollLeft: 0, scrollWidth: 300, clientWidth: 350 })).toEqual({
      atStart: true,
      atEnd: true,
    });
  });

  it("tolerates a few px of sub-pixel rounding at either end", () => {
    expect(scrollEdgeState({ scrollLeft: 3, scrollWidth: 600, clientWidth: 350 })).toEqual({
      atStart: true,
      atEnd: false,
    });
    expect(scrollEdgeState({ scrollLeft: 247, scrollWidth: 600, clientWidth: 350 })).toEqual({
      atStart: false,
      atEnd: true,
    });
  });
});
