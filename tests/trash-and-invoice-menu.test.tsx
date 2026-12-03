// @vitest-environment jsdom
// Sampah + invoice-menu completion (v0.10.0): trash restore /
// permanent delete / expiry purge, folder CRUD + assignment,
// merge + batch move, split, batch grouping, the 🛒 default batch,
// and the no-footer rule — against the real seed via fake-indexeddb.

import "fake-indexeddb/auto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import { SEED } from "@/lib/orders/seed";
import InvoiceBatchView from "@/features/invoices/InvoiceBatchView";
import InvoiceFormModal from "@/features/invoices/InvoiceFormModal";
import TrashView from "@/features/trash/TrashView";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-v010-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // seeds: 8 orders, 1 invoice #INV1 (orders 7, 8)
  return { store, db };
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

async function makeMandaInvoices(store: OrdersStore) {
  const inv2 = await store.createInvoice({
    buyerId: 2,
    orderIds: [3],
    manualPrice: null,
    ongkir: 10000,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    batch: "Batch 2",
    month: "2025-04",
    note: "A",
  });
  const inv3 = await store.createInvoice({
    buyerId: 2,
    orderIds: [4],
    manualPrice: null,
    ongkir: 5000,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    batch: "Batch 3",
    month: "2025-04",
    note: "B",
  });
  return { inv2, inv3 };
}

describe("Sampah", () => {
  it("delete order → trash entry with 7-day expiry; restore brings it back", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1]);
    const entries = await store.listTrash();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe("order:1");
    expect(entries[0].kind).toBe("order");
    const span =
      new Date(String(entries[0].expiresAt)).getTime() -
      new Date(String(entries[0].deletedAt)).getTime();
    expect(span).toBe(7 * 24 * 60 * 60 * 1000);
    let data = await store.loadFull();
    expect(data.orders.some((o) => o.id === 1)).toBe(false);

    expect(await store.restoreTrash("order:1")).toBe(true);
    data = await store.loadFull();
    expect(data.orders.some((o) => o.id === 1)).toBe(true);
    expect(await store.listTrash()).toHaveLength(0);
    // A second restore finds no entry.
    expect(await store.restoreTrash("order:1")).toBe(false);
  });

  it("restore refuses when the live record already exists", async () => {
    const { store, db } = await freshStore();
    await store.deleteToTrash([1]);
    // The live order comes back through another path (e.g. a restore
    // merge) while its trash entry is still there. The raw Dexie
    // table is typed LegacyOrder; the seed order is its source.
    await db.orders.put(SEED.orders[0] as never);
    expect(await store.restoreTrash("order:1")).toBe(false);
    expect(await store.listTrash()).toHaveLength(1);
  });

  it("invoice restore re-links its unlinked orders", async () => {
    const { store } = await freshStore();
    await store.deleteInvoiceToTrash(1);
    let data = await store.loadFull();
    expect(data.orders.find((o) => o.id === 7)!.invNo).toBeNull();
    expect(data.orders.find((o) => o.id === 7)!.batch).toBe("🛒");

    expect(await store.restoreTrash("invoice:1")).toBe(true);
    data = await store.loadFull();
    expect(data.invoices.some((x) => x.invNo === 1)).toBe(true);
    expect(data.orders.find((o) => o.id === 7)!.invNo).toBe(1);
    expect(data.orders.find((o) => o.id === 8)!.invNo).toBe(1);
  });

  it("an order whose invoice is gone restores un-invoiced with batch 🛒", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([7]); // trashed while invoiced (#INV1)
    await store.deleteInvoiceToTrash(1); // the invoice is gone now
    expect(await store.restoreTrash("order:7")).toBe(true);
    const data = await store.loadFull();
    const order7 = data.orders.find((o) => o.id === 7)!;
    expect(order7.invNo).toBeNull();
    expect(order7.batch).toBe("🛒");
  });

  it("permanent delete removes the entry and the data stays gone", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1]);
    await store.deleteTrashForever("order:1");
    expect(await store.listTrash()).toHaveLength(0);
    const data = await store.loadFull();
    expect(data.orders.some((o) => o.id === 1)).toBe(false);
  });

  it("emptyTrash clears all and returns the count", async () => {
    const { store } = await freshStore();
    await store.deleteToTrash([1, 2]);
    await store.deleteBuyerToTrash(3);
    expect(await store.emptyTrash()).toBe(3);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("purgeExpiredTrash removes only expired entries", async () => {
    const { store, db } = await freshStore();
    await store.deleteToTrash([1, 2]);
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
    const { store } = await freshStore();
    const folder = await store.createFolder("Arsip 2025");
    await store.moveInvoiceToFolder(1, folder.id);
    await store.deleteFolderToTrash(folder.id);
    let data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === 1)!.folderId).toBeNull();
    const entries = await store.listTrash();
    expect(entries[0].kind).toBe("folder");
    expect((entries[0].meta as { memberInvoiceIds: number[] }).memberInvoiceIds).toEqual([1]);

    expect(await store.restoreTrash(`folder:${folder.id}`)).toBe(true);
    data = await store.loadFull();
    expect(data.folders.some((f) => f.id === folder.id)).toBe(true);
    expect(data.invoices.find((x) => x.id === 1)!.folderId).toBe(folder.id);
  });
});

