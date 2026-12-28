import "fake-indexeddb/auto";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { invoiceBatchSlug } from "@/lib/export-import/invoice-batch";
import { OrdersStore } from "@/lib/orders/store";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import { syncEngine } from "@/lib/sync/engine";

let dbName = 0;

const engineInternals = syncEngine as unknown as {
  switchOn: boolean;
  everSynced: boolean;
  lastKnownRole: string | null;
  state: { account: unknown; everSynced: boolean; lastKnownRole: string | null };
};

function setRole(
  role: "super_admin" | "full_access" | "read_only" | null,
  opts: { syncOff?: boolean } = {},
): void {
  engineInternals.switchOn = role !== null && !opts.syncOff;
  engineInternals.everSynced = role !== null;
  engineInternals.lastKnownRole = role;
  engineInternals.state = {
    ...engineInternals.state,
    account:
      role && !opts.syncOff
        ? { email: "uji@example.com", role, displayName: null, chipName: null, avatarUrl: null }
        : null,
    everSynced: role !== null,
    lastKnownRole: role,
  };
}

function order(partial: Partial<Order>): Order {
  return {
    id: 1, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "=Pembeli",
    buyerCity: "Kota Uji", productId: 1, qty: 2, jpy: 1000, idr: 0, currency: "jpy",
    kursJualCustom: 0, kursBeli: 100, hargaBeli: 0, diskonModal: 0, extraFeeJpy: 0,
    extraFeeIdr: 0, extraFeeCurrency: "jpy", weight: 100, status: "DELIVERED",
    date: "2026-03-20", note: "", invNo: 201, batch: "#18 Des2026 - Batch 1",
    payments: [{ amount: 100000, date: "2026-03-21" }], statusLog: [], img: "",
    ...partial,
  } as Order;
}

function invoice(partial: Partial<InvoiceRef>): InvoiceRef {
  return {
    id: 1, invNo: 201, buyerId: 1, buyerName: "=Pembeli", buyerCity: "Kota Uji",
    kursJual: 130, ongkir: 20000, ongkir2: 0, ongkir3: 0, manualPrice: null,
    diskon: 5000, batch: "#18 Des2026 - Batch 1", month: "2026-12",
    date: "2026-12-20", note: "", orderIds: [1], ongkirPayments: [],
    ...partial,
  };
}

describe("export invoice per batch", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-invoice-batch-export-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
    await db.orders.put(order({}) as never);
    await db.orders.put(order({ id: 2, invNo: 202, payments: [] }) as never);
    await db.orders.put(order({ id: 3, invNo: 203, batch: "Batch Lain" }) as never);
    await db.invoices.put(invoice({}) as never);
    await db.invoices.put(invoice({ id: 2, invNo: 202, orderIds: [2], ongkir: 0, diskon: 0 }) as never);
    await db.invoices.put(invoice({ id: 3, invNo: 203, orderIds: [3], batch: "Batch Lain" }) as never);
  });

  afterEach(async () => {
    setRole(null);
    await db.delete();
  });

  it("exports one batch ZIP with envelope, items, totals, and safe CSV", async () => {
    const result = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    expect(result.filename).toMatch(/^invoice-18-des2026-batch-1-\d{8}\.zip$/);
    expect(result.count).toBe(2);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["invoice.csv", "invoice.json"]);
    const envelope = JSON.parse(await zip.file("invoice.json")!.async("string"));
    expect(envelope).toMatchObject({
      app: "byshu",
      kind: "invoice",
      version: 1,
      batch: "#18 Des2026 - Batch 1",
    });
    expect(envelope.records.map((r: { invNo: number }) => r.invNo)).toEqual([201, 202]);
    expect(envelope.records[0]).toMatchObject({
      status: "Belum Lunas",
      itemCount: 1,
      subtotal: 260000,
      ongkir: 20000,
      diskon: 5000,
      grandTotal: 275000,
      paid: 100000,
      sisa: 175000,
    });
    expect(envelope.records[0].items[0]).toMatchObject({
      code: "PRD-001",
      qty: 2,
      unitSell: 130000,
      total: 260000,
    });
    expect(envelope.totals).toEqual({
      invoiceCount: 2,
      itemCount: 2,
      grandTotal: 535000,
      paid: 100000,
      sisa: 435000,
    });
    const csv = await zip.file("invoice.csv")!.async("string");
    expect(csv).toContain(
      "invNo,batch,date,customer,city,status,itemCount,subtotal,ongkir,diskon,grandTotal,paid,sisa",
    );
    expect(csv).toContain("'=Pembeli");
    expect(csv).not.toContain("203");
  });

  it("refuses read-only accounts in the store", async () => {
    setRole("read_only");
    await expect(store.exportInvoiceBatch("#18 Des2026 - Batch 1")).rejects.toThrow(
      "hanya lihat tidak boleh export invoice batch",
    );
  });

  it("allows super admin, full access, and never-synced local owner", async () => {
    for (const role of ["super_admin", "full_access", null] as const) {
      setRole(role);
      const result = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
      expect(result.count).toBe(2);
    }
  });

  it("read-only stays refused after sync is turned off, import too", async () => {
    setRole("read_only", { syncOff: true });
    await expect(store.exportInvoiceBatch("#18 Des2026 - Batch 1")).rejects.toThrow(
      "hanya lihat tidak boleh export invoice batch",
    );
    await expect(
      store.previewImport("customer", new File(["{}"], "customer.json")),
    ).rejects.toThrow("hanya lihat tidak boleh import");
  });

  it("full and super stay allowed after sync is turned off", async () => {
    for (const role of ["super_admin", "full_access"] as const) {
      setRole(role, { syncOff: true });
      const result = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
      expect(result.count).toBe(2);
    }
  });

  it("slugs cart and cross groups safely", () => {
    expect(invoiceBatchSlug("🛒")).toBe("keranjang");
    expect(invoiceBatchSlug("❌")).toBe("silang");
    expect(invoiceBatchSlug("#18 Des2026 - Batch 1")).toBe("18-des2026-batch-1");
  });
});

