import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import { DEFAULT_META } from "@/lib/orders/types";
import type { LegacyBackupData } from "@/lib/db/types";
import { parseLegacyBackup } from "@/lib/backup/legacy";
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

async function buildLocal(db: JastipDatabase): Promise<void> {
  await db.buyers.put({
    id: 1, name: "Pembeli A", city: "Kota Uji", wa: "", note: "",
    custId: "CUST-UJI-001", createdDate: "2026-01-01", changeLog: [],
  });
  await db.products.put({
    id: 1, code: "PRD-001", name: "Produk A", currency: "jpy", jpy: 1000,
    idr: 0, hargaBeli: 0, kursBeli: 100, weight: 100, note: "", img: "",
  });
  await db.orders.put({
    id: 1, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "Pembeli A",
    buyerCity: "Kota Uji", reseller: "", productId: 1, qty: 1, jpy: 1000, idr: 0,
    currency: "jpy", kursJualCustom: 100, kursBeli: 100, hargaBeli: 0, diskonModal: 0,
    extraFeeJpy: 0, extraFeeIdr: 0, extraFeeCurrency: "jpy", weight: 100,
    status: "ORDERED", date: "2026-03-20", note: "", invNo: 201, batch: null,
    payments: [], statusLog: [], img: "",
  });
  await db.invoices.put({
    id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
    kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
    batch: "Batch Uji", month: "2026-03", date: "2026-03-21", note: "", orderIds: [1],
  });
  await db.meta.put(
    { ...DEFAULT_META, nextOrderId: 2, nextInvId: 2, nextBuyerId: 2, nextProductId: 2 },
    "meta",
  );
}

function makeBackup(): LegacyBackupData {
  return {
    orders: [
      { id: 1, code: "PRD-999", buyerId: 1, buyerName: "Pembeli A", status: "ORDERED", date: "2026-03-20", currency: "jpy", jpy: 1000, qty: 1 },
      { id: 99, code: "PRD-002", buyerId: 9, buyerName: "Pembeli B", status: "ORDERED", date: "2026-04-01", currency: "jpy", jpy: 1000, qty: 1 },
    ],
    invoices: [
      { id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", orderIds: [1], date: "2026-03-21" },
      { id: 2, invNo: 202, buyerId: 9, buyerName: "Pembeli B", orderIds: [99], date: "2026-04-02" },
    ],
    buyers: [
      { id: 1, custId: "CUST-UJI-001", name: "Pembeli A", city: "Kota Uji" },
      { id: 9, custId: "CUST-UJI-009", name: "Pembeli B", city: "Kota Lain" },
    ],
    products: [
      { id: 1, code: "PRD-001", name: "Produk A" },
      { id: 9, code: "PRD-002", name: "Produk B" },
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
    const at = backupDateFromFilename("Jastip_Backup_20260321_120000.zip");
    expect(at).toMatch(/^2026-03-21T/);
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
    expect(backupDateRange(data)).toEqual({ from: "2026-03-20", to: "2026-04-01" });
  });

  it("plans merge adds by the old dedupe rules", () => {
    const data = makeBackup();
    const adds = planMergeAdds(data, {
      orders: [{ id: 1 }, { id: 2 }],
      buyers: [{ id: 1, custId: "CUST-UJI-001", name: "Pembeli A" }],
      products: [{ id: 1, code: "PRD-001", name: "Produk A" }],
      invoices: [{ id: 1, invNo: 201 }],
    });
    expect(adds).toEqual({ orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 });
  });

  it("summarizes backup vs current counts", () => {
    const data = makeBackup();
    const summary = summarizeBackup(
      data,
      { name: "Jastip_Backup_20260402_090000.zip", size: 1234, lastModified: 0 },
      {
        orders: [{ id: 1 }],
        buyers: [{ id: 1, custId: "CUST-UJI-001", name: "Pembeli A" }],
        products: [{ id: 1, code: "PRD-001", name: "Produk A" }],
        invoices: [{ id: 1, invNo: 201 }],
        trash: 0,
      },
    );
    expect(summary.fileName).toBe("Jastip_Backup_20260402_090000.zip");
    expect(summary.fileSize).toBe(1234);
    expect(summary.backupAt).toMatch(/^2026-04-02T/);
    expect(summary.backup.orders).toBe(2);
    expect(summary.current.orders).toBe(1);
    expect(summary.mergeAdds.orders).toBe(1);
  });
});

