// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ScrollHint } from "@/components/ScrollHint";

afterEach(cleanup);

// The mockup bug this guards: the hide rules covered only the
// `.strip` container, so the bulk bar's chevron never disappeared.
// Both strips now render this one component, so its show/hide
// behaviour is asserted once here and per-strip in the browser.
describe("ScrollHint", () => {
  it("shows the right chevron at the start and hides the left one", () => {
    const { getByTestId } = render(
      <ScrollHint fadeTo="#faf7f0" atStart atEnd={false} />,
    );
    expect(getByTestId("scroll-hint-right").className).toContain("opacity-100");
    expect(getByTestId("scroll-hint-left").className).toContain("opacity-0");
  });

  it("hides the right chevron at the end and shows the left one", () => {
    const { getByTestId } = render(
      <ScrollHint fadeTo="#faf7f0" atStart={false} atEnd />,
    );
    expect(getByTestId("scroll-hint-right").className).toContain("opacity-0");
    expect(getByTestId("scroll-hint-left").className).toContain("opacity-100");
  });

  it("hides both chevrons when nothing overflows", () => {
    const { getByTestId } = render(
      <ScrollHint fadeTo="#faf7f0" atStart atEnd />,
    );
    expect(getByTestId("scroll-hint-right").className).toContain("opacity-0");
    expect(getByTestId("scroll-hint-left").className).toContain("opacity-0");
  });

  it("never blocks taps: the fades are pointer-events-none", () => {
    const { getByTestId } = render(
      <ScrollHint fadeTo="#faf7f0" atStart atEnd={false} />,
    );
    expect(getByTestId("scroll-hint-right").className).toContain("pointer-events-none");
    expect(getByTestId("scroll-hint-left").className).toContain("pointer-events-none");
  });
});
