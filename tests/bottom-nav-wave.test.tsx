// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BottomNav from "@/components/BottomNav";

afterEach(cleanup);

describe("BottomNav wave notch (v1.1.0)", () => {
  it("renders the dock with shadow layer, pill, and icon circle", () => {
    const { container } = render(
      <BottomNav activeTab="invoice" onSelectTab={() => {}} />,
    );
    expect(container.querySelector(".bottom-dock")).not.toBeNull();
    expect(container.querySelector(".nav-shadow")).not.toBeNull();
    expect(container.querySelector("nav.bottom-nav")).not.toBeNull();
    const circle = container.querySelector(".wave-circle");
    expect(circle).not.toBeNull();
    expect(circle?.querySelector("svg")).not.toBeNull();
  });

  it("marks the active tab and reports tab selection", () => {
    const onSelectTab = vi.fn();
    render(<BottomNav activeTab="omzet" onSelectTab={onSelectTab} />);
    expect(screen.getByRole("button", { name: "Omzet" }).className).toContain(
      "active",
    );
    fireEvent.click(screen.getByRole("button", { name: "Setting" }));
    expect(onSelectTab).toHaveBeenCalledWith("setting");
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
