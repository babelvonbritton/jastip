import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { parseLegacyBackup } from "@/lib/backup/legacy";
import { OrdersStore, type SaveOrderInput, type SaveProductInput } from "@/lib/orders/store";
import { SEED } from "@/lib/orders/seed";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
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
    date: "2026-12-03",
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

  it("seeds the exact sample data on a fresh database", async () => {
    const data = await store.load();
    expect(data.buyers).toHaveLength(4);
    expect(data.products).toHaveLength(8);
    expect(data.invoices).toHaveLength(1);
    expect(data.meta.nextOrderId).toBe(9);
    // The in-memory load is trimmed to recent: seed orders are from
    // 2025, so only the invoice-pinned ones (7, 8) stay in memory.
    expect(data.orders.map((o) => o.id)).toEqual([7, 8]);
    const full = await store.loadFull();
    expect(full.orders).toHaveLength(8);
    expect(full.orders.map((o) => o.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("does not re-seed when data already exists", async () => {
    await store.load();
    const again = await store.load();
    expect(again.meta.nextOrderId).toBe(9);
    expect((await store.loadFull()).orders).toHaveLength(8);
  });

  it("seed matches the old app exactly", () => {
    expect(SEED.orders).toHaveLength(8);
    expect(SEED.orders[6].payments).toEqual([
      { id: 1, amount: 200000, type: "DP", date: "2025-03-22", note: "DP via GoPay" },
    ]);
    expect(SEED.invoice.orderIds).toEqual([7, 8]);
    expect(SEED.products[0]).toMatchObject({ code: "B-121", weight: 166, kursBeli: 124 });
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
    expect(order.id).toBe(9);
    expect(order.payments).toHaveLength(1);
    expect(order.payments[0]).toMatchObject({ id: 1, amount: 50000, type: "DP", note: "Pembayaran awal (dari form pesanan)" });
    expect(order.statusLog).toEqual([
      { status: "ORDERED", at: expect.any(String), note: "Pesanan dibuat" },
    ]);
    const data = await store.loadFull();
    expect(data.meta.nextOrderId).toBe(10);
    expect(data.orders.find((o) => o.id === 9)?.buyerName).toBe("Sarah");
  });

  it("converts an IDR price to JPY via the effective kurs", async () => {
    const { order } = await store.saveOrder(
      newOrderInput({ priceCurrency: "idr", priceInput: 260000, kursJualCustom: 0, productId: null, code: "B-999" }),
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
        buyerName: "Rina",
        buyerCity: "Medan",
        code: "B-777",
        productId: null,
      }),
    );
    const data = await store.loadFull();
    const product = data.products.find((p) => p.code === "B-777");
    expect(product).toBeDefined();
    // Kurs freeze (v1.0.1): the order was formed at the current
    // default kursJual 130, so the auto-created product carries 130
    // (it prefills reorders of this product). It used to be 0 because
    // the order itself stored no custom kurs.
    expect(product?.kursJual).toBe(130);
    expect(order.productId).toBe(product?.id);
    const buyer = data.buyers.find((b) => b.name === "Rina");
    expect(buyer).toBeDefined();
    expect(buyer?.custId).toMatch(/^CUST-\d{8}-005$/);
    expect(order.buyerId).toBe(buyer?.id);
  });

  it("links an existing product by code instead of creating one", async () => {
    const { order } = await store.saveOrder(newOrderInput({ code: "B-121", productId: null }));
    const data = await store.loadFull();
    expect(data.products.filter((p) => p.code === "B-121")).toHaveLength(1);
    expect(order.productId).toBe(1);
  });

  it("attaches to an existing invoice and clears the batch", async () => {
    const { order } = await store.saveOrder(newOrderInput({ invNo: 1 }));
    expect(order.invNo).toBe(1);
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
    await db.invoices.put({
      ...(await db.invoices.get(1)),
      frozenItems: [
        { id: 7, status: "OTW ID" },
        { id: 8, status: "DELIVERED" },
      ],
    });
    await store.saveOrder(
      newOrderInput({ editId: 7, status: "DELIVERED", invNo: 1, dibayar: 200000, prevPaid: 200000 }),
    );
    const after = await store.loadFull();
    const edited = after.orders.find((o) => o.id === 7)!;
    expect(edited.status).toBe("DELIVERED");
    expect(edited.statusLog).toHaveLength(1);
    expect(edited.statusLog[0]).toMatchObject({ status: "DELIVERED", note: "" });
    expect(after.invoices[0].frozenItems?.find((f) => f.id === 7)?.status).toBe("DELIVERED");
    expect(edited.payments).toHaveLength(1);
  });

  it("edits: adds the Dibayar difference as a new payment", async () => {
    await store.saveOrder(
      newOrderInput({ editId: 7, dibayar: 250000, prevPaid: 200000, status: "OTW ID" }),
    );
    const after = await store.loadFull();
    const edited = after.orders.find((o) => o.id === 7)!;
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
    const updated = await store.addPayment(
      7,
      { amount: 50000, type: "REFUND", date: "2026-12-03", note: "Batal sebagian", method: "Transfer Bank" },
      "data:image/jpeg;base64,proof",
    );
    const pay = updated.payments.find((p) => p.type === "REFUND")!;
    expect(pay.amount).toBe(-50000);
    expect(pay.method).toBe("Transfer Bank");
    expect(pay.hasProof).toBe(true);
    expect(await store.getPaymentProof(7, pay.id)).toBe("data:image/jpeg;base64,proof");
  });

  it("reverses a payment with an immutable ledger entry", async () => {
    const updated = await store.reversePayment(7, 1);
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
    await store.deleteToTrash([1, 2]);
    const data = await store.loadFull();
    expect(data.orders.find((o) => o.id === 1)).toBeUndefined();
    expect(data.trashCount).toBe(2);
    const entries = await db.trash.toArray();
    expect(entries[0].id).toBe("order:1");
    expect(entries[0].kind).toBe("order");
    const expires = new Date(entries[0].expiresAt as string).getTime();
    const deleted = new Date(entries[0].deletedAt as string).getTime();
    expect(expires - deleted).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("bulk status changes only orders that actually change", async () => {
    const { changed } = await store.applyBulkStatus([1, 2, 5], "DELIVERED");
    expect(changed).toBe(3);
    const again = await store.applyBulkStatus([1, 2, 5], "DELIVERED");
    expect(again.changed).toBe(0);
    const data = await store.loadFull();
    expect(data.orders.find((o) => o.id === 1)?.statusLog).toHaveLength(1);
    expect(data.orders.find((o) => o.id === 1)?.statusLog[0].note).toBe("Bulk update");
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

  it("exports a valid legacy ZIP with all seeded orders", async () => {
    const { blob, filename } = await store.exportZip();
    expect(filename).toMatch(/^Jastip_Backup_\d{8}_\d{6}\.zip$/);
    const parsed = await parseLegacyBackup(blob);
    expect(parsed.orders).toHaveLength(8);
    expect(parsed.products).toHaveLength(8);
    expect(parsed.orders.find((o) => o.id === 7)?.buyerName).toBe("Sarah");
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

  it("seeds buyers with an empty changeLog", async () => {
    const data = await store.loadFull();
    expect(data.buyers).toHaveLength(4);
    for (const b of data.buyers) expect(b.changeLog).toEqual([]);
  });

  it("creates a buyer with id 5 and a CUST-YYYYMMDD-005 id", async () => {
    const res = await store.saveBuyer({ editId: null, name: "Rani", city: "Medan", wa: "+62812", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.id).toBe(5);
    expect(res.buyer.custId).toMatch(/^CUST-\d{8}-005$/);
    expect(res.buyer.changeLog).toEqual([]);
    const data = await store.loadFull();
    expect(data.buyers).toHaveLength(5);
    expect(data.meta.nextBuyerId).toBe(6);
  });

  it("rejects a duplicate name case-insensitively, but allows the same name on its own edit", async () => {
    expect(await store.saveBuyer({ editId: null, name: "sarah", city: "", wa: "", note: "" })).toEqual({
      ok: false,
      reason: "duplicate",
    });
    const ok = await store.saveBuyer({ editId: 4, name: "Sarah", city: "Malang", wa: "", note: "" });
    expect(ok.ok).toBe(true);
  });

  it("rejects an empty name", async () => {
    expect(await store.saveBuyer({ editId: null, name: "   ", city: "", wa: "", note: "" })).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("records a changeLog entry per changed field on edit", async () => {
    const res = await store.saveBuyer({ editId: 4, name: "Sarah", city: "Malang", wa: "+62812", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.changeLog.map((e) => e.field)).toEqual(["Kota", "WhatsApp"]);
    expect(res.buyer.custId).toBe("CUST-20250101-004");
    expect(res.buyer.createdDate).toBe("2025-01-01");
  });

  it("propagates a rename to orders and invoices, and repairs a missing buyerId", async () => {
    // An order with buyerId null but the buyer's name.
    await store.saveOrder(
      newOrderInput({ editId: null, buyerId: null, buyerPickerValue: "", buyerName: "Sarah", code: "B-999", invNo: null }),
    );
    const res = await store.saveBuyer({ editId: 4, name: "Sarah Baru", city: "Surabaya", wa: "", note: "" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.buyer.changeLog.map((e) => e.field)).toEqual(["Nama"]);
    const data = await store.loadFull();
    expect(data.orders.filter((o) => o.buyerName === "Sarah Baru").map((o) => o.id).sort()).toEqual([7, 8, 9]);
    expect(data.orders.find((o) => o.id === 9)?.buyerId).toBe(4);
    expect(data.invoices.find((i) => i.invNo === 1)?.buyerName).toBe("Sarah Baru");
  });

  it("counts active orders: Sarah has 1 (B-401 OTW ID; B-402 DELIVERED)", async () => {
    expect(await store.countActiveOrdersForBuyer(4)).toBe(1);
    expect(await store.countActiveOrdersForBuyer(1)).toBe(2);
    expect(await store.countActiveOrdersForBuyer(999)).toBe(0);
  });

  it("moves a buyer to trash without deleting her orders", async () => {
    await store.deleteBuyerToTrash(4);
    const data = await store.loadFull();
    expect(data.buyers.find((b) => b.id === 4)).toBeUndefined();
    expect(data.orders.filter((o) => o.buyerId === 4)).toHaveLength(2);
    expect(data.trashCount).toBe(1);
    const entries = await db.trash.toArray();
    expect(entries[0].id).toBe("buyer:4");
    expect(entries[0].kind).toBe("buyer");
    expect((entries[0].data as { name: string }).name).toBe("Sarah");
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
      code: "B-999",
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

  it("creates a product with id 9 and stores the split price as given", async () => {
    const res = await store.saveProduct(newProductInput());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.product.id).toBe(9);
    expect(res.product.name).toBe("B-999");
    expect(res.product.jpy).toBe(1000);
    expect(res.product.idr).toBe(0);
    expect(res.product.kursJual).toBe(140);
    const data = await store.loadFull();
    expect(data.products).toHaveLength(9);
    expect(data.meta.nextProductId).toBe(10);
  });

  it("rejects an empty code", async () => {
    expect(await store.saveProduct(newProductInput({ code: "   " }))).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("editing a seed product overwrites its name with the code (old saveProduct quirk)", async () => {
    const res = await store.saveProduct(
      newProductInput({ editId: 1, code: "B-121", jpy: 500, hargaBeli: 0, weight: 166, kursJual: 0 }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.product.name).toBe("B-121");
    // The order-derived buy rate survives the edit (not a modal field).
    expect(res.product.kursBeli).toBe(124);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === 1)?.name).toBe("B-121");
  });

  it("saves and deletes a photo in the images store", async () => {
    const res = await store.saveProduct(newProductInput({ imgB64: "data:image/jpeg;base64,AAA" }));
    expect(res.ok).toBe(true);
    expect(await store.getProductImage(9)).toBe("data:image/jpeg;base64,AAA");
    await store.saveProduct(newProductInput({ editId: 9, imgDeleted: true }));
    expect(await store.getProductImage(9)).toBe("");
  });

  it("counts orders per product from the full data", async () => {
    expect(await store.countOrdersForProduct(7)).toBe(1);
    expect(await store.countOrdersForProduct(1)).toBe(1);
    expect(await store.countOrdersForProduct(999)).toBe(0);
  });

  it("moves a product to trash with img stripped, without deleting its orders", async () => {
    await store.saveProduct(newProductInput({ imgB64: "data:image/jpeg;base64,AAA" }));
    await store.deleteProductToTrash(9);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === 9)).toBeUndefined();
    expect(data.trashCount).toBe(1);
    const entries = await db.trash.toArray();
    expect(entries[0].id).toBe("product:9");
    expect(entries[0].kind).toBe("product");
    expect((entries[0].data as { img: string }).img).toBe("");
    // The photo stays in the images store until permanent purge.
    expect(await store.getProductImage(9)).toBe("data:image/jpeg;base64,AAA");
  });

  it("deleting a used product leaves its orders in place", async () => {
    await store.deleteProductToTrash(7);
    const data = await store.loadFull();
    expect(data.products.find((p) => p.id === 7)).toBeUndefined();
    expect(data.orders.find((o) => o.id === 7)?.productId).toBe(7);
  });
});
