// Calculator math (old OrderCalculator, v18.16.9): standard
// precedence, fund summary, per-order nominals via orderTotals.
// All values below are minimal inline fixtures — no demo data.
// The anchor orders: ¥1000 (kurs beli 100) and ¥500 (kurs beli 100),
// kurs jual 130 → totals Rp130.000 and Rp65.000; the first is
// overpaid (paid Rp150.000, due Rp0 clamped like the old details()).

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

// Inline anchor orders: ¥1000 → Rp130.000 (paid Rp150.000, overpaid),
// ¥500 → Rp65.000 (paid Rp20.000, due Rp45.000).
const oA = order({
  id: 7,
  code: "PRD-001",
  buyerName: "Pembeli A",
  jpy: 1000,
  kursBeli: 100,
  date: "2026-03-20",
  payments: [{ id: 1, amount: 150000, type: "DP", date: "2026-03-22", note: "" }],
});
const oB = order({
  id: 8,
  code: "PRD-002",
  buyerName: "Pembeli A",
  jpy: 500,
  kursBeli: 100,
  date: "2026-03-20",
  payments: [{ id: 1, amount: 20000, type: "DP", date: "2026-03-22", note: "" }],
});

describe("evaluateCalc", () => {
  it("returns the single value untouched", () => {
    expect(evaluateCalc([150000], [])).toEqual({ result: 150000 });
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
    expect(formatCalcResult(150000)).toBe("Rp150.000");
    expect(formatCalcResult(0)).toBe("Rp0");
    expect(formatCalcResult(-5000)).toBe("−Rp5.000");
    expect(formatCalcResult(3333.333)).toBe("Rp3.333,33");
  });

  it("joins values with the display operators", () => {
    expect(calcExpression([150000, 100000], ["+"])).toBe("Rp150.000 + Rp100.000");
    expect(calcExpression([150000, 100000, 50000], ["+", "-"])).toBe(
      "Rp150.000 + Rp100.000 − Rp50.000",
    );
    expect(calcExpression([100, 3], ["*"])).toBe("Rp100 × Rp3");
    expect(calcExpression([100, 4], ["/"])).toBe("Rp100 ÷ Rp4");
  });
});

describe("calcFundSummary", () => {
  it("shows — when no fund is entered", () => {
    const s = calcFundSummary("", 195000);
    expect(s.fundLabel).toBe("—");
    expect(s.remainingLabel).toBe("—");
    expect(s.isNegative).toBe(false);
    expect(s.alert).toBeNull();
  });

  it("shows the remaining balance when the fund covers the total", () => {
    const s = calcFundSummary("300000", 195000);
    expect(s.fundLabel).toBe("Rp300.000");
    expect(s.remainingLabel).toBe("Rp105.000");
    expect(s.isNegative).toBe(false);
    expect(s.alert).toBeNull();
  });

  it("alerts when the fund is short", () => {
    const s = calcFundSummary("100000", 195000);
    expect(s.remainingLabel).toBe("−Rp95.000");
    expect(s.isNegative).toBe(true);
    expect(s.alert).toBe("Dana tidak cukup. Kekurangan Rp95.000.");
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

describe("calcOrderAmounts (inline anchor orders)", () => {
  it("uses total owed in total mode", () => {
    expect(calcOrderAmounts(oA, KJ, KB, false, "total").amount).toBe(130000);
    expect(calcOrderAmounts(oB, KJ, KB, false, "total").amount).toBe(65000);
  });

  it("uses the remaining due in due mode, clamped at zero", () => {
    // oA is paid Rp150.000 against a Rp130.000 total, so due is Rp0
    // — never negative, like the old details().
    expect(calcOrderAmounts(oA, KJ, KB, false, "due")).toMatchObject({
      total: 130000,
      paid: 150000,
      due: 0,
      amount: 0,
    });
    expect(calcOrderAmounts(oB, KJ, KB, false, "due")).toMatchObject({
      total: 65000,
      paid: 20000,
      due: 45000,
      amount: 45000,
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
        code: "PRD-005",
        name: "Produk E",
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
    expect(calcOrderDetails(order({ id: 1, productId: 5 }), products).name).toBe("Produk E");
    expect(calcOrderDetails(order({ id: 1, code: "PRD-001" }), products).name).toBe("PRD-001");
    expect(calcOrderDetails(order({ id: 1 }), products).name).toBe("Pesanan #1");
    expect(calcOrderDetails(order({ id: 1 }), products).customer).toBe(
      "Customer belum ditentukan",
    );
    expect(calcOrderDetails(order({ id: 1, status: "OTW ID" }), products).status).toBe("OTW ID");
  });

  it("matches name, code, customer, city, status, id and note", () => {
    const o = order({
      id: 7,
      code: "PRD-001",
      name: "Produk A",
      buyerName: "Pembeli A",
      buyerCity: "Jakarta",
      status: "OTW ID",
      note: "titip cepat",
    });
    const d = calcOrderDetails(o, products);
    for (const q of ["produk a", "PRD-001", "pembeli a", "jakarta", "otw", "7", "cepat"]) {
      expect(matchesCalcQuery(o, d, q)).toBe(true);
    }
    expect(matchesCalcQuery(o, d, "bandung")).toBe(false);
    expect(matchesCalcQuery(o, d, "")).toBe(true);
  });

  it("sorts newest date first, then highest id", () => {
    const sorted = sortCalcOrders([
      order({ id: 1, date: "2026-01-01" }),
      order({ id: 3, date: "2026-03-01" }),
      order({ id: 2, date: "2026-03-01" }),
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
