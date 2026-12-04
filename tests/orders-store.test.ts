import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { parseLegacyBackup } from "@/lib/backup/legacy";
import { OrdersStore, type SaveOrderInput, type SaveProductInput } from "@/lib/orders/store";

// All values below are minimal inline fixtures — no demo data. A
// fresh database starts empty (no starter data); ids start at the
// DEFAULT_META counters (first order id 1, first buyer id 1, first
// product id 1).

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
}

function newOrderInput(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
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

describe("OrdersStore.load", () => {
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

  it("starts empty on a fresh database", async () => {
    const data = await store.load();
    expect(data.buyers).toHaveLength(0);
    expect(data.products).toHaveLength(0);
    expect(data.invoices).toHaveLength(0);
    expect(data.orders).toHaveLength(0);
    expect(data.trashCount).toBe(0);
  });

  it("load is stable: data created between loads is still there, nothing is invented", async () => {
    await store.load();
    const { order } = await store.saveOrder(newOrderInput());
    expect(order.id).toBe(1);
    const again = await store.load();
    expect(again.orders).toHaveLength(1);
    expect(again.meta.nextOrderId).toBe(2);
    expect((await store.loadFull()).orders).toHaveLength(1);
  });
});

describe("OrdersStore.saveOrder", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("rejects an empty buyer name", async () => {
    await expect(store.saveOrder(newOrderInput({ buyerName: "  " }))).rejects.toThrow(
      "Nama customer wajib diisi!",
    );
  });

  it("creates an order with an initial DP payment and the 'Pesanan dibuat' log", async () => {
    const { order } = await store.saveOrder(newOrderInput({ dibayar: 50000 }));
    expect(order.id).toBe(1);
    expect(order.payments).toHaveLength(1);
    expect(order.payments[0]).toMatchObject({ id: 1, amount: 50000, type: "DP", note: "Pembayaran awal (dari form pesanan)" });
    expect(order.statusLog).toEqual([
      { status: "ORDERED", at: expect.any(String), note: "Pesanan dibuat" },
    ]);
    const data = await store.loadFull();
    expect(data.meta.nextOrderId).toBe(2);
    expect(data.orders.find((o) => o.id === 1)?.buyerName).toBe("Pembeli A");
  });

  it("converts an IDR price to JPY via the effective kurs", async () => {
    const { order } = await store.saveOrder(
      newOrderInput({ priceCurrency: "idr", priceInput: 260000, kursJualCustom: 0, productId: null, code: "PRD-002" }),
    );
    expect(order.currency).toBe("idr");
    expect(order.idr).toBe(260000);
    expect(order.jpy).toBe(2000);
  });

  it("auto-creates a product and a buyer for manual entries", async () => {
    const { order } = await store.saveOrder(
      newOrderInput({
        buyerId: null,
        buyerPickerValue: "",
        buyerName: "Pembeli B",
        buyerCity: "Medan",
        code: "PRD-003",
        productId: null,
      }),
    );
    const data = await store.loadFull();
    const product = data.products.find((p) => p.code === "PRD-003");
    expect(product).toBeDefined();
    // Kurs freeze (v1.0.1): the order was formed at the current
    // default kursJual 130, so the auto-created product carries 130
    // (it prefills reorders of this product). It used to be 0 because
    // the order itself stored no custom kurs.
    expect(product?.kursJual).toBe(130);
    expect(order.productId).toBe(product?.id);
    const buyer = data.buyers.find((b) => b.name === "Pembeli B");
    expect(buyer).toBeDefined();
    expect(buyer?.custId).toMatch(/^CUST-\d{8}-001$/);
    expect(order.buyerId).toBe(buyer?.id);
  });

  it("links an existing product by code instead of creating one", async () => {
    await store.saveOrder(newOrderInput());
    const { order } = await store.saveOrder(newOrderInput({ code: "PRD-001", productId: null }));
    const data = await store.loadFull();
    expect(data.products.filter((p) => p.code === "PRD-001")).toHaveLength(1);
    expect(order.productId).toBe(1);
  });

  it("attaches to an existing invoice and clears the batch", async () => {
    const first = await store.saveOrder(newOrderInput());
    const buyer = (await store.loadFull()).buyers.find((b) => b.name === "Pembeli A")!;
    const inv = await store.createInvoice({
      buyerId: buyer.id,
      orderIds: [first.order.id],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch Uji",
      month: "2026-12",
      note: "",
    });
    const { order } = await store.saveOrder(newOrderInput({ invNo: inv.invNo }));
    expect(order.invNo).toBe(inv.invNo);
    expect(order.batch).toBeNull();
    const data = await store.loadFull();
    expect(data.invoices[0].orderIds).toContain(order.id);
  });

  it("warns and clears the invNo when the invoice does not exist", async () => {
    const { order, warnings } = await store.saveOrder(newOrderInput({ invNo: 99 }));
    expect(order.invNo).toBeNull();
    expect(order.batch).toBe("🛒");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("#INV99");
  });

  it("edits: appends a status-log entry and syncs the frozen snapshot", async () => {
    const { order } = await store.saveOrder(newOrderInput({ dibayar: 50000 }));
    const buyer = (await store.loadFull()).buyers.find((b) => b.name === "Pembeli A")!;
    const inv = await store.createInvoice({
      buyerId: buyer.id,
      orderIds: [order.id],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch Uji",
      month: "2026-12",
      note: "",
    });
    await db.invoices.put({
      ...(await db.invoices.get(inv.id)),
      frozenItems: [{ id: order.id, status: "OTW ID" }],
    });
    await store.saveOrder(
      newOrderInput({ editId: order.id, status: "DELIVERED", invNo: inv.invNo, dibayar: 50000, prevPaid: 50000 }),
    );
    const after = await store.loadFull();
    const edited = after.orders.find((o) => o.id === order.id)!;
    expect(edited.status).toBe("DELIVERED");
    expect(edited.statusLog).toHaveLength(2);
    expect(edited.statusLog[1]).toMatchObject({ status: "DELIVERED", note: "" });
    expect(after.invoices[0].frozenItems?.find((f) => f.id === order.id)?.status).toBe("DELIVERED");
    expect(edited.payments).toHaveLength(1);
  });

  it("edits: adds the Dibayar difference as a new payment", async () => {
    const { order } = await store.saveOrder(newOrderInput({ dibayar: 50000 }));
    await store.saveOrder(
      newOrderInput({ editId: order.id, dibayar: 100000, prevPaid: 50000, status: "OTW ID" }),
    );
    const after = await store.loadFull();
    const edited = after.orders.find((o) => o.id === order.id)!;
    expect(edited.payments).toHaveLength(2);
    expect(edited.payments[1]).toMatchObject({ amount: 50000, type: "DP", note: "Ditambahkan via form edit pesanan" });
  });

  it("stores the order photo in the images store, not the record", async () => {
    const img = "data:image/jpeg;base64,/9j/4AAQ";
    const { order } = await store.saveOrder(newOrderInput({ img }));
    expect(order.img).toBe(img);
    expect(await store.getOrderImage(order.id)).toBe(img);
    const raw = await db.orders.get(order.id);
    expect(raw?.img).toBe("");
  });

  // Kurs rule: the Settings kurs is the default for NEW orders only.
  it("a new order with no stored kursBeli picks up the changed Settings default", async () => {
    await store.saveSettings({ kursBeli: 150 });
    const { order } = await store.saveOrder(newOrderInput({ kursBeli: 0 }));
    expect(order.kursBeli).toBe(150);
  });

  it("editing an order keeps its stored kurs after the Settings kurs changes", async () => {
    const { order } = await store.saveOrder(
      newOrderInput({ kursBeli: 126, kursJualCustom: 140 }),
    );
    await store.saveSettings({ kursBeli: 150, kursJual: 160 });
    // The edit form sends the stored values back untouched (prefill).
    await store.saveOrder(
      newOrderInput({ editId: order.id, kursBeli: 126, kursJualCustom: 140 }),
    );
    const after = await store.loadFull();
    const edited = after.orders.find((o) => o.id === order.id)!;
    expect(edited.kursBeli).toBe(126);
    expect(edited.kursJualCustom).toBe(140);
  });
});

