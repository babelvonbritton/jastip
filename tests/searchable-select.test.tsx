// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchableSelect from "@/components/SearchableSelect";

// NOTE: jsdom has no Popover API (no showPopover, no popoverTarget
// activation), so the panel never opens here and its options are
// hidden from role queries. These tests therefore query options with
// { hidden: true } and cover the option/filter/pick logic; the
// popover opening, clipping and Escape behaviour are covered by the
// Playwright smoke test in a real browser instead.

afterEach(cleanup);

const OPTIONS = [
  { value: "", label: "— Pilih atau isi manual —" },
  { value: "1", label: "Pembeli A (Kota Uji)" },
  { value: "5", label: "Pembeli B (Kota Uji)" },
];

describe("SearchableSelect (customer picker)", () => {
  it("shows roomy options separated by dividers, with a search input", () => {
    const { getByRole, getByPlaceholderText, getAllByRole } = render(
      <SearchableSelect value="" onChange={() => {}} options={OPTIONS} searchPlaceholder="Ketik untuk cari customer..." />,
    );
    fireEvent.click(getByRole("button", { name: "— Pilih atau isi manual —" }));
    expect(getByPlaceholderText("Ketik untuk cari customer...")).toBeTruthy();
    const options = getAllByRole("option", { hidden: true });
    expect(options).toHaveLength(3);
    // Roomy (min-height 44px) and divided (border-bottom on every
    // option but the last), like the old app's csel-opt.
    for (const option of options.slice(0, -1)) {
      expect(option.className).toContain("min-h-11");
      expect(option.className).toContain("border-b");
    }
    expect(options[options.length - 1].className).toContain("last:border-b-0");
  });

  it("filters options as the user types and picks on click", () => {
    const onChange = vi.fn();
    const { getByRole, getByPlaceholderText, getAllByRole, queryByText } = render(
      <SearchableSelect value="" onChange={onChange} options={OPTIONS} searchPlaceholder="Ketik untuk cari customer..." />,
    );
    fireEvent.click(getByRole("button", { name: "— Pilih atau isi manual —" }));
    fireEvent.change(getByPlaceholderText("Ketik untuk cari customer..."), {
      target: { value: "pembeli a" },
    });
    expect(getAllByRole("option", { hidden: true })).toHaveLength(1);
    expect(queryByText("Pembeli B (Kota Uji)")).toBeNull();
    fireEvent.click(getByRole("option", { name: "Pembeli A (Kota Uji)", hidden: true }));
    expect(onChange).toHaveBeenCalledWith("1");
    expect(queryByText("Tidak ada hasil")).toBeNull();
  });

  it("shows an empty state when nothing matches", () => {
    const { getByRole, getByPlaceholderText, getByText } = render(
      <SearchableSelect value="" onChange={() => {}} options={OPTIONS} searchPlaceholder="Ketik untuk cari customer..." />,
    );
    fireEvent.click(getByRole("button", { name: "— Pilih atau isi manual —" }));
    fireEvent.change(getByPlaceholderText("Ketik untuk cari customer..."), {
      target: { value: "zzz" },
    });
    expect(getByText("Tidak ada hasil")).toBeTruthy();
  });

  it("marks the selected option with a check", () => {
    const { getByRole } = render(
      <SearchableSelect value="5" onChange={() => {}} options={OPTIONS} />,
    );
    fireEvent.click(getByRole("button", { name: "Pembeli B (Kota Uji)" }));
    expect(getByRole("option", { name: "Pembeli B (Kota Uji)", hidden: true }).getAttribute("aria-selected")).toBe("true");
  });
});
