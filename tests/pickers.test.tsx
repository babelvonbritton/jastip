// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DatePicker from "@/components/DatePicker";
import ModalPicker from "@/components/ModalPicker";
import TimePicker from "@/components/TimePicker";

afterEach(cleanup);

const STATUS_OPTIONS = [
  { value: "UNPURCHASED", label: "UNPURCHASED" },
  { value: "ORDERED", label: "ORDERED" },
  { value: "OTW CS", label: "OTW CS" },
  { value: "OTW HC", label: "OTW HC" },
  { value: "DELIVERED", label: "DELIVERED" },
];

describe("custom pickers", () => {
  it("ModalPicker shows the current value on the trigger and opens a floating modal", async () => {
    const onChange = vi.fn();
    render(
      <ModalPicker
        id="o-status"
        label="Status"
        value="ORDERED"
        onChange={onChange}
        options={STATUS_OPTIONS}
      />,
    );
    const trigger = screen.getByRole("button", { name: "ORDERED" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Status" });
    expect(dialog.tagName).toBe("DIALOG");
    // Centered floating box (old csel-modal), not a bottom sheet.
    expect(dialog.className).toContain("m-auto");
    expect(dialog.className).not.toContain("mt-auto");
    expect(screen.getByRole("option", { name: "OTW CS" })).toBeTruthy();
  });

  it("ModalPicker lists RAW statuses — never the display label", async () => {
    render(
      <ModalPicker
        id="o-status"
        label="Status"
        value="ORDERED"
        onChange={vi.fn()}
        options={STATUS_OPTIONS}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ORDERED" }));
    await screen.findByRole("dialog", { name: "Status" });
    expect(screen.queryByRole("option", { name: "Process Delivery" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Arrived Warehouse ID" })).toBeNull();
    expect(screen.getByRole("option", { name: "OTW CS" })).toBeTruthy();
  });

  it("ModalPicker picks an option, calls onChange and shows the new value", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ModalPicker
        id="o-status"
        label="Status"
        value="ORDERED"
        onChange={onChange}
        options={STATUS_OPTIONS}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ORDERED" }));
    await screen.findByRole("dialog", { name: "Status" });
    fireEvent.click(screen.getByRole("option", { name: "OTW CS" }));
    expect(onChange).toHaveBeenCalledWith("OTW CS");
    rerender(
      <ModalPicker
        id="o-status"
        label="Status"
        value="OTW CS"
        onChange={onChange}
        options={STATUS_OPTIONS}
      />,
    );
    expect(screen.getByRole("button", { name: "OTW CS" })).toBeTruthy();
  });

  it("ModalPicker marks the selected option with a check and dims the placeholder", async () => {
    render(
      <ModalPicker
        id="inv-status-sel"
        label="Status Baru"
        value="ORDERED"
        onChange={vi.fn()}
        placeholder="— Pilih Status —"
        options={[
          { value: "", label: "— Pilih Status —" },
          ...STATUS_OPTIONS,
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ORDERED" }));
    await screen.findByRole("dialog", { name: "Status Baru" });
    const placeholder = screen.getByRole("option", { name: "— Pilih Status —" });
    expect(placeholder.className).toContain("opacity-70");
    expect(placeholder.textContent).not.toContain("✓");
    const selected = screen.getByRole("option", { name: "ORDERED" });
    expect(selected.textContent).toContain("✓");
  });

  it("ModalPicker search filters options when searchable", async () => {
    render(
      <ModalPicker
        id="buyer"
        label="Pilih Customer"
        value=""
        onChange={vi.fn()}
        searchable
        options={[
          { value: "1", label: "Pembeli A (Kota Uji)" },
          { value: "2", label: "Pembeli B (Kota Uji)" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "— Pilih —" }));
    await screen.findByRole("dialog", { name: "Pilih Customer" });
    const search = screen.getByPlaceholderText("Ketik untuk cari...");
    fireEvent.change(search, { target: { value: "pembeli b" } });
    await waitFor(() => {
      expect(screen.queryByRole("option", { name: "Pembeli A (Kota Uji)" })).toBeNull();
      expect(screen.getByRole("option", { name: "Pembeli B (Kota Uji)" })).toBeTruthy();
    });
  });

  it("DatePicker carries the value in a hidden input and updates on pick", () => {
    const { container } = render(<DatePicker name="tanggal" defaultValue="2026-12-02" />);
    const input = container.querySelector('input[type="hidden"]') as HTMLInputElement;
    expect(input.value).toBe("2026-12-02");
    // Day buttons live inside the closed popover, so they are queried
    // from the DOM directly instead of through the accessibility tree.
    const day = container.querySelector(
      'button[aria-label="2026-12-15"]',
    ) as HTMLButtonElement;
    fireEvent.click(day);
    expect(input.value).toBe("2026-12-15");
  });

  it("DatePicker shows the Indonesian month name", () => {
    const { container } = render(<DatePicker name="tanggal" defaultValue="2026-12-02" />);
    expect(container.textContent).toContain("Desember 2026");
  });

  it("TimePicker carries the value in a hidden input and updates on pick", () => {
    const { container } = render(<TimePicker name="jam" defaultValue="08:30" />);
    const input = container.querySelector('input[type="hidden"]') as HTMLInputElement;
    expect(input.value).toBe("08:30");
    const hour14 = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "14",
    ) as HTMLButtonElement;
    fireEvent.click(hour14);
    expect(input.value).toBe("14:30");
    const minute45 = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "45",
    ) as HTMLButtonElement;
    fireEvent.click(minute45);
    expect(input.value).toBe("14:45");
  });
});
