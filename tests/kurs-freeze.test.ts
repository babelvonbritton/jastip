import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import type { LegacyBackupData, LegacyOrder } from "@/lib/db/types";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";
import { SEED } from "@/lib/orders/seed";
import { orderTotals } from "@/lib/orders/money";
import { invoiceTotals } from "@/lib/invoices/totals";
import { lunasInvoiceIds } from "@/lib/orders/filters";
import { buildFullCsv } from "@/lib/orders/csv";

// Kurs freeze (v1.0.1, Rein's rule): the Settings kurs applies to NEW
// orders only. Every existing order keeps the kurs it was formed with —
// including one with no custom kurs / an empty kurs field. The store
// stamps the kurs on save and backfills legacy rows at load/restore,
// so a later Settings change cannot move an existing order's money.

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
    buyerName: "Kurs Test",
    buyerCity: "Jakarta",
    code: "K-1",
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
      { id: 99, code: "B-999", buyerId: 9, buyerName: "Rina", status: "ORDERED", date: "2025-04-01", currency: "jpy", jpy: 500, qty: 1 },
    ],
    invoices: [
      { id: 2, invNo: 2, buyerId: 9, buyerName: "Rina", orderIds: [99], date: "2025-04-02" },
    ],
    buyers: [
      { id: 9, custId: "CUST-20250101-009", name: "Rina", city: "Jakarta" },
    ],
    products: [{ id: 9, code: "B-999", name: "Tas Baru" }],
    folders: [],
    trash: [],
    meta: { settings: {} },
    nextOrderId: 100,
    nextInvoiceId: 3,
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

  it("backfills the current Settings kurs onto seed orders at first load", async () => {
    const full = await store.loadFull();
    // Seed orders carry kursBeli but no kursJualCustom (0) — the
    // backfill stamps the default kursJual 130, once.
    for (const o of full.orders) expect(o.kursJualCustom).toBe(130);
    const b401 = full.orders.find((o) => o.id === 7)!;
    expect(b401.kursBeli).toBe(126);
    const b402 = full.orders.find((o) => o.id === 8)!;
    expect(b402.kursBeli).toBe(125);
  });

  it("leaves an existing order's money unchanged when the Settings kurs changes", async () => {
    const inv = (await store.loadFull()).invoices.find((i) => i.invNo === 1)!;
    const items = (await store.loadFull()).orders.filter((o) => inv.orderIds.includes(o.id));
    const b401 = items.find((o) => o.id === 7)!;

    const before = orderTotals(b401, 130, 125);
    expect(before.sell).toBe(156000);
    expect(before.modal).toBe(151200);
    expect(before.profitKurs).toBe(4800);
    const tBefore = invoiceTotals(inv, items, 130);
    expect(tBefore.grand).toBe(273000);
    expect(tBefore.due).toBe(-127000);
    expect(tBefore.isLunas).toBe(true);
    expect(lunasInvoiceIds([inv], items, 130)).toEqual(new Set([1]));

    await store.saveSettings({ kursJual: 200, kursBeli: 150 });
    await store.load();
    const after = await store.loadFull();
    const b401After = after.orders.find((o) => o.id === 7)!;
    expect(b401After.kursJualCustom).toBe(130);
    expect(b401After.kursBeli).toBe(126);

    // The same computation, now handed the NEW live defaults (200/150)
    // as the formation fallback, must give identical money — the
    // stored kurs wins for a persisted order.
    const t = orderTotals(b401After, 200, 150);
    expect(t.sell).toBe(156000);
    expect(t.modal).toBe(151200);
    expect(t.profitKurs).toBe(4800);
    const invAfter = after.invoices.find((i) => i.invNo === 1)!;
    const itemsAfter = after.orders.filter((o) => invAfter.orderIds.includes(o.id));
    const tInv = invoiceTotals(invAfter, itemsAfter, 200);
    expect(tInv.grand).toBe(273000);
    expect(tInv.due).toBe(-127000);
    expect(tInv.isLunas).toBe(true);
    expect(lunasInvoiceIds([invAfter], itemsAfter, 200)).toEqual(new Set([1]));
    // Sisa on the card: the parent invoice is lunas, so due is 0.
    expect(orderTotals(b401After, 200, 150, true).due).toBe(0);

    // CSV exports B-401 at its frozen kurs (130), never the live 200.
    const { csv } = buildFullCsv(after.orders, after.invoices, after.buyers, 200, 150);
    expect(csv).toContain("1,1200,130,126,156000,0,151200,4800");
    expect(csv).not.toContain("1200,200,");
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
      ...SEED.orders[0],
      id: 50,
      code: "B-999",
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
      newOrder({ code: "K-2", kursBeli: 126, kursJualCustom: 140 }),
    );
    await store.saveSettings({ kursBeli: 150, kursJual: 160 });
    // The edit form sends the fields back empty (not the prefill):
    // the save must keep the stored kurs, never stamp the new default.
    await store.saveOrder(
      newOrder({ editId: order.id, code: "K-2", kursBeli: 0, kursJualCustom: 0 }),
    );
    const edited = (await store.loadFull()).orders.find((o) => o.id === order.id)!;
    expect(edited.kursBeli).toBe(126);
    expect(edited.kursJualCustom).toBe(140);
  });

  it("merge import freezes an imported order without a stored kurs", async () => {
    const result = await store.restoreMerge(makeBackup());
    expect(result.added.orders).toBe(1);
    const imported = (await store.loadFull()).orders.find((o) => o.code === "B-999")!;
    expect(imported.kursJualCustom).toBe(130);
    expect(imported.kursBeli).toBe(125);
  });

  it("replace import freezes an imported order without a stored kurs", async () => {
    await store.restoreReplace(makeBackup());
    const imported = (await store.loadFull()).orders.find((o) => o.code === "B-999")!;
    expect(imported.kursJualCustom).toBe(130);
    expect(imported.kursBeli).toBe(125);
  });
});
