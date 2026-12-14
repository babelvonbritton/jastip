import { describe, expect, it } from "vitest";
import {
  isLunas,
  itemModal,
  itemModalYen,
  itemSell,
  orderTotals,
  payValuesNeedSmall,
  recentCutoff,
  rp,
  staleBadge,
  todayLocal,
  yen,
} from "@/lib/orders/money";
import type { Order } from "@/lib/orders/types";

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
    kursBeli: 100,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 100,
    status: "ORDERED",
    date: "2026-03-20",
    note: "",
    invNo: null,
    batch: null,
    payments: [],
    statusLog: [],
    img: "",
    ...partial,
  };
}

describe("itemSell", () => {
  it("multiplies the JPY unit price by qty at the default kurs", () => {
    expect(itemSell(order({ jpy: 1000, qty: 2 }), 100)).toEqual({
      sell: 200000,
      extra: 0,
      qty: 2,
      unitSell: 100000,
    });
  });

  it("prefers the custom kurs jual over the default", () => {
    expect(itemSell(order({ jpy: 1000, kursJualCustom: 120 }), 100).unitSell).toBe(120000);
  });

  it("uses the IDR price as-is in IDR mode", () => {
    expect(itemSell(order({ currency: "idr", idr: 200000, jpy: 1000 }), 100).sell).toBe(200000);
  });

  it("keeps Shipping JP-ID flat — never multiplied by qty", () => {
    const r = itemSell(order({ jpy: 500, qty: 3, extraFeeJpy: 1000 }), 100);
    expect(r.sell).toBe(150000);
    expect(r.extra).toBe(100000);
  });

  it("converts the shipping fee in IDR mode as-is", () => {
    expect(
      itemSell(order({ extraFeeCurrency: "idr", extraFeeIdr: 50000 }), 100).extra,
    ).toBe(50000);
  });

  it("treats qty <= 0 as 1", () => {
    expect(itemSell(order({ qty: 0 }), 100).qty).toBe(1);
  });
});

describe("itemModal", () => {
  it("uses hargaBeli when set", () => {
    expect(itemModal(order({ hargaBeli: 100000, qty: 2 }), 100)).toBe(200000);
  });

  it("prefers the stored kurs beli over the default", () => {
    expect(itemModal(order({ jpy: 1000, kursBeli: 100 }), 150)).toBe(100000);
  });

  it("falls back to JPY x kurs beli", () => {
    expect(itemModal(order({ jpy: 1000, qty: 1, kursBeli: 0 }), 125)).toBe(125000);
  });

  it("applies the modal discount per unit and clamps it to 0-100", () => {
    expect(itemModal(order({ jpy: 1000, diskonModal: 10, kursBeli: 0 }), 100)).toBe(90000);
    expect(itemModal(order({ jpy: 1000, diskonModal: 150, kursBeli: 0 }), 100)).toBe(0);
    expect(itemModal(order({ jpy: 1000, diskonModal: -5, kursBeli: 0 }), 100)).toBe(100000);
  });
});

describe("itemModalYen (v1.4.0)", () => {
  it("uses the JPY price as the base, times qty", () => {
    expect(itemModalYen(order({ jpy: 1000, qty: 1 }), 125)).toBe(1000);
    expect(itemModalYen(order({ jpy: 500, qty: 2 }), 125)).toBe(1000);
  });

  it("applies the modal discount per unit, mirroring itemModal", () => {
    // ¥500 x2 with 10% diskon modal = ¥900 (the 18.21 print case).
    expect(itemModalYen(order({ jpy: 500, qty: 2, diskonModal: 10 }), 125)).toBe(900);
    expect(itemModalYen(order({ jpy: 1000, diskonModal: 150 }), 125)).toBe(0);
    expect(itemModalYen(order({ jpy: 1000, diskonModal: -5 }), 125)).toBe(1000);
  });

  it("converts an Rp-only order back at kurs beli", () => {
    // hargaBeli Rp250.000 at kurs beli 125 = ¥2.000.
    expect(itemModalYen(order({ jpy: 0, hargaBeli: 250000, kursBeli: 125 }), 100)).toBe(2000);
    // Stored kurs beli wins over the passed default, like itemModal.
    expect(itemModalYen(order({ jpy: 0, hargaBeli: 250000, kursBeli: 0 }), 125)).toBe(2000);
  });

  it("defaults qty to 1 when not positive", () => {
    expect(itemModalYen(order({ jpy: 900, qty: 0 }), 125)).toBe(900);
  });

  it("formats Yen with id-ID grouping", () => {
    expect(yen(4800)).toBe("¥4.800");
    expect(yen(900)).toBe("¥900");
  });
});

