// Pembeli helpers (old BuyerManager): list filter, alpha bar,
// counts, profile totals, change-log dates. Seed anchors: Sinta
// (id 4) owns B-401 (sell Rp156.000, paid Rp200.000) and B-402
// (sell Rp117.000, paid Rp200.000) → totalBelanja Rp273.000,
// totalDibayar Rp400.000, sisa −Rp127.000 (the #INV1 anchor).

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
import { SEED } from "@/lib/orders/seed";
import type { Buyer } from "@/lib/orders/types";

const KJ = 130;
const sinta = SEED.buyers.find((b) => b.id === 4)!;
const sintaOrders = SEED.orders.filter((o) => o.buyerId === 4);
const inv1 = SEED.invoice;

describe("filterBuyers", () => {
  it("matches name or custId, case-insensitive", () => {
    expect(filterBuyers(SEED.buyers, "sinta", "#").map((b) => b.name)).toEqual(["Sinta"]);
    expect(filterBuyers(SEED.buyers, "CUST-20250101-002", "#").map((b) => b.name)).toEqual(["Ayu"]);
    expect(filterBuyers(SEED.buyers, "cust-", "#")).toHaveLength(4);
    expect(filterBuyers(SEED.buyers, "zzz", "#")).toHaveLength(0);
  });

  it("filters by the first letter of the name; '#' means all", () => {
    expect(filterBuyers(SEED.buyers, "", "S").map((b) => b.name)).toEqual(["Sinta"]);
    expect(filterBuyers(SEED.buyers, "", "K").map((b) => b.name)).toEqual(["Kirana"]);
    expect(filterBuyers(SEED.buyers, "", "Z")).toHaveLength(0);
    expect(filterBuyers(SEED.buyers, "", "#")).toHaveLength(4);
  });

  it("sorts A-Z with localeCompare 'id'", () => {
    expect(filterBuyers(SEED.buyers, "", "#").map((b) => b.name)).toEqual([
      "Ayu",
      "Kirana",
      "Rina",
      "Sinta",
    ]);
  });
});

describe("alpha bar", () => {
  it("maps the first letter, '#' for digits and empty names", () => {
    expect(alphaLetterOf("Sinta")).toBe("S");
    expect(alphaLetterOf("  rina")).toBe("R");
    expect(alphaLetterOf("9lives")).toBe("#");
    expect(alphaLetterOf("")).toBe("#");
  });

  it("reports only the letters that have buyers", () => {
    const present = presentAlphaLetters(SEED.buyers);
    expect([...present].sort()).toEqual(["A", "K", "R", "S"]);
  });
});

describe("buyerCounts", () => {
  it("counts Sinta's orders and invoices from the full data", () => {
    expect(buyerCounts(SEED.orders, [inv1], sinta)).toEqual({ orders: 2, invoices: 1 });
  });

  it("counts Kirana's two orders and no invoice", () => {
    const kirana = SEED.buyers.find((b) => b.id === 1)!;
    expect(buyerCounts(SEED.orders, [inv1], kirana)).toEqual({ orders: 2, invoices: 0 });
  });

  it("falls back to buyerName when buyerId is null", () => {
    const orphan = { ...SEED.orders[6], id: 99, buyerId: null, buyerName: "Sinta" };
    const orders = [...SEED.orders, orphan];
    expect(buyerCounts(orders, [inv1], sinta).orders).toBe(3);
  });
});

describe("profileTotals", () => {
  it("matches the #INV1 seed anchor", () => {
    expect(profileTotals(sintaOrders, KJ)).toEqual({
      totalBelanja: 273000,
      totalDibayar: 400000,
      sisa: -127000,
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
    expect(firstOrderDate(sintaOrders)).toBe("2025-03-20");
    expect(firstOrderDate([])).toBeNull();
  });

  it("builds a wa.me link from digits only, null when empty", () => {
    expect(waLink("+62 812-3456-7890")).toBe("https://wa.me/6281234567890");
    expect(waLink("")).toBeNull();
  });
});
