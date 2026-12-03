import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";

let dbName = 0;

// Every index the v12 schema declares must exist and must answer the
// query it was declared for. Granular, not coarse: the old schema had
// primary keys only.
describe("JastipDB v12 granular indexes", () => {
  it("declares the indexes each query needs", async () => {
    const db = new JastipDatabase(`jastip-index-test-${++dbName}`);
    await db.open();
    expect(db.verno).toBe(12);
    // The durable error log (v0.9.0): newest-first listing and the
    // 7-day purge both run through these indexes.
    expect(db.errorLog.schema.indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(["at", "code", "operation"]),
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
      { id: 1, status: "ORDERED", date: "2025-03-20", buyerId: 4, productId: 10, invNo: "1" },
      { id: 2, status: "DELIVERED", date: "2025-03-21", buyerId: 4, productId: 11, invNo: null },
      { id: 3, status: "ORDERED", date: "2025-01-05", buyerId: 5, productId: 10, invNo: null },
    ]);
    await db.buyers.bulkPut([
      { id: 4, name: "Sarah", city: "Surabaya" },
      { id: 5, name: "Budi", city: "Jakarta" },
    ]);
    await db.products.bulkPut([
      { id: 10, code: "B-401", name: "Tas Kulit" },
      { id: 11, code: "B-402", name: "Dompet" },
    ]);
    await db.invoices.put({ id: 1, orderIds: [1], date: "2025-03-21" });
    await db.trash.put({
      id: "t1",
      kind: "order",
      data: {},
      deletedAt: "2025-03-21T00:00:00.000Z",
      expiresAt: "2025-03-28T00:00:00.000Z",
    });

    expect(await db.orders.where("status").equals("ORDERED").primaryKeys()).toEqual([1, 3]);
    expect(await db.orders.where("[status+date]").between(["ORDERED", "2025-03-01"], ["ORDERED", "2025-03-31"]).primaryKeys()).toEqual([1]);
    expect(await db.orders.where("date").aboveOrEqual("2025-03-20").primaryKeys()).toEqual([1, 2]);
    expect(await db.orders.where("buyerId").equals(4).primaryKeys()).toEqual([1, 2]);
    expect(await db.orders.where("productId").equals(10).primaryKeys()).toEqual([1, 3]);
    expect(await db.orders.where("invNo").equals("1").primaryKeys()).toEqual([1]);
    expect(await db.buyers.where("name").startsWithIgnoreCase("sar").primaryKeys()).toEqual([4]);
    expect(await db.products.where("code").startsWithIgnoreCase("b-40").primaryKeys()).toEqual([10, 11]);
    expect(await db.invoices.where("orderIds").equals(1).primaryKeys()).toEqual([1]);
    expect(await db.trash.where("[kind+deletedAt]").between(["order", "2025-01-01"], ["order", "2025-12-31"]).primaryKeys()).toEqual(["t1"]);
    expect(await db.trash.where("expiresAt").below("2025-03-29").primaryKeys()).toEqual(["t1"]);
    db.close();
  });
});