describe("Folder invoice", () => {
  it("create / rename / move / unfile, with empty-name rejection", async () => {
    const { store } = await freshStore();
    await expect(store.createFolder("  ")).rejects.toThrow("Nama folder tidak boleh kosong.");
    const folder = await store.createFolder("Arsip 2025");
    expect(folder.id).toBe(1);
    expect(folder.name).toBe("Arsip 2025");

    await store.renameFolder(folder.id, "Arsip Lama");
    let data = await store.loadFull();
    expect(data.folders.find((f) => f.id === folder.id)!.name).toBe("Arsip Lama");

    await store.moveInvoiceToFolder(1, folder.id);
    data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === 1)!.folderId).toBe(folder.id);

    await store.moveInvoiceToFolder(1, null);
    data = await store.loadFull();
    expect(data.invoices.find((x) => x.id === 1)!.folderId).toBeNull();
  });

  it("deleteFolderToTrash sends members back to root first", async () => {
    const { store } = await freshStore();
    const folder = await store.createFolder("Arsip 2025");
    await store.moveInvoiceToFolder(1, folder.id);
    await store.deleteFolderToTrash(folder.id);
    const data = await store.loadFull();
    expect(data.folders).toHaveLength(0);
    expect(data.invoices.find((x) => x.id === 1)!.folderId).toBeNull();
  });
});

