// @vitest-environment jsdom
// Trash detail peek (v0.10.1): the whole trash row opens a modal
// with the snapshot's fields per kind + Pulihkan / Hapus Permanen
// inside the modal — against a fresh store built inline via
// fake-indexeddb (no seed).

import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import type { LegacyBuyer, LegacyOrder, LegacyProduct } from "@/lib/db/types";
import type { Buyer, InvoiceRef, Order, Product } from "@/lib/orders/types";
import TrashView from "@/features/trash/TrashView";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-v0101-test-${++dbName}`);
  const store = OrdersStore.create(db);
  // No store.load(): the store starts empty and every row below is
  // built inline, so nothing here depends on seed data.
  return { store, db };
}

// Rows are written straight to the legacy Dexie tables, so the
// factories return the legacy row shapes (the Order/Buyer/Product
// interfaces carry no implicit index signature for those tables).
function orderRow(partial: Partial<Order> = {}): LegacyOrder {
  const row: Order = {
    id: 1,
    code: "PRD-001",
    name: "Produk A",
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    reseller: "",
    productId: 1,
    qty: 1,
    jpy: 1000,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 100,
    kursBeli: 100,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 166,
    status: "ARRIVED JP WH",
    date: "2026-04-01",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
  // Payments are re-spread into plain literals: Payment is an
  // interface, so it carries no index signature for the legacy table.
  return { ...row, payments: row.payments.map((p) => ({ ...p })) };
}

function buyerRow(partial: Partial<Buyer> = {}): LegacyBuyer {
  return {
    id: 1,
    name: "Pembeli A",
    city: "Kota Uji",
    wa: "",
    note: "",
    custId: "CUST-UJI-001",
    createdDate: "2026-01-01",
    changeLog: [],
    ...partial,
  };
}

function productRow(partial: Partial<Product> = {}): LegacyProduct {
  return {
    id: 1,
    code: "PRD-001",
    name: "Produk A",
    currency: "jpy",
    jpy: 1000,
    idr: 0,
    hargaBeli: 0,
    kursBeli: 100,
    weight: 166,
    note: "",
    img: "",
    ...partial,
  };
}

function invoiceRow(partial: Partial<InvoiceRef> = {}): Record<string, unknown> {
  return {
    id: 1,
    invNo: 201,
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    kursJual: 100,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "Batch Uji",
    month: "2026-03",
    date: "2026-03-25",
    note: "",
    orderIds: [1, 2],
    ...partial,
  };
}

afterEach(() => {
  cleanup();
});

// jsdom has no <dialog>.showModal: stub it (open/close via the
// attribute, which is what dialog.open reflects) so modal flows can
// be exercised.
beforeEach(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
    close?: () => void;
  };
  if (typeof proto.showModal !== "function") {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (typeof proto.close !== "function") {
    proto.close = function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    };
  }
});

async function openTrash(store: OrdersStore) {
  render(<TrashView store={store} onRefresh={async () => {}} onBack={() => {}} open />);
}

// rowLabel matches the row's aria-label ("Detail <label>"); dialogName
// matches the modal title (<label> — no "Detail" prefix).
async function openDetail(rowLabel: RegExp, dialogName: RegExp) {
  await waitFor(() =>
    expect(screen.getByRole("button", { name: rowLabel })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: rowLabel }));
  await waitFor(() =>
    expect(screen.getByRole("dialog", { name: dialogName })).toBeTruthy(),
  );
}

describe("Trash detail peek", () => {
  it("order row opens a modal with code, buyer, price, status, dates", async () => {
    const { store, db } = await freshStore();
    await db.orders.put(orderRow());
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Produk A — Pembeli A/, /Produk A — Pembeli A/);
    const dlg = screen.getByRole("dialog", { name: /Produk A — Pembeli A/ });
    // Scope to the modal: the row behind it repeats the name and
    // the "Dihapus" line.
    const modal = within(dlg);
    // Price: ¥1000 → Rp100.000 at the stored kurs 100.
    expect(modal.getByText("PRD-001")).toBeTruthy();
    expect(modal.getByText("Pembeli A")).toBeTruthy();
    expect(modal.getByText(/¥1.000 → Rp100\.000/)).toBeTruthy();
    expect(modal.getByText("ARRIVED JP WH")).toBeTruthy();
    expect(modal.getByText("1 Apr 2026")).toBeTruthy();
    expect(modal.getByText("166g")).toBeTruthy();
    expect(modal.getByText(/Dihapus/)).toBeTruthy();
    expect(modal.getByText(/Sisa 7 hari/)).toBeTruthy();
  });

  it("order photo thumb shows when the images store has one", async () => {
    const { store, db } = await freshStore();
    await db.orders.put(orderRow());
    await db.images.put("data:image/jpeg;base64,AAAA", 1);
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Produk A — Pembeli A/, /Produk A — Pembeli A/);
    // The thumb loads async from the images store after the modal
    // opens, so wait for it instead of asserting immediately.
    await waitFor(() => expect(screen.getByAltText("Foto item")).toBeTruthy());
    const thumb = screen.getByAltText("Foto item") as HTMLImageElement;
    expect(thumb.src).toContain("data:image/jpeg;base64,AAAA");
  });

  it("buyer row shows name, ID, city, WA, note", async () => {
    const { store, db } = await freshStore();
    await db.buyers.put(buyerRow());
    await store.deleteBuyerToTrash(1);
    await openTrash(store);
    await openDetail(/Detail Pembeli A/, /Pembeli A/);
    expect(screen.getByText("CUST-UJI-001")).toBeTruthy();
    expect(screen.getByText("Kota Uji")).toBeTruthy();
    // Empty WA / note render as the em-dash placeholder.
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("product row shows code, price, weight", async () => {
    const { store, db } = await freshStore();
    await db.products.put(productRow());
    await store.deleteProductToTrash(1);
    await openTrash(store);
    await openDetail(/Detail Produk A/, /Produk A/);
    expect(screen.getByText("PRD-001")).toBeTruthy();
    expect(screen.getByText("Rp130.000")).toBeTruthy();
    expect(screen.getByText("166g")).toBeTruthy();
  });

  it("invoice row shows number, buyer, batch, totals", async () => {
    const { store, db } = await freshStore();
    await db.orders.put(orderRow({
      id: 1, code: "PRD-001", jpy: 1000, weight: 300, status: "OTW ID",
      date: "2026-03-20", invNo: 201,
      payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "DP via GoPay" }],
    }));
    await db.orders.put(orderRow({
      id: 2, code: "PRD-002", name: "Produk B", productId: 2, jpy: 2000, weight: 200,
      status: "DELIVERED", date: "2026-03-20", invNo: 201,
      payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "Lunas" }],
    }));
    await db.invoices.put(invoiceRow());
    await store.deleteInvoiceToTrash(1);
    await openTrash(store);
    await openDetail(/Detail #INV201 — Pembeli A/, /#INV201 — Pembeli A/);
    // Totals load async (invoice orders are fetched after the modal
    // opens), so wait for the anchor total.
    await waitFor(() => expect(screen.getByText("Rp300.000")).toBeTruthy());
    expect(screen.getByText("Batch Uji")).toBeTruthy();
    expect(screen.getByText("2 pesanan")).toBeTruthy();
    // Anchor #INV201: grand Rp300.000, paid Rp350.000, due −Rp50.000.
    expect(screen.getByText("Rp350.000")).toBeTruthy();
    expect(screen.getByText("Rp-50.000")).toBeTruthy();
  });

  it("Pulihkan inside the modal restores and closes it", async () => {
    const { store, db } = await freshStore();
    await db.orders.put(orderRow());
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Produk A — Pembeli A/, /Produk A — Pembeli A/);
    const dlg = screen.getByRole("dialog", { name: /Produk A — Pembeli A/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Pulihkan" }));
    // The modal closes with the 220ms exit animation after the
    // restore resolves; wait for the dialog's `open` to drop.
    await waitFor(() => expect(dlg.hasAttribute("open")).toBe(false));
    const data = await store.loadFull();
    expect(data.orders.some((o) => o.id === 1)).toBe(true);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("Hapus Permanen inside the modal asks for confirmation, then deletes", async () => {
    const { store, db } = await freshStore();
    await db.orders.put(orderRow());
    await store.deleteToTrash([1]);
    await openTrash(store);
    await openDetail(/Detail Produk A — Pembeli A/, /Produk A — Pembeli A/);
    const dlg = screen.getByRole("dialog", { name: /Produk A — Pembeli A/ });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hapus Permanen" }));
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Hapus Permanen?" })).toBeTruthy(),
    );
    const confirm = screen.getByRole("dialog", { name: "Hapus Permanen?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Hapus Permanen" }));
    await waitFor(() => expect(screen.getByText("Sampah kosong")).toBeTruthy());
    expect(await store.listTrash()).toHaveLength(0);
  });
});
