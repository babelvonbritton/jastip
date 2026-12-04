// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import BatchJpgPaper, { batchFileName } from "@/features/omzet/BatchJpgPaper";
import { buildBatchMap } from "@/lib/omzet/profit";
import type { InvoiceRef, Order } from "@/lib/orders/types";

afterEach(cleanup);

function order(partial: Partial<Order> & { id: number }): Order {
  return {
    img: "",
    code: "",
    name: "",
    buyerId: null,
    buyerName: "",
    buyerCity: "",
    reseller: "",
    productId: null,
    qty: 1,
    jpy: 0,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 0,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 0,
    status: "ORDERED",
    date: "",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    ...partial,
  };
}

function invoice(partial: Partial<InvoiceRef> & { id: number }): InvoiceRef {
  return {
    invNo: 0,
    buyerId: 0,
    buyerName: "",
    buyerCity: "",
    kursJual: 130,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "🛒",
    month: "2026-12",
    date: "2026-12-02",
    note: "",
    orderIds: [],
    ...partial,
  };
}

// Two invoices in the default batch: one with a long product name
// (the v1.0.1 marquee case) and one with shipping + modal discount.
const orders = [
  order({ id: 7, code: "Chiikawa Clinic Nurse Kabutomushi", buyerName: "Pembeli B", jpy: 1650, kursBeli: 126, invNo: 264 }),
  order({ id: 8, code: "PRD-002", buyerName: "Pembeli A", jpy: 1000, kursBeli: 100, invNo: 252, extraFeeJpy: 0, diskonModal: 10 }),
];
const invoices = [
  invoice({ id: 264, invNo: 264, buyerName: "Pembeli B", orderIds: [7] }),
  invoice({ id: 252, invNo: 252, buyerName: "Pembeli A", orderIds: [8] }),
];
const ordersById = new Map(orders.map((o) => [o.id, o]));
const { byBatch } = buildBatchMap(invoices, ordersById, 130, 125);
const bd = byBatch["🛒"];

describe("batchFileName", () => {
  it("sanitizes the default 🛒 batch to a readable ASCII name", () => {
    expect(batchFileName("🛒", "jpg")).toBe("batch-umum.jpg");
    expect(batchFileName("🛒", "csv")).toBe("batch-umum.csv");
  });

  it("keeps the old convention for plain keys", () => {
    expect(batchFileName("Batch 1", "jpg")).toBe("batch-Batch_1.jpg");
    expect(batchFileName("Januari 2026", "csv")).toBe("batch-Januari_2026.csv");
  });
});

describe("BatchJpgPaper (v1.0.2)", () => {
  it("renders the full batch statically: 5-column tables, no scrollers, no buttons", () => {
    const { container } = render(
      <BatchJpgPaper
        bk="🛒"
        bd={bd}
        ordersById={ordersById}
        kursJual={130}
        kursBeli={125}
        paperRef={{ current: null }}
      />,
    );
    const paper = screen.getByTestId("batch-jpg-paper");
    expect(paper).toBeTruthy();
    // Full 712px paper (680px tables + padding), laid out off-screen.
    expect(paper.className).toContain("w-[712px]");
    // No interactive elements: the capture must not include the
    // JPG/CSV buttons (the old capture clipped them mid-button).
    expect(within(paper).queryByRole("button")).toBeNull();
    // No horizontal scrollers and no ScrollHint chevron: the old
    // capture clipped the tables at the visible edge and baked the
    // fade + ">" in.
    expect(container.querySelector(".overflow-x-auto")).toBeNull();
    expect(container.textContent).not.toContain("›");
    // Every invoice table has all five columns.
    const tables = container.querySelectorAll("table");
    expect(tables.length).toBe(2);
    for (const t of tables) {
      const heads = [...t.querySelectorAll("th")].map((th) => th.textContent);
      expect(heads).toEqual(["Kode", "¥ / KB", "Jual", "Modal", "Profit"]);
    }
    // The long name is fully present (plain wrapping cell, never cut).
    expect(container.textContent).toContain("Chiikawa Clinic Nurse Kabutomushi");
    // Money flows through the same math as the on-screen rows:
    // ¥1650 @130 = Rp214.500, modal 1650×126 = Rp207.900.
    expect(container.textContent).toContain("Rp214.500");
    expect(container.textContent).toContain("Rp207.900");
    expect(container.textContent).toContain("#INV264 – Pembeli B");
    expect(container.textContent).toContain("#INV252 – Pembeli A");
  });
});
