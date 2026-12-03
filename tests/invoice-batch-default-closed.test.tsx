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
import { OrdersStore } from "@/lib/orders/store";
import InvoiceBatchView from "@/features/invoices/InvoiceBatchView";

let dbName = 0;

async function seedWithThreeBatches() {
  const db = new JastipDatabase(`jastip-v105-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // seeds: 8 orders, 1 invoice #INV1 (orders 7, 8)
  for (const [orderId, batch] of [
    [3, "Batch 2"],
    [4, "Batch 3"],
  ] as const) {
    await store.createInvoice({
      buyerId: 2,
      orderIds: [orderId],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch,
      month: "2025-04",
      note: "",
    });
  }
  const data = await store.loadFull();
  return { store, data };
}

afterEach(() => {
  cleanup();
});

function renderBatchView(data: Awaited<ReturnType<typeof seedWithThreeBatches>>["data"], search = "") {
  return render(
    <InvoiceBatchView
      invoices={data.invoices}
      orders={data.orders}
      kursJual={130}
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
    expect(headerButton(/Batch 1 - Maret 2025/)).toBeTruthy();
    expect(headerButton(/Batch 2/)).toBeTruthy();
    expect(headerButton(/Batch 3/)).toBeTruthy();
    for (const header of screen.getAllByRole("button", { expanded: false })) {
      expect(header.getAttribute("aria-expanded")).toBe("false");
    }
    // No invoice row of any batch is visible …
    expect(screen.queryByText("#INV1 · Sarah")).toBeNull();
    expect(screen.queryByText("#INV2 · Manda")).toBeNull();
    expect(screen.queryByText("#INV3 · Manda")).toBeNull();
    // … but the collapsed headers stay informative.
    expect(screen.getAllByText("sisa tagihan")).toHaveLength(3);
    expect(screen.getByText("1 invoice · 2 item")).toBeTruthy();
  });

  it("opening one header opens only that batch, and re-tapping closes it", async () => {
    const { data } = await seedWithThreeBatches();
    renderBatchView(data);
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.getByText("#INV2 · Manda")).toBeTruthy();
    expect(screen.queryByText("#INV1 · Sarah")).toBeNull();
    expect(screen.queryByText("#INV3 · Manda")).toBeNull();
    expect(headerButton(/Batch 2/).getAttribute("aria-expanded")).toBe("true");
    expect(headerButton(/Batch 3/).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.queryByText("#INV2 · Manda")).toBeNull();
    expect(headerButton(/Batch 2/).getAttribute("aria-expanded")).toBe("false");
  });

  it("a newly arriving batch starts closed while an open batch stays open", async () => {
    const { store, data } = await seedWithThreeBatches();
    const view = renderBatchView(data);
    fireEvent.click(headerButton(/Batch 2/));
    expect(screen.getByText("#INV2 · Manda")).toBeTruthy();
    await store.createInvoice({
      buyerId: 2,
      orderIds: [5],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 4",
      month: "2025-04",
      note: "",
    });
    const next = await store.loadFull();
    view.rerender(
      <InvoiceBatchView
        invoices={next.invoices}
        orders={next.orders}
        kursJual={130}
        search=""
        onView={() => {}}
      />,
    );
    expect(headerButton(/Batch 4/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("#INV4 · Manda")).toBeNull();
    // The batch the user opened stays open.
    expect(screen.getByText("#INV2 · Manda")).toBeTruthy();
  });

  it("search shows the matching batch header but never auto-opens it", async () => {
    const { data } = await seedWithThreeBatches();
    renderBatchView(data, "Manda");
    expect(headerButton(/Batch 2/)).toBeTruthy();
    expect(headerButton(/Batch 3/)).toBeTruthy();
    expect(screen.queryByText(/Batch 1 - Maret 2025/)).toBeNull();
    expect(screen.queryByText("#INV2 · Manda")).toBeNull();
    expect(screen.queryByText("#INV3 · Manda")).toBeNull();
  });
});
