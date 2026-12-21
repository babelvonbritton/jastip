import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";

let dbName = 0;

// Every index the v13 schema declares must exist and must answer the
// query it was declared for. Granular, not coarse: the old schema had
// primary keys only.
describe("JastipDB v14 granular indexes", () => {
  it("declares the indexes each query needs", async () => {
    const db = new JastipDatabase(`jastip-index-test-${++dbName}`);
    await db.open();
    expect(db.verno).toBe(14);
    // Cloud-sync tables (v1.5.0): outbox FIFO, unresolved conflicts.
    expect(db.outbox.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["kind", "queuedAt"]),
    );
    expect(db.conflicts.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["resolvedAt"]),
    );
    // The durable error log (v0.9.0): newest-first listing and the
    // 7-day purge both run through these indexes.
    expect(db.errorLog.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["at", "code", "operation"]),
    );
    // The activity log (v1.3.0): newest-first listing and the
    // 7-day purge run through the at index.
    expect(db.activity.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["at", "kind"]),
    );
    expect(db.orders.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["status", "date", "[status+date]", "buyerId", "productId", "invNo"]),
    );
    expect(db.buyers.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["name", "city"]),
    );
    expect(db.products.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["code", "name"]),
    );
    // The `*` in the declaration marks a multiEntry index; Dexie
    // reports its name without the prefix.
    expect(db.invoices.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["orderIds", "date"]),
    );
    expect(
      db.invoices.schema.indexes.find((i) => i.name === "orderIds")?.multi,
    ).toBe(true);
    expect(db.trash.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["kind", "deletedAt", "expiresAt", "[kind+deletedAt]"]),
    );
    db.close();
  });

  it("answers the structured queries through the indexes", async () => {
    const db = new JastipDatabase(`jastip-index-test-${++dbName}`);
    await db.open();
    await db.orders.bulkPut([
      { id: 1, status: "ORDERED", date: "2026-03-20", buyerId: 4, productId: 10, invNo: "1" },
      { id: 2, status: "DELIVERED", date: "2026-03-21", buyerId: 4, productId: 11, invNo: null },
      { id: 3, status: "ORDERED", date: "2026-01-05", buyerId: 5, productId: 10, invNo: null },
    ]);
    await db.buyers.bulkPut([
      { id: 4, name: "Pembeli A", city: "Kota Uji" },
      { id: 5, name: "Pembeli B", city: "Jakarta" },
    ]);
    await db.products.bulkPut([
      { id: 10, code: "PRD-001", name: "Produk A" },
      { id: 11, code: "PRD-002", name: "Produk B" },
    ]);
    await db.invoices.put({ id: 1, orderIds: [1], date: "2026-03-21" });
    await db.trash.put({
      id: "t1",
      kind: "order",
      data: {},
      deletedAt: "2026-03-21T00:00:00.000Z",
      expiresAt: "2026-03-28T00:00:00.000Z",
    });

    expect(await db.orders.where("status").equals("ORDERED").primaryKeys()).toEqual([1, 3]);
    expect(await db.orders.where("[status+date]").between(["ORDERED", "2026-03-01"], ["ORDERED", "2026-03-31"]).primaryKeys()).toEqual([1]);
    expect(await db.orders.where("date").aboveOrEqual("2026-03-20").primaryKeys()).toEqual([1, 2]);
    expect(await db.orders.where("buyerId").equals(4).primaryKeys()).toEqual([1, 2]);
    expect(await db.orders.where("productId").equals(10).primaryKeys()).toEqual([1, 3]);
    expect(await db.orders.where("invNo").equals("1").primaryKeys()).toEqual([1]);
    expect(await db.buyers.where("name").startsWithIgnoreCase("pem").primaryKeys()).toEqual([4, 5]);
    expect(await db.products.where("code").startsWithIgnoreCase("prd-00").primaryKeys()).toEqual([10, 11]);
    expect(await db.invoices.where("orderIds").equals(1).primaryKeys()).toEqual([1]);
    expect(await db.trash.where("[kind+deletedAt]").between(["order", "2026-01-01"], ["order", "2026-12-31"]).primaryKeys()).toEqual(["t1"]);
    expect(await db.trash.where("expiresAt").below("2026-03-29").primaryKeys()).toEqual(["t1"]);
    db.close();
  });
});
