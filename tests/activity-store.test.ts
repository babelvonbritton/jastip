import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JastipDatabase } from "@/lib/db/index";
import JSZip from "jszip";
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

describe("activity log recording", () => {
  let store: OrdersStore;
  let db: JastipDatabase;

  beforeEach(async () => {
    db = new JastipDatabase(`jastip-activity-test-${++dbName}`);
    await db.open();
    store = OrdersStore.create(db);
  });

  afterEach(async () => {
    await db.delete();
  });

  it("records order creation, payment with lunas, and status edit", async () => {
    const { order } = await store.saveOrder(newOrderInput());
    await store.addPayment(order.id, {
      amount: 130000,
      type: "LUNAS",
      date: "2026-12-13",
      note: "",
      method: "",
    });
    await store.saveOrder(
      newOrderInput({ editId: order.id, status: "OTW ID", buyerPickerValue: "1" }),
    );
    const activity = await store.listActivity();
    const texts = activity.map((a) => a.text);
    expect(texts.some((t) => t.startsWith("Pesanan baru dari Pembeli A"))).toBe(true);
    expect(texts.some((t) => t.includes("lunas"))).toBe(true);
    expect(texts.some((t) => t.includes("berubah jadi OTW ID"))).toBe(true);
    expect(activity.find((a) => a.text.includes("lunas"))?.kind).toBe("money");
  });

  it("records customer info updates with field names", async () => {
    const created = await store.saveBuyer({
      editId: null,
      name: "Pembeli B",
      city: "Jakarta",
      wa: "0811",
      note: "",
    });
    if (!created.ok) throw new Error("buyer create failed");
    await store.saveBuyer({
      editId: created.buyer.id,
      name: "Pembeli B",
      city: "Jakarta",
      wa: "0822",
      note: "",
    });
    const texts = (await store.listActivity()).map((a) => a.text);
    expect(texts).toContain("Customer baru: Pembeli B");
    expect(texts).toContain("Info Pembeli B diperbarui (nomor WhatsApp)");
  });

  it("records kurs changes but not pure preferences", async () => {
    await store.saveSettings({ kursJual: 140 });
    await store.saveSettings({ darkMode: true, halamanAwal: "beranda" });
    const texts = (await store.listActivity()).map((a) => a.text);
    expect(texts).toEqual(["Kurs diubah: kurs jual 130 jadi 140"]);
  });

  it("records backup creation and bulk status as one entry", async () => {
    const a = await store.saveOrder(newOrderInput());
    const b = await store.saveOrder(newOrderInput({ code: "PRD-002" }));
    await store.applyBulkStatus([a.order.id, b.order.id], "WR ID");
    await store.markBackedUp();
    const texts = (await store.listActivity()).map((x) => x.text);
    expect(texts).toContain("Status 2 pesanan diubah jadi Arrived Warehouse ID");
    expect(texts).toContain("Backup data dibuat");
  });

  it("purges beyond 50 entries and older than 7 days on write", async () => {
    const old = new Date(Date.now() - 8 * 86400000).toISOString();
    await db.activity.add({ at: old, kind: "data", text: "lama" });
    for (let i = 0; i < 55; i++) {
      await db.activity.add({
        at: new Date(Date.now() - i * 1000).toISOString(),
        kind: "edit",
        text: `entry ${i}`,
      });
    }
    await store.markBackedUp(); // a write triggers the purge
    const activity = await store.listActivity();
    expect(activity).toHaveLength(50);
    expect(activity.some((a) => a.text === "lama")).toBe(false);
    expect(activity[0].text).toBe("Backup data dibuat");
  });

  it("excludes the activity table from the backup ZIP payload", async () => {
    await store.saveOrder(newOrderInput());
    const full = await store.loadFull();
    expect(full.activity.length).toBeGreaterThan(0);
    const { blob } = await store.exportZip(true);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const json = await zip.file("backup.json")!.async("string");
    const payload = JSON.parse(json) as Record<string, unknown>;
    expect(payload.activity).toBeUndefined();
    expect(json).not.toContain("Pesanan baru dari");
  });
});
