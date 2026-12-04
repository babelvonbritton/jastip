// Omzet money math (v18.16.9 ProfitManager / OpsManager /
// PaymentManager). All values below are minimal inline fixtures —
// no demo data. The anchor invoice #INV201: PRD-001 ¥1000 (kurs beli
// 100) and PRD-002 ¥500 (kurs beli 100), kurs jual 130 → sell
// Rp130.000 + Rp65.000 = Rp195.000, modal Rp100.000 + Rp50.000 =
// Rp150.000, profit kurs Rp45.000, no shipping/ongkir → net profit
// Rp45.000. The invoice itself is overpaid (paid Rp200.000, due
// −Rp5.000 → LUNAS), which must stay consistent with invoiceTotals
// in the invoices slice.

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
import type { Buyer, InvoiceRef, Order } from "@/lib/orders/types";

const KJ = 130;
const KB = 125;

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

const buyers: Buyer[] = [
  {
    id: 4,
    name: "Pembeli A",
    city: "Jakarta",
    wa: "",
    note: "",
    custId: "CUST-UJI-001",
    createdDate: "2026-01-01",
    changeLog: [],
  },
];

const inv201: InvoiceRef = {
  id: 201,
  invNo: 201,
  buyerId: 4,
  buyerName: "Pembeli A",
  buyerCity: "Jakarta",
  kursJual: 130,
  ongkir: 0,
  ongkir2: 0,
  ongkir3: 0,
  manualPrice: null,
  diskon: 0,
  batch: "Batch Uji",
  month: "2026-03",
  date: "2026-03-25",
  note: "",
  orderIds: [7, 8],
};

const orders201 = [
  order({
    id: 7,
    code: "PRD-001",
    name: "Produk A",
    buyerId: 4,
    buyerName: "Pembeli A",
    buyerCity: "Jakarta",
    jpy: 1000,
    kursBeli: 100,
    weight: 300,
    status: "OTW ID",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "" }],
  }),
  order({
    id: 8,
    code: "PRD-002",
    name: "Produk B",
    buyerId: 4,
    buyerName: "Pembeli A",
    buyerCity: "Jakarta",
    jpy: 500,
    kursBeli: 100,
    weight: 200,
    status: "DELIVERED",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 50000, type: "LUNAS", date: "2026-03-28", note: "" }],
  }),
];
const ordersById = new Map(orders201.map((o) => [o.id, o]));

describe("profitOfInv (inline #INV201)", () => {
  it("sums sell/modal/profit-kurs and adds flat shipping + ongkir net", () => {
    const p = profitOfInv(inv201, orders201, KJ, KB);
    expect(p.tJPY).toBe(1500);
    expect(p.tSell).toBe(195000);
    expect(p.tModal).toBe(150000);
    expect(p.tPK).toBe(45000);
    expect(p.tExtra).toBe(0);
    expect(p.ongkirNet).toBe(0);
    expect(p.net).toBe(45000);
  });

  it("stays consistent with invoiceTotals for the same invoice", () => {
    const t = invoiceTotals(inv201, orders201, KJ);
    expect(t.subSell).toBe(195000);
    expect(t.grand).toBe(195000);
    expect(t.paid).toBe(200000);
    expect(t.due).toBe(-5000);
    expect(t.isLunas).toBe(true);
  });

  it("manualPrice replaces ongkir+ongkir2+ongkir3-diskon as ongkir net", () => {
    const inv: InvoiceRef = {
      ...inv201,
      manualPrice: 50000,
      ongkir: 10000,
      ongkir2: 2000,
      ongkir3: 3000,
      diskon: 4000,
    };
    const p = profitOfInv(inv, orders201, KJ, KB);
    expect(p.ongkirNet).toBe(50000);
    expect(p.net).toBe(45000 + 50000);
  });

  it("uses ongkir+ongkir2+ongkir3-diskon when no manual price", () => {
    const inv: InvoiceRef = { ...inv201, ongkir: 10000, ongkir2: 2000, ongkir3: 3000, diskon: 4000 };
    const p = profitOfInv(inv, orders201, KJ, KB);
    expect(p.ongkirNet).toBe(11000);
    expect(p.net).toBe(45000 + 11000);
  });

  it("counts Shipping JP-ID (extra) flat, not per qty", () => {
    const o = order({
      id: 99,
      code: "PRD-009",
      jpy: 1000,
      qty: 2,
      extraFeeJpy: 500,
      kursBeli: 125,
    });
    const p = profitOfInv(inv201, [o], KJ, KB);
    // sell 1000*130*2 = 260000; extra 500*130 = 65000 flat;
    // modal 1000*125*2 = 250000; tPK = 10000; net = 10000+65000.
    expect(p.tSell).toBe(260000);
    expect(p.tExtra).toBe(65000);
    expect(p.tPK).toBe(10000);
    expect(p.net).toBe(75000);
  });
});

