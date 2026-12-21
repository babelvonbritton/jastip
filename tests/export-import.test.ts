// Customer/Produk export-import (v1.6.0): ZIP contents and envelope,
// CSV twin, merge identity and conflict choices, wrong-kind and
// malformed rejection with a logged diagnostic, read-only import
// refusal, and sync outbox + activity capture on apply. All values
// are minimal inline fixtures.

import "fake-indexeddb/auto";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";
import { syncEngine } from "@/lib/sync/engine";
import { buildEnvelope, buildTransferCsv } from "@/lib/export-import/format";

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

let dbName = 0;

async function freshStore(): Promise<{ store: OrdersStore; db: JastipDatabase }> {
  const db = new JastipDatabase(`jastip-transfer-test-${++dbName}`);
  await db.open();
  return { store: OrdersStore.create(db), db };
}

function asFile(blob: Blob, name: string): File {
  return new File([blob], name, { type: blob.type });
}

function jsonFile(kind: "customer" | "produk", records: unknown[], name = `${kind}.json`): File {
  return asFile(
    new Blob([buildEnvelope(kind, records as never)], { type: "application/json" }),
    name,
  );
}

const engineInternals = syncEngine as unknown as {
  switchOn: boolean;
  state: { account: unknown };
  debounceTimer: ReturnType<typeof setTimeout> | null;
};

function setReadOnly(on: boolean): void {
  engineInternals.switchOn = on;
  engineInternals.state = {
    ...engineInternals.state,
    account: on
      ? { email: "lihat@example.com", role: "read_only", displayName: null, chipName: null, avatarUrl: null }
      : null,
  };
}

describe("export customer/produk", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    ({ store, db } = await freshStore());
  });

  afterEach(async () => {
    setReadOnly(false);
    await db.delete();
  });

  it("exports customers as one ZIP with JSON envelope + CSV, no order history", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "081200000001", note: "catatan" });
    await store.saveBuyer({ editId: null, name: "Pembeli B", city: "Bandung", wa: "", note: "" });
    const result = await store.exportTransfer("customer");
    expect(result.filename).toMatch(/^customer-byshu-\d{8}\.zip$/);
    expect(result.count).toBe(2);
    expect(result.failed).toBe(0);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["customer.csv", "customer.json"]);
    const envelope = JSON.parse(await zip.file("customer.json")!.async("string"));
    expect(envelope.app).toBe("byshu");
    expect(envelope.kind).toBe("customer");
    expect(envelope.version).toBe(1);
    expect(typeof envelope.exportedAt).toBe("string");
    expect(envelope.records).toHaveLength(2);
    expect(envelope.records[0]).toMatchObject({
      name: "Pembeli A",
      city: "Jakarta",
      wa: "081200000001",
      note: "catatan",
    });
    expect(envelope.records[0].custId).toMatch(/^CUST-\d{8}-001$/);
    expect(envelope.records[0]).not.toHaveProperty("orders");
    const csv = await zip.file("customer.csv")!.async("string");
    expect(csv).toContain("id,name,city,wa,note,custId,createdDate,changeLog");
    expect(csv).toContain("Pembeli A,Jakarta,081200000001,catatan");
  });

  it("exports produk photos as ZIP files referenced by filename, never base64", async () => {
    await store.saveProduct({
      editId: null, code: "SK-014", currency: "jpy", jpy: 2480, idr: 0,
      hargaBeli: 310000, weight: 120, kursJual: 0, note: "stok gudang",
      imgB64: PNG_1PX, imgDeleted: false,
    });
    await store.saveProduct({
      editId: null, code: "SK-015", currency: "idr", jpy: 0, idr: 99000,
      hargaBeli: 0, weight: 0, kursJual: 0, note: "", imgDeleted: false,
    });
    const result = await store.exportTransfer("produk");
    expect(result.filename).toMatch(/^produk-byshu-\d{8}\.zip$/);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(
      Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort(),
    ).toEqual([
      "images/SK-014.png",
      "produk.csv",
      "produk.json",
    ]);
    const jsonText = await zip.file("produk.json")!.async("string");
    expect(jsonText).not.toContain("base64");
    const envelope = JSON.parse(jsonText);
    expect(envelope.kind).toBe("produk");
    expect(envelope.records[0]).toMatchObject({ code: "SK-014", image: "SK-014.png", jpy: 2480 });
    expect(envelope.records[1]).toMatchObject({ code: "SK-015", image: "", currency: "idr" });
    const csv = await zip.file("produk.csv")!.async("string");
    expect(csv).toContain("id,code,name,currency,jpy,idr,hargaBeli,kursBeli,weight,note,kursJual,image");
    expect(csv).toContain("SK-014.png");
  });

  it("exports a legacy inline product photo from the record itself", async () => {
    await db.products.put({
      id: 7, code: "OLD-1", name: "OLD-1", currency: "jpy", jpy: 100, idr: 0,
      hargaBeli: 0, kursBeli: 0, weight: 0, note: "", img: PNG_1PX,
    } as never);
    const result = await store.exportTransfer("produk");
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    expect(zip.file("images/OLD-1.png")).toBeTruthy();
  });
});

