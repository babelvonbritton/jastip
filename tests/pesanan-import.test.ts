import "fake-indexeddb/auto";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import type { Buyer, InvoiceRef, Order } from "@/lib/orders/types";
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

const PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);

function record(partial: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 900,
    buyerId: 77,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    custId: "CUST-20260101-001",
    wa: "081200000001",
    productId: 55,
    code: "PRD-001",
    name: "Produk A",
    currency: "jpy",
    jpy: 1000,
    idr: 0,
    qty: 2,
    kursJualCustom: 130,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    hargaBeli: 100000,
    diskonModal: 0,
    weight: 100,
    kursBeli: 100,
    reseller: "",
    status: "ORDERED",
    date: "2026-03-20",
    invNo: null,
    batch: "🛒",
    note: "",
    image: "",
    unitSell: 130000,
    sell: 260000,
    extraFee: 0,
    total: 260000,
    paid: 0,
    sisa: 260000,
    payments: [],
    statusLog: [{ status: "ORDERED", at: "2026-03-20T00:00:00.000Z", note: "" }],
    ...partial,
  };
}

async function pesananZip(
  records: Record<string, unknown>[],
  images: Record<string, Uint8Array> = {},
  extra: Record<string, string> = {},
): Promise<File> {
  const zip = new JSZip();
  zip.file(
    "pesanan.json",
    JSON.stringify({
      app: "byshu",
      kind: "pesanan",
      version: 1,
      exportedAt: "2026-12-28T00:00:00.000Z",
      batch: "🛒",
      totals: { count: records.length },
      records,
    }),
  );
  zip.file(
    "pesanan.csv",
    "id,date,customer,city,wa,code,name,qty,currency,jpy,idr,status,invNo,unitSell,sell,extraFee,total,paid,sisa\r\n",
  );
  for (const [name, bytes] of Object.entries(images)) zip.file(`images/${name}`, bytes);
  for (const [name, text] of Object.entries(extra)) zip.file(name, text);
  const blob = await zip.generateAsync({ type: "blob" });
  return new File([blob], "pesanan-keranjang-20261228.zip", { type: "application/zip" });
}

function buyer(partial: Partial<Buyer>): Buyer {
  return {
    id: 1,
    name: "Pembeli A",
    city: "Kota Uji",
    wa: "081200000001",
    note: "",
    custId: "CUST-20260101-001",
    createdDate: "2026-01-01",
    changeLog: [],
    ...partial,
  };
}

function order(partial: Partial<Order>): Order {
  return {
    id: 1, code: "PRD-001", name: "Produk A", buyerId: 1, buyerName: "Pembeli A",
    buyerCity: "Kota Uji", productId: null, qty: 2, jpy: 1000, idr: 0, currency: "jpy",
    kursJualCustom: 130, kursBeli: 100, hargaBeli: 100000, diskonModal: 0,
    extraFeeJpy: 0, extraFeeIdr: 0, extraFeeCurrency: "jpy", weight: 100,
    status: "ORDERED", date: "2026-03-20", note: "", invNo: null, batch: "🛒",
    payments: [], statusLog: [], img: "",
    ...partial,
  } as Order;
}

