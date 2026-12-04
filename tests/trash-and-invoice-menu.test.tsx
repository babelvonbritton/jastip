// @vitest-environment jsdom
// Sampah + invoice-menu completion (v0.10.0): trash restore /
// permanent delete / expiry purge, folder CRUD + assignment,
// merge + batch move, split, batch grouping, the 🛒 default batch,
// and the no-footer rule — against the real store via
// fake-indexeddb, with an inline baseline built per test (no demo
// data; a fresh database starts empty).

import "fake-indexeddb/auto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import type { InvoiceRef } from "@/lib/orders/types";
import InvoiceBatchView from "@/features/invoices/InvoiceBatchView";
import InvoiceFormModal from "@/features/invoices/InvoiceFormModal";
import TrashView from "@/features/trash/TrashView";

let dbName = 0;

function orderInput(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
  return {
    editId: null,
    buyerId: null,
    buyerPickerValue: "",
    buyerName: "Pembeli A",
    buyerCity: "Jakarta",
    code: "PRD-001",
    priceCurrency: "jpy",
    priceInput: 1000,
    qty: 1,
    kursJualCustom: 0,
    kursBeli: 100,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: 0,
    extraFeeCurrency: "jpy",
    extraFeeInput: 0,
    weight: 100,
    reseller: "",
    status: "ORDERED",
    date: "2026-12-03",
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

// Inline baseline: buyers Pembeli A (id 5) + Pembeli B (id 6);
// orders 9-15; invoice 1 (id 1, invNo 1) holding orders 14-15
// under batch "Batch Uji". Ids follow the DEFAULT_META counters
// (first order id 9, first buyer id 5, first product id 9).
interface Baseline {
  buyerA: number;
  buyerB: number;
  oA1: number;
  oA2: number;
  oB1: number;
  oB2: number;
  oB3: number;
  oI1: number;
  oI2: number;
  invId: number;
  invNo: number;
}

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase; base: Baseline }> {
  const db = new JastipDatabase(`jastip-v010-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // empty: no starter data
  const buyerA = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
  const buyerB = await store.saveBuyer({ editId: null, name: "Pembeli B", city: "Bandung", wa: "", note: "" });
  if (!buyerA.ok || !buyerB.ok) throw new Error("baseline buyer setup failed");
  const oA1 = await store.saveOrder(orderInput());
  const oA2 = await store.saveOrder(orderInput({ code: "PRD-002" }));
  const oB1 = await store.saveOrder(orderInput({ buyerName: "Pembeli B", buyerCity: "Bandung", code: "PRD-003" }));
  const oB2 = await store.saveOrder(orderInput({ buyerName: "Pembeli B", buyerCity: "Bandung", code: "PRD-004" }));
  const oB3 = await store.saveOrder(orderInput({ buyerName: "Pembeli B", buyerCity: "Bandung", code: "PRD-005" }));
  const oI1 = await store.saveOrder(orderInput({ code: "PRD-006" }));
  const oI2 = await store.saveOrder(orderInput({ code: "PRD-007" }));
  const inv = await store.createInvoice({
    buyerId: buyerA.buyer.id,
    orderIds: [oI1.order.id, oI2.order.id],
    manualPrice: null,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    batch: "Batch Uji",
    month: "2026-03",
    note: "",
  });
  return {
    store,
    db,
    base: {
      buyerA: buyerA.buyer.id,
      buyerB: buyerB.buyer.id,
      oA1: oA1.order.id,
      oA2: oA2.order.id,
      oB1: oB1.order.id,
      oB2: oB2.order.id,
      oB3: oB3.order.id,
      oI1: oI1.order.id,
      oI2: oI2.order.id,
      invId: inv.id,
      invNo: inv.invNo,
    },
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

async function makeBuyerBInvoices(store: OrdersStore, base: Baseline) {
  const inv2 = await store.createInvoice({
    buyerId: base.buyerB,
    orderIds: [base.oB1],
    manualPrice: null,
    ongkir: 10000,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    batch: "Batch 2",
    month: "2026-04",
    note: "A",
  });
  const inv3 = await store.createInvoice({
    buyerId: base.buyerB,
    orderIds: [base.oB2],
    manualPrice: null,
    ongkir: 5000,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    batch: "Batch 3",
    month: "2026-04",
    note: "B",
  });
  return { inv2, inv3 };
}

describe("Sampah", () => {
  it("delete order → trash entry with 7-day expiry; restore brings it back", async () => {
    const { store, base } = await freshStore();
    await store.deleteToTrash([base.oA1]);
    const entries = await store.listTrash();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe(`order:${base.oA1}`);
    expect(entries[0].kind).toBe("order");
    const span =
      new Date(String(entries[0].expiresAt)).getTime() -
      new Date(String(entries[0].deletedAt)).getTime();
    expect(span).toBe(7 * 24 * 60 * 60 * 1000);
    let data = await store.loadFull();
    expect(data.orders.some((o) => o.id === base.oA1)).toBe(false);

    expect(await store.restoreTrash(`order:${base.oA1}`)).toBe(true);
    data = await store.loadFull();
    expect(data.orders.some((o) => o.id === base.oA1)).toBe(true);
    expect(await store.listTrash()).toHaveLength(0);
    // A second restore finds no entry.
    expect(await store.restoreTrash(`order:${base.oA1}`)).toBe(false);
  });

  it("restore refuses when the live record already exists", async () => {
    const { store, db, base } = await freshStore();
    const live = (await store.loadFull()).orders.find((o) => o.id === base.oA1)!;
    await store.deleteToTrash([base.oA1]);
    // The live order comes back through another path (e.g. a restore
    // merge) while its trash entry is still there. The raw Dexie
    // table is typed LegacyOrder; the baseline order is its source.
    await db.orders.put(live as never);
    expect(await store.restoreTrash(`order:${base.oA1}`)).toBe(false);
    expect(await store.listTrash()).toHaveLength(1);
  });

  it("invoice restore re-links its unlinked orders", async () => {
    const { store, base } = await freshStore();
    await store.deleteInvoiceToTrash(base.invId);
    let data = await store.loadFull();
    expect(data.orders.find((o) => o.id === base.oI1)!.invNo).toBeNull();
    expect(data.orders.find((o) => o.id === base.oI1)!.batch).toBe("🛒");

    expect(await store.restoreTrash(`invoice:${base.invId}`)).toBe(true);
    data = await store.loadFull();
    expect(data.invoices.some((x) => x.invNo === base.invNo)).toBe(true);
    expect(data.orders.find((o) => o.id === base.oI1)!.invNo).toBe(base.invNo);
    expect(data.orders.find((o) => o.id === base.oI2)!.invNo).toBe(base.invNo);
  });

  it("an order whose invoice is gone restores un-invoiced with batch 🛒", async () => {
    const { store, base } = await freshStore();
    await store.deleteToTrash([base.oI1]); // trashed while invoiced (invNo 1)
    await store.deleteInvoiceToTrash(base.invId); // the invoice is gone now
    expect(await store.restoreTrash(`order:${base.oI1}`)).toBe(true);
    const data = await store.loadFull();
    const order = data.orders.find((o) => o.id === base.oI1)!;
    expect(order.invNo).toBeNull();
    expect(order.batch).toBe("🛒");
  });

  it("permanent delete removes the entry and the data stays gone", async () => {
    const { store, base } = await freshStore();
    await store.deleteToTrash([base.oA1]);
    await store.deleteTrashForever(`order:${base.oA1}`);
    expect(await store.listTrash()).toHaveLength(0);
    const data = await store.loadFull();
    expect(data.orders.some((o) => o.id === base.oA1)).toBe(false);
  });

  it("emptyTrash clears all and returns the count", async () => {
    const { store, base } = await freshStore();
    await store.deleteToTrash([base.oA1, base.oA2]);
    await store.deleteBuyerToTrash(base.buyerB);
    expect(await store.emptyTrash()).toBe(3);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("purgeExpiredTrash removes only expired entries", async () => {
    const { store, db, base } = await freshStore();
    await store.deleteToTrash([base.oA1, base.oA2]);
    const [entry] = await store.listTrash();
    // Age one entry past its expiry.
    await db.trash.put({
      ...entry,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(await store.purgeExpiredTrash()).toBe(1);
    const remaining = await store.listTrash();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).not.toBe(entry.id);
  });

  it("folder trash + restore re-files members still at root", async () => {
    const { store, base } = await freshStore();
    const folder = await store.createFolder("Arsip 2025");
    await store.moveInvoiceToFolder(base.invId, folder.id);
    await store.deleteFolderToTrash(folder.id);
    let data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === base.invId)!.folderId).toBeNull();
    const entries = await store.listTrash();
    expect(entries[0].kind).toBe("folder");
    expect((entries[0].meta as { memberInvoiceIds: number[] }).memberInvoiceIds).toEqual([base.invId]);

    expect(await store.restoreTrash(`folder:${folder.id}`)).toBe(true);
    data = await store.loadFull();
    expect(data.folders.some((f) => f.id === folder.id)).toBe(true);
    expect(data.invoices.find((x) => x.id === base.invId)!.folderId).toBe(folder.id);
  });
});

describe("Folder invoice", () => {
  it("create / rename / move / unfile, with empty-name rejection", async () => {
    const { store, base } = await freshStore();
    await expect(store.createFolder("  ")).rejects.toThrow("Nama folder tidak boleh kosong.");
    const folder = await store.createFolder("Arsip 2025");
    expect(folder.id).toBe(1);
    expect(folder.name).toBe("Arsip 2025");

    await store.renameFolder(folder.id, "Arsip Lama");
    let data = await store.loadFull();
    expect(data.folders.find((f) => f.id === folder.id)!.name).toBe("Arsip Lama");

    await store.moveInvoiceToFolder(base.invId, folder.id);
    data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === base.invId)!.folderId).toBe(folder.id);

    await store.moveInvoiceToFolder(base.invId, null);
    data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === base.invId)!.folderId).toBeNull();
  });

  it("deleteFolderToTrash sends members back to root first", async () => {
    const { store, base } = await freshStore();
    const folder = await store.createFolder("Arsip 2025");
    await store.moveInvoiceToFolder(base.invId, folder.id);
    await store.deleteFolderToTrash(folder.id);
    const data = await store.loadFull();
    expect(data.folders).toHaveLength(0);
    expect(data.invoices.find((x) => x.id === base.invId)!.folderId).toBeNull();
  });
});

describe("Gabung invoice", () => {
  it("merges two same-buyer invoices: orders, ongkir, note combined", async () => {
    const { store, base } = await freshStore();
    const { inv2, inv3 } = await makeBuyerBInvoices(store, base);
    const target = await store.mergeInvoices(inv2.id, inv3.id);
    expect(target.orderIds).toEqual([base.oB1, base.oB2]);
    expect(target.ongkir).toBe(15000);
    expect(target.note).toBe("A | B");
    const data = await store.loadFull();
    const source = data.invoices.find((x) => x.id === inv3.id)!;
    expect(source.merged).toBe(true);
    expect(source.mergedInto).toBe(inv2.invNo);
    expect(source.orderIds).toEqual([]);
    expect(data.orders.find((o) => o.id === base.oB2)!.invNo).toBe(inv2.invNo);
  });

  it("rejects different buyers, self-merge, and an already-merged source", async () => {
    const { store, base } = await freshStore();
    const { inv2, inv3 } = await makeBuyerBInvoices(store, base);
    const otherBuyer = await store.createInvoice({
      buyerId: base.buyerA,
      orderIds: [base.oA1],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch Y",
      month: "2026-04",
      note: "",
    });
    await expect(store.mergeInvoices(inv2.id, otherBuyer.id)).rejects.toThrow(
      "Invoice harus milik customer yang sama.",
    );
    await expect(store.mergeInvoices(inv2.id, inv2.id)).rejects.toThrow(
      "Tidak bisa menggabungkan invoice dengan dirinya sendiri.",
    );
    await store.mergeInvoices(inv2.id, inv3.id);
    await expect(store.mergeInvoices(inv2.id, inv3.id)).rejects.toThrow(
      "Invoice sumber sudah pernah di-merge sebelumnya.",
    );
  });
});

describe("Pindah Batch", () => {
  it("changes only the fields given; empty means don't change", async () => {
    const { store, base } = await freshStore();
    expect(await store.moveInvoicesBatch([base.invId], "Batch X", "")).toBe(1);
    let data = await store.loadFull();
    let inv = data.invoices.find((x) => x.id === base.invId)!;
    expect(inv.batch).toBe("Batch X");
    expect(inv.month).toBe("2026-03");
    expect(inv.orderIds).toEqual([base.oI1, base.oI2]);
    expect(inv.ongkir).toBe(0);

    expect(await store.moveInvoicesBatch([base.invId], "", "2026-05")).toBe(1);
    data = await store.loadFull();
    inv = data.invoices.find((x) => x.id === base.invId)!;
    expect(inv.batch).toBe("Batch X");
    expect(inv.month).toBe("2026-05");
  });

  it("skips merged invoices", async () => {
    const { store, base } = await freshStore();
    const { inv2, inv3 } = await makeBuyerBInvoices(store, base);
    await store.mergeInvoices(inv2.id, inv3.id);
    await expect(store.moveInvoicesBatch([inv3.id], "Batch Z", "")).rejects.toThrow(
      "Tidak ada invoice yang bisa diperbarui.",
    );
  });
});

describe("Split invoice", () => {
  async function setInvBatchCart(store: OrdersStore, base: Baseline) {
    await store.updateInvoice(base.invId, {
      buyerId: base.buyerA,
      orderIds: [base.oI1, base.oI2],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "🛒",
      month: "2026-03",
      note: "Catatan uji",
    });
  }

  function splitInput(base: Baseline) {
    return {
      invoiceId: base.invId,
      buyerId: base.buyerA,
      batch: "Batch Baru",
      month: "2026-04",
      note: "",
      ongkir: 1000,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      manualPrice: null,
      originalOrderIds: [base.oI1, base.oI2],
      originalOngkir: 0,
      originalOngkir2: 0,
      originalOngkir3: 0,
      originalDiskon: 0,
      originalManualPrice: null,
    };
  }

  it("splits checked orders into a new invoice; old keeps the rest at 🛒", async () => {
    const { store, base } = await freshStore();
    await setInvBatchCart(store, base);
    const newInv = await store.splitInvoice({ ...splitInput(base), selectedOrderIds: [base.oI1] });
    expect(newInv.invNo).toBe(2);
    expect(newInv.batch).toBe("Batch Baru");
    expect(newInv.orderIds).toEqual([base.oI1]);
    expect(newInv.ongkir).toBe(1000);
    const data = await store.loadFull();
    const old = data.invoices.find((x) => x.invNo === base.invNo)!;
    expect(old.orderIds).toEqual([base.oI2]);
    expect(old.batch).toBe("🛒");
    expect(old.ongkir).toBe(0);
    expect(data.orders.find((o) => o.id === base.oI1)!.invNo).toBe(2);
    expect(data.orders.find((o) => o.id === base.oI2)!.invNo).toBe(base.invNo);
  });

  it("deletes the old invoice permanently when nothing is left unchecked", async () => {
    const { store, base } = await freshStore();
    await setInvBatchCart(store, base);
    const newInv = await store.splitInvoice({ ...splitInput(base), selectedOrderIds: [base.oI1, base.oI2] });
    expect(newInv.orderIds).toEqual([base.oI1, base.oI2]);
    const data = await store.loadFull();
    expect(data.invoices).toHaveLength(1);
    expect(data.invoices[0].invNo).toBe(2);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("rejects an empty batch for the new invoice", async () => {
    const { store, base } = await freshStore();
    await setInvBatchCart(store, base);
    await expect(
      store.splitInvoice({ ...splitInput(base), selectedOrderIds: [base.oI1], batch: "" }),
    ).rejects.toThrow("Isi Nama Batch untuk invoice baru!");
  });
});

describe("TrashView membuka layar", () => {
  it("loads items when opened, not only on mount", async () => {
    // Regression: the screen stays mounted while hidden, so an
    // effect that runs only on mount shows the stale empty list
    // from app start even after items land in trash.
    const { store, base } = await freshStore();
    await store.deleteToTrash([base.oI1]);
    const ui = (open: boolean) => (
      <TrashView store={store} onRefresh={async () => {}} onBack={() => {}} open={open} />
    );
    const { rerender } = render(ui(false));
    // Closed: nothing loaded yet (count label + loading paragraph).
    expect(screen.getAllByText("Memuat...")).toHaveLength(2);
    rerender(ui(true));
    await waitFor(() => expect(screen.getByText(/Pesanan — Pembeli A/)).toBeTruthy());
    expect(screen.getByText("Sisa 7 hari")).toBeTruthy();
  });
});

describe("Tampilan Batch", () => {
  it("groups invoices by batch with per-batch totals", async () => {
    const { store, base } = await freshStore();
    await store.createInvoice({
      buyerId: base.buyerB,
      orderIds: [base.oB1],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 2 - April 2026",
      month: "2026-04",
      note: "",
    });
    const data = await store.loadFull();
    render(
      <InvoiceBatchView
        invoices={data.invoices}
        orders={data.orders}
        kursJual={130}
        search=""
        onView={() => {}}
      />,
    );
    expect(screen.getByText("Batch Uji")).not.toBeNull();
    expect(screen.getByText("Batch 2 - April 2026")).not.toBeNull();
    expect(screen.getByText("1 invoice · 2 item")).not.toBeNull();
    expect(screen.getByText("1 invoice · 1 item")).not.toBeNull();
  });
});

describe("Default batch 🛒 pada form invoice", () => {
  async function renderForm(form: { mode: "create" } | { mode: "edit"; invoice: InvoiceRef }) {
    const { store } = await freshStore();
    const data = await store.loadFull();
    render(
      <InvoiceFormModal
        form={form as never}
        data={data}
        store={store}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    );
    return screen.getByLabelText("Nama Batch") as HTMLInputElement;
  }

  it("create form defaults Nama Batch to 🛒", async () => {
    const input = await renderForm({ mode: "create" });
    await waitFor(() => expect(input.value).toBe("🛒"));
  });

  it("a manual override sticks (the form does not reset it)", async () => {
    const input = await renderForm({ mode: "create" });
    await waitFor(() => expect(input.value).toBe("🛒"));
    fireEvent.change(input, { target: { value: "Batch Baru" } });
    expect(input.value).toBe("Batch Baru");
  });

  it("edit form shows the stored batch, not 🛒", async () => {
    const { store, base } = await freshStore();
    const data = await store.loadFull();
    const inv = data.invoices.find((x) => x.id === base.invId)!;
    render(
      <InvoiceFormModal
        form={{ mode: "edit", invoice: inv } as never}
        data={data}
        store={store}
        onClose={() => {}}
        onSaved={async () => {}}
      />,
    );
    const input = screen.getByLabelText("Nama Batch") as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("Batch Uji"));
  });
});

describe("Tidak ada footer di aplikasi", () => {
  it("no <footer> element anywhere in src/", () => {
    const roots = [join(process.cwd(), "src")];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (/\.(tsx?|css)$/.test(name)) {
          if (readFileSync(path, "utf8").includes("<footer")) offenders.push(path);
        }
      }
    };
    for (const root of roots) walk(root);
    expect(offenders).toEqual([]);
  });
});
