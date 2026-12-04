// Invoice money math (v18.16.9 InvoiceManager + buildInvoicePreview +
// copyWA + copyUnpaidInvoices). The anchor #INV201 numbers are:
// PRD-001 ¥1000 x 100 = Rp100.000, PRD-002 ¥2000 x 100 = Rp200.000,
// subSell Rp300.000, paid Rp350.000 (DP 150rb + LUNAS 200rb) — the
// anchor invoice is overpaid, hence LUNAS with due -Rp50.000.

import { describe, expect, it } from "vitest";
import {
  buildPaymentLedger,
  buildUnpaidText,
  buildWaText,
  formatInvoiceDate,
  invoiceItemDue,
  invoiceTotals,
  isInvoiceSelesai,
  weightGroups,
} from "@/lib/invoices/totals";
import { DEFAULT_SETTINGS } from "@/lib/orders/types";
import type { InvoiceRef, Order } from "@/lib/orders/types";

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

function invoice(partial: Partial<InvoiceRef> = {}): InvoiceRef {
  return {
    id: 1,
    invNo: 201,
    buyerId: 1,
    buyerName: "Pembeli A",
    buyerCity: "Kota Uji",
    kursJual: 100,
    ongkir: 0,
    ongkir2: 0,
    ongkir3: 0,
    manualPrice: null,
    diskon: 0,
    batch: "Batch Uji",
    month: "2026-03",
    date: "2026-03-25",
    note: "Transfer ke BCA 123456789",
    orderIds: [7, 8],
    ...partial,
  };
}

const anchorOrders = [
  order({
    id: 7,
    code: "PRD-001",
    jpy: 1000,
    weight: 300,
    status: "OTW ID",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "DP via GoPay" }],
  }),
  order({
    id: 8,
    code: "PRD-002",
    jpy: 2000,
    weight: 200,
    status: "DELIVERED",
    date: "2026-03-20",
    invNo: 201,
    payments: [{ id: 1, amount: 200000, type: "LUNAS", date: "2026-03-28", note: "Lunas" }],
  }),
];

describe("invoiceTotals", () => {
  it("computes the anchor #INV201 totals (overpaid, hence LUNAS)", () => {
    const t = invoiceTotals(invoice(), anchorOrders, 100);
    expect(t.subSell).toBe(300000);
    expect(t.subShip).toBe(0);
    expect(t.sub).toBe(300000);
    expect(t.grand).toBe(300000);
    expect(t.paid).toBe(350000);
    expect(t.ongkirPaid).toBe(0);
    expect(t.totalPaid).toBe(350000);
    expect(t.due).toBe(-50000);
    expect(t.hasOngkir).toBe(false);
    expect(t.isLunas).toBe(true);
  });

  it("splits Total Barang and Total Shipping JP-ID without changing the math", () => {
    const orders = [
      order({ id: 1, jpy: 1000, extraFeeJpy: 100, qty: 2, payments: [] }),
    ];
    const t = invoiceTotals(invoice({ orderIds: [1] }), orders, 100);
    // sell = 1000 x 100 x 2 = 200.000; extra = 100 x 100 = 10.000 (flat, not x qty)
    expect(t.subSell).toBe(200000);
    expect(t.subShip).toBe(10000);
    expect(t.sub).toBe(210000);
    expect(t.grand).toBe(210000);
  });

  it("adds ongkir rows and subtracts diskon; manualPrice replaces them", () => {
    const base = invoice({ orderIds: [1], ongkir: 50000, ongkir2: 10000, ongkir3: 5000, diskon: 2000 });
    const orders = [order({ id: 1, jpy: 1000, payments: [] })];
    const t = invoiceTotals(base, orders, 100);
    expect(t.adj).toBe(63000);
    expect(t.grand).toBe(100000 + 63000);
    expect(t.ongkirTotal).toBe(65000);
    expect(t.hasOngkir).toBe(true);
    expect(t.ongkirLunas).toBe(false);

    const manual = invoiceTotals(invoice({ orderIds: [1], manualPrice: 100000, ongkir: 50000, diskon: 2000 }), orders, 100);
    expect(manual.adj).toBe(100000);
    expect(manual.grand).toBe(200000);
    expect(manual.ongkirTotal).toBe(100000);
  });

  it("tracks ongkir payments: sisa, lunas, and the combined due", () => {
    const inv = invoice({
      orderIds: [1],
      ongkir: 50000,
      ongkirPayments: [{ id: 1, amount: 30000, date: "2026-04-01", note: "", status: "COMPLETED", at: "" }],
    });
    const orders = [order({ id: 1, jpy: 1000, payments: [] })];
    const t = invoiceTotals(inv, orders, 100);
    expect(t.ongkirPaid).toBe(30000);
    expect(t.ongkirSisa).toBe(20000);
    expect(t.ongkirLunas).toBe(false);
    expect(t.due).toBe(100000 + 50000 - 30000);
    const paid = invoiceTotals(
      invoice({
        orderIds: [1],
        ongkir: 50000,
        ongkirPayments: [{ id: 1, amount: 50000, date: "2026-04-01", note: "", status: "COMPLETED", at: "" }],
      }),
      orders,
      100,
    );
    expect(paid.ongkirSisa).toBe(0);
    expect(paid.ongkirLunas).toBe(true);
  });

  it("isLunas needs a positive grand and due <= 0", () => {
    expect(invoiceTotals(invoice({ orderIds: [] }), [], 100).isLunas).toBe(false);
    const unpaid = invoiceTotals(invoice({ orderIds: [1] }), [order({ id: 1, jpy: 1000, payments: [] })], 100);
    expect(unpaid.isLunas).toBe(false);
  });
});