describe("OrdersStore payments", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("stores a REFUND as a negative amount and flags the proof", async () => {
    const { order } = await store.saveOrder(newOrderInput());
    const updated = await store.addPayment(
      order.id,
      { amount: 50000, type: "REFUND", date: "2026-12-03", note: "Batal sebagian", method: "Transfer Bank" },
      "data:image/jpeg;base64,proof",
    );
    const pay = updated.payments.find((p) => p.type === "REFUND")!;
    expect(pay.amount).toBe(-50000);
    expect(pay.method).toBe("Transfer Bank");
    expect(pay.hasProof).toBe(true);
    expect(await store.getPaymentProof(order.id, pay.id)).toBe("data:image/jpeg;base64,proof");
  });

  it("reverses a payment with an immutable ledger entry", async () => {
    const { order } = await store.saveOrder(newOrderInput({ dibayar: 200000 }));
    const updated = await store.reversePayment(order.id, 1);
    const original = updated.payments.find((p) => p.id === 1)!;
    expect(original.status).toBe("REVERSED");
    const reversal = updated.payments.find((p) => p.type === "REVERSAL")!;
    expect(reversal.amount).toBe(-200000);
    // Paid total stays consistent: 200000 - 200000 = 0.
    expect(updated.payments.reduce((a, p) => a + p.amount, 0)).toBe(0);
  });
});

