// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_SYNC_STATE } from "@/lib/sync/types";

vi.mock("@/lib/sync/useSyncState", () => ({
  useSyncState: () => ({ ...INITIAL_SYNC_STATE, phase: "off", account: null }),
}));

import OrderFormModal from "@/features/orders/OrderFormModal";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import { DEFAULT_META } from "@/lib/orders/types";

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

const data: OrdersData = {
  activity: [], orders: [], buyers: [], products: [], invoices: [],
  folders: [], meta: DEFAULT_META, trashCount: 0,
};

let dbName = 0;
async function renderForm() {
  const db = new JastipDatabase(`jastip-ringkas-test-${++dbName}`);
  await db.open();
  const store = OrdersStore.create(db);
  render(
    <OrderFormModal form={{ mode: "add" }} data={data} store={store}
      onClose={() => {}} onSaved={async () => {}} />,
  );
  await waitFor(() => expect(screen.getByText("Tambah Pesanan")).toBeTruthy());
}

describe("compact order form", () => {
  it("shows chips, completeness, sticky total and photo copy", async () => {
    await renderForm();
    expect(screen.getByRole("navigation", { name: "Bagian form pesanan" })).toBeTruthy();
    expect(screen.getByText(/Kelengkapan isian 0\/5/)).toBeTruthy();
    expect(screen.getByText("Total Tagihan")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Simpan" })).toBeTruthy();
    expect(screen.getByText("Ketuk untuk menambahkan foto")).toBeTruthy();
  });

  it("sticky bars sit flush in a dvh-bounded sheet without content bleed", async () => {
    await renderForm();
    const dialog = document.querySelector("dialog");
    expect(dialog?.className).toContain("max-h-[94dvh]");
    const body = dialog?.querySelector(":scope > div:last-child");
    expect(body?.className).toContain("overflow-y-auto");
    expect(body?.className).not.toContain("py-4");
    const chipBar = screen.getByRole("navigation", { name: "Bagian form pesanan" }).parentElement;
    expect(chipBar?.className).toContain("sticky top-0");
    expect(chipBar?.className).toContain("bg-cream");
    expect(chipBar?.className).not.toContain("bg-cream/95");
    const saveBar = screen.getByRole("button", { name: "Simpan" }).parentElement;
    expect(saveBar?.className).toContain("sticky bottom-0");
    expect(saveBar?.className).toContain("safe-area-inset-bottom");
    expect(saveBar?.className).not.toContain("bg-cream/95");
  });

  it("inline validation when customer name is empty", async () => {
    await renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Nama customer wajib diisi"),
    );
  });

});
