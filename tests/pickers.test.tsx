// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import DatePicker from "@/components/DatePicker";
import Select from "@/components/Select";
import TimePicker from "@/components/TimePicker";

afterEach(cleanup);

describe("custom pickers", () => {
  it("Select keeps the native value and options", () => {
    const { container } = render(
      <Select name="status" defaultValue="PURCHASED" aria-label="Status">
        <option value="">Pilih status</option>
        <option value="UNPURCHASED">Belum dibeli</option>
        <option value="PURCHASED">Sudah dibeli</option>
      </Select>,
    );
    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("PURCHASED");
    fireEvent.change(select, { target: { value: "UNPURCHASED" } });
    expect(select.value).toBe("UNPURCHASED");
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
