// Omzet money math (v18.16.9 ProfitManager / OpsManager /
// PaymentManager). The seed #INV1 numbers are the anchor: B-401
// ¥1200 (kurs beli 126) and B-402 ¥900 (kurs beli 125), kurs jual 130
// → sell Rp156.000 + Rp117.000 = Rp273.000, modal Rp151.200 +
// Rp112.500 = Rp263.700, profit kurs Rp9.300, no shipping/ongkir →
// net profit Rp9.300. The invoice itself is overpaid (paid Rp400.000,
// due −Rp127.000 → LUNAS), which must stay consistent with
// invoiceTotals in the invoices slice.

import { describe, expect, it } from "vitest";
import { invoiceTotals } from "@/lib/invoices/totals";
import {
  buildBatchCsv,
  buildBatchMap,
  buildGlobalMutationLedger,
  buildMonthlyAggregates,
  buildMutationCsv,
  buildMutationLedger,
  buildOpsResult,
  defaultOps,
  filterEntriesByRange,
  formatMonthKey,
  matchMutationDirection,
  mutationCsvFilename,
  mutationMonthLabel,
  mutationRangeBounds,
  normalizeOps,
  profitOfInv,
} from "@/lib/omzet/profit";
import { SEED } from "@/lib/orders/seed";
import type { InvoiceRef, Order } from "@/lib/orders/types";

const KJ = 130;
const KB = 125;
const inv1 = SEED.invoice;
const orders1 = SEED.orders.filter((o) => inv1.orderIds.includes(o.id));
const ordersById = new Map(SEED.orders.map((o) => [o.id, o]));

function order(partial: Partial<Order> & { id: number }): Order {
  return {
    img: "",
    code: "",
    name: "",
    buyerId: null,
    buyerName: "",
    buyerCity: "",
    reseller: "",
    productId: null,
    qty: 1,
    jpy: 0,
    idr: 0,
    currency: "jpy",
    kursJualCustom: 0,
    kursBeli: 0,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 0,
    status: "ORDERED",
    date: "",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    ...partial,
  };
}

describe("profitOfInv (seed #INV1)", () => {
  it("sums sell/modal/profit-kurs and adds flat shipping + ongkir net", () => {
    const p = profitOfInv(inv1, orders1, KJ, KB);
    expect(p.tJPY).toBe(2100);
    expect(p.tSell).toBe(273000);
    expect(p.tModal).toBe(263700);
    expect(p.tPK).toBe(9300);
    expect(p.tExtra).toBe(0);
    expect(p.ongkirNet).toBe(0);
    expect(p.net).toBe(9300);
  });

  it("stays consistent with invoiceTotals for the same invoice", () => {
    const t = invoiceTotals(inv1, orders1, KJ);
    expect(t.subSell).toBe(273000);
    expect(t.grand).toBe(273000);
    expect(t.paid).toBe(400000);
    expect(t.due).toBe(-127000);
    expect(t.isLunas).toBe(true);
  });

  it("manualPrice replaces ongkir+ongkir2+ongkir3-diskon as ongkir net", () => {
    const inv: InvoiceRef = {
      ...inv1,
      manualPrice: 50000,
      ongkir: 10000,
      ongkir2: 2000,
      ongkir3: 3000,
      diskon: 4000,
    };
    const p = profitOfInv(inv, orders1, KJ, KB);
    expect(p.ongkirNet).toBe(50000);
    expect(p.net).toBe(9300 + 50000);
  });

  it("uses ongkir+ongkir2+ongkir3-diskon when no manual price", () => {
    const inv: InvoiceRef = { ...inv1, ongkir: 10000, ongkir2: 2000, ongkir3: 3000, diskon: 4000 };
    const p = profitOfInv(inv, orders1, KJ, KB);
    expect(p.ongkirNet).toBe(11000);
    expect(p.net).toBe(9300 + 11000);
  });

  it("counts Shipping JP-ID (extra) flat, not per qty", () => {
    const o = order({
      id: 99,
      code: "B-999",
      jpy: 1000,
      qty: 2,
      extraFeeJpy: 500,
      kursBeli: 125,
    });
    const p = profitOfInv(inv1, [o], KJ, KB);
    // sell 1000*130*2 = 260000; extra 500*130 = 65000 flat;
    // modal 1000*125*2 = 250000; tPK = 10000; net = 10000+65000.
    expect(p.tSell).toBe(260000);
    expect(p.tExtra).toBe(65000);
    expect(p.tPK).toBe(10000);
    expect(p.net).toBe(75000);
  });
});

