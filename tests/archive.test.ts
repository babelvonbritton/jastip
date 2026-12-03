// Arsip (v0.11.0): flag-based archive — archive/unarchive, archive-old
// by 1-year cutoff, photo cleanup by 6-month cutoff — against the real
// seed via fake-indexeddb. Money math must not move when an order is
// archived: the record stays linked to its invoice.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import { archiveCutoff, archivableOrders, ordersBefore, photoCleanupCutoff } from "@/lib/archive";
import { applyOrderFilters, EMPTY_ADVANCED } from "@/lib/orders/filters";
import { invoiceTotals } from "@/lib/invoices/totals";
import { productOrderCount } from "@/features/products/products";
import { buyerCounts } from "@/features/buyers/buyers";
import { todayLocal } from "@/lib/orders/money";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-v0110-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // seeds: 8 orders, 1 invoice #INV1 (orders 7, 8)
  return { store, db };
}

function newOrderInput(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
  return {
    editId: null,
    buyerId: 4,
    buyerPickerValue: "4",
    buyerName: "Sarah",
    buyerCity: "Surabaya",
    code: "B-401",
    priceCurrency: "jpy",
    priceInput: 1200,
    qty: 1,
    kursJualCustom: 0,
    kursBeli: 126,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: 0,
    extraFeeCurrency: "jpy",
    extraFeeInput: 0,
    weight: 300,
    reseller: "",
    status: "ORDERED",
    date: todayLocal(),
    invNo: null,
    note: "",
    img: "",
    photoDeleted: false,
    dibayar: 0,
    prevPaid: 0,
    productId: 7,
    ...partial,
  };
}

describe("archive cutoffs (pure)", () => {
  it("archive cutoff is today minus one year", () => {
    expect(archiveCutoff(new Date(2026, 11, 3))).toBe("2025-12-03");
  });

  it("photo cutoff is today minus six months", () => {
    expect(photoCleanupCutoff(new Date(2026, 11, 3))).toBe("2026-06-03");
  });

  it("ordersBefore needs a date and a date before the cutoff", () => {
    const orders = [
      { date: "2024-01-01" },
      { date: "2026-01-01" },
      { date: "" },
      {},
    ] as never[];
    expect(ordersBefore(orders, "2025-12-03").length).toBe(1);
  });

  it("archivableOrders excludes already-archived orders", () => {
    const orders = [
      { date: "2024-01-01", archived: false },
      { date: "2024-01-01", archived: true },
      { date: "2026-06-01", archived: false },
    ] as never[];
    expect(archivableOrders(orders, "2025-12-03").length).toBe(1);
  });
});

describe("OrdersStore.archiveOrders / unarchiveOrders", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
  });

  afterEach(async () => {
    await db.delete();
  });

  it("sets the flag + archivedAt and hides the order from the active list", async () => {
    const { archived } = await store.archiveOrders([7]);
    expect(archived).toBe(1);
    const list = await store.listArchivedOrders();
    expect(list.map((o) => o.id)).toEqual([7]);
    expect(list[0].archivedAt).toBe(todayLocal());
    const full = await store.loadFull();
    const visible = applyOrderFilters({
      orders: full.orders,
      buyers: full.buyers,
      products: full.products,
      invoices: full.invoices,
      search: "",
      advanced: EMPTY_ADVANCED,
      status: "all",
      pay: "all",
      kursJual: 130,
    });
    expect(visible.map((o) => o.id)).not.toContain(7);
  });

  it("archiving twice counts only once", async () => {
    expect((await store.archiveOrders([7])).archived).toBe(1);
    expect((await store.archiveOrders([7])).archived).toBe(0);
  });

  it("unarchive clears the flag and the order returns to the active list", async () => {
    await store.archiveOrders([7]);
    const { restored } = await store.unarchiveOrders([7]);
    expect(restored).toBe(1);
    expect(await store.listArchivedOrders()).toEqual([]);
    const full = await store.loadFull();
    expect(full.orders.find((o) => o.id === 7)?.archived).toBe(false);
  });

  it("invoice totals do not move when an order is archived", async () => {
    const before = await store.loadFull();
    const inv = before.invoices.find((i) => i.invNo === 1)!;
    const grandBefore = invoiceTotals(
      inv,
      before.orders.filter((o) => inv.orderIds.includes(o.id)),
      inv.kursJual,
    ).grand;
    expect(grandBefore).toBe(273000);
    await store.archiveOrders([7]);
    const after = await store.loadFull();
    const grandAfter = invoiceTotals(
      inv,
      after.orders.filter((o) => inv.orderIds.includes(o.id)),
      inv.kursJual,
    ).grand;
    expect(grandAfter).toBe(273000);
    // The record itself is untouched apart from the flag.
    const order = after.orders.find((o) => o.id === 7)!;
    expect(order.payments).toEqual(before.orders.find((o) => o.id === 7)!.payments);
  });

  it("saveOrder preserves the archive flags on edit", async () => {
    await store.archiveOrders([7]);
    const { order } = await store.saveOrder(
      newOrderInput({ editId: 7, code: "B-401", note: "diubah" }),
    );
    expect(order.archived).toBe(true);
    expect(order.archivedAt).toBe(todayLocal());
  });

  it("bulk status skips archived orders", async () => {
    await store.archiveOrders([7]);
    // Order 7 is OTW ID (would change) but archived; order 8 is
    // already DELIVERED, so only it can change — to CANCELED.
    const { changed } = await store.applyBulkStatus([7, 8], "CANCELED");
    expect(changed).toBe(1);
    const full = await store.loadFull();
    expect(full.orders.find((o) => o.id === 7)?.status).toBe("OTW ID");
    expect(full.orders.find((o) => o.id === 8)?.status).toBe("CANCELED");
  });

  it("product counts and buyer counts exclude archived orders", async () => {
    await store.archiveOrders([7]);
    const full = await store.loadFull();
    expect(productOrderCount(full.orders, 7)).toBe(0);
    expect(await store.countOrdersForProduct(7)).toBe(0);
    const sarah = full.buyers.find((b) => b.id === 4)!;
    expect(buyerCounts(full.orders, full.invoices, sarah).orders).toBe(1);
    // Order 8 is DELIVERED (not active) and order 7 is archived, so
    // Sarah has no active orders left; before the archive it was 1.
    expect(await store.countActiveOrdersForBuyer(4)).toBe(0);
  });
});