describe("invoiceItemDue", () => {
  it("is item price minus its payments, forced to 0 on a lunas invoice", () => {
    expect(invoiceItemDue(anchorOrders[0], 100, false)).toBe(100000 - 150000);
    expect(invoiceItemDue(anchorOrders[0], 100, true)).toBe(0);
  });
});

describe("isInvoiceSelesai", () => {
  it("needs every item DELIVERED/CANCELED and the invoice lunas", () => {
    expect(isInvoiceSelesai(invoice(), anchorOrders, 100)).toBe(false); // PRD-001 is OTW ID
    const done = anchorOrders.map((o) => ({ ...o, status: "DELIVERED" as const }));
    expect(isInvoiceSelesai(invoice(), done, 100)).toBe(true);
    const unpaidDone = done.map((o) => ({ ...o, payments: [] }));
    expect(isInvoiceSelesai(invoice(), unpaidDone, 100)).toBe(false);
  });

  // OTW HC (v0.12.0) is not terminal: even a fully-paid invoice whose
  // orders are all OTW HC is never marked done.
  it("OTW HC never marks an invoice done, even when fully paid", () => {
    const otwHc = anchorOrders.map((o) => ({ ...o, status: "OTW HC" as const }));
    expect(isInvoiceSelesai(invoice(), otwHc, 100)).toBe(false);
  });
});

describe("weightGroups", () => {
  it("groups by code prefix (A = A, O = Other), Lainnya last", () => {
    const groups = weightGroups([
      order({ id: 7, code: "A-1", weight: 300 }),
      order({ id: 8, code: "A-2", weight: 200 }),
      order({ id: 9, code: "O-9", weight: 100 }),
      order({ id: 10, code: "X-1", weight: 50 }),
      order({ id: 11, code: "NOPE", weight: 999 }),
    ]);
    expect(groups).toEqual([
      { key: "A", label: "A", grams: 500 },
      { key: "O", label: "Other", grams: 100 },
      { key: "X", label: "X", grams: 50 },
      { key: "__other__", label: "Lainnya", grams: 999 },
    ]);
  });

  it("returns no groups when nothing has weight", () => {
    expect(weightGroups([order({ id: 1 })])).toEqual([]);
  });
});

