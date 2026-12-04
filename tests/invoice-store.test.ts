// Invoice store mutations (old InvoiceManager.createInvoice /
// updateInvoice / deleteInvoice / addOngkirPayment /
// deleteOngkirPayment): tagging, exclusivity, unlinking, trash, and
// ongkir payments — against a real store via fake-indexeddb, with an
// inline baseline (no starter data).

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";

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

// Baseline: one buyer (id 1) + two orders (ids 1, 2) + one invoice
// #INV201 holding both. The invoice row is put directly (its number
// comes from the data, not the counter), and the orders are tagged to
// match — the same shape createInvoice produces.
async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-inv-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // starts empty
  const buyer = await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Kota Uji", wa: "", note: "" });
  if (!buyer.ok) throw new Error("buyer setup failed");
  const first = await store.saveOrder(
    newOrderInput({ buyerId: buyer.buyer.id, buyerPickerValue: String(buyer.buyer.id) }),
  );
  const second = await store.saveOrder(
    newOrderInput({ buyerId: buyer.buyer.id, buyerPickerValue: String(buyer.buyer.id) }),
  );
  await db.invoices.put({
    id: 1,
    invNo: 201,
    buyerId: buyer.buyer.id,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    kursJual: 130,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "Batch Uji",
    month: "2026-03",
    date: "2026-03-21",
    note: "",
    orderIds: [first.order.id, second.order.id],
  });
  const data = await store.loadFull();
  for (const o of data.orders) {
    await db.orders.update(o.id, { invNo: 201, batch: null });
  }
  return { store, db };
}

describe("createInvoice", () => {
  let store: OrdersStore;
  beforeEach(async () => {
    ({ store } = await freshStore());
  });

  it("creates #INV202, tags the order, and detaches it from #INV201", async () => {
    const inv = await store.createInvoice({
      buyerId: 1,
      orderIds: [1],
      manualPrice: null,
      ongkir: 25000,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 2",
      month: "2026-03",
      note: "",
    });
    expect(inv.invNo).toBe(202);
    expect(inv.batch).toBe("Batch 2");
    expect(inv.ongkir).toBe(25000);
    const data = await store.loadFull();
    const order1 = data.orders.find((o) => o.id === 1)!;
    expect(order1.invNo).toBe(202);
    expect(order1.batch).toBeNull();
    const old = data.invoices.find((x) => x.invNo === 201)!;
    expect(old.orderIds).toEqual([2]);
    expect(data.invoices).toHaveLength(2);
  });

  it("defaults an empty batch to 'Batch <invNo>'", async () => {
    const inv = await store.createInvoice({
      buyerId: 1,
      orderIds: [1],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "",
      month: "",
      note: "",
    });
    expect(inv.batch).toBe("Batch 202");
    expect(inv.month).toMatch(/^\d{4}-\d{2}$/);
  });

  it("rejects a missing buyer and an empty order list", async () => {
    await expect(
      store.createInvoice({
        buyerId: 999,
        orderIds: [1],
        manualPrice: null,
        ongkir: 0,
        ongkir2: 0,
        ongkir3: 0,
        diskon: 0,
        batch: "",
        month: "",
        note: "",
      }),
    ).rejects.toThrow("Pilih customer!");
    await expect(
      store.createInvoice({
        buyerId: 1,
        orderIds: [],
        manualPrice: null,
        ongkir: 0,
        ongkir2: 0,
        ongkir3: 0,
        diskon: 0,
        batch: "",
        month: "",
        note: "",
      }),
    ).rejects.toThrow("Pilih minimal 1 pesanan!");
  });
});

describe("updateInvoice", () => {
  it("untags removed orders (invNo null, 🛒 batch) and updates the fields", async () => {
    const { store } = await freshStore();
    const updated = await store.updateInvoice(1, {
      buyerId: 1,
      orderIds: [1],
      manualPrice: null,
      ongkir: 25000,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 1000,
      batch: "Batch Uji - Revisi",
      month: "2026-03",
      note: "baru",
    });
    expect(updated.orderIds).toEqual([1]);
    expect(updated.ongkir).toBe(25000);
    expect(updated.diskon).toBe(1000);
    expect(updated.batch).toBe("Batch Uji - Revisi");
    const data = await store.loadFull();
    const order2 = data.orders.find((o) => o.id === 2)!;
    expect(order2.invNo).toBeNull();
    expect(order2.batch).toBe("🛒");
    expect(data.orders.find((o) => o.id === 1)!.invNo).toBe(201);
  });
});

describe("deleteInvoiceToTrash", () => {
  it("unlinks the orders and records the trash entry with their ids", async () => {
    const { store, db } = await freshStore();
    await store.deleteInvoiceToTrash(1);
    const data = await store.loadFull();
    expect(data.invoices).toHaveLength(0);
    expect(data.trashCount).toBe(1);
    for (const id of [1, 2]) {
      const o = data.orders.find((x) => x.id === id)!;
      expect(o.invNo).toBeNull();
      expect(o.batch).toBe("🛒");
    }
    const entries = await db.trash.toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("invoice");
    expect((entries[0].meta as { unlinkedOrderIds: number[] }).unlinkedOrderIds).toEqual([1, 2]);
    expect((entries[0].data as { invNo: number }).invNo).toBe(201);
  });
});

describe("ongkir payments", () => {
  it("adds and deletes ongkir payments with sequential ids", async () => {
    const { store } = await freshStore();
    const withPay = await store.addOngkirPayment(1, 30000, "Transfer BCA");
    expect(withPay.ongkirPayments).toHaveLength(1);
    expect(withPay.ongkirPayments![0]).toMatchObject({
      id: 1,
      amount: 30000,
      note: "Transfer BCA",
      status: "COMPLETED",
    });
    expect(withPay.ongkirPayments![0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const second = await store.addOngkirPayment(1, 20000, "");
    expect(second.ongkirPayments).toHaveLength(2);
    expect(second.ongkirPayments![1].id).toBe(2);
    const removed = await store.deleteOngkirPayment(1, 1);
    expect(removed.ongkirPayments).toHaveLength(1);
    expect(removed.ongkirPayments![0].id).toBe(2);
  });

  it("rejects ongkir payments for a missing invoice", async () => {
    const { store } = await freshStore();
    await expect(store.addOngkirPayment(999, 1000, "")).rejects.toThrow("Invoice tidak ditemukan.");
  });
});
