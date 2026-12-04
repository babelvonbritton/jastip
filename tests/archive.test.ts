// Arsip (v0.11.0): flag-based archive — archive/unarchive, archive-old
// by 1-year cutoff, photo cleanup by 6-month cutoff — against a fresh
// store built inline via fake-indexeddb (no seed). Money math must not
// move when an order is archived: the record stays linked to its invoice.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import type { Order } from "@/lib/orders/types";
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
  // No store.load(): the store starts empty and every order below is
  // built inline, so nothing here depends on seed data.
  return { store, db };
}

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
    date: todayLocal(),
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

// Edit input rebuilt from a saved order (saveOrder needs the full form).
function editInput(o: Order, partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
  return {
    editId: o.id,
    buyerId: o.buyerId,
    buyerPickerValue: o.buyerId != null ? String(o.buyerId) : "",
    buyerName: o.buyerName,
    buyerCity: o.buyerCity,
    code: o.code,
    priceCurrency: o.currency,
    priceInput: o.currency === "idr" ? o.idr : o.jpy,
    qty: o.qty,
    kursJualCustom: o.kursJualCustom,
    kursBeli: o.kursBeli,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: Number(o.diskonModal) || 0,
    extraFeeCurrency: o.extraFeeCurrency,
    extraFeeInput: o.extraFeeCurrency === "idr" ? o.extraFeeIdr : o.extraFeeJpy,
    weight: o.weight,
    reseller: o.reseller ?? "",
    status: o.status,
    date: o.date,
    invNo: o.invNo,
    note: o.note,
    img: o.img,
    photoDeleted: false,
    dibayar: 0,
    prevPaid: (o.payments ?? []).reduce((a, p) => a + p.amount, 0),
    productId: o.productId,
    ...partial,
  };
}

async function makeOrder(store: OrdersStore, partial: Partial<SaveOrderInput> = {}): Promise<Order> {
  return (await store.saveOrder(newOrderInput(partial))).order;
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
    const order = await makeOrder(store);
    const { archived } = await store.archiveOrders([order.id]);
    expect(archived).toBe(1);
    const list = await store.listArchivedOrders();
    expect(list.map((o) => o.id)).toEqual([order.id]);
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
      kursJual: 100,
    });
    expect(visible.map((o) => o.id)).not.toContain(order.id);
  });

  it("archiving twice counts only once", async () => {
    const order = await makeOrder(store);
    expect((await store.archiveOrders([order.id])).archived).toBe(1);
    expect((await store.archiveOrders([order.id])).archived).toBe(0);
  });

  it("unarchive clears the flag and the order returns to the active list", async () => {
    const order = await makeOrder(store);
    await store.archiveOrders([order.id]);
    const { restored } = await store.unarchiveOrders([order.id]);
    expect(restored).toBe(1);
    expect(await store.listArchivedOrders()).toEqual([]);
    const full = await store.loadFull();
    expect(full.orders.find((o) => o.id === order.id)?.archived).toBe(false);
  });

  it("invoice totals do not move when an order is archived", async () => {
    const o1 = await makeOrder(store, { code: "PRD-001", priceInput: 1000, status: "OTW ID", date: "2026-03-20" });
    const o2 = await makeOrder(store, { code: "PRD-002", priceInput: 2000, status: "DELIVERED", date: "2026-03-20" });
    await store.addPayment(o1.id, { amount: 150000, type: "DP", date: "2026-03-22", note: "", method: "Transfer Bank" });
    await store.addPayment(o2.id, { amount: 200000, type: "LUNAS", date: "2026-03-28", note: "", method: "Transfer Bank" });
    const buyer = (await store.loadFull()).buyers[0];
    // Invoice #INV201 (kurs 100): PRD-001 ¥1000 + PRD-002 ¥2000.
    await db.invoices.put({
      id: 1, invNo: 201, buyerId: buyer.id, buyerName: "Pembeli A", buyerCity: "Kota Uji",
      kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
      batch: "Batch Uji", month: "2026-03", date: "2026-03-25", note: "", orderIds: [o1.id, o2.id],
    });
    // Link the orders to the invoice so loadFull reflects the pairing.
    for (const o of [o1, o2]) await store.saveOrder(editInput(o, { invNo: 201 }));
    const before = await store.loadFull();
    const inv = before.invoices.find((i) => i.invNo === 201)!;
    const grandBefore = invoiceTotals(
      inv,
      before.orders.filter((o) => inv.orderIds.includes(o.id)),
      inv.kursJual,
    ).grand;
    expect(grandBefore).toBe(300000);
    await store.archiveOrders([o1.id]);
    const after = await store.loadFull();
    const grandAfter = invoiceTotals(
      inv,
      after.orders.filter((o) => inv.orderIds.includes(o.id)),
      inv.kursJual,
    ).grand;
    expect(grandAfter).toBe(300000);
    // The record itself is untouched apart from the flag.
    const order = after.orders.find((o) => o.id === o1.id)!;
    expect(order.payments).toEqual(before.orders.find((o) => o.id === o1.id)!.payments);
  });

  it("saveOrder preserves the archive flags on edit", async () => {
    const order = await makeOrder(store);
    await store.archiveOrders([order.id]);
    const { order: edited } = await store.saveOrder(
      editInput(order, { note: "diubah" }),
    );
    expect(edited.archived).toBe(true);
    expect(edited.archivedAt).toBe(todayLocal());
  });

  it("bulk status skips archived orders", async () => {
    const o1 = await makeOrder(store, { code: "PRD-001", status: "OTW ID" });
    const o2 = await makeOrder(store, { code: "PRD-002", status: "DELIVERED" });
    await store.archiveOrders([o1.id]);
    // Order 1 is OTW ID (would change) but archived; order 2 is
    // already DELIVERED, so only it can change — to CANCELED.
    const { changed } = await store.applyBulkStatus([o1.id, o2.id], "CANCELED");
    expect(changed).toBe(1);
    const full = await store.loadFull();
    expect(full.orders.find((o) => o.id === o1.id)?.status).toBe("OTW ID");
    expect(full.orders.find((o) => o.id === o2.id)?.status).toBe("CANCELED");
  });

  it("product counts and buyer counts exclude archived orders", async () => {
    const o1 = await makeOrder(store, { code: "PRD-001", status: "OTW ID", date: "2026-03-20" });
    const full0 = await store.loadFull();
    const buyer = full0.buyers[0];
    const o2 = await makeOrder(store, {
      code: "PRD-002",
      buyerId: buyer.id,
      buyerPickerValue: String(buyer.id),
      status: "DELIVERED",
      date: "2026-03-20",
    });
    await store.archiveOrders([o1.id]);
    const full = await store.loadFull();
    expect(productOrderCount(full.orders, o1.productId!)).toBe(0);
    expect(await store.countOrdersForProduct(o1.productId!)).toBe(0);
    expect(buyerCounts(full.orders, full.invoices, buyer).orders).toBe(1);
    // Order 2 is DELIVERED (not active) and order 1 is archived, so
    // Pembeli A has no active orders left; before the archive it was 1.
    expect(await store.countActiveOrdersForBuyer(buyer.id)).toBe(0);
    expect(o2.productId).not.toBe(o1.productId);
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
    expect(count).toBe(1); // only OLD-1 is older than the cutoff
    const { archived } = await store.archiveOldOrders();
    expect(archived).toBe(1);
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
