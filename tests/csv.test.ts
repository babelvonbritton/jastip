import { describe, expect, it } from "vitest";
import { buildFullCsv, buildSelectedCsv } from "@/lib/orders/csv";
import type { InvoiceRef, Order } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 1,
    code: "PRD-001",
    name: "Produk A",
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    reseller: "",
    productId: 1,
    qty: 1,
    jpy: 1000,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 90,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 100,
    status: "OTW ID",
    date: "2026-03-20",
    note: "",
    invNo: 201,
    batch: "B1",
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
}

const INV: InvoiceRef = {
  id: 1, invNo: 201, buyerId: 1, buyerName: "Pembeli A", buyerCity: "Kota Uji",
  kursJual: 100, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0, batch: "Batch Uji", month: "2026-03",
  date: "2026-03-25", note: "", orderIds: [1],
};

describe("buildFullCsv (kurs rule)", () => {
  it("prices invoiced orders at their frozen kurs, not the live general kurs", () => {
    // The order was formed when the general kurs was 100; Settings
    // now say 150. The frozen kurs decides: the row shows 100 /
    // Rp100.000, never 150. (v1.0.1 freeze rule — the old _buildCSV
    // priced every row at the live kurs.)
    const { csv } = buildFullCsv([order({ kursJualCustom: 100 })], [INV], [], 150, 125);
    expect(csv).toContain("1,1000,100,90,100000,0,90000,10000");
    expect(csv).not.toContain("1000,150,");
  });

  it("lets a per-order custom kurs win in the full export", () => {
    // The Kurs Jual COLUMN shows the order's frozen kurs (120), and
    // the sell uses it too: 1000 × 120.
    const { csv } = buildFullCsv([order({ kursJualCustom: 120 })], [INV], [], 150, 125);
    expect(csv).toContain("1,1000,120,90,120000,0,90000,30000");
  });

  it("uses the frozen kurs for un-invoiced orders too", () => {
    const { csv } = buildFullCsv([order({ invNo: null, kursJualCustom: 100 })], [], [], 150, 125);
    expect(csv).toContain("1,1000,100,90,100000,0,90000,10000");
  });
});

describe("buildSelectedCsv (kurs rule)", () => {
  it("keeps the stored kurs beli when the Settings default changes", () => {
    const { csv } = buildSelectedCsv([order({ kursJualCustom: 120 })], 100, 150);
    // Kurs Jual 120 (custom), Kurs Beli 90 (stored) — modal
    // Rp90.000, not the new default 150 (Rp150.000).
    expect(csv).toContain("¥1000,120,90,120000,0,90000,30000");
  });

  it("falls back to the current defaults for an order not yet saved (formation)", () => {
    // A draft that has never been saved has no stored kurs yet, so the
    // pure math prices it at the passed default (150 → Rp150.000).
    // The store stamps the kurs on save, so a persisted order never
    // reaches this branch. The Kurs Beli COLUMN shows the old
    // bulkExportCSV's hardcoded 125 fallback — ported as-is,
    // byte-for-byte, so it stays 125 here.
    const { csv } = buildSelectedCsv([order({ kursJualCustom: 0, kursBeli: 0 })], 150, 150);
    expect(csv).toContain("¥1000,150,125,150000,0,150000,0");
  });
});
