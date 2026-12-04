// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { FadeMarquee, MarqueeProvider } from "@/components/FadeMarquee";

afterEach(cleanup);

// jsdom has no layout: clientWidth is 0 and canvas has no 2d
// context. Stub both so overflow can be measured: every char is
// 8px wide, every container is 100px wide.
beforeAll(() => {
  (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext =
    () => ({ measureText: (t: string) => ({ width: t.length * 8 }) });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 100,
  });
});

const LONG = "Chiikawa Clinic Dr. Ramune Special Edition";
const SHORT = "PRD-001";

function TwoItems() {
  return (
    <MarqueeProvider>
      <FadeMarquee>{LONG}</FadeMarquee>
      <FadeMarquee>{LONG}</FadeMarquee>
    </MarqueeProvider>
  );
}

describe("FadeMarquee", () => {
  it("marks long text as overflowing with the old app's offset and duration", () => {
    const { container } = render(
      <MarqueeProvider>
        <FadeMarquee>{LONG}</FadeMarquee>
      </MarqueeProvider>,
    );
    const outer = container.querySelector("[data-fm]") as HTMLElement;
    expect(outer.className).toContain("fm-overflow");
    // 42 chars * 8px = 336px wide, container 100px -> overflow 236px.
    expect(outer.style.getPropertyValue("--fm-ov")).toBe("-236px");
    // 236 / 40 = 5.9s scroll, / 0.6 = 9.8s total.
    expect(outer.style.getPropertyValue("--fm-dur")).toBe("9.8s");
  });

  it("leaves short text alone (no fade, no marquee vars)", () => {
    const { container } = render(
      <MarqueeProvider>
        <FadeMarquee>{SHORT}</FadeMarquee>
      </MarqueeProvider>,
    );
    const outer = container.querySelector("[data-fm]") as HTMLElement;
    expect(outer.className).not.toContain("fm-overflow");
    expect(outer.style.getPropertyValue("--fm-ov")).toBe("");
  });

  it("plays exactly one item at a time, toggles off on re-tap and on outside tap", () => {
    const { container } = render(<TwoItems />);
    const [first, second] = Array.from(container.querySelectorAll("[data-fm]"));
    fireEvent.click(first);
    expect(first.className).toContain("fm-play");
    expect(second.className).not.toContain("fm-play");
    fireEvent.click(second);
    expect(first.className).not.toContain("fm-play");
    expect(second.className).toContain("fm-play");
    fireEvent.click(second);
    expect(second.className).not.toContain("fm-play");
    fireEvent.click(first);
    expect(first.className).toContain("fm-play");
    fireEvent.click(document.body);
    expect(first.className).not.toContain("fm-play");
  });

  it("does not play short text on tap", () => {
    const { container } = render(
      <MarqueeProvider>
        <FadeMarquee>{SHORT}</FadeMarquee>
      </MarqueeProvider>,
    );
    const outer = container.querySelector("[data-fm]") as HTMLElement;
    fireEvent.click(outer);
    expect(outer.className).not.toContain("fm-play");
  });
});