describe("OrdersStore trash and bulk status", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("moves orders to trash with a 7-day expiry", async () => {
    const a = await store.saveOrder(newOrderInput());
    const b = await store.saveOrder(newOrderInput({ code: "PRD-002" }));
    await store.deleteToTrash([a.order.id, b.order.id]);
    const data = await store.loadFull();
    expect(data.orders.find((o) => o.id === a.order.id)).toBeUndefined();
    expect(data.trashCount).toBe(2);
    const entries = await db.trash.toArray();
    // Dexie returns rows in primary-key order — find the entry by id.
    const entry = entries.find((e) => e.id === `order:${a.order.id}`)!;
    expect(entry.kind).toBe("order");
    const expires = new Date(entry.expiresAt as string).getTime();
    const deleted = new Date(entry.deletedAt as string).getTime();
    expect(expires - deleted).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("bulk status changes only orders that actually change", async () => {
    const a = await store.saveOrder(newOrderInput());
    const b = await store.saveOrder(newOrderInput({ code: "PRD-002" }));
    const c = await store.saveOrder(newOrderInput({ code: "PRD-003" }));
    const ids = [a.order.id, b.order.id, c.order.id];
    const { changed } = await store.applyBulkStatus(ids, "DELIVERED");
    expect(changed).toBe(3);
    const again = await store.applyBulkStatus(ids, "DELIVERED");
    expect(again.changed).toBe(0);
    const data = await store.loadFull();
    // Creation entry + the bulk entry.
    expect(data.orders.find((o) => o.id === a.order.id)?.statusLog).toHaveLength(2);
    expect(data.orders.find((o) => o.id === a.order.id)?.statusLog[1].note).toBe("Bulk update");
  });
});

describe("OrdersStore export", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("exports a valid legacy ZIP with the created orders", async () => {
    await store.saveOrder(newOrderInput());
    await store.saveOrder(newOrderInput({ code: "PRD-002" }));
    const { blob, filename } = await store.exportZip();
    expect(filename).toMatch(/^Jastip_Backup_\d{8}_\d{6}\.zip$/);
    const parsed = await parseLegacyBackup(blob);
    expect(parsed.orders).toHaveLength(2);
    expect(parsed.products).toHaveLength(2);
    expect(parsed.orders.find((o) => o.id === 1)?.buyerName).toBe("Pembeli A");
  });

  it("marks the backup time in meta", async () => {
    const iso = await store.markBackedUp();
    const data = await store.loadFull();
    expect(data.meta.settings.lastBackup).toBe(iso);
  });
});

