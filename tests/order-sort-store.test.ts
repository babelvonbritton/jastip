import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { normalizeMeta, normalizeOrder } from "@/lib/db/repositories";
import type { LegacyOrder } from "@/lib/db/types";
import { OrdersStore, type SaveOrderInput } from "@/lib/orders/store";

let dbName = 0;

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
    date: "2026-12-13",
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

describe("order updatedAt stamping (v1.3.2)", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-sort-test-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
  });

  afterEach(async () => {
    await db.delete();
  });

  async function storedUpdatedAt(id: number): Promise<string | undefined> {
    const [order] = await store.getOrdersByIds([id]);
    return order?.updatedAt;
  }

  it("stamps create, edit, status change, payment, and bulk status", async () => {
    const { order } = await store.saveOrder(newOrderInput());
    const created = await storedUpdatedAt(order.id);
    expect(created).toBeTruthy();
    expect(Number.isNaN(Date.parse(created!))).toBe(false);

    await store.saveOrder(
      newOrderInput({ editId: order.id, qty: 2, buyerPickerValue: "1" }),
    );
    const edited = await storedUpdatedAt(order.id);
    expect(edited! >= created!).toBe(true);

    await store.saveOrder(
      newOrderInput({ editId: order.id, status: "OTW ID", buyerPickerValue: "1" }),
    );
    const statusChanged = await storedUpdatedAt(order.id);
    expect(statusChanged! >= edited!).toBe(true);

    await store.addPayment(order.id, {
      amount: 50000,
      type: "DP",
      date: "2026-12-13",
      note: "",
      method: "",
    });
    const paid = await storedUpdatedAt(order.id);
    expect(paid! >= statusChanged!).toBe(true);

    await store.applyBulkStatus([order.id], "WR ID");
    const bulked = await storedUpdatedAt(order.id);
    expect(bulked! >= paid!).toBe(true);
  });

  it("defaults orderSort to updated-desc and persists the choice", async () => {
    expect((await store.getSettings()).orderSort).toBe("updated-desc");
    await store.saveSettings({ orderSort: "status" });
    expect((await store.getSettings()).orderSort).toBe("status");
  });

  it("tolerates old backups without orderSort or updatedAt", () => {
    const meta = normalizeMeta({ settings: { name: "ByShu" } });
    expect(meta.settings.orderSort).toBe("updated-desc");
    const bad = normalizeMeta({ settings: { orderSort: "acak" } });
    expect(bad.settings.orderSort).toBe("updated-desc");
    // v1.4.0: batchPrintMode likewise — old backups print all
    // columns, only an explicit "3col" survives normalization.
    expect(meta.settings.batchPrintMode).toBe("all");
    expect(normalizeMeta({ settings: { batchPrintMode: "3col" } }).settings.batchPrintMode).toBe("3col");
    expect(normalizeMeta({ settings: { batchPrintMode: "acak" } }).settings.batchPrintMode).toBe("all");

    const legacy = normalizeOrder({
      id: 5,
      date: "2026-04-01",
    } as unknown as LegacyOrder);
    expect(legacy.updatedAt).toBeUndefined();

    const stamped = normalizeOrder({
      id: 6,
      date: "2026-04-01",
      updatedAt: "2026-04-10T08:00:00.000Z",
    } as unknown as LegacyOrder);
    expect(stamped.updatedAt).toBe("2026-04-10T08:00:00.000Z");
  });
});
