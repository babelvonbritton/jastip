// @vitest-environment jsdom
// EmptyState (v1.6.6): the icon must center with the text. Tailwind
// preflight makes svg display:block, so text-center alone left the
// Customer/Produk icons at the left edge; mx-auto is the fix.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import EmptyState from "@/components/EmptyState";

afterEach(cleanup);

describe("EmptyState", () => {
  it("centers the icon with mx-auto above the title", () => {
    const { container } = render(
      <EmptyState icon="user" title="Belum ada data customer" />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("class")).toContain("mx-auto");
    expect(screen.getByText("Belum ada data customer")).toBeTruthy();
  });

  it("card variant keeps sub-line and muted icon", () => {
    const { container } = render(
      <EmptyState card icon="archive" iconSize={28} title="Kosong." sub="Keterangan." />,
    );
    expect(container.querySelector("svg")?.getAttribute("class")).toContain("text-muted");
    expect(screen.getByText("Keterangan.")).toBeTruthy();
  });
});