describe("import invoice per batch", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-invoice-batch-import-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
    await db.orders.put(order({}) as never);
    await db.invoices.put(invoice({}) as never);
  });

  afterEach(async () => {
    setRole(null);
    await db.delete();
  });

  it("round-trips export into a fresh database with recreated items", async () => {
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const db2 = new JastipDatabase(`jastip-invoice-batch-import-${++dbName}`);
    await db2.open();
    const target = OrdersStore.create(db2);
    const preview = await target.previewInvoiceImport(
      new File([exported.blob], exported.filename, { type: "application/zip" }),
    );
    expect(preview.newCount).toBe(1);
    expect(preview.conflicts).toHaveLength(0);
    const summary = await target.applyInvoiceImport(preview, {});
    expect(summary).toEqual({ added: 1, updated: 0, skipped: 0 });
    const invoices = await db2.invoices.toArray();
    const orders = await db2.orders.toArray();
    expect(invoices).toHaveLength(1);
    expect(invoices[0].invNo).toBe(201);
    expect(orders).toHaveLength(1);
    expect(invoices[0].orderIds).toEqual([orders[0].id]);
    expect(orders[0]).toMatchObject({ code: "PRD-001", qty: 2, invNo: 201 });
    await db2.delete();
  });

  it("conflict choices decide, nothing changes before apply", async () => {
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    const envelope = JSON.parse(await zip.file("invoice.json")!.async("string"));
    envelope.records[0].note = "dari file";
    envelope.records[0].items[0].qty = 5;
    const file = new File([JSON.stringify(envelope)], "invoice.json", {
      type: "application/json",
    });
    const preview = await store.previewInvoiceImport(file);
    expect(preview.conflicts).toHaveLength(1);
    expect((await db.orders.toArray())[0].qty).toBe(2);
    const mine = await store.applyInvoiceImport(preview, {
      [preview.conflicts[0].key]: "mine",
    });
    expect(mine.updated).toBe(0);
    expect((await db.orders.toArray())[0].qty).toBe(2);
    const applied = await store.applyInvoiceImport(preview, {
      [preview.conflicts[0].key]: "file",
    });
    expect(applied.updated).toBe(1);
    const orders = await db.orders.toArray();
    expect(orders).toHaveLength(1);
    expect(orders[0].qty).toBe(5);
    expect((await db.invoices.toArray())[0].note).toBe("dari file");
  });

  it("rejects wrong kind and anomalous ZIP entries", async () => {
    const wrong = new File(
      [JSON.stringify({ app: "byshu", kind: "customer", version: 1, records: [] })],
      "customer.json",
      { type: "application/json" },
    );
    await expect(store.previewInvoiceImport(wrong)).rejects.toThrow("bukan export invoice");
    const zip = new JSZip();
    zip.file("invoice.json", JSON.stringify({ app: "byshu", kind: "invoice", version: 1, batch: "B", records: [] }));
    zip.file("worker.js", "fetch('https://example.com')");
    const evil = new File([await zip.generateAsync({ type: "blob" })], "invoice.zip", {
      type: "application/zip",
    });
    await expect(store.previewInvoiceImport(evil)).rejects.toThrow(/worker\.js|tidak seharusnya/);
  });

  it("imports bare CSV without items, keeping existing items on update", async () => {
    const csv =
      "invNo,batch,date,customer,city,status,itemCount,subtotal,ongkir,diskon,grandTotal,paid,sisa\r\n" +
      "201,#18 Des2026 - Batch 1,2026-12-20,Pembeli Baru,Kota Uji,Belum Lunas,1,260000,20000,5000,275000,100000,175000\r\n";
    const preview = await store.previewInvoiceImport(
      new File([csv], "invoice.csv", { type: "text/csv" }),
    );
    expect(preview.hasItems).toBe(false);
    expect(preview.conflicts).toHaveLength(1);
    await store.applyInvoiceImport(preview, { [preview.conflicts[0].key]: "file" });
    expect((await db.invoices.toArray())[0].buyerName).toBe("Pembeli Baru");
    expect(await db.orders.count()).toBe(1);
  });

  it("read-only blocked even after sync off, full allowed", async () => {
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const file = new File([exported.blob], exported.filename, { type: "application/zip" });
    setRole("read_only", { syncOff: true });
    await expect(store.previewInvoiceImport(file)).rejects.toThrow("hanya lihat tidak boleh import");
    setRole("full_access", { syncOff: true });
    const preview = await store.previewInvoiceImport(file);
    expect(preview.total).toBe(1);
  });
});
