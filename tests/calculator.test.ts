// Calculator math (old OrderCalculator, v18.16.9): standard
// precedence, fund summary, per-order nominals via orderTotals.
// The seed #INV1 orders are the anchor: B-401 ¥1200 (kurs beli 126)
// and B-402 ¥900 (kurs beli 125), kurs jual 130 → totals Rp156.000
// and Rp117.000, paid Rp200.000 each, due Rp0 each (overpaid
// invoice, clamped like the old details()).

import { describe, expect, it } from "vitest";
import {
  calcExpression,
  calcFundSummary,
  calcResultNote,
  evaluateCalc,
  formatCalcResult,
  type CalcOperator,
} from "@/lib/calculator/evaluate";
import {
  calcOrderAmounts,
  calcOrderDetails,
  matchesCalcQuery,
  normalizeCalcOperators,
  sortCalcOrders,
} from "@/lib/calculator/orders";
import { SEED } from "@/lib/orders/seed";
import type { Order, Product } from "@/lib/orders/types";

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

describe("evaluateCalc", () => {
  it("returns the single value untouched", () => {
    expect(evaluateCalc([156000], [])).toEqual({ result: 156000 });
  });

  it("adds and subtracts left to right", () => {
    expect(evaluateCalc([100, 200, 50], ["+", "-"])).toEqual({ result: 250 });
  });

  it("does × and ÷ before + and −", () => {
    // 100 + 200×3 = 700, not 900.
    expect(evaluateCalc([100, 200, 3], ["+", "*"])).toEqual({ result: 700 });
    // 100÷4 + 2 = 27, not 100÷6.
    expect(evaluateCalc([100, 4, 2], ["/", "+"])).toEqual({ result: 27 });
    // 1000 − 200×50 = −9000.
    expect(evaluateCalc([1000, 200, 50], ["-", "*"])).toEqual({ result: -9000 });
  });

  it("refuses division by zero", () => {
    expect(evaluateCalc([100, 0], ["/"])).toEqual({
      error: "Tidak dapat membagi dengan nol.",
    });
  });

  it("divides to a fraction when it does not come out even", () => {
    const r = evaluateCalc([10, 3], ["/"]);
    expect(r).toHaveProperty("result");
    expect((r as { result: number }).result).toBeCloseTo(10 / 3, 10);
  });
});

describe("formatCalcResult / calcExpression", () => {
  it("formats Rp with a − prefix for negatives", () => {
    expect(formatCalcResult(156000)).toBe("Rp156.000");
    expect(formatCalcResult(0)).toBe("Rp0");
    expect(formatCalcResult(-5000)).toBe("−Rp5.000");
    expect(formatCalcResult(3333.333)).toBe("Rp3.333,33");
  });

  it("joins values with the display operators", () => {
    expect(calcExpression([156000, 117000], ["+"])).toBe("Rp156.000 + Rp117.000");
    expect(calcExpression([156000, 117000, 50000], ["+", "-"])).toBe(
      "Rp156.000 + Rp117.000 − Rp50.000",
    );
    expect(calcExpression([100, 3], ["*"])).toBe("Rp100 × Rp3");
    expect(calcExpression([100, 4], ["/"])).toBe("Rp100 ÷ Rp4");
  });
});

describe("calcFundSummary", () => {
  it("shows — when no fund is entered", () => {
    const s = calcFundSummary("", 273000);
    expect(s.fundLabel).toBe("—");
    expect(s.remainingLabel).toBe("—");
    expect(s.isNegative).toBe(false);
    expect(s.alert).toBeNull();
  });

  it("shows the remaining balance when the fund covers the total", () => {
    const s = calcFundSummary("400000", 273000);
    expect(s.fundLabel).toBe("Rp400.000");
    expect(s.remainingLabel).toBe("Rp127.000");
    expect(s.isNegative).toBe(false);
    expect(s.alert).toBeNull();
  });

  it("alerts when the fund is short", () => {
    const s = calcFundSummary("200000", 273000);
    expect(s.remainingLabel).toBe("−Rp73.000");
    expect(s.isNegative).toBe(true);
    expect(s.alert).toBe("Dana tidak cukup. Kekurangan Rp73.000.");
  });

  it("treats non-numeric or negative funds as empty", () => {
    expect(calcFundSummary("abc", 1000).fundLabel).toBe("—");
    expect(calcFundSummary("-5", 1000).fundLabel).toBe("—");
  });
});