describe("buildBatchMap / buildMonthlyAggregates (inline #INV201)", () => {
  it("groups the inline invoice under its batch with the same net", () => {
    const bm = buildBatchMap([inv201], ordersById, KJ, KB);
    expect(bm.batchKeys).toEqual(["Batch Uji"]);
    const bd = bm.byBatch["Batch Uji"];
    expect(bd.invs).toHaveLength(1);
    expect(bd.tJPY).toBe(1500);
    expect(bd.tPK).toBe(45000);
    expect(bd.tNet).toBe(45000);
    expect(bd.month).toBe("2026-03");
  });

  it("aggregates the batch into its month with a per-batch breakdown", () => {
    const bm = buildBatchMap([inv201], ordersById, KJ, KB);
    const byM = buildMonthlyAggregates(bm);
    expect(Object.keys(byM)).toEqual(["2026-03"]);
    expect(byM["2026-03"].tNet).toBe(45000);
    expect(byM["2026-03"].tJPY).toBe(1500);
    expect(byM["2026-03"].batches).toEqual([
      { key: "Batch Uji", net: 45000, invCount: 1 },
    ]);
    expect(byM["2026-03"].invs).toHaveLength(1);
  });

  it("exports one CSV row per item plus a TOTAL row with the batch net", () => {
    const bm = buildBatchMap([inv201], ordersById, KJ, KB);
    const csv = buildBatchCsv(bm.byBatch["Batch Uji"], ordersById, KJ, KB);
    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      "Invoice,Customer,Kode,Qty,Yen,Kurs Beli,Jual (Rp),Biaya Tambahan (Rp),Modal (Rp),Profit (Rp)",
    );
    // PRD-001: sell 130000, modal 100000, profit 30000; PRD-002: 65000/50000/15000.
    expect(csv).toContain('"#INV201","Pembeli A","PRD-001",1,1000,100,130000,0,100000,30000');
    expect(csv).toContain('"#INV201","Pembeli A","PRD-002",1,500,100,65000,0,50000,15000');
    expect(lines[lines.length - 1]).toBe('"TOTAL",,,,,,,,45000');
  });

  it("sorts batches by month desc, then key desc", () => {
    const older: InvoiceRef = { ...inv201, id: 202, invNo: 202, batch: "Batch Lama", month: "2026-01", orderIds: [] };
    const bm = buildBatchMap([older, inv201], ordersById, KJ, KB);
    expect(bm.batchKeys).toEqual(["Batch Uji", "Batch Lama"]);
  });
});

describe("buildOpsResult", () => {
  it("month mode: profit is omzet minus ops, no fee", () => {
    const r = buildOpsResult(defaultOps(), 45000, false);
    expect(r).toEqual({ totalOps: 0, profit: 45000, fee: 0, net: 45000 });
  });

  it("batch mode: 15% fee on the profit", () => {
    const r = buildOpsResult(defaultOps(), 45000, true);
    expect(r.fee).toBe(6750);
    expect(r.net).toBe(38250);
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
    const r = buildOpsResult(ops, 45000, false);
    expect(r.totalOps).toBe(25500);
    expect(r.profit).toBe(19500);
    expect(r.net).toBe(19500);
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

describe("mutation ledger (inline payments)", () => {
  it("merges item payments chronologically with masuk/keluar totals", () => {
    const l = buildMutationLedger(inv201, orders201, buyers);
    expect(l.entries).toHaveLength(2);
    expect(l.entries[0].type).toBe("DP");
    expect(l.entries[0].amount).toBe(150000);
    expect(l.entries[0].orderCode).toBe("PRD-001");
    expect(l.entries[0].customerName).toBe("Pembeli A");
    expect(l.entries[1].type).toBe("LUNAS");
    expect(l.entries[1].orderCode).toBe("PRD-002");
    expect(l.totalMasuk).toBe(200000);
    expect(l.totalKeluar).toBe(0);
  });

  it("global ledger is the same two entries for the inline invoice", () => {
    const g = buildGlobalMutationLedger([inv201], ordersById, buyers);
    expect(g.entries).toHaveLength(2);
    expect(g.totalMasuk).toBe(200000);
  });

  it("range bounds follow the old calendar rules", () => {
    const mar2026 = new Date(2026, 2, 25);
    expect(mutationRangeBounds("all", 0, mar2026)).toBeNull();
    const m = mutationRangeBounds("month", 0, mar2026);
    expect(m?.start).toEqual(new Date(2026, 2, 1));
    expect(m?.end).toEqual(new Date(2026, 3, 1));
    const prev = mutationRangeBounds("month", -1, mar2026);
    expect(prev?.start).toEqual(new Date(2026, 1, 1));
    const three = mutationRangeBounds("3months", 0, mar2026);
    expect(three?.start).toEqual(new Date(2026, 0, 1));
    expect(three?.end).toEqual(new Date(2026, 3, 1));
  });

  it("filters entries by the active range", () => {
    const g = buildGlobalMutationLedger([inv201], ordersById, buyers);
    const mar2026 = new Date(2026, 2, 25);
    expect(filterEntriesByRange(g.entries, "month", 0, mar2026)).toHaveLength(2);
    expect(filterEntriesByRange(g.entries, "month", -1, mar2026)).toHaveLength(0);
    expect(filterEntriesByRange(g.entries, "3months", 0, mar2026)).toHaveLength(2);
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
      ...inv201,
      id,
      invNo,
      orderIds: [],
      ongkirPayments: [
        { id: 0, amount: 100000, date: "2026-12-02", at: "2026-12-02T17:49:00", note: "", status: "COMPLETED" },
        { id: 1, amount: 50000, date: "2026-12-02", at: "2026-12-02T18:00:00", note: "", status: "COMPLETED" },
      ],
    });
    const g = buildGlobalMutationLedger([mkInv(152, 152), mkInv(161, 161)], ordersById, buyers);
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
    expect(formatMonthKey("2026-03")).toBe("Maret 2026");
    expect(mutationCsvFilename("all", 0)).toBe("mutasi-semua.csv");
    expect(mutationCsvFilename("3months", 0, new Date(2026, 11, 3))).toBe("mutasi-3bulan-2026-12.csv");
    const g = buildGlobalMutationLedger([inv201], ordersById, buyers);
    const csv = buildMutationCsv(g.entries);
    expect(csv.split("\n")[0]).toBe(
      "Customer,Invoice,Tanggal Input,Waktu Input,Waktu Pembayaran,Item,Tipe,Metode,Jumlah,Status,Catatan",
    );
    expect(csv).toContain("Pembeli A");
    expect(csv).toContain("150000");
  });
});
