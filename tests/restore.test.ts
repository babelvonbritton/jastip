import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import type { LegacyBackupData } from "@/lib/db/types";
import {
  backupDateFromFilename,
  backupDateRange,
  countBackup,
  planMergeAdds,
  summarizeBackup,
} from "@/lib/backup/restore";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-restore-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
}

// A legacy-format backup: one of each kind already exists locally
// (same id / custId / code+name / invNo — the seed's Sinta, B-121,
// order #1 and invoice #1), one of each is new.
function makeBackup(): LegacyBackupData {
  return {
    orders: [
      { id: 1, code: "B-001", buyerId: 4, buyerName: "Sinta", status: "ORDERED", date: "2025-03-20", currency: "jpy", jpy: 1200, qty: 1 },
      { id: 99, code: "B-999", buyerId: 9, buyerName: "Rani", status: "ORDERED", date: "2025-04-01", currency: "jpy", jpy: 500, qty: 1 },
    ],
    invoices: [
      { id: 1, invNo: 1, buyerId: 4, buyerName: "Sinta", orderIds: [1], date: "2025-03-21" },
      { id: 2, invNo: 2, buyerId: 9, buyerName: "Rani", orderIds: [99], date: "2025-04-02" },
    ],
    buyers: [
      { id: 4, custId: "CUST-20250101-004", name: "Sinta", city: "Surabaya" },
      { id: 9, custId: "CUST-20250101-009", name: "Rani", city: "Jakarta" },
    ],
    products: [
      { id: 1, code: "B-121", name: "Lip Tint Peripera" },
      { id: 9, code: "B-999", name: "Tas Baru" },
    ],
    folders: [],
    trash: [],
    meta: { settings: {} },
    nextOrderId: 100,
    nextInvoiceId: 3,
    nextBuyerId: 10,
    nextProductId: 10,
  } as unknown as LegacyBackupData;
}

describe("restore summary (pure)", () => {
  it("reads the backup date from the export filename", () => {
    const at = backupDateFromFilename("Jastip_Backup_20250321_120000.zip");
    expect(at).toMatch(/^2025-03-21T/);
    expect(backupDateFromFilename("random.zip")).toBeNull();
  });

  it("counts kinds, proof images and the order date range", () => {
    const data = makeBackup();
    expect(countBackup(data)).toEqual({
      orders: 2,
      invoices: 2,
      buyers: 2,
      products: 2,
      trash: 0,
      proofImages: 0,
    });
    expect(backupDateRange(data)).toEqual({ from: "2025-03-20", to: "2025-04-01" });
  });

  it("plans merge adds by the old dedupe rules", () => {
    const data = makeBackup();
    const adds = planMergeAdds(data, {
      orders: [{ id: 1 }, { id: 2 }],
      buyers: [{ id: 4, custId: "CUST-20250101-004", name: "Sinta" }],
      products: [{ id: 1, code: "B-121", name: "Lip Tint Peripera" }],
      invoices: [{ id: 1, invNo: 1 }],
    });
    expect(adds).toEqual({ orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 });
  });

  it("summarizes backup vs current counts", () => {
    const data = makeBackup();
    const summary = summarizeBackup(
      data,
      { name: "Jastip_Backup_20250402_090000.zip", size: 1234, lastModified: 0 },
      {
        orders: [{ id: 1 }],
        buyers: [{ id: 4, custId: "CUST-20250101-004", name: "Sinta" }],
        products: [{ id: 1, code: "B-121", name: "Lip Tint Peripera" }],
        invoices: [{ id: 1, invNo: 1 }],
        trash: 0,
      },
    );
    expect(summary.fileName).toBe("Jastip_Backup_20250402_090000.zip");
    expect(summary.fileSize).toBe(1234);
    expect(summary.backupAt).toMatch(/^2025-04-02T/);
    expect(summary.backup.orders).toBe(2);
    expect(summary.current.orders).toBe(1);
    expect(summary.mergeAdds.orders).toBe(1);
  });
});

describe("restore merge (store)", () => {
  it("skips existing ids and adds the new ones with remapped references", async () => {
    const { store } = await freshStore();
    await store.load(); // seeds the empty db
    const before = await store.loadFull();
    expect(before.orders).toHaveLength(8);
    expect(before.invoices).toHaveLength(1);

    const result = await store.restoreMerge(makeBackup());
    expect(result).toEqual({
      mode: "merge",
      added: { orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 },
      skipped: { orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 },
    });

    const after = await store.loadFull();
    expect(after.orders).toHaveLength(9);
    expect(after.invoices).toHaveLength(2);
    expect(after.buyers).toHaveLength(5);
    // The existing order is never overwritten by the merge.
    expect(after.orders.find((o) => o.id === 1)?.code).not.toBe("B-001");
    // The new order gets a fresh id (not the backup's 99) and its
    // buyer/invoice references follow the remap.
    const addedOrder = after.orders.find((o) => o.code === "B-999");
    expect(addedOrder).toBeTruthy();
    expect(addedOrder!.id).not.toBe(99);
    const rina = after.buyers.find((b) => b.name === "Rani");
    expect(rina).toBeTruthy();
    expect(addedOrder!.buyerId).toBe(rina!.id);
    const addedInvoice = after.invoices.find((i) => i.invNo === 2);
    expect(addedInvoice).toBeTruthy();
    expect(addedInvoice!.orderIds).toEqual([addedOrder!.id]);
    expect(addedInvoice!.buyerId).toBe(rina!.id);
    expect(after.products.some((p) => p.code === "B-999")).toBe(true);
  });
});

describe("restore replace (store)", () => {
  it("clears current data, imports original ids, keeps settings, never re-seeds", async () => {
    const { store } = await freshStore();
    await store.load(); // seeds the empty db
    await store.saveSettings({ name: "By Shu" });

    const result = await store.restoreReplace(makeBackup());
    expect(result.mode).toBe("replace");
    expect(result.added).toEqual({ orders: 2, invoices: 2, buyers: 2, products: 2, trash: 0 });

    const after = await store.loadFull();
    expect(after.orders).toHaveLength(2);
    expect(after.orders.map((o) => o.id).sort((a, b) => a - b)).toEqual([1, 99]);
    expect(after.invoices).toHaveLength(2);
    expect(after.buyers.map((b) => b.name).sort()).toEqual(["Rani", "Sinta"]);
    // Settings survive the wipe, like the danger zone.
    expect(after.meta.settings.name).toBe("By Shu");
    // The seed guard holds: loading again does not re-seed.
    const again = await store.loadFull();
    expect(again.orders).toHaveLength(2);
  });
});