describe("formatInvoiceDate", () => {
  it('formats "2026-03-25" as "25 Maret 2026"', () => {
    expect(formatInvoiceDate("2026-03-25")).toBe("25 Maret 2026");
    expect(formatInvoiceDate("")).toBe("");
    expect(formatInvoiceDate("garbage")).toBe("garbage");
  });
});

describe("buildPaymentLedger", () => {
  it("merges order and ongkir payments, dropping REVERSED / REVERSAL", () => {
    const orders = [
      order({
        id: 7,
        code: "PRD-001",
        payments: [
          { id: 1, amount: 200000, type: "DP", date: "2026-03-22", note: "" },
          { id: 2, amount: -200000, type: "REVERSAL", date: "2026-03-23", note: "", status: "COMPLETED" },
        ],
      }),
    ];
    const inv = invoice({
      ongkirPayments: [{ id: 1, amount: 50000, date: "2026-03-24", note: "", status: "COMPLETED", at: "" }],
    });
    expect(buildPaymentLedger(inv, orders)).toEqual([
      { orderCode: "PRD-001", date: "2026-03-22", type: "DP", amount: 200000, source: "order" },
      { orderCode: "—", date: "2026-03-24", type: "ONGKIR", amount: 50000, source: "ongkir" },
    ]);
  });
});

describe("buildWaText", () => {
  it("matches the old copyWA text for the anchor invoice", () => {
    const txt = buildWaText(invoice(), anchorOrders, DEFAULT_SETTINGS, 100);
    expect(txt).toContain("*INVOICE *");
    expect(txt).toContain("No. #INV201 | Batch: Batch Uji");
    expect(txt).toContain("Customer: Pembeli A");
    expect(txt).toContain("1. PRD-001 — ¥1000 (Rp100.000)");
    expect(txt).toContain("2. PRD-002 — ¥2000 (Rp200.000)");
    expect(txt).toContain("Total: *Rp300.000*");
    expect(txt).toContain("Dibayar: Rp350.000");
    expect(txt).toContain("Sisa: *Rp0*");
    expect(txt).toContain("Catatan: Transfer ke BCA 123456789");
    expect(txt).toContain("WA:  · Terima kasih!");
  });

  it("shows the Shipping JP-ID split when items carry extra", () => {
    const orders = [order({ id: 1, code: "P-1", jpy: 1000, extraFeeJpy: 100, payments: [] })];
    const txt = buildWaText(invoice({ orderIds: [1], note: "" }), orders, DEFAULT_SETTINGS, 100);
    expect(txt).toContain("[+Shipping JP-ID Rp10.000]");
    expect(txt).toContain("Total Barang: Rp100.000");
    expect(txt).toContain("Total Shipping JP-ID: Rp10.000");
  });
});

describe("buildUnpaidText", () => {
  it("returns null when nothing is unpaid", () => {
    expect(buildUnpaidText([invoice()], anchorOrders, 100)).toBeNull();
  });

  it("groups unpaid invoices by batch, default batch last", () => {
    const orders = [order({ id: 1, code: "P-1", jpy: 1000, payments: [] })];
    const invA = invoice({ id: 1, invNo: 202, buyerName: "Pembeli A", batch: "Batch 2", orderIds: [1] });
    const invB = invoice({ id: 2, invNo: 201, buyerName: "Pembeli B", batch: "", orderIds: [1] });
    const txt = buildUnpaidText([invA, invB], orders, 100);
    expect(txt).toContain("Update tagihan belum lunas");
    expect(txt).toContain("• Total Invoice: 2");
    expect(txt).toContain("• Total kurang payment: Rp200.000");
    expect(txt).toContain("• Batch 2");
    expect(txt).toContain("1. Pembeli A 100.000");
    expect(txt).toContain("• Belum dikirim");
    expect(txt).toContain("2. Pembeli B 100.000");
    expect(txt!.indexOf("Batch 2")).toBeLessThan(txt!.indexOf("Belum dikirim"));
  });
});
