import { describe, expect, it } from "vitest";
import { buildFullCsv, buildSelectedCsv } from "@/lib/orders/csv";
import type { InvoiceRef, Order } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 7,
    code: "B-401",
    name: "Toner COSRX",
    buyerId: 4,
    buyerName: "Sarah",
    buyerCity: "Surabaya",
    reseller: "",
    productId: 7,
    qty: 1,
    jpy: 1200,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 126,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 300,
    status: "OTW ID",
    date: "2025-03-20",
    note: "",
    invNo: 1,
    batch: "B1",
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
}

const INV: InvoiceRef = {
  id: 1, invNo: 1, buyerId: 4, buyerName: "Sarah", buyerCity: "Surabaya",
  kursJual: 130, ongkir: 0, ongkir2: 0, ongkir3: 0, manualPrice: null, diskon: 0, batch: "B1", month: "2025-03",
  date: "2025-03-25", note: "", orderIds: [7],
};

describe("buildFullCsv (kurs rule)", () => {
  it("prices invoiced orders at the current general kurs, not the invoice's frozen kurs", () => {
    // The invoice was created when the general kurs was 130; Settings
    // now say 150. The old _buildCSV uses invKJ = kj for invoiced
    // orders too — the row must show 150 / Rp180.000, never 130.
    const { csv } = buildFullCsv([order()], [INV], [], 150, 125);
    expect(csv).toContain("1,1200,150,126,180000,0,151200,28800");
    expect(csv).not.toContain("1200,130,");
  });

  it("lets a per-order custom kurs win in the full export", () => {
    // The Kurs Jual COLUMN shows the general kurs (150, old _buildCSV
    // parity), but the sell itself uses the custom kurs: 1200 × 140.
    const { csv } = buildFullCsv([order({ kursJualCustom: 140 })], [INV], [], 150, 125);
    expect(csv).toContain("1,1200,150,126,168000,0,151200,16800");
  });

  it("uses the current general kurs for un-invoiced orders", () => {
    const { csv } = buildFullCsv([order({ invNo: null })], [], [], 150, 125);
    expect(csv).toContain("1,1200,150,126,180000,0,151200,28800");
  });
});

describe("buildSelectedCsv (kurs rule)", () => {
  it("keeps the stored kurs beli when the Settings default changes", () => {
    const { csv } = buildSelectedCsv([order({ kursJualCustom: 140 })], 130, 150);
    // Kurs Jual 140 (custom), Kurs Beli 126 (stored) — modal
    // Rp151.200, not the new default 150 (Rp180.000).
    expect(csv).toContain("¥1200,140,126,168000,0,151200,16800");
  });

  it("falls back to the current defaults for an order without a stored kurs", () => {
    // The modal uses the live default (150 → Rp180.000). The Kurs Beli
    // COLUMN shows the old bulkExportCSV's hardcoded 125 fallback —
    // ported as-is, byte-for-byte, so it stays 125 here.
    const { csv } = buildSelectedCsv([order({ kursJualCustom: 0, kursBeli: 0 })], 150, 150);
    expect(csv).toContain("¥1200,150,125,180000,0,180000,0");
  });
});