describe("buildBatchMap / buildMonthlyAggregates (seed #INV1)", () => {
  it("groups the seed invoice under its batch with the same net", () => {
    const bm = buildBatchMap([inv1], ordersById, KJ, KB);
    expect(bm.batchKeys).toEqual(["Batch 1 - Maret 2025"]);
    const bd = bm.byBatch["Batch 1 - Maret 2025"];
    expect(bd.invs).toHaveLength(1);
    expect(bd.tJPY).toBe(2100);
    expect(bd.tPK).toBe(9300);
    expect(bd.tNet).toBe(9300);
    expect(bd.month).toBe("2025-03");
  });

  it("aggregates the batch into its month with a per-batch breakdown", () => {
    const bm = buildBatchMap([inv1], ordersById, KJ, KB);
    const byM = buildMonthlyAggregates(bm);
    expect(Object.keys(byM)).toEqual(["2025-03"]);
    expect(byM["2025-03"].tNet).toBe(9300);
    expect(byM["2025-03"].tJPY).toBe(2100);
    expect(byM["2025-03"].batches).toEqual([
      { key: "Batch 1 - Maret 2025", net: 9300, invCount: 1 },
    ]);
    expect(byM["2025-03"].invs).toHaveLength(1);
  });

  it("exports one CSV row per item plus a TOTAL row with the batch net", () => {
    const bm = buildBatchMap([inv1], ordersById, KJ, KB);
    const csv = buildBatchCsv(bm.byBatch["Batch 1 - Maret 2025"], ordersById, KJ, KB);
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      "Invoice,Customer,Kode,Qty,Yen,Kurs Beli,Jual (Rp),Biaya Tambahan (Rp),Modal (Rp),Profit (Rp)",
    );
    // B-401: sell 156000, modal 151200, profit 4800; B-402: 117000/112500/4500.
    expect(csv).toContain('"#INV1","Sinta","B-401",1,1200,126,156000,0,151200,4800');
    expect(csv).toContain('"#INV1","Sinta","B-402",1,900,125,117000,0,112500,4500');
    expect(lines[lines.length - 1]).toBe('"TOTAL",,,,,,,,9300');
  });

  it("sorts batches by month desc, then key desc", () => {
    const older: InvoiceRef = { ...inv1, id: 2, invNo: 2, batch: "Batch Lama", month: "2025-01", orderIds: [] };
    const bm = buildBatchMap([older, inv1], ordersById, KJ, KB);
    expect(bm.batchKeys).toEqual(["Batch 1 - Maret 2025", "Batch Lama"]);
  });
});

describe("buildOpsResult", () => {
  it("month mode: profit is omzet minus ops, no fee", () => {
    const r = buildOpsResult(defaultOps(), 9300, false);
    expect(r).toEqual({ totalOps: 0, profit: 9300, fee: 0, net: 9300 });
  });

  it("batch mode: 15% fee on the profit", () => {
    const r = buildOpsResult(defaultOps(), 9300, true);
    expect(r.fee).toBe(1395);
    expect(r.net).toBe(7905);
  });

  it("sums all seven fields into totalOps", () => {
    const ops = {
      ...defaultOps(),
      hc: 10000,
      shippingHC: 5000,
      subsidiOngkir: 2000,
      logistik: 3000,
      biayaAdmin: 1000,
      gantiRugi: 4000,
      diskon: 500,
    };
    const r = buildOpsResult(ops, 9300, false);
    expect(r.totalOps).toBe(25500);
    expect(r.profit).toBe(-16200);
    expect(r.net).toBe(-16200);
  });

  it("normalizeOps coerces schemaless meta records to a full entry", () => {
    expect(normalizeOps(null)).toEqual(defaultOps());
    expect(normalizeOps({ hc: "12000", cur_hc: "jpy", bogus: 1 })).toEqual({
      ...defaultOps(),
      hc: 12000,
      cur_hc: "jpy",
    });
  });
});