describe("OrdersStore.archiveOldOrders", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
  });

  afterEach(async () => {
    await db.delete();
  });

  it("archives only orders older than one year", async () => {
    const { order: oldOrder } = await store.saveOrder(
      newOrderInput({ code: "OLD-1", date: "2024-06-01", productId: null }),
    );
    const { order: newOrder } = await store.saveOrder(
      newOrderInput({ code: "NEW-1", date: todayLocal(), productId: null }),
    );
    const { count, cutoff } = await store.countArchivable();
    expect(cutoff).toBe(archiveCutoff());
    expect(count).toBe(9); // 8 seed orders (2025-03) + OLD-1
    const { archived } = await store.archiveOldOrders();
    expect(archived).toBe(9);
    const list = await store.listArchivedOrders();
    expect(list.map((o) => o.id)).toContain(oldOrder.id);
    expect(list.map((o) => o.id)).not.toContain(newOrder.id);
    expect((await store.countArchivable()).count).toBe(0);
  });
});

describe("OrdersStore photo cleanup", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
  });

  afterEach(async () => {
    await db.delete();
  });

  it("scans old photos and deletes only the images, never the records", async () => {
    const { order } = await store.saveOrder(
      newOrderInput({
        code: "OLD-PHOTO",
        date: "2024-06-01",
        productId: null,
        img: "data:image/jpeg;base64,photo",
      }),
    );
    const paid = await store.addPayment(
      order.id,
      { amount: 50000, type: "DP", date: "2024-06-02", note: "", method: "Transfer Bank" },
      "data:image/jpeg;base64,proof",
    );
    const payId = paid.payments.find((p) => p.hasProof)!.id;
    // A recent order's photo is not a target.
    const { order: recent } = await store.saveOrder(
      newOrderInput({ code: "NEW-PHOTO", date: todayLocal(), productId: null, img: "data:image/jpeg;base64,photo2" }),
    );

    const scan = await store.scanOldPhotos();
    expect(scan.cutoff).toBe(photoCleanupCutoff());
    expect(scan.orderPhotoCount).toBe(1);
    expect(scan.proofPhotoCount).toBe(1);
    expect(scan.targets.map((t) => t.orderId)).toEqual([order.id]);

    const result = await store.cleanupOldPhotos(scan);
    expect(result).toEqual({ orderPhotos: 1, proofs: 1 });
    expect(await store.getOrderImage(order.id)).toBe("");
    expect(await store.getPaymentProof(order.id, payId)).toBe("");
    // The recent order's photo survives.
    expect(await store.getOrderImage(recent.id)).toBe("data:image/jpeg;base64,photo2");
    // The order record and its payment survive; only hasProof flips.
    const full = await store.loadFull();
    const kept = full.orders.find((o) => o.id === order.id)!;
    expect(kept.payments.length).toBe(1);
    expect(kept.payments[0].hasProof).toBe(false);
    expect(kept.payments[0].amount).toBe(50000);
    // A second scan finds nothing.
    const again = await store.scanOldPhotos();
    expect(again.orderPhotoCount).toBe(0);
    expect(again.proofPhotoCount).toBe(0);
  });
});
