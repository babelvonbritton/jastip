// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BottomNav from "@/components/BottomNav";

afterEach(cleanup);

describe("BottomNav unibody dome (v1.2.0)", () => {
  it("renders the dock with shadow layer and pill, no floating circle", () => {
    const { container } = render(
      <BottomNav activeTab="invoice" onSelectTab={() => {}} />,
    );
    expect(container.querySelector(".bottom-dock")).not.toBeNull();
    expect(container.querySelector(".nav-shadow")).not.toBeNull();
    expect(container.querySelector("nav.bottom-nav")).not.toBeNull();
    expect(container.querySelector(".wave-circle")).toBeNull();
    expect(container.querySelector(".nav-item.active .ni svg")).not.toBeNull();
  });

  it("marks the active tab and reports tab selection", () => {
    const onSelectTab = vi.fn();
    render(<BottomNav activeTab="omzet" onSelectTab={onSelectTab} />);
    expect(screen.getByRole("button", { name: "Keuangan" }).className).toContain(
      "active",
    );
    fireEvent.click(screen.getByRole("button", { name: "Toko" }));
    expect(onSelectTab).toHaveBeenCalledWith("toko");
  });

  it("keeps Setting rail-only and shows Beranda/Toko/Invoice/Keuangan", () => {
    render(<BottomNav activeTab="beranda" onSelectTab={() => {}} />);
    for (const label of ["Beranda", "Toko", "Invoice", "Keuangan"]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    expect(
      screen.getByRole("button", { name: "Setting" }).className,
    ).toContain("nav-item-rail-only");
  });

  it("puts the tour nav target on the unclipped dock, not the shaped nav", () => {
    const { container } = render(
      <BottomNav activeTab="beranda" onSelectTab={() => {}} />,
    );
    const target = container.querySelector('[data-tour="nav"]');
    expect(target?.className).toContain("bottom-dock");
    expect(container.querySelector("nav.bottom-nav")?.getAttribute("data-tour")).toBeNull();
  });

  it("puts menu-open on the dock when the FAB menu opens", () => {
    const { container } = render(
      <BottomNav activeTab="beranda" onSelectTab={() => {}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Tambah baru" }));
    expect(container.querySelector(".bottom-dock.menu-open")).not.toBeNull();
    expect(container.querySelector("nav.bottom-nav.menu-open")).not.toBeNull();
  });
});
