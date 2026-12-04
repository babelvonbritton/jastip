// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import BottomNav from "@/components/BottomNav";

afterEach(cleanup);

function renderNav(logoData?: string) {
  return render(
    <BottomNav activeTab="beranda" onSelectTab={() => {}} logoData={logoData} />,
  );
}

describe("BottomNav desktop rail (v1.0.9)", () => {
  it("shows the shop logo image when logoData is set", () => {
    renderNav("data:image/png;base64,AAA");
    const logo = screen.getByTestId("rail-logo");
    expect(logo.querySelector("img")?.getAttribute("src")).toBe(
      "data:image/png;base64,AAA",
    );
    expect(logo.querySelector("svg")).toBeNull();
  });

  it("shows the shopping-basket placeholder when no logo is set", () => {
    renderNav("");
    const logo = screen.getByTestId("rail-logo");
    expect(logo.querySelector("img")).toBeNull();
    expect(logo.querySelector("svg")).not.toBeNull();
  });

  it("shows the placeholder when logoData is omitted", () => {
    renderNav();
    expect(screen.getByTestId("rail-logo").querySelector("svg")).not.toBeNull();
  });

  it("orders the rail logo before the FAB before the Beranda tab", () => {
    renderNav();
    const logo = screen.getByTestId("rail-logo");
    const fab = screen.getByRole("button", { name: "Tambah baru" });
    const beranda = screen.getByRole("button", { name: "Beranda" });
    expect(
      logo.compareDocumentPosition(fab) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      fab.compareDocumentPosition(beranda) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps the four FAB menu actions unchanged", () => {
    renderNav();
    fireEvent.click(screen.getByRole("button", { name: "Tambah baru" }));
    for (const label of [
      "Tambah Pesanan",
      "Tambah Produk",
      "Buat Invoice Baru",
      "Tambah Pembeli",
    ]) {
      expect(screen.getByRole("menuitem", { name: label })).toBeTruthy();
    }
  });
});
