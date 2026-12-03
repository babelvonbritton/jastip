// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchableSelect from "@/components/SearchableSelect";

afterEach(cleanup);

const OPTIONS = [
  { value: "", label: "— Pilih atau isi manual —" },
  { value: "4", label: "Sarah (Surabaya)" },
  { value: "5", label: "Budi (Jakarta)" },
];

describe("SearchableSelect (customer picker)", () => {
  it("shows roomy options separated by dividers, with a search input", () => {
    const { getByRole, getByPlaceholderText, getAllByRole } = render(
      <SearchableSelect value="" onChange={() => {}} options={OPTIONS} searchPlaceholder="Ketik untuk cari customer..." />,
    );
    fireEvent.click(getByRole("button", { name: "— Pilih atau isi manual —" }));
    expect(getByPlaceholderText("Ketik untuk cari customer...")).toBeTruthy();
    const options = getAllByRole("option");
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
      target: { value: "sarah" },
    });
    expect(getAllByRole("option")).toHaveLength(1);
    expect(queryByText("Budi (Jakarta)")).toBeNull();
    fireEvent.click(getByRole("option", { name: "Sarah (Surabaya)" }));
    expect(onChange).toHaveBeenCalledWith("4");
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
    fireEvent.click(getByRole("button", { name: "Budi (Jakarta)" }));
    expect(getByRole("option", { name: "Budi (Jakarta)" }).getAttribute("aria-selected")).toBe("true");
  });
});