describe("calcResultNote", () => {
  it("covers the empty, single and multi-item states", () => {
    expect(calcResultNote(0, "total")).toContain("diperbarui otomatis");
    expect(calcResultNote(1, "total")).toContain("Tambahkan pesanan lain");
    expect(calcResultNote(2, "total")).toBe("2 pesanan dihitung sebagai tagihan total.");
    expect(calcResultNote(2, "due")).toBe("2 pesanan dihitung sebagai sisa tagihan.");
  });
});

describe("calcOrderAmounts (seed orders)", () => {
  const o7 = SEED.orders.find((o) => o.id === 7)!;
  const o8 = SEED.orders.find((o) => o.id === 8)!;

  it("uses total owed in total mode", () => {
    expect(calcOrderAmounts(o7, KJ, KB, false, "total").amount).toBe(156000);
    expect(calcOrderAmounts(o8, KJ, KB, false, "total").amount).toBe(117000);
  });

  it("uses the remaining due in due mode, clamped at zero", () => {
    // Both seed orders are paid Rp200.000 against totals below that,
    // so due is Rp0 — never negative, like the old details().
    expect(calcOrderAmounts(o7, KJ, KB, false, "due")).toMatchObject({
      total: 156000,
      paid: 200000,
      due: 0,
      amount: 0,
    });
  });

  it("zeroes due for a lunas parent invoice", () => {
    const unpaid = order({ id: 99, jpy: 1000, payments: [{ id: 1, amount: 50000, type: "DP", date: "", note: "" }] });
    expect(calcOrderAmounts(unpaid, KJ, KB, false, "due").due).toBe(80000);
    expect(calcOrderAmounts(unpaid, KJ, KB, true, "due").due).toBe(0);
  });
});

describe("calcOrderDetails / matchesCalcQuery / sortCalcOrders", () => {
  const products = new Map<number, Product>([
    [
      5,
      {
        id: 5,
        code: "P-5",
        name: "Tas Kulit",
        currency: "jpy",
        jpy: 0,
        idr: 0,
        hargaBeli: 0,
        kursBeli: 0,
        weight: 0,
        note: "",
        img: "",
      },
    ],
  ]);

  it("falls back from order name to product name to code", () => {
    expect(calcOrderDetails(order({ id: 1, name: "Jaket" }), products).name).toBe("Jaket");
    expect(calcOrderDetails(order({ id: 1, productId: 5 }), products).name).toBe("Tas Kulit");
    expect(calcOrderDetails(order({ id: 1, code: "B-1" }), products).name).toBe("B-1");
    expect(calcOrderDetails(order({ id: 1 }), products).name).toBe("Pesanan #1");
    expect(calcOrderDetails(order({ id: 1 }), products).customer).toBe(
      "Customer belum ditentukan",
    );
    expect(calcOrderDetails(order({ id: 1, status: "OTW ID" }), products).status).toBe("OTW ID");
  });

  it("matches name, code, customer, city, status, id and note", () => {
    const o = order({
      id: 7,
      code: "B-401",
      name: "Boneka",
      buyerName: "Sinta",
      buyerCity: "Surabaya",
      status: "OTW ID",
      note: "titip cepat",
    });
    const d = calcOrderDetails(o, products);
    for (const q of ["boneka", "B-401", "sinta", "surabaya", "otw", "7", "cepat"]) {
      expect(matchesCalcQuery(o, d, q)).toBe(true);
    }
    expect(matchesCalcQuery(o, d, "bandung")).toBe(false);
    expect(matchesCalcQuery(o, d, "")).toBe(true);
  });

  it("sorts newest date first, then highest id", () => {
    const sorted = sortCalcOrders([
      order({ id: 1, date: "2025-01-01" }),
      order({ id: 3, date: "2025-03-01" }),
      order({ id: 2, date: "2025-03-01" }),
    ]);
    expect(sorted.map((o) => o.id)).toEqual([3, 2, 1]);
  });
});

describe("normalizeCalcOperators", () => {
  it("pads missing slots with + and trims extras", () => {
    const ops: CalcOperator[] = [];
    expect(normalizeCalcOperators(ops, 1)).toEqual([]);
    expect(normalizeCalcOperators(ops, 3)).toEqual(["+", "+"]);
    expect(normalizeCalcOperators(["*", "-", "+"], 2)).toEqual(["*"]);
    expect(normalizeCalcOperators(["*"], 3)).toEqual(["*", "+"]);
  });
});