describe("restore merge (store)", () => {
  it("skips existing ids and adds the new ones with remapped references", async () => {
    const { store, db } = await freshStore();
    await buildLocal(db);
    const before = await store.loadFull();
    expect(before.orders).toHaveLength(1);
    expect(before.invoices).toHaveLength(1);

    const result = await store.restoreMerge(makeBackup());
    expect(result).toEqual({
      mode: "merge",
      added: { orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 },
      skipped: { orders: 1, invoices: 1, buyers: 1, products: 1, trash: 0 },
    });

    const after = await store.loadFull();
    expect(after.orders).toHaveLength(2);
    expect(after.invoices).toHaveLength(2);
    expect(after.buyers).toHaveLength(2);
    // The existing order is never overwritten by the merge.
    expect(after.orders.find((o) => o.id === 1)?.code).not.toBe("PRD-999");
    const addedOrder = after.orders.find((o) => o.code === "PRD-002");
    expect(addedOrder).toBeTruthy();
    expect(addedOrder!.id).not.toBe(99);
    const pembeliB = after.buyers.find((b) => b.name === "Pembeli B");
    expect(pembeliB).toBeTruthy();
    expect(addedOrder!.buyerId).toBe(pembeliB!.id);
    const addedInvoice = after.invoices.find((i) => i.invNo === 202);
    expect(addedInvoice).toBeTruthy();
    expect(addedInvoice!.orderIds).toEqual([addedOrder!.id]);
    expect(addedInvoice!.buyerId).toBe(pembeliB!.id);
    expect(after.products.some((p) => p.code === "PRD-002")).toBe(true);
  });
});

describe("restore replace (store)", () => {
  it("clears current data, imports original ids, keeps settings", async () => {
    const { store, db } = await freshStore();
    await buildLocal(db);
    await store.saveSettings({ name: "Toko Contoh" });

    const result = await store.restoreReplace(makeBackup());
    expect(result.mode).toBe("replace");
    expect(result.added).toEqual({ orders: 2, invoices: 2, buyers: 2, products: 2, trash: 0 });

    const after = await store.loadFull();
    expect(after.orders).toHaveLength(2);
    expect(after.orders.map((o) => o.id).sort((a, b) => a - b)).toEqual([1, 99]);
    expect(after.invoices).toHaveLength(2);
    expect(after.buyers.map((b) => b.name).sort()).toEqual(["Pembeli A", "Pembeli B"]);
    // Settings survive the wipe, like the danger zone.
    expect(after.meta.settings.name).toBe("Toko Contoh");
    const again = await store.loadFull();
    expect(again.orders).toHaveLength(2);
  });

  it("creates a downloadable safety backup of the current data first", async () => {
    const { store, db } = await freshStore();
    await buildLocal(db);

    const result = await store.restoreReplace(makeBackup());
    expect(result.safetyBackup?.filename).toMatch(
      /^Jastip_Backup_Pengaman_\d{8}_\d{6}\.zip$/,
    );
    const safety = await parseLegacyBackup(
      new Uint8Array(await result.safetyBackup!.blob.arrayBuffer()),
    );
    expect(safety.orders).toHaveLength(1);
    expect((safety.orders[0] as Record<string, unknown>).code).toBe("PRD-001");
    expect((await store.loadFull()).orders).toHaveLength(2);
  });

  it.each([
    ["non-object order entry", (b: Record<string, unknown>) => { b.orders = [null]; }],
    ["duplicate order id", (b: Record<string, unknown>) => {
      b.orders = [...(b.orders as unknown[]), (b.orders as unknown[])[0]];
    }],
    ["missing buyers list", (b: Record<string, unknown>) => { delete b.buyers; }],
    ["orders not a list", (b: Record<string, unknown>) => { b.orders = "rusak"; }],
    ["invalid product id", (b: Record<string, unknown>) => {
      b.products = [{ id: "bukan-angka", code: "X", name: "Y" }];
    }],
  ])("corrupt backup (%s) leaves existing data untouched", async (_label, corrupt) => {
    const { store, db } = await freshStore();
    await buildLocal(db);
    const backup = makeBackup() as unknown as Record<string, unknown>;
    corrupt(backup);

    await expect(
      store.restoreReplace(backup as unknown as LegacyBackupData),
    ).rejects.toThrow(/Backup tidak valid.*tidak berubah/);

    const after = await store.loadFull();
    expect(after.orders).toHaveLength(1);
    expect(after.orders[0].code).toBe("PRD-001");
    expect(after.invoices).toHaveLength(1);
    expect(after.buyers).toHaveLength(1);
    expect(after.products).toHaveLength(1);
    const log = await store.listErrorLog();
    const entry = log.find((e) => e.operation === "restore.replace");
    expect(entry?.code).toBe("D03");
    expect(entry?.detail).toBeTruthy();
  });
});