describe("orderTotals", () => {
  it("sums sell + shipping, subtracts payments, derives profit", () => {
    const t = orderTotals(
      order({
        jpy: 1000,
        extraFeeJpy: 500,
        kursBeli: 0,
        payments: [{ id: 1, amount: 100000, type: "DP", date: "2026-03-22", note: "" }],
      }),
      100,
      100,
    );
    expect(t.sell).toBe(100000);
    expect(t.extra).toBe(50000);
    expect(t.totalOwed).toBe(150000);
    expect(t.paid).toBe(100000);
    expect(t.due).toBe(50000);
    expect(t.modal).toBe(100000);
    expect(t.profitKurs).toBe(50000);
  });

  it("forces due to 0 when the parent invoice is fully lunas", () => {
    const t = orderTotals(order({ jpy: 1000 }), 100, 100, true);
    expect(t.due).toBe(0);
    expect(t.totalOwed).toBe(100000);
  });

  it("keeps an order's totals when the Settings kurs changes if it has its own kurs", () => {
    // Stored kursJualCustom 120 + kursBeli 100: the totals must be
    // identical at the old defaults (100/90) and the new ones (160/150).
    const o = order({ jpy: 1000, kursJualCustom: 120, kursBeli: 100 });
    const before = orderTotals(o, 100, 90);
    const after = orderTotals(o, 160, 150);
    expect(before).toEqual(after);
    expect(before.sell).toBe(120000);
    expect(before.modal).toBe(100000);
    expect(before.profitKurs).toBe(20000);
  });

  it("prices a not-yet-saved draft at the passed default (formation)", () => {
    // No stored kurs (kursJualCustom 0, kursBeli 0) is a draft being
    // formed: the passed kj/kb is the formation default. The store
    // stamps the kurs on save, so a persisted order never reaches
    // this branch — its stored kurs always wins (see the test above).
    const o = order({ jpy: 1000, kursJualCustom: 0, kursBeli: 0 });
    expect(orderTotals(o, 100, 100).sell).toBe(100000);
    expect(orderTotals(o, 100, 100).modal).toBe(100000);
    expect(orderTotals(o, 160, 150).sell).toBe(160000);
    expect(orderTotals(o, 160, 150).modal).toBe(150000);
  });
});

describe("isLunas", () => {
  it("is lunas only when the price is positive and fully paid", () => {
    expect(isLunas(order({ jpy: 0 }), 100)).toBe(false);
    expect(isLunas(order({ jpy: 1000, payments: [{ id: 1, amount: 100000, type: "LUNAS", date: "2026-03-28", note: "" }] }), 100)).toBe(true);
    expect(isLunas(order({ jpy: 1000, payments: [{ id: 1, amount: 50000, type: "DP", date: "2026-03-22", note: "" }] }), 100)).toBe(false);
  });
});

describe("formatting helpers", () => {
  it("rp rounds and formats id-ID", () => {
    expect(rp(100000)).toBe("Rp100.000");
    expect(rp(100000.6)).toBe("Rp100.001");
  });

  it("todayLocal and recentCutoff use local dates", () => {
    expect(todayLocal(new Date(2026, 11, 3))).toBe("2026-12-03");
    expect(recentCutoff(6, new Date(2026, 11, 3))).toBe("2026-06-03");
  });

  it("staleBadge counts hours, then days, then months", () => {
    const now = new Date("2026-12-03T12:00:00");
    expect(staleBadge("2026-12-03", now)).toBe("12j");
    expect(staleBadge("2026-12-01", now)).toBe("2h");
    expect(staleBadge("2026-10-01", now)).toBe("2b");
    expect(staleBadge("", now)).toBeNull();
  });

  it("payValuesNeedSmall shrinks the whole row when any value is long", () => {
    expect(payValuesNeedSmall(["Rp100.000", "Rp200.000", "Rp0"])).toBe(false);
    // Exactly at the 12-char threshold: "Rp20.000.000" is 12 chars.
    expect(payValuesNeedSmall(["Rp20.000.000", "Rp0", "Rp20.000.000"])).toBe(true);
    expect(payValuesNeedSmall(["Rp100.000.000", "Rp0", "Rp100.000.000"])).toBe(true);
    // One long value anywhere in the row triggers the shrink.
    expect(payValuesNeedSmall(["Rp100.000", "Rp0", "Rp20.000.000"])).toBe(true);
    // 11 chars stays large.
    expect(payValuesNeedSmall(["Rp1.000.000", "Rp0", "Rp1.000.000"])).toBe(false);
  });
});