describe("mutation ledger (seed payments)", () => {
  it("merges item payments chronologically with masuk/keluar totals", () => {
    const l = buildMutationLedger(inv1, orders1, SEED.buyers);
    expect(l.entries).toHaveLength(2);
    expect(l.entries[0].type).toBe("DP");
    expect(l.entries[0].amount).toBe(200000);
    expect(l.entries[0].orderCode).toBe("B-401");
    expect(l.entries[0].customerName).toBe("Sinta");
    expect(l.entries[1].type).toBe("LUNAS");
    expect(l.entries[1].orderCode).toBe("B-402");
    expect(l.totalMasuk).toBe(400000);
    expect(l.totalKeluar).toBe(0);
  });

  it("global ledger is the same two entries for the seed", () => {
    const g = buildGlobalMutationLedger([inv1], ordersById, SEED.buyers);
    expect(g.entries).toHaveLength(2);
    expect(g.totalMasuk).toBe(400000);
  });

  it("range bounds follow the old calendar rules", () => {
    const mar2025 = new Date(2025, 2, 25);
    expect(mutationRangeBounds("all", 0, mar2025)).toBeNull();
    const m = mutationRangeBounds("month", 0, mar2025);
    expect(m?.start).toEqual(new Date(2025, 2, 1));
    expect(m?.end).toEqual(new Date(2025, 3, 1));
    const prev = mutationRangeBounds("month", -1, mar2025);
    expect(prev?.start).toEqual(new Date(2025, 1, 1));
    const three = mutationRangeBounds("3months", 0, mar2025);
    expect(three?.start).toEqual(new Date(2025, 0, 1));
    expect(three?.end).toEqual(new Date(2025, 3, 1));
  });

  it("filters entries by the active range", () => {
    const g = buildGlobalMutationLedger([inv1], ordersById, SEED.buyers);
    const mar2025 = new Date(2025, 2, 25);
    expect(filterEntriesByRange(g.entries, "month", 0, mar2025)).toHaveLength(2);
    expect(filterEntriesByRange(g.entries, "month", -1, mar2025)).toHaveLength(0);
    expect(filterEntriesByRange(g.entries, "3months", 0, mar2025)).toHaveLength(2);
    expect(filterEntriesByRange(g.entries, "month", 0, new Date(2026, 11, 3))).toHaveLength(0);
    expect(filterEntriesByRange(g.entries, "all", 0, new Date(2026, 11, 3))).toHaveLength(2);
  });

  // v1.0.2: ongkir entry ids must be unique across invoices. The old
  // bare `ik+p.id` gave every invoice's first ongkir payment the id
  // `ik0`, and Mutasi cards are keyed by entry id — duplicate keys
  // corrupted React's reconciliation, leaking stale rows on every
  // filter change (Shu's data: positive cards under "Keluar", counts
  // growing with each switch).
  it("gives ongkir entries globally unique ids across invoices", () => {
    const mkInv = (id: number, invNo: number): InvoiceRef => ({
      ...inv1,
      id,
      invNo,
      orderIds: [],
      ongkirPayments: [
        { id: 0, amount: 100000, date: "2026-12-02", at: "2026-12-02T17:49:00", note: "", status: "COMPLETED" },
        { id: 1, amount: 50000, date: "2026-12-02", at: "2026-12-02T18:00:00", note: "", status: "COMPLETED" },
      ],
    });
    const g = buildGlobalMutationLedger([mkInv(152, 152), mkInv(161, 161)], ordersById, SEED.buyers);
    expect(g.entries).toHaveLength(4);
    const ids = g.entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("ik152-0");
    expect(ids).toContain("ik161-1");
  });

  it("direction filter is amount-sign based (old setMutationFilter)", () => {
    const pos = { amount: 1000, status: "COMPLETED" };
    const neg = { amount: -1000, status: "COMPLETED" };
    const rev = { amount: -1000, status: "REVERSED" };
    expect(matchMutationDirection(pos as never, "all")).toBe(true);
    expect(matchMutationDirection(pos as never, "in")).toBe(true);
    expect(matchMutationDirection(pos as never, "out")).toBe(false);
    expect(matchMutationDirection(neg as never, "in")).toBe(false);
    expect(matchMutationDirection(neg as never, "out")).toBe(true);
    expect(matchMutationDirection(neg as never, "reversed")).toBe(false);
    expect(matchMutationDirection(rev as never, "reversed")).toBe(true);
    expect(matchMutationDirection(rev as never, "out")).toBe(true);
  });

  it("labels months in Indonesian and builds the CSV", () => {
    expect(mutationMonthLabel(0, new Date(2026, 11, 3))).toBe("Desember 2026");
    expect(mutationMonthLabel(-1, new Date(2026, 11, 3))).toBe("November 2026");
    expect(formatMonthKey("2025-03")).toBe("Maret 2025");
    expect(mutationCsvFilename("all", 0)).toBe("mutasi-semua.csv");
    expect(mutationCsvFilename("3months", 0, new Date(2026, 11, 3))).toBe("mutasi-3bulan-2026-12.csv");
    const g = buildGlobalMutationLedger([inv1], ordersById, SEED.buyers);
    const csv = buildMutationCsv(g.entries);
    expect(csv.split("\n")[0]).toBe(
      "Customer,Invoice,Tanggal Input,Waktu Input,Waktu Pembayaran,Item,Tipe,Metode,Jumlah,Status,Catatan",
    );
    expect(csv).toContain("Sinta");
    expect(csv).toContain("200000");
  });
});
