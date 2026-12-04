// Pembeli helpers (old BuyerManager): list filter, alpha bar,
// counts, profile totals, change-log dates. All values below are
// minimal inline fixtures — no demo data. The profile anchor:
// Pembeli D owns two orders (sell Rp130.000, paid Rp150.000; sell
// Rp65.000, paid Rp50.000) → totalBelanja Rp195.000,
// totalDibayar Rp200.000, sisa −Rp5.000.

import { describe, expect, it } from "vitest";
import {
  alphaLetterOf,
  buyerCounts,
  filterBuyers,
  firstOrderDate,
  formatChangeLogDate,
  presentAlphaLetters,
  profileTotals,
  waLink,
} from "@/features/buyers/buyers";
import type { Buyer, InvoiceRef, Order } from "@/lib/orders/types";

const KJ = 130;

function buyer(partial: Partial<Buyer> & { id: number }): Buyer {
  return {
    name: "",
    city: "",
    wa: "",
    note: "",
    custId: "",
    createdDate: "2026-01-01",
    changeLog: [],
    ...partial,
  };
}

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

const buyers = [
  buyer({ id: 1, name: "Pembeli A", city: "Jakarta", custId: "CUST-UJI-001" }),
  buyer({ id: 2, name: "Pembeli B", city: "Bandung", custId: "CUST-UJI-002" }),
  buyer({ id: 3, name: "Pembeli C", city: "Surabaya", custId: "CUST-UJI-003" }),
  buyer({ id: 4, name: "Pembeli D", city: "Medan", custId: "CUST-UJI-004" }),
];
const buyerD = buyers[3];
const buyerDOrders = [
  order({
    id: 7,
    code: "PRD-001",
    buyerId: 4,
    buyerName: "Pembeli D",
    buyerCity: "Medan",
    jpy: 1000,
    kursBeli: 100,
    date: "2026-03-20",
    payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "" }],
  }),
  order({
    id: 8,
    code: "PRD-002",
    buyerId: 4,
    buyerName: "Pembeli D",
    buyerCity: "Medan",
    jpy: 500,
    kursBeli: 100,
    date: "2026-03-20",
    payments: [{ id: 1, amount: 50000, type: "LUNAS", date: "2026-03-28", note: "" }],
  }),
];
const inv201: InvoiceRef = {
  id: 201,
  invNo: 201,
  buyerId: 4,
  buyerName: "Pembeli D",
  buyerCity: "Medan",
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

describe("filterBuyers", () => {
  it("matches name or custId, case-insensitive", () => {
    expect(filterBuyers(buyers, "pembeli d", "#").map((b) => b.name)).toEqual(["Pembeli D"]);
    expect(filterBuyers(buyers, "CUST-UJI-002", "#").map((b) => b.name)).toEqual(["Pembeli B"]);
    expect(filterBuyers(buyers, "cust-uji", "#")).toHaveLength(4);
    expect(filterBuyers(buyers, "zzz", "#")).toHaveLength(0);
  });

  it("filters by the first letter of the name; '#' means all", () => {
    expect(filterBuyers(buyers, "", "P").map((b) => b.name)).toEqual([
      "Pembeli A",
      "Pembeli B",
      "Pembeli C",
      "Pembeli D",
    ]);
    expect(filterBuyers(buyers, "", "Z")).toHaveLength(0);
    expect(filterBuyers(buyers, "", "#")).toHaveLength(4);
  });

  it("sorts A-Z with localeCompare 'id'", () => {
    expect(filterBuyers(buyers, "", "#").map((b) => b.name)).toEqual([
      "Pembeli A",
      "Pembeli B",
      "Pembeli C",
      "Pembeli D",
    ]);
  });
});

describe("alpha bar", () => {
  it("maps the first letter, '#' for digits and empty names", () => {
    expect(alphaLetterOf("Andi")).toBe("A");
    expect(alphaLetterOf("  budi")).toBe("B");
    expect(alphaLetterOf("9lives")).toBe("#");
    expect(alphaLetterOf("")).toBe("#");
  });

  it("reports only the letters that have buyers", () => {
    const present = presentAlphaLetters(buyers);
    expect([...present].sort()).toEqual(["P"]);
  });
});

describe("buyerCounts", () => {
  it("counts Pembeli D's orders and invoices from the full data", () => {
    expect(buyerCounts([...buyerDOrders], [inv201], buyerD)).toEqual({ orders: 2, invoices: 1 });
  });

  it("counts Pembeli A's two orders and no invoice", () => {
    const buyerAOrders = [
      order({ id: 1, buyerId: 1, buyerName: "Pembeli A" }),
      order({ id: 2, buyerId: 1, buyerName: "Pembeli A" }),
    ];
    expect(buyerCounts(buyerAOrders, [inv201], buyers[0])).toEqual({ orders: 2, invoices: 0 });
  });

  it("falls back to buyerName when buyerId is null", () => {
    const orphan = { ...buyerDOrders[0], id: 99, buyerId: null, buyerName: "Pembeli D" };
    const orders = [...buyerDOrders, orphan];
    expect(buyerCounts(orders, [inv201], buyerD).orders).toBe(3);
  });
});

describe("profileTotals", () => {
  it("matches the inline fixture anchor", () => {
    expect(profileTotals(buyerDOrders, KJ)).toEqual({
      totalBelanja: 195000,
      totalDibayar: 200000,
      sisa: -5000,
    });
  });

  it("is zero for a buyer with no orders", () => {
    expect(profileTotals([], KJ)).toEqual({ totalBelanja: 0, totalDibayar: 0, sisa: 0 });
  });
});

describe("formatChangeLogDate", () => {
  it("renders 'dd Mon yy HH.mm' in id-ID (dot separator, like the old app)", () => {
    // Local components, so the expectation holds in any timezone.
    const local = new Date(2026, 11, 3, 10, 48);
    expect(formatChangeLogDate(local.toISOString())).toBe("03 Des 26 10.48");
  });

  it("passes an invalid date through", () => {
    expect(formatChangeLogDate("bukan-tanggal")).toBe("bukan-tanggal");
  });
});

describe("firstOrderDate / waLink", () => {
  it("returns the earliest order date, null when none", () => {
    expect(firstOrderDate(buyerDOrders)).toBe("2026-03-20");
    expect(firstOrderDate([])).toBeNull();
  });

  it("builds a wa.me link from digits only, null when empty", () => {
    expect(waLink("+62 812-3456-7890")).toBe("https://wa.me/6281234567890");
    expect(waLink("")).toBeNull();
  });
});
