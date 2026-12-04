import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import type { LegacyBackupData, LegacyOrder } from "@/lib/db/types";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import { orderTotals } from "@/lib/orders/money";
import { invoiceTotals } from "@/lib/invoices/totals";
import { lunasInvoiceIds } from "@/lib/orders/filters";
import { buildFullCsv } from "@/lib/orders/csv";

// Kurs freeze (v1.0.1, Rein's rule): the Settings kurs applies to NEW
// orders only. Every existing order keeps the kurs it was formed with —
// including one with no custom kurs / an empty kurs field. The store
// stamps the kurs on save and backfills legacy rows at load/restore,
// so a later Settings change cannot move an existing order's money.
// All values below are minimal inline fixtures — no demo data.

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-freeze-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
}

function newOrder(partial: Partial<SaveOrderInput> = {}): SaveOrderInput {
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
    kursBeli: 0,
    hargaBeliInput: 0,
    hargaBeliCurrency: "idr",
    diskonModal: 0,
    extraFeeCurrency: "jpy",
    extraFeeInput: 0,
    weight: 0,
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

// A legacy backup order with no stored kurs at all (the old app's
// export shape: kurs fields absent → normalizeOrder gives 0).
function makeBackup(): LegacyBackupData {
  return {
    orders: [
      { id: 99, code: "PRD-009", buyerId: 9, buyerName: "Pembeli A", status: "ORDERED", date: "2026-04-01", currency: "jpy", jpy: 500, qty: 1 },
    ],
    invoices: [
      { id: 201, invNo: 201, buyerId: 9, buyerName: "Pembeli A", orderIds: [99], date: "2026-04-02" },
    ],
    buyers: [
      { id: 9, custId: "CUST-UJI-001", name: "Pembeli A", city: "Jakarta" },
    ],
    products: [{ id: 9, code: "PRD-009", name: "Produk A" }],
    folders: [],
    trash: [],
    meta: { settings: {} },
    nextOrderId: 100,
    nextInvoiceId: 202,
    nextBuyerId: 10,
    nextProductId: 10,
  } as unknown as LegacyBackupData;
}

describe("kurs freeze (v1.0.1)", () => {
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

  it("starts empty on a fresh database; load does not invent orders", async () => {
    const full = await store.loadFull();
    expect(full.orders).toHaveLength(0);
    expect(full.buyers).toHaveLength(0);
    expect(full.products).toHaveLength(0);
    expect(full.invoices).toHaveLength(0);
  });

  it("backfills the current Settings kurs onto a legacy row missing only kursJualCustom", async () => {
    // A legacy row with a stored kursBeli but no kursJualCustom (0) —
    // the backfill stamps the default kursJual 130, once, and keeps
    // the stored kursBeli.
    await db.orders.put({
      id: 50,
      code: "PRD-001",
      buyerId: null,
      buyerName: "Pembeli A",
      status: "ORDERED",
      date: "2026-03-01",
      currency: "jpy",
      jpy: 1000,
      qty: 1,
      kursJualCustom: 0,
      kursBeli: 100,
    } as unknown as LegacyOrder);
    await store.load();
    const row = (await store.loadFull()).orders.find((o) => o.id === 50)!;
    expect(row.kursJualCustom).toBe(130);
    expect(row.kursBeli).toBe(100);
  });

  it("leaves an existing order's money unchanged when the Settings kurs changes", async () => {
    // Inline anchor: one order ¥1000, kursBeli 100, formed at the
    // default kursJual 130 → sell Rp130.000, modal Rp100.000,
    // profit kurs Rp30.000; its invoice is unpaid (due Rp130.000).
    const { order } = await store.saveOrder(newOrder({ kursBeli: 100 }));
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
    const items = (await store.loadFull()).orders.filter((o) => inv.orderIds.includes(o.id));
    const anchor = items.find((o) => o.id === order.id)!;

    const before = orderTotals(anchor, 130, 125);
    expect(before.sell).toBe(130000);
    expect(before.modal).toBe(100000);
    expect(before.profitKurs).toBe(30000);
    const tBefore = invoiceTotals(inv, items, 130);
    expect(tBefore.grand).toBe(130000);
    expect(tBefore.due).toBe(130000);
    expect(tBefore.isLunas).toBe(false);
    expect(lunasInvoiceIds([inv], items, 130)).toEqual(new Set());

    await store.saveSettings({ kursJual: 200, kursBeli: 150 });
    await store.load();
    const after = await store.loadFull();
    const anchorAfter = after.orders.find((o) => o.id === order.id)!;
    expect(anchorAfter.kursJualCustom).toBe(130);
    expect(anchorAfter.kursBeli).toBe(100);

    // The same computation, now handed the NEW live defaults (200/150)
    // as the formation fallback, must give identical money — the
    // stored kurs wins for a persisted order.
    const t = orderTotals(anchorAfter, 200, 150);
    expect(t.sell).toBe(130000);
    expect(t.modal).toBe(100000);
    expect(t.profitKurs).toBe(30000);
    const invAfter = after.invoices.find((i) => i.invNo === inv.invNo)!;
    const itemsAfter = after.orders.filter((o) => invAfter.orderIds.includes(o.id));
    const tInv = invoiceTotals(invAfter, itemsAfter, 200);
    expect(tInv.grand).toBe(130000);
    expect(tInv.due).toBe(130000);
    expect(tInv.isLunas).toBe(false);
    expect(lunasInvoiceIds([invAfter], itemsAfter, 200)).toEqual(new Set());
    // Sisa on the card: with a lunas parent invoice the due is 0,
    // even though this invoice itself is still unpaid.
    expect(orderTotals(anchorAfter, 200, 150, true).due).toBe(0);

    // CSV exports the order at its frozen kurs (130), never the live 200.
    const { csv } = buildFullCsv(after.orders, after.invoices, after.buyers, 200, 150);
    expect(csv).toContain("1,1000,130,100,130000,0,100000,30000");
    expect(csv).not.toContain("1000,200,");
  });

  it("a new order created after the change uses the new Settings kurs", async () => {
    await store.saveSettings({ kursJual: 200, kursBeli: 150 });
    const { order } = await store.saveOrder(newOrder());
    expect(order.kursJualCustom).toBe(200);
    expect(order.kursBeli).toBe(150);
    const t = orderTotals(order, 200, 150);
    expect(t.sell).toBe(200000);
    expect(t.modal).toBe(150000);
    expect(t.profitKurs).toBe(50000);
  });

  it("backfills a raw 0-kurs row once, then it ignores further Settings changes", async () => {
    // Bypass saveOrder: a legacy row with no stored kurs at all.
    await db.orders.put({
      id: 50,
      code: "PRD-009",
      buyerId: null,
      buyerName: "Pembeli A",
      status: "ORDERED",
      date: "2026-03-01",
      currency: "jpy",
      jpy: 1000,
      qty: 1,
      kursJualCustom: 0,
      kursBeli: 0,
    } as unknown as LegacyOrder);
    await store.load();
    let row = (await store.loadFull()).orders.find((o) => o.id === 50)!;
    expect(row.kursJualCustom).toBe(130);
    expect(row.kursBeli).toBe(125);
    await store.saveSettings({ kursJual: 200, kursBeli: 150 });
    await store.load();
    row = (await store.loadFull()).orders.find((o) => o.id === 50)!;
    expect(row.kursJualCustom).toBe(130);
    expect(row.kursBeli).toBe(125);
    expect(orderTotals(row, 200, 150).sell).toBe(row.jpy * 130);
  });

  it("editing with empty kurs fields keeps the previous stored kurs", async () => {
    const { order } = await store.saveOrder(
      newOrder({ code: "PRD-002", kursBeli: 126, kursJualCustom: 140 }),
    );
    await store.saveSettings({ kursBeli: 150, kursJual: 160 });
    // The edit form sends the fields back empty (not the prefill):
    // the save must keep the stored kurs, never stamp the new default.
    await store.saveOrder(
      newOrder({ editId: order.id, code: "PRD-002", kursBeli: 0, kursJualCustom: 0 }),
    );
    const edited = (await store.loadFull()).orders.find((o) => o.id === order.id)!;
    expect(edited.kursBeli).toBe(126);
    expect(edited.kursJualCustom).toBe(140);
  });

  it("merge import freezes an imported order without a stored kurs", async () => {
    const result = await store.restoreMerge(makeBackup());
    expect(result.added.orders).toBe(1);
    const imported = (await store.loadFull()).orders.find((o) => o.code === "PRD-009")!;
    expect(imported.kursJualCustom).toBe(130);
    expect(imported.kursBeli).toBe(125);
  });

  it("replace import freezes an imported order without a stored kurs", async () => {
    await store.restoreReplace(makeBackup());
    const imported = (await store.loadFull()).orders.find((o) => o.code === "PRD-009")!;
    expect(imported.kursJualCustom).toBe(130);
    expect(imported.kursBeli).toBe(125);
  });
});