describe("import customer/produk", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    ({ store, db } = await freshStore());
  });

  afterEach(async () => {
    setReadOnly(false);
    if (engineInternals.debounceTimer) clearTimeout(engineInternals.debounceTimer);
    await db.delete();
  });

  it("imports new customers from an export ZIP with fresh local ids, custId kept", async () => {
    const source = await freshStore();
    await source.store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "0812", note: "" });
    const exported = await source.store.exportTransfer("customer");
    await source.db.delete();

    await store.saveBuyer({ editId: null, name: "Pembeli Lokal", city: "Medan", wa: "", note: "" });
    const local = (await store.loadFull()).buyers[0];
    await db.buyers.put({ ...local, custId: "CUST-LOKAL-001" } as never);
    const preview = await store.previewImport("customer", asFile(exported.blob, exported.filename));
    expect(preview.newCount).toBe(1);
    expect(preview.conflicts).toHaveLength(0);
    const summary = await store.applyImport(preview, {});
    expect(summary).toEqual({ added: 1, updated: 0, skipped: 0 });
    const buyers = (await store.loadFull()).buyers.sort((a, b) => a.id - b.id);
    expect(buyers).toHaveLength(2);
    expect(buyers[1].id).toBe(2);
    expect(buyers[1].name).toBe("Pembeli A");
    expect(buyers[1].custId).toMatch(/^CUST-\d{8}-001$/);
  });

  it("resolves conflicts one by one: file wins where chosen, mine elsewhere", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "081200000001", note: "" });
    await store.saveBuyer({ editId: null, name: "Pembeli B", city: "Bandung", wa: "081200000002", note: "" });
    const local = (await store.loadFull()).buyers;
    const file = jsonFile("customer", [
      { id: 99, name: "Pembeli A", city: "Surabaya", wa: "081200000001", note: "", custId: local[0].custId, createdDate: local[0].createdDate, changeLog: [] },
      { id: 98, name: "Pembeli B", city: "Semarang", wa: "081200000002", note: "", custId: local[1].custId, createdDate: local[1].createdDate, changeLog: [] },
    ]);
    const preview = await store.previewImport("customer", file);
    expect(preview.newCount).toBe(0);
    expect(preview.conflicts).toHaveLength(2);
    expect(preview.conflicts[0].diffs).toEqual([
      { field: "city", label: "Kota", mine: "Jakarta", file: "Surabaya" },
    ]);
    // Nothing changed before Terapkan.
    expect((await store.loadFull()).buyers[0].city).toBe("Jakarta");
    const summary = await store.applyImport(preview, {
      [preview.conflicts[0].key]: "file",
      [preview.conflicts[1].key]: "mine",
    });
    expect(summary).toEqual({ added: 0, updated: 1, skipped: 1 });
    const buyers = (await store.loadFull()).buyers.sort((a, b) => a.id - b.id);
    expect(buyers[0].city).toBe("Surabaya");
    expect(buyers[0].id).toBe(local[0].id);
    expect(buyers[1].city).toBe("Bandung");
  });

  it("matches a customer by WhatsApp when custId is empty, 08xx equals +62", async () => {
    await db.buyers.put({
      id: 5, name: "Pembeli Lama", city: "Jakarta", wa: "0812-0000-0003",
      note: "", custId: "", createdDate: "2026-01-01", changeLog: [],
    } as never);
    const file = jsonFile("customer", [
      { id: 1, name: "Pembeli Lama", city: "Depok", wa: "+6281200000003", note: "", custId: "", createdDate: "2026-01-01", changeLog: [] },
    ]);
    const preview = await store.previewImport("customer", file);
    expect(preview.newCount).toBe(0);
    expect(preview.conflicts).toHaveLength(1);
  });

  it("counts identical records as skipped, not conflicts", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    const exported = await store.exportTransfer("customer");
    const preview = await store.previewImport("customer", asFile(exported.blob, exported.filename));
    expect(preview.conflicts).toHaveLength(0);
    expect(preview.identicalCount).toBe(1);
    const summary = await store.applyImport(preview, {});
    expect(summary).toEqual({ added: 0, updated: 0, skipped: 1 });
  });

  it("propagates an imported customer name change to orders", async () => {
    const { order } = await store.saveOrder({
      editId: null, buyerId: null, buyerPickerValue: "", buyerName: "Pembeli A",
      buyerCity: "Jakarta", code: "SK-1", priceCurrency: "jpy", priceInput: 100,
      qty: 1, kursJualCustom: 0, kursBeli: 100, hargaBeliInput: 0,
      hargaBeliCurrency: "idr", diskonModal: 0, extraFeeCurrency: "jpy",
      extraFeeInput: 0, weight: 0, reseller: "", status: "ORDERED",
      date: "2026-12-01", invNo: null, note: "", img: "", photoDeleted: false,
      dibayar: 0, prevPaid: 0, productId: null,
    });
    const buyer = (await store.loadFull()).buyers[0];
    const file = jsonFile("customer", [
      { id: buyer.id, name: "Pembeli A Baru", city: "Jakarta", wa: "", note: "", custId: buyer.custId, createdDate: buyer.createdDate, changeLog: [] },
    ]);
    const preview = await store.previewImport("customer", file);
    await store.applyImport(preview, { [preview.conflicts[0].key]: "file" });
    const after = (await store.loadFull()).orders.find((o) => o.id === order.id);
    expect(after?.buyerName).toBe("Pembeli A Baru");
  });

  it("imports produk from ZIP with its photo, and a file choice can replace or remove it", async () => {
    const source = await freshStore();
    await source.store.saveProduct({
      editId: null, code: "SK-014", currency: "jpy", jpy: 2650, idr: 0,
      hargaBeli: 0, weight: 120, kursJual: 0, note: "", imgB64: PNG_1PX, imgDeleted: false,
    });
    const exported = await source.store.exportTransfer("produk");
    await source.db.delete();

    const preview = await store.previewImport("produk", asFile(exported.blob, exported.filename));
    expect(preview.newCount).toBe(1);
    await store.applyImport(preview, {});
    const product = (await store.loadFull()).products[0];
    expect(product.code).toBe("SK-014");
    expect(await store.getProductImage(product.id)).toBe(PNG_1PX);

    const noPhoto = jsonFile("produk", [
      { id: 3, code: "SK-014", name: "SK-014", currency: "jpy", jpy: 2700, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 120, note: "", kursJual: 0, image: "" },
    ]);
    const preview2 = await store.previewImport("produk", noPhoto);
    expect(preview2.conflicts).toHaveLength(1);
    expect(preview2.conflicts[0].diffs.map((d) => d.field)).toContain("image");
    await store.applyImport(preview2, { [preview2.conflicts[0].key]: "file" });
    expect(await store.getProductImage(product.id)).toBe("");
    expect((await store.loadFull()).products[0].jpy).toBe(2700);
  });

  it("imports bare CSV; a produk CSV update keeps the existing photo", async () => {
    await store.saveProduct({
      editId: null, code: "SK-020", currency: "jpy", jpy: 1000, idr: 0,
      hargaBeli: 0, weight: 50, kursJual: 0, note: "", imgB64: PNG_1PX, imgDeleted: false,
    });
    const csv = buildTransferCsv("produk", [
      { id: 9, code: "SK-020", name: "SK-020", currency: "jpy", jpy: 1100, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 50, note: "", kursJual: 0, image: "SK-020.png" },
      { id: 10, code: "SK-021", name: "SK-021", currency: "jpy", jpy: 500, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 10, note: "", image: "" },
    ]);
    const preview = await store.previewImport(
      "produk",
      asFile(new Blob([csv], { type: "text/csv" }), "produk.csv"),
    );
    expect(preview.newCount).toBe(1);
    expect(preview.conflicts).toHaveLength(1);
    expect(preview.conflicts[0].diffs.map((d) => d.field)).not.toContain("image");
    const summary = await store.applyImport(preview, { [preview.conflicts[0].key]: "file" });
    expect(summary).toEqual({ added: 1, updated: 1, skipped: 0 });
    const products = (await store.loadFull()).products.sort((a, b) => a.id - b.id);
    expect(products[0].jpy).toBe(1100);
    expect(await store.getProductImage(products[0].id)).toBe(PNG_1PX);
    expect(products[1].id).toBe(2);
  });

  it("imports bare customer CSV with quoted fields and changeLog JSON", async () => {
    const csv = buildTransferCsv("customer", [
      {
        id: 4, name: "Pembeli, Koma", city: "Jakarta", wa: "081200000004",
        note: 'catatan "penting"', custId: "CUST-CSV-004", createdDate: "2026-12-01",
        changeLog: [{ field: "Kota", at: "2026-12-01T00:00:00.000Z" }],
      },
    ]);
    const preview = await store.previewImport(
      "customer",
      asFile(new Blob([csv], { type: "text/csv" }), "customer.csv"),
    );
    expect(preview.newCount).toBe(1);
    await store.applyImport(preview, {});
    const buyer = (await store.loadFull()).buyers[0];
    expect(buyer.name).toBe("Pembeli, Koma");
    expect(buyer.note).toBe('catatan "penting"');
    expect(buyer.changeLog).toEqual([{ field: "Kota", at: "2026-12-01T00:00:00.000Z" }]);
  });

  it("refuses a wrong-kind file, changes nothing, and logs the diagnostic", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    const produkFile = jsonFile("produk", [
      { id: 1, code: "SK-1", name: "SK-1", currency: "jpy", jpy: 100, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 0, note: "", image: "" },
    ]);
    await expect(store.previewImport("customer", produkFile)).rejects.toThrow(
      "berisi data produk, bukan customer",
    );
    expect((await store.loadFull()).buyers).toHaveLength(1);
    const log = await store.listErrorLog();
    expect(log[0].code).toBe("IMPORT_CUSTOMER");
    expect(log[0].operation).toBe("import.customer");
    expect(log[0].detail).toBe("file kind=produk, menu=customer");
  });

  it("rejects malformed records and duplicate identities diagnosably", async () => {
    const bad = jsonFile("customer", [{ id: 1, name: 42, city: "", wa: "", note: "", custId: "", createdDate: "", changeLog: [] }]);
    await expect(store.previewImport("customer", bad)).rejects.toThrow("Data ke-1");
    let log = await store.listErrorLog();
    expect(log[0].code).toBe("IMPORT_CUSTOMER");
    expect(log[0].detail).toContain("record[0].name");

    const dupe = jsonFile("produk", [
      { id: 1, code: "SK-1", name: "SK-1", currency: "jpy", jpy: 100, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 0, note: "", image: "" },
      { id: 2, code: "sk-1", name: "SK-1", currency: "jpy", jpy: 200, idr: 0, hargaBeli: 0, kursBeli: 0, weight: 0, note: "", image: "" },
    ]);
    await expect(store.previewImport("produk", dupe)).rejects.toThrow("dua kali");
    log = await store.listErrorLog();
    expect(log[0].code).toBe("IMPORT_PRODUK");
    expect((await store.loadFull()).products).toHaveLength(0);
  });

  it("blocks import for read-only accounts at the store, export stays open", async () => {
    await store.saveBuyer({ editId: null, name: "Pembeli A", city: "Jakarta", wa: "", note: "" });
    const file = jsonFile("customer", [
      { id: 2, name: "Pembeli B", city: "", wa: "", note: "", custId: "CUST-X-002", createdDate: "", changeLog: [] },
    ]);
    const preview = await store.previewImport("customer", file);
    setReadOnly(true);
    expect(syncEngine.isReadOnly()).toBe(true);
    await expect(store.previewImport("customer", file)).rejects.toThrow("hanya lihat");
    await expect(store.applyImport(preview, {})).rejects.toThrow("hanya lihat");
    const exported = await store.exportTransfer("customer");
    expect(exported.count).toBe(1);
    expect((await store.loadFull()).buyers).toHaveLength(1);
    const log = await store.listErrorLog();
    expect(log.filter((e) => e.code === "IMPORT_CUSTOMER")).toHaveLength(2);
    expect(log[0].detail).toBe("read_only account");
  });

  it("captures applied imports in the sync outbox and activity log", async () => {
    await syncEngine.init(db);
    engineInternals.switchOn = true;
    engineInternals.state = {
      ...engineInternals.state,
      account: { email: "admin@example.com", role: "full_access", displayName: null, chipName: null, avatarUrl: null },
    };
    const file = jsonFile("customer", [
      { id: 1, name: "Pembeli Sync", city: "", wa: "", note: "", custId: "CUST-SYNC-001", createdDate: "", changeLog: [] },
    ]);
    const preview = await store.previewImport("customer", file);
    await store.applyImport(preview, {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    const outbox = await db.outbox.toArray();
    expect(outbox.some((entry) => entry.kind === "buyer" && !entry.deleted)).toBe(true);
    const activity = await store.listActivity();
    expect(activity[0].text).toContain("Import customer: 1 baru");
    engineInternals.switchOn = false;
    engineInternals.state = { ...engineInternals.state, account: null };
  });

  it("imports old single-file exports (images/ ref, legacy CSV headers)", async () => {
    const zip = new JSZip();
    zip.file(
      "produk.json",
      buildEnvelope("produk", [
          {
            id: 7701, code: "SK-014", name: "Sunscreen", currency: "jpy",
            jpy: 2480, idr: 0, hargaBeli: 2480, kursBeli: 0, weight: 120,
            note: "", image: "images/SK-014-7701.png",
          },
        ]),
    );
    zip.file(
      "produk.csv",
      "id,code,name,currency,jpy,idr,hargaBeli,kursBeli,kursJual,weight,note\r\n",
    );
    zip.file(
      "images/SK-014-7701.png",
      Buffer.from(PNG_1PX.split(",")[1], "base64"),
    );
    const blob = await zip.generateAsync({ type: "blob" });
    const preview = await store.previewImport("produk", asFile(blob, "produk-byshu-20261221.zip"));
    expect(preview.newCount).toBe(1);
    await store.applyImport(preview, {});
    const products = (await store.loadFull()).products;
    expect(products).toHaveLength(1);
    expect(products[0].code).toBe("SK-014");

    const legacyCsv = new File(
      ["\uFEFFid,custId,name,city,wa,note,createdDate\r\n5,CUST-OLD-1,Pembeli Lama,Jakarta,0812,,2026-01-01\r\n"],
      "customer.csv",
      { type: "text/csv" },
    );
    const csvPreview = await store.previewImport("customer", legacyCsv);
    expect(csvPreview.newCount).toBe(1);
    await store.applyImport(csvPreview, {});
    expect((await store.loadFull()).buyers[0].custId).toBe("CUST-OLD-1");
  });
});