describe("import pesanan", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-pesanan-import-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
  });

  afterEach(async () => {
    setRole(null);
    await db.delete();
  });

  it("imports an old-style ZIP: photo byte-identical, buyer match, cart and batch landing", async () => {
    await db.buyers.put(buyer({}) as never);
    await db.invoices.put({
      id: 3, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
      kursJual: 130, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0,
      batch: "Batch Uji", month: "2026-03", date: "2026-03-21", note: "", orderIds: [],
    } as InvoiceRef as never);
    const file = await pesananZip(
      [
        record({
          image: "images/PRD-001-900.png",
          payments: [
            { id: 1, amount: 100000, type: "DP", date: "2026-03-21", note: "" },
          ],
          paid: 100000,
          sisa: 160000,
        }),
        record({
          id: 901, code: "PRD-002", batch: "#18 Des2026 - Batch 1",
          buyerName: "Pembeli B", custId: "", wa: "081200000002",
          qty: 1, total: 130000, sell: 130000, sisa: 130000,
        }),
        record({
          id: 902, code: "PRD-003", invNo: 201, batch: "Batch Uji",
          qty: 1, total: 130000, sell: 130000, sisa: 130000,
        }),
        record({
          id: 903, code: "PRD-004", invNo: 999, batch: null,
          qty: 1, total: 130000, sell: 130000, sisa: 130000,
        }),
      ],
      { "PRD-001-900.png": PNG_BYTES },
    );
    const preview = await store.previewPesananImport(file);
    expect(preview.newCount).toBe(4);
    expect(preview.conflicts).toHaveLength(0);
    expect(preview.newBuyerCount).toBe(1);
    expect(await db.orders.count()).toBe(0);

    const summary = await store.applyPesananImport(preview, {});
    expect(summary).toEqual({ added: 4, updated: 0, skipped: 0 });
    const orders = (await db.orders.toArray()) as unknown as Order[];
    expect(orders).toHaveLength(4);
    expect(orders.every((o) => o.id < 900)).toBe(true);

    const cart = orders.find((o) => o.code === "PRD-001")!;
    expect(cart).toMatchObject({ buyerId: 1, invNo: null, batch: "🛒", qty: 2 });
    expect(cart.payments).toHaveLength(1);
    expect(cart.payments[0].amount).toBe(100000);
    const photo = await store.getOrderImage(cart.id);
    const photoBytes = Uint8Array.from(atob(photo.split(",")[1]), (c) => c.charCodeAt(0));
    expect(photoBytes).toEqual(PNG_BYTES);

    const batched = orders.find((o) => o.code === "PRD-002")!;
    expect(batched).toMatchObject({ invNo: null, batch: "#18 Des2026 - Batch 1" });
    const buyers = (await db.buyers.toArray()) as unknown as Buyer[];
    const created = buyers.find((b) => b.name === "Pembeli B")!;
    expect(created).toMatchObject({ wa: "081200000002", city: "Kota Uji" });
    expect(batched.buyerId).toBe(created.id);

    const linked = orders.find((o) => o.code === "PRD-003")!;
    expect(linked).toMatchObject({ invNo: 201, batch: null });
    const invoice = (await db.invoices.get(3)) as unknown as InvoiceRef;
    expect(invoice.orderIds).toEqual([linked.id]);

    const orphan = orders.find((o) => o.code === "PRD-004")!;
    expect(orphan).toMatchObject({ invNo: null, batch: "🛒" });
  });

  it("matches buyer by WA when custId is unknown, then by name", async () => {
    await db.buyers.put(buyer({ id: 5, name: "Nama Lama", wa: "+62 812-0000-0001", custId: "CUST-X" }) as never);
    await db.buyers.put(buyer({ id: 6, name: "Pembeli C", wa: "", custId: "" }) as never);
    const preview = await store.previewPesananImport(
      await pesananZip([
        record({ custId: "CUST-UNKNOWN" }),
        record({
          id: 901, code: "PRD-002", buyerName: "pembeli c", custId: "", wa: "",
          qty: 1, total: 130000, sell: 130000, sisa: 130000,
        }),
      ]),
    );
    expect(preview.newBuyerCount).toBe(0);
    await store.applyPesananImport(preview, {});
    const orders = (await db.orders.toArray()) as unknown as Order[];
    expect(orders.find((o) => o.code === "PRD-001")!.buyerId).toBe(5);
    expect(orders.find((o) => o.code === "PRD-002")!.buyerId).toBe(6);
    expect(await db.buyers.count()).toBe(2);
  });

  it("re-importing the same file is identical, duplicates included", async () => {
    const file = await pesananZip([
      record({ image: "images/PRD-001-900.png" }),
      record({ id: 901, image: "images/PRD-001-900.png" }),
    ], { "PRD-001-900.png": PNG_BYTES });
    const first = await store.previewPesananImport(file);
    expect(first.newCount).toBe(2);
    await store.applyPesananImport(first, {});
    const second = await store.previewPesananImport(file);
    expect(second.newCount).toBe(0);
    expect(second.conflicts).toHaveLength(0);
    expect(second.identicalCount).toBe(2);
    const summary = await store.applyPesananImport(second, {});
    expect(summary).toEqual({ added: 0, updated: 0, skipped: 2 });
    expect(await db.orders.count()).toBe(2);
  });

  it("conflicts are user-decided: file replaces in place, mine and skip keep local", async () => {
    await db.buyers.put(buyer({}) as never);
    await db.orders.put(order({}) as never);
    await db.orders.put(order({ id: 2, code: "PRD-002" }) as never);
    const preview = await store.previewPesananImport(
      await pesananZip([
        record({ status: "DELIVERED", note: "dari file" }),
        record({ id: 901, code: "PRD-002", status: "CANCELED" }),
      ]),
    );
    expect(preview.newCount).toBe(0);
    expect(preview.conflicts).toHaveLength(2);
    expect(preview.conflicts[0].diffs.map((d) => d.field)).toContain("status");
    const before = (await db.orders.toArray()) as unknown as Order[];
    expect(before.find((o) => o.id === 1)!.status).toBe("ORDERED");

    const summary = await store.applyPesananImport(preview, {
      [preview.conflicts[0].key]: "file",
      [preview.conflicts[1].key]: "skip",
    });
    expect(summary).toEqual({ added: 0, updated: 1, skipped: 1 });
    const after = (await db.orders.toArray()) as unknown as Order[];
    expect(after).toHaveLength(2);
    expect(after.find((o) => o.id === 1)).toMatchObject({
      status: "DELIVERED",
      note: "dari file",
    });
    expect(after.find((o) => o.id === 2)!.status).toBe("ORDERED");
  });

  it("refuses read-only accounts, including after sync is turned off", async () => {
    const file = await pesananZip([record({})]);
    setRole("read_only");
    await expect(store.previewPesananImport(file)).rejects.toThrow(
      "hanya lihat tidak boleh import",
    );
    setRole("read_only", { syncOff: true });
    await expect(store.previewPesananImport(file)).rejects.toThrow(
      "hanya lihat tidak boleh import",
    );
    const preview = {
      fileName: "x.zip", source: "zip" as const, batch: "", total: 0,
      newCount: 0, identicalCount: 0, newBuyerCount: 0, conflicts: [],
      records: [], images: new Map(),
    };
    await expect(store.applyPesananImport(preview, {})).rejects.toThrow(
      "hanya lihat tidak boleh import",
    );
    expect(await db.orders.count()).toBe(0);
  });

  it("allows super admin, full access, and never-synced local owner", async () => {
    for (const role of ["super_admin", "full_access", null] as const) {
      setRole(role, { syncOff: true });
      const preview = await store.previewPesananImport(await pesananZip([record({})]));
      expect(preview.newCount).toBe(1);
    }
  });

  it("rejects wrong-kind files before any write", async () => {
    const invoiceJson = new File(
      [JSON.stringify({ app: "byshu", kind: "invoice", version: 1, records: [] })],
      "invoice.json",
      { type: "application/json" },
    );
    await expect(store.previewPesananImport(invoiceJson)).rejects.toThrow(
      "bukan export pesanan",
    );
    const customerCsv = new File(
      ["id,name,city,wa,note,custId,createdDate,changeLog\r\n"],
      "customer.csv",
      { type: "text/csv" },
    );
    await expect(store.previewPesananImport(customerCsv)).rejects.toThrow(
      "bukan export pesanan",
    );
    expect(await db.orders.count()).toBe(0);
  });

  it("rejects malicious ZIP entries and missing or corrupt photos", async () => {
    const evil = await pesananZip([record({})], {}, { "worker.js": "evil" });
    await expect(store.previewPesananImport(evil)).rejects.toThrow(
      "tidak seharusnya ada",
    );
    const svg = await pesananZip([record({})], {}, { "images/x.svg": "<svg/>" });
    await expect(store.previewPesananImport(svg)).rejects.toThrow(
      "tidak seharusnya ada",
    );
    const missing = await pesananZip([record({ image: "images/hilang.png" })]);
    await expect(store.previewPesananImport(missing)).rejects.toThrow(
      "tidak ditemukan di dalam ZIP",
    );
    const corrupt = await pesananZip(
      [record({ image: "images/PRD-001-900.png" })],
      { "PRD-001-900.png": new TextEncoder().encode("bukan gambar") },
    );
    await expect(store.previewPesananImport(corrupt)).rejects.toThrow("rusak");
    expect(await db.orders.count()).toBe(0);
  });

  it("rejects bare JSON that references photos", async () => {
    const file = new File(
      [
        JSON.stringify({
          app: "byshu", kind: "pesanan", version: 1, batch: "🛒",
          records: [record({ image: "images/PRD-001-900.png" })],
        }),
      ],
      "pesanan.json",
      { type: "application/json" },
    );
    await expect(store.previewPesananImport(file)).rejects.toThrow("file ZIP");
  });

  it("imports bare JSON without photos", async () => {
    const file = new File(
      [
        JSON.stringify({
          app: "byshu", kind: "pesanan", version: 1, batch: "🛒",
          records: [record({})],
        }),
      ],
      "pesanan.json",
      { type: "application/json" },
    );
    const preview = await store.previewPesananImport(file);
    expect(preview.source).toBe("json");
    await store.applyPesananImport(preview, {});
    expect(await db.orders.count()).toBe(1);
  });

  it("imports CSV without photos or payments, keeping the paid amount", async () => {
    const csv =
      "id,date,customer,city,wa,code,name,qty,currency,jpy,idr,status,invNo,unitSell,sell,extraFee,total,paid,sisa\r\n" +
      "900,2026-03-20,Pembeli A,Kota Uji,081200000001,PRD-001,Produk A,2,jpy,1000,0,ORDERED,,130000,260000,5000,265000,100000,165000\r\n";
    const file = new File(["\uFEFF" + csv], "pesanan.csv", { type: "text/csv" });
    const preview = await store.previewPesananImport(file);
    expect(preview.source).toBe("csv");
    expect(preview.newCount).toBe(1);
    await store.applyPesananImport(preview, {});
    const orders = (await db.orders.toArray()) as unknown as Order[];
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      buyerName: "Pembeli A",
      batch: "🛒",
      invNo: null,
      extraFeeIdr: 5000,
      extraFeeCurrency: "idr",
      kursJualCustom: 130,
    });
    expect(orders[0].payments).toHaveLength(1);
    expect(orders[0].payments[0].amount).toBe(100000);
    expect(await store.getOrderImage(orders[0].id)).toBe("");
    const again = await store.previewPesananImport(file);
    expect(again.identicalCount).toBe(1);
    expect(again.conflicts).toHaveLength(0);
  });
});
