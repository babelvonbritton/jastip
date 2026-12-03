// Invoice store mutations (old InvoiceManager.createInvoice /
// updateInvoice / deleteInvoice / addOngkirPayment /
// deleteOngkirPayment): tagging, exclusivity, unlinking, trash, and
// ongkir payments — against the real seed via fake-indexeddb.

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-inv-test-${++dbName}`);
  const store = OrdersStore.create(db);
  await store.load(); // seeds: 8 orders, 1 invoice #INV1 (orders 7, 8)
  return { store, db };
}

describe("createInvoice", () => {
  let store: OrdersStore;
  beforeEach(async () => {
    ({ store } = await freshStore());
  });

  it("creates #INV2, tags the orders, and detaches them from #INV1", async () => {
    const inv = await store.createInvoice({
      buyerId: 4,
      orderIds: [7],
      manualPrice: null,
      ongkir: 25000,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "Batch 2",
      month: "2025-04",
      note: "",
    });
    expect(inv.invNo).toBe(2);
    expect(inv.batch).toBe("Batch 2");
    expect(inv.ongkir).toBe(25000);
    const data = await store.loadFull();
    const order7 = data.orders.find((o) => o.id === 7)!;
    expect(order7.invNo).toBe(2);
    expect(order7.batch).toBeNull();
    const old = data.invoices.find((x) => x.invNo === 1)!;
    expect(old.orderIds).toEqual([8]);
    expect(data.invoices).toHaveLength(2);
  });

  it("defaults an empty batch to 'Batch <invNo>'", async () => {
    const inv = await store.createInvoice({
      buyerId: 4,
      orderIds: [7],
      manualPrice: null,
      ongkir: 0,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 0,
      batch: "",
      month: "",
      note: "",
    });
    expect(inv.batch).toBe("Batch 2");
    expect(inv.month).toMatch(/^\d{4}-\d{2}$/);
  });

  it("rejects a missing buyer and an empty order list", async () => {
    await expect(
      store.createInvoice({
        buyerId: 999,
        orderIds: [7],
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
        buyerId: 4,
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
      buyerId: 4,
      orderIds: [7],
      manualPrice: null,
      ongkir: 25000,
      ongkir2: 0,
      ongkir3: 0,
      diskon: 1000,
      batch: "Batch 1 - Revisi",
      month: "2025-03",
      note: "baru",
    });
    expect(updated.orderIds).toEqual([7]);
    expect(updated.ongkir).toBe(25000);
    expect(updated.diskon).toBe(1000);
    expect(updated.batch).toBe("Batch 1 - Revisi");
    const data = await store.loadFull();
    const order8 = data.orders.find((o) => o.id === 8)!;
    expect(order8.invNo).toBeNull();
    expect(order8.batch).toBe("🛒");
    expect(data.orders.find((o) => o.id === 7)!.invNo).toBe(1);
  });
});

describe("deleteInvoiceToTrash", () => {
  it("unlinks the orders and records the trash entry with their ids", async () => {
    const { store, db } = await freshStore();
    await store.deleteInvoiceToTrash(1);
    const data = await store.loadFull();
    expect(data.invoices).toHaveLength(0);
    expect(data.trashCount).toBe(1);
    for (const id of [7, 8]) {
      const o = data.orders.find((x) => x.id === id)!;
      expect(o.invNo).toBeNull();
      expect(o.batch).toBe("🛒");
    }
    const entries = await db.trash.toArray();
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("invoice");
    expect((entries[0].meta as { unlinkedOrderIds: number[] }).unlinkedOrderIds).toEqual([7, 8]);
    expect((entries[0].data as { invNo: number }).invNo).toBe(1);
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