describe("OrdersStore.saveBuyer / deleteBuyer", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("creates a buyer with an empty changeLog", async () => {
    const res = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.changeLog).toEqual([]);
  });

  it("creates a buyer with id 1 and a CUST-YYYYMMDD-001 id", async () => {
    const res = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Medan", wa: "+62812", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.id).toBe(1);
    expect(res.buyer.custId).toMatch(/^CUST-\d{8}-001$/);
    expect(res.buyer.changeLog).toEqual([]);
    const data = await store.loadFull();
    expect(data.buyers).toHaveLength(1);
    expect(data.meta.nextBuyerId).toBe(2);
  });

  it("rejects a duplicate name case-insensitively, but allows the same name on its own edit", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    expect(await store.saveBuyer({ editId: null, name: "pembeli a", city: "", wa: "", note: "" })).toEqual({
      ok: false,
      reason: "duplicate",
    });
    const ok = await store.saveBuyer({ editId: 1, name: "Pembeli A", city: "Malang", wa: "", note: "" });
    expect(ok.ok).toBe(true);
  });

  it("rejects an empty name", async () => {
    expect(await store.saveBuyer({ editId: null, name: "   ", city: "", wa: "", note: "" })).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("records a changeLog entry per changed field on edit", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    const res = await store.saveBuyer({ editId: 1, name: "Pembeli A", city: "Malang", wa: "+62812", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.changeLog.map((e) => e.field)).toEqual(["Kota", "WhatsApp"]);
    expect(res.buyer.custId).toMatch(/^CUST-\d{8}-001$/);
    expect(res.buyer.createdDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("propagates a rename to orders and invoices, and repairs a missing buyerId", async () => {
    const buyerRes = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    expect(buyerRes.ok).toBe(true);
    if (!buyerRes.ok) return;
    // An order with buyerId null but the buyer's name.
    const { order } = await store.saveOrder(
      newOrderInput({ editId: null, buyerId: null, buyerPickerValue: "", buyerName: "Pembeli A", code: "PRD-002", invNo: null }),
    );
    const inv = await store.createInvoice({
      buyerId: buyerRes.buyer.id,
      orderIds: [order.id],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch Uji",
      month: "2026-12",
      note: "",
    });
    const res = await store.saveBuyer({ editId: 1, name: "Pembeli A Baru", city: "Jakarta", wa: "", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.changeLog.map((e) => e.field)).toEqual(["Nama"]);
    const data = await store.loadFull();
    expect(data.orders.filter((o) => o.buyerName === "Pembeli A Baru").map((o) => o.id)).toEqual([order.id]);
    expect(data.orders.find((o) => o.id === order.id)?.buyerId).toBe(1);
    expect(data.invoices.find((i) => i.invNo === inv.invNo)?.buyerName).toBe("Pembeli A Baru");
  });

  it("counts active orders per buyer", async () => {
    const a = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    const b = await store.saveBuyer({ editId: null, name: "Pembeli B", city: "Bandung", wa: "", note: "" });
    if (!a.ok || !b.ok) throw new Error("buyer setup failed");
    // Pembeli A: 1 active (OTW ID) + 1 delivered.
    await store.saveOrder(newOrderInput({ buyerId: a.buyer.id, buyerPickerValue: String(a.buyer.id), buyerName: "Pembeli A", status: "OTW ID" }));
    await store.saveOrder(newOrderInput({ buyerId: a.buyer.id, buyerPickerValue: String(a.buyer.id), buyerName: "Pembeli A", code: "PRD-002", status: "DELIVERED" }));
    // Pembeli B: 2 active.
    await store.saveOrder(newOrderInput({ buyerId: b.buyer.id, buyerPickerValue: String(b.buyer.id), buyerName: "Pembeli B", code: "PRD-003" }));
    await store.saveOrder(newOrderInput({ buyerId: b.buyer.id, buyerPickerValue: String(b.buyer.id), buyerName: "Pembeli B", code: "PRD-004" }));
    expect(await store.countActiveOrdersForBuyer(a.buyer.id)).toBe(1);
    expect(await store.countActiveOrdersForBuyer(b.buyer.id)).toBe(2);
    expect(await store.countActiveOrdersForBuyer(999)).toBe(0);
  });

  it("moves a buyer to trash without deleting her orders", async () => {
    const buyerRes = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    expect(buyerRes.ok).toBe(true);
    if (!buyerRes.ok) return;
    await store.saveOrder(newOrderInput({ buyerId: buyerRes.buyer.id, buyerPickerValue: "1", buyerName: "Pembeli A" }));
    await store.saveOrder(newOrderInput({ buyerId: buyerRes.buyer.id, buyerPickerValue: "1", buyerName: "Pembeli A", code: "PRD-002" }));
    await store.deleteBuyerToTrash(buyerRes.buyer.id);
    const data = await store.loadFull();
    expect(data.buyers.find((b) => b.id === buyerRes.buyer.id)).toBeUndefined();
    expect(data.orders.filter((o) => o.buyerId === buyerRes.buyer.id)).toHaveLength(2);
    expect(data.trashCount).toBe(1);
    const entries = await db.trash.toArray();
    expect(entries[0].id).toBe("buyer:1");
    expect(entries[0].kind).toBe("buyer");
    expect((entries[0].data as { name: string }).name).toBe("Pembeli A");
  });
});

describe("OrdersStore.saveProduct / deleteProduct", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    const fresh = await freshStore();
    store = fresh.store;
    db = fresh.db;
    await store.load();
  });

  afterEach(async () => {
    await db.delete();
  });

  function newProductInput(partial: Partial<SaveProductInput> = {}): SaveProductInput {
    return {
      editId: null,
      code: "PRD-001",
      currency: "jpy",
      jpy: 1000,
      idr: 0,
      hargaBeli: 60000,
      weight: 100,
      kursJual: 140,
      note: "",
      imgDeleted: false,
      ...partial,
    };
  }

  it("creates a product with id 1 and stores the split price as given", async () => {
    const res = await store.saveProduct(newProductInput());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.product.id).toBe(1);
    expect(res.product.name).toBe("PRD-001");
    expect(res.product.jpy).toBe(1000);
    expect(res.product.idr).toBe(0);
    expect(res.product.kursJual).toBe(140);
    const data = await store.loadFull();
    expect(data.products).toHaveLength(1);
    expect(data.meta.nextProductId).toBe(2);
  });

  it("rejects an empty code", async () => {
    expect(await store.saveProduct(newProductInput({ code: "   " }))).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("editing a product whose name differs from its code overwrites the name with the code (old saveProduct quirk)", async () => {
    // The order auto-creates the product with an empty name; the
    // order-derived buy rate is the stored kursBeli.
    await store.saveOrder(newOrderInput({ kursBeli: 100 }));
    const res = await store.saveProduct(
      newProductInput({ editId: 1, code: "PRD-001", jpy: 500, hargaBeli: 0, weight: 100, kursJual: 0 }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.product.name).toBe("PRD-001");
    // The order-derived buy rate survives the edit (not a modal field).
    expect(res.product.kursBeli).toBe(100);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === 1)?.name).toBe("PRD-001");
  });

  it("saves and deletes a photo in the images store", async () => {
    const res = await store.saveProduct(newProductInput({ imgB64: "data:image/jpeg;base64,AAA" }));
    expect(res.ok).toBe(true);
    expect(await store.getProductImage(1)).toBe("data:image/jpeg;base64,AAA");
    await store.saveProduct(newProductInput({ editId: 1, imgDeleted: true }));
    expect(await store.getProductImage(1)).toBe("");
  });

  it("counts orders per product from the full data", async () => {
    await store.saveOrder(newOrderInput());
    await store.saveOrder(newOrderInput({ code: "PRD-002" }));
    expect(await store.countOrdersForProduct(1)).toBe(1);
    expect(await store.countOrdersForProduct(2)).toBe(1);
    expect(await store.countOrdersForProduct(999)).toBe(0);
  });

  it("moves a product to trash with img stripped, without deleting its orders", async () => {
    await store.saveProduct(newProductInput({ imgB64: "data:image/jpeg;base64,AAA" }));
    await store.deleteProductToTrash(1);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === 1)).toBeUndefined();
    expect(data.trashCount).toBe(1);
    const entries = await db.trash.toArray();
    expect(entries[0].id).toBe("product:1");
    expect(entries[0].kind).toBe("product");
    expect((entries[0].data as { img: string }).img).toBe("");
    // The photo stays in the images store until permanent purge.
    expect(await store.getProductImage(1)).toBe("data:image/jpeg;base64,AAA");
  });

  it("deleting a used product leaves its orders in place", async () => {
    const { order } = await store.saveOrder(newOrderInput());
    await store.deleteProductToTrash(order.productId!);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === order.productId)).toBeUndefined();
    expect(data.orders.find((o) => o.id === order.id)?.productId).toBe(order.productId);
  });
});
