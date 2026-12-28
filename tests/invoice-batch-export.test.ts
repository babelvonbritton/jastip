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

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

// Same raster format, different bytes and hash.
function variantPng(): string {
  const bytes = Buffer.from(PNG_1PX.split(",")[1], "base64");
  bytes[bytes.length - 13] ^= 0xff;
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

describe("foto item export/import invoice per batch", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-invoice-batch-foto-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
    await db.orders.put(order({}) as never);
    await db.orders.put(order({ id: 2, invNo: 202, payments: [] }) as never);
    await db.invoices.put(invoice({}) as never);
    await db.invoices.put(invoice({ id: 2, invNo: 202, orderIds: [2], ongkir: 0, diskon: 0 }) as never);
  });

  afterEach(async () => {
    setRole(null);
    await db.delete();
  });

  it("exports item photos as deduped images/ files, never base64 in JSON", async () => {
    await db.images.put(PNG_1PX, 1);
    await db.images.put(PNG_1PX, 2);
    const result = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    expect(result.failed).toBe(0);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    const names = Object.keys(zip.files).sort();
    const imageNames = names.filter((n) => n.startsWith("images/") && !n.endsWith("/"));
    expect(imageNames).toHaveLength(1);
    expect(imageNames[0]).toMatch(/^images\/[0-9a-f]{64}\.png$/);
    const json = await zip.file("invoice.json")!.async("string");
    expect(json).not.toContain("base64");
    expect(json).not.toContain("data:image");
    const envelope = JSON.parse(json);
    const filename = imageNames[0].slice("images/".length);
    expect(envelope.records[0].items[0].image).toBe(filename);
    expect(envelope.records[1].items[0].image).toBe(filename);
    const bytes = await zip.file(imageNames[0])!.async("uint8array");
    expect(Buffer.from(bytes).toString("base64")).toBe(PNG_1PX.split(",")[1]);
  });

  it("round-trips photos byte-identical onto recreated items", async () => {
    await db.images.put(PNG_1PX, 1);
    await db.images.put(variantPng(), 2);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    expect(Object.keys(zip.files).filter((n) => n.startsWith("images/") && !n.endsWith("/"))).toHaveLength(2);
    const db2 = new JastipDatabase(`jastip-invoice-batch-foto-${++dbName}`);
    await db2.open();
    const target = OrdersStore.create(db2);
    const preview = await target.previewInvoiceImport(
      new File([exported.blob], exported.filename, { type: "application/zip" }),
    );
    expect(preview.newCount).toBe(2);
    const summary = await target.applyInvoiceImport(preview, {});
    expect(summary).toEqual({ added: 2, updated: 0, skipped: 0 });
    const invoices = (await db2.invoices.toArray()) as unknown as InvoiceRef[];
    const byInvNo = new Map(invoices.map((inv) => [inv.invNo, inv]));
    expect(await db2.images.get(byInvNo.get(201)!.orderIds[0])).toBe(PNG_1PX);
    expect(await db2.images.get(byInvNo.get(202)!.orderIds[0])).toBe(variantPng());
    await db2.delete();
  });

  it("re-importing its own export with photos is identical, not a conflict", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const preview = await store.previewInvoiceImport(
      new File([exported.blob], exported.filename, { type: "application/zip" }),
    );
    expect(preview.conflicts).toHaveLength(0);
    expect(preview.identicalCount).toBe(2);
  });

  it("photo-only difference is a conflict and file choice restores the photo", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    await db.images.delete(1);
    const preview = await store.previewInvoiceImport(
      new File([exported.blob], exported.filename, { type: "application/zip" }),
    );
    expect(preview.conflicts).toHaveLength(1);
    expect(preview.conflicts[0].diffs).toContainEqual({
      field: "image",
      label: "Foto item",
      mine: "0 foto",
      file: "1 foto",
    });
    const summary = await store.applyInvoiceImport(preview, {
      [preview.conflicts[0].key]: "file",
    });
    expect(summary.updated).toBe(1);
    const inv = ((await db.invoices.toArray()) as unknown as InvoiceRef[]).find((i) => i.invNo === 201)!;
    expect(await db.images.get(inv.orderIds[0])).toBe(PNG_1PX);
  });

  it("missing referenced image rejects the whole import, nothing changes", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    const rebuilt = new JSZip();
    rebuilt.file("invoice.json", await zip.file("invoice.json")!.async("uint8array"));
    rebuilt.file("invoice.csv", await zip.file("invoice.csv")!.async("uint8array"));
    const file = new File([await rebuilt.generateAsync({ type: "blob" })], "invoice.zip", {
      type: "application/zip",
    });
    await expect(store.previewInvoiceImport(file)).rejects.toThrow(
      /Foto item PRD-001 pada #INV201 .* tidak ditemukan di dalam ZIP/,
    );
    expect(await db.orders.count()).toBe(2);
    expect(await db.invoices.count()).toBe(2);
  });

  it("corrupt referenced image rejects the whole import", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    const imageName = Object.keys(zip.files).find((n) => n.startsWith("images/") && !n.endsWith("/"))!;
    for (const payload of ["bukan gambar", Buffer.from(variantPng().split(",")[1], "base64")]) {
      const rebuilt = new JSZip();
      rebuilt.file("invoice.json", await zip.file("invoice.json")!.async("uint8array"));
      rebuilt.file("invoice.csv", await zip.file("invoice.csv")!.async("uint8array"));
      rebuilt.file(imageName, payload);
      const file = new File([await rebuilt.generateAsync({ type: "blob" })], "invoice.zip", {
        type: "application/zip",
      });
      await expect(store.previewInvoiceImport(file)).rejects.toThrow(/rusak/);
    }
    expect(await db.orders.count()).toBe(2);
  });

  it("foreign entries beside images/ are still rejected", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    for (const foreign of ["images/evil.svg", "images/sub/x.png", "images/x.png.exe", "worker.js"]) {
      const rebuilt = new JSZip();
      for (const name of Object.keys(zip.files).filter((n) => !n.endsWith("/"))) {
        rebuilt.file(name, await zip.file(name)!.async("uint8array"));
      }
      rebuilt.file(foreign, "x");
      const file = new File([await rebuilt.generateAsync({ type: "blob" })], "invoice.zip", {
        type: "application/zip",
      });
      await expect(store.previewInvoiceImport(file)).rejects.toThrow(/tidak seharusnya/);
    }
  });

  it("old export without images/ or image field still imports", async () => {
    const envelope = {
      app: "byshu",
      kind: "invoice",
      version: 1,
      batch: "Batch Lama",
      records: [
        {
          id: 9, invNo: 301, batch: "Batch Lama", month: "2026-11", date: "2026-11-20",
          buyerId: null, buyerName: "Pembeli Lama", buyerCity: "Kota Uji", kursJual: 130,
          status: "Belum Lunas", itemCount: 1, subtotal: 130000, ongkir: 0, diskon: 0,
          manualPrice: null, grandTotal: 130000, paid: 0, sisa: 130000, note: "",
          items: [
            {
              id: 9, code: "PRD-LAMA", name: "Produk Lama", qty: 1, currency: "jpy",
              jpy: 1000, idr: 0, unitSell: 130000, sell: 130000, extraFee: 0,
              total: 130000, status: "DELIVERED", date: "2026-11-20", note: "", payments: [],
            },
          ],
        },
      ],
    };
    const zip = new JSZip();
    zip.file("invoice.json", JSON.stringify(envelope));
    const preview = await store.previewInvoiceImport(
      new File([await zip.generateAsync({ type: "blob" })], "invoice.zip", {
        type: "application/zip",
      }),
    );
    expect(preview.newCount).toBe(1);
    const summary = await store.applyInvoiceImport(preview, {});
    expect(summary.added).toBe(1);
    const inv = ((await db.invoices.toArray()) as unknown as InvoiceRef[]).find((i) => i.invNo === 301)!;
    expect(await db.images.get(inv.orderIds[0])).toBeUndefined();
  });

  // ZIP in the older single-file layout: code-based photo name, prefixed ref.
  async function oldFormatZip(photo: Uint8Array): Promise<File> {
    const envelope = {
      app: "byshu",
      kind: "invoice",
      version: 1,
      batch: "Batch Lama",
      records: [
        {
          id: 9, invNo: 301, batch: "Batch Lama", month: "2026-11", date: "2026-11-20",
          buyerId: null, buyerName: "Pembeli Lama", buyerCity: "Kota Uji", kursJual: 130,
          status: "Belum Lunas", itemCount: 1, subtotal: 130000, ongkir: 0, diskon: 0,
          manualPrice: null, grandTotal: 130000, paid: 0, sisa: 130000, note: "",
          items: [
            {
              id: 9101, code: "ABC-1", name: "Produk Lama", qty: 1, currency: "jpy",
              jpy: 1000, idr: 0, unitSell: 130000, sell: 130000, extraFee: 0,
              total: 130000, status: "DELIVERED", date: "2026-11-20", note: "",
              payments: [], image: "images/ABC-1-9101.png",
            },
          ],
        },
      ],
    };
    const zip = new JSZip();
    zip.file("invoice.json", JSON.stringify(envelope));
    zip.file("images/ABC-1-9101.png", photo);
    return new File([await zip.generateAsync({ type: "blob" })], "invoice.zip", {
      type: "application/zip",
    });
  }

  it("imports older single-file ZIP (code-named photo, prefixed ref) byte-identical", async () => {
    const photo = Buffer.from(PNG_1PX.split(",")[1], "base64");
    const preview = await store.previewInvoiceImport(await oldFormatZip(photo));
    expect(preview.newCount).toBe(1);
    expect(preview.conflicts).toHaveLength(0);
    const summary = await store.applyInvoiceImport(preview, {});
    expect(summary).toEqual({ added: 1, updated: 0, skipped: 0 });
    const inv = ((await db.invoices.toArray()) as unknown as InvoiceRef[]).find((i) => i.invNo === 301)!;
    const restored = await db.images.get(inv.orderIds[0]);
    expect(restored).toBe(PNG_1PX);
    expect(Buffer.from(restored!.split(",")[1], "base64").equals(photo)).toBe(true);
  });

  it("code-named photo still fails the raster sniff when corrupt", async () => {
    const file = await oldFormatZip(new TextEncoder().encode("bukan gambar"));
    await expect(store.previewInvoiceImport(file)).rejects.toThrow(/rusak/);
    expect(await db.invoices.count()).toBe(2);
  });

  it("bare JSON naming item photos is refused, ZIP required", async () => {
    await db.images.put(PNG_1PX, 1);
    const exported = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    const zip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
    const json = await zip.file("invoice.json")!.async("string");
    await expect(
      store.previewInvoiceImport(new File([json], "invoice.json", { type: "application/json" })),
    ).rejects.toThrow(/hanya ada di file ZIP/);
  });

  it("undecodable stored photo is counted failed, item exports without it", async () => {
    await db.images.put("data:image/png;base64,AAAA", 1);
    const result = await store.exportInvoiceBatch("#18 Des2026 - Batch 1");
    expect(result.failed).toBe(1);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["invoice.csv", "invoice.json"]);
    const envelope = JSON.parse(await zip.file("invoice.json")!.async("string"));
    expect(envelope.records[0].items[0].image).toBe("");
  });
});