describe("Gabung invoice", () => {
  it("merges two same-buyer invoices: orders, ongkir, note combined", async () => {
    const { store } = await freshStore();
    const { inv2, inv3 } = await makeMandaInvoices(store);
    const target = await store.mergeInvoices(inv2.id, inv3.id);
    expect(target.orderIds).toEqual([3, 4]);
    expect(target.ongkir).toBe(15000);
    expect(target.note).toBe("A | B");
    const data = await store.loadFull();
    const source = data.invoices.find((x) => x.id === inv3.id)!;
    expect(source.merged).toBe(true);
    expect(source.mergedInto).toBe(inv2.invNo);
    expect(source.orderIds).toEqual([]);
    expect(data.orders.find((o) => o.id === 4)!.invNo).toBe(inv2.invNo);
  });

  it("rejects different buyers, self-merge, and an already-merged source", async () => {
    const { store } = await freshStore();
    const { inv2, inv3 } = await makeMandaInvoices(store);
    const yuli = await store.createInvoice({
      buyerId: 3,
      orderIds: [5],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch Y",
      month: "2025-04",
      note: "",
    });
    await expect(store.mergeInvoices(inv2.id, yuli.id)).rejects.toThrow(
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
    const { store } = await freshStore();
    expect(await store.moveInvoicesBatch([1], "Batch X", "")).toBe(1);
    let data = await store.loadFull();
    let inv = data.invoices.find((x) => x.id === 1)!;
    expect(inv.batch).toBe("Batch X");
    expect(inv.month).toBe("2025-03");
    expect(inv.orderIds).toEqual([7, 8]);
    expect(inv.ongkir).toBe(0);

    expect(await store.moveInvoicesBatch([1], "", "2025-05")).toBe(1);
    data = await store.loadFull();
    inv = data.invoices.find((x) => x.id === 1)!;
    expect(inv.batch).toBe("Batch X");
    expect(inv.month).toBe("2025-05");
  });

  it("skips merged invoices", async () => {
    const { store } = await freshStore();
    const { inv2, inv3 } = await makeMandaInvoices(store);
    await store.mergeInvoices(inv2.id, inv3.id);
    await expect(store.moveInvoicesBatch([inv3.id], "Batch Z", "")).rejects.toThrow(
      "Tidak ada invoice yang bisa diperbarui.",
    );
  });
});

describe("Split invoice", () => {
  async function setInv1BatchCart(store: OrdersStore) {
    await store.updateInvoice(1, {
      buyerId: 4,
      orderIds: [7, 8],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "🛒",
      month: "2025-03",
      note: "Transfer ke BCA 123456789",
    });
  }

  const splitInput = {
    invoiceId: 1,
    buyerId: 4,
    batch: "Batch Baru",
    month: "2025-04",
    note: "",
    ongkir: 1000,
    ongkir2: 0,
    ongkir3: 0,
    diskon: 0,
    manualPrice: null,
    originalOrderIds: [7, 8],
    originalOngkir: 0,
    originalOngkir2: 0,
    originalOngkir3: 0,
    originalDiskon: 0,
    originalManualPrice: null,
  };

  it("splits checked orders into a new invoice; old keeps the rest at 🛒", async () => {
    const { store } = await freshStore();
    await setInv1BatchCart(store);
    const newInv = await store.splitInvoice({ ...splitInput, selectedOrderIds: [7] });
    expect(newInv.invNo).toBe(2);
    expect(newInv.batch).toBe("Batch Baru");
    expect(newInv.orderIds).toEqual([7]);
    expect(newInv.ongkir).toBe(1000);
    const data = await store.loadFull();
    const old = data.invoices.find((x) => x.invNo === 1)!;
    expect(old.orderIds).toEqual([8]);
    expect(old.batch).toBe("🛒");
    expect(old.ongkir).toBe(0);
    expect(data.orders.find((o) => o.id === 7)!.invNo).toBe(2);
    expect(data.orders.find((o) => o.id === 8)!.invNo).toBe(1);
  });

  it("deletes the old invoice permanently when nothing is left unchecked", async () => {
    const { store } = await freshStore();
    await setInv1BatchCart(store);
    const newInv = await store.splitInvoice({ ...splitInput, selectedOrderIds: [7, 8] });
    expect(newInv.orderIds).toEqual([7, 8]);
    const data = await store.loadFull();
    expect(data.invoices).toHaveLength(1);
    expect(data.invoices[0].invNo).toBe(2);
    expect(await store.listTrash()).toHaveLength(0);
  });

  it("rejects an empty batch for the new invoice", async () => {
    const { store } = await freshStore();
    await setInv1BatchCart(store);
    await expect(
      store.splitInvoice({ ...splitInput, selectedOrderIds: [7], batch: "" }),
    ).rejects.toThrow("Isi Nama Batch untuk invoice baru!");
  });
});

describe("TrashView membuka layar", () => {
  it("loads items when opened, not only on mount", async () => {
    // Regression: the screen stays mounted while hidden, so an
    // effect that runs only on mount shows the stale empty list
    // from app start even after items land in trash.
    const { store } = await freshStore();
    await store.deleteToTrash([7]);
    const ui = (open: boolean) => (
      <TrashView store={store} onRefresh={async () => {}} onBack={() => {}} open={open} />
    );
    const { rerender } = render(ui(false));
    // Closed: nothing loaded yet (count label + loading paragraph).
    expect(screen.getAllByText("Memuat...")).toHaveLength(2);
    rerender(ui(true));
    await waitFor(() => expect(screen.getByText(/Toner COSRX/)).toBeTruthy());
    expect(screen.getByText("Sisa 7 hari")).toBeTruthy();
  });
});

describe("Tampilan Batch", () => {
  it("groups invoices by batch with per-batch totals", async () => {
    const { store } = await freshStore();
    await store.createInvoice({
      buyerId: 2,
      orderIds: [3],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 2 - April 2025",
      month: "2025-04",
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
    expect(screen.getByText("Batch 1 - Maret 2025")).not.toBeNull();
    expect(screen.getByText("Batch 2 - April 2025")).not.toBeNull();
    expect(screen.getByText("1 invoice · 2 item")).not.toBeNull();
    expect(screen.getByText("1 invoice · 1 item")).not.toBeNull();
  });
});

describe("Default batch 🛒 pada form invoice", () => {
  async function renderForm(form: { mode: "create" } | { mode: "edit"; invoice: (typeof SEED)["invoice"] }) {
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
    fireEvent.change(input, { target: { value: "Batch 1 - April" } });
    expect(input.value).toBe("Batch 1 - April");
  });

  it("edit form shows the stored batch, not 🛒", async () => {
    const input = await renderForm({ mode: "edit", invoice: SEED.invoice });
    await waitFor(() => expect(input.value).toBe("Batch 1 - Maret 2025"));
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
