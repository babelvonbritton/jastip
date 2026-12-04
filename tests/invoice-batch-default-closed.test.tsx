// @vitest-environment jsdom
// Invoice Batch view closed by default (v1.0.5, Rein's instruction):
// every batch group starts closed, the user opens batches one by
// one; a batch that appears later also starts closed; search never
// auto-opens a batch (old-app parity — the old .bp-body is
// display:none until the header is tapped, and a re-render never
// re-opens anything).

import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import InvoiceBatchView from "@/features/invoices/InvoiceBatchView";

let dbName = 0;

function newOrderInput(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
  return {
    editId: null,
    buyerId: null,
    buyerPickerValue: "",
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    code: "PRD-001",
    priceCurrency: "jpy",
    priceInput: 1000,
    qty: 1,
    kursJualCustom: 100,
    kursBeli: 100,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: 0,
    extraFeeCurrency: "jpy",
    extraFeeInput: 0,
    weight: 100,
    reseller: "",
    status: "ORDERED",
    date: "2026-03-20",
    invNo: null,
    note: "",
    img: "",
    photoDeleted: false,
    dibayar: 0,
    prevPaid: 0,
    productId: null,
    ...partial,
  };
}

// Three batches, built inline (no seed): "Batch Uji" holds invoice
// #INV201 with 2 items (Pembeli A), "Batch 2" holds #INV202 and
// "Batch 3" holds #INV203 (both Pembeli B). A fifth order stays
// invoice-less for the late-arriving-batch test.
async function seedWithThreeBatches() {
  const db = new JastipDatabase(`jastip-v105-test-${++dbName}`);
  const store = OrdersStore.create(db);
  const o1 = (await store.saveOrder(newOrderInput({ code: "PRD-001" }))).order;
  const o2 = (await store.saveOrder(newOrderInput({ code: "PRD-002" }))).order;
  const o3 = (await store.saveOrder(
    newOrderInput({ code: "PRD-003", buyerName: "Pembeli B", buyerCity: "Kota Lain" }),
  )).order;
  const o4 = (await store.saveOrder(
    newOrderInput({ code: "PRD-004", buyerName: "Pembeli B", buyerCity: "Kota Lain" }),
  )).order;
  const o5 = (await store.saveOrder(
    newOrderInput({ code: "PRD-005", buyerName: "Pembeli B", buyerCity: "Kota Lain" }),
  )).order;
  const full0 = await store.loadFull();
  const buyerA = full0.buyers.find((b) => b.name === "Pembeli A")!;
  const buyerB = full0.buyers.find((b) => b.name === "Pembeli B")!;
  const putInvoice = (id: number, invNo: number, buyer: typeof buyerA, batch: string, orderIds: number[]) =>
    db.invoices.put({
      id, invNo, buyerId: buyer.id, buyerName: buyer.name, buyerCity: buyer.city,
      kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
      batch, month: "2026-03", date: "2026-03-25", note: "", orderIds,
    });
  await putInvoice(1, 201, buyerA, "Batch Uji", [o1.id, o2.id]);
  await putInvoice(2, 202, buyerB, "Batch 2", [o3.id]);
  await putInvoice(3, 203, buyerB, "Batch 3", [o4.id]);
  const data = await store.loadFull();
  return { store, data, spareOrder: o5, buyerB };
}

afterEach(() => {
  cleanup();
});

function renderBatchView(data: Awaited<ReturnType<typeof seedWithThreeBatches>>["data"], search = "") {
  return render(
    <InvoiceBatchView
      invoices={data.invoices}
      orders={data.orders}
      kursJual={100}
      search={search}
      onView={() => {}}
    />,
  );
}

function headerButton(label: string | RegExp) {
  return screen.getByRole("button", { name: label });
}

describe("Invoice Batch view closed by default", () => {
  it("shows all batch headers with totals and zero invoice rows", async () => {
    const { data } = await seedWithThreeBatches();
    renderBatchView(data);
    expect(headerButton(/Batch Uji/)).toBeTruthy();
    expect(headerButton(/Batch 2/)).toBeTruthy();
    expect(headerButton(/Batch 3/)).toBeTruthy();
    for (const header of screen.getAllByRole("button", { expanded: false })) {
      expect(header.getAttribute("aria-expanded")).toBe("false");
    }
    // No invoice row of any batch is visible …
    expect(screen.queryByText("#INV201 · Pembeli A")).toBeNull();
    expect(screen.queryByText("#INV202 · Pembeli B")).toBeNull();
    expect(screen.queryByText("#INV203 · Pembeli B")).toBeNull();
    // … but the collapsed headers stay informative.
    expect(screen.getAllByText("sisa tagihan")).toHaveLength(3);
    expect(screen.getByText("1 invoice · 2 item")).toBeTruthy();
  });

  it("opening one header opens only that batch, and re-tapping closes it", async () => {
    const { data } = await seedWithThreeBatches();
    renderBatchView(data);
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.getByText("#INV202 · Pembeli B")).toBeTruthy();
    expect(screen.queryByText("#INV201 · Pembeli A")).toBeNull();
    expect(screen.queryByText("#INV203 · Pembeli B")).toBeNull();
    expect(headerButton(/Batch 2/).getAttribute("aria-expanded")).toBe("true");
    expect(headerButton(/Batch 3/).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.queryByText("#INV202 · Pembeli B")).toBeNull();
    expect(headerButton(/Batch 2/).getAttribute("aria-expanded")).toBe("false");
  });

  it("a newly arriving batch starts closed while an open batch stays open", async () => {
    const { store, data, spareOrder, buyerB } = await seedWithThreeBatches();
    const view = renderBatchView(data);
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.getByText("#INV202 · Pembeli B")).toBeTruthy();
    await store.createInvoice({
      buyerId: buyerB.id,
      orderIds: [spareOrder.id],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 4",
      month: "2026-04",
      note: "",
    });
    const next = await store.loadFull();
    view.rerender(
      <InvoiceBatchView
        invoices={next.invoices}
        orders={next.orders}
        kursJual={100}
        search=""
        onView={() => {}}
      />,
    );
    expect(headerButton(/Batch 4/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("#INV204 · Pembeli B")).toBeNull();
    // The batch the user opened stays open.
    expect(screen.getByText("#INV202 · Pembeli B")).toBeTruthy();
  });

  it("search shows the matching batch header but never auto-opens it", async () => {
    const { data } = await seedWithThreeBatches();
    renderBatchView(data, "Pembeli B");
    expect(headerButton(/Batch 2/)).toBeTruthy();
    expect(headerButton(/Batch 3/)).toBeTruthy();
    expect(screen.queryByText(/Batch Uji/)).toBeNull();
    expect(screen.queryByText("#INV202 · Pembeli B")).toBeNull();
    expect(screen.queryByText("#INV203 · Pembeli B")).toBeNull();
  });
});
