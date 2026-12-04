import { describe, expect, it } from "vitest";
import {
  isLunas,
  itemModal,
  itemSell,
  orderTotals,
  payValuesNeedSmall,
  recentCutoff,
  rp,
  staleBadge,
  todayLocal,
} from "@/lib/orders/money";
import type { Order } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 1,
    code: "B-401",
    name: "Toner Hada Labo",
    buyerId: 4,
    buyerName: "Sinta",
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
    status: "ORDERED",
    date: "2025-03-20",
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
    expect(itemSell(order({ jpy: 1200, qty: 2 }), 130)).toEqual({
      sell: 312000,
      extra: 0,
      qty: 2,
      unitSell: 156000,
    });
  });

  it("prefers the custom kurs jual over the default", () => {
    expect(itemSell(order({ jpy: 1200, kursJualCustom: 140 }), 130).unitSell).toBe(168000);
  });

  it("uses the IDR price as-is in IDR mode", () => {
    expect(itemSell(order({ currency: "idr", idr: 200000, jpy: 1200 }), 130).sell).toBe(200000);
  });

  it("keeps Shipping JP-ID flat — never multiplied by qty", () => {
    const r = itemSell(order({ jpy: 500, qty: 3, extraFeeJpy: 1000 }), 130);
    expect(r.sell).toBe(195000);
    expect(r.extra).toBe(130000);
  });

  it("converts the shipping fee in IDR mode as-is", () => {
    expect(
      itemSell(order({ extraFeeCurrency: "idr", extraFeeIdr: 50000 }), 130).extra,
    ).toBe(50000);
  });

  it("treats qty <= 0 as 1", () => {
    expect(itemSell(order({ qty: 0 }), 130).qty).toBe(1);
  });
});

describe("itemModal", () => {
  it("uses hargaBeli when set", () => {
    expect(itemModal(order({ hargaBeli: 100000, qty: 2 }), 125)).toBe(200000);
  });

  it("prefers the stored kurs beli over the default", () => {
    expect(itemModal(order({ jpy: 1200, kursBeli: 126 }), 150)).toBe(151200);
  });

  it("falls back to JPY x kurs beli", () => {
    expect(itemModal(order({ jpy: 1200, qty: 1, kursBeli: 0 }), 125)).toBe(150000);
  });

  it("applies the modal discount per unit and clamps it to 0-100", () => {
    expect(itemModal(order({ jpy: 1000, diskonModal: 10, kursBeli: 0 }), 100)).toBe(90000);
    expect(itemModal(order({ jpy: 1000, diskonModal: 150, kursBeli: 0 }), 100)).toBe(0);
    expect(itemModal(order({ jpy: 1000, diskonModal: -5, kursBeli: 0 }), 100)).toBe(100000);
  });
});

describe("orderTotals", () => {
  it("sums sell + shipping, subtracts payments, derives profit", () => {
    const t = orderTotals(
      order({
        jpy: 1200,
        extraFeeJpy: 500,
        kursBeli: 0,
        payments: [{ id: 1, amount: 100000, type: "DP", date: "2025-03-22", note: "" }],
      }),
      130,
      125,
    );
    expect(t.sell).toBe(156000);
    expect(t.extra).toBe(65000);
    expect(t.totalOwed).toBe(221000);
    expect(t.paid).toBe(100000);
    expect(t.due).toBe(121000);
    expect(t.modal).toBe(150000);
    expect(t.profitKurs).toBe(71000);
  });

  it("forces due to 0 when the parent invoice is fully lunas", () => {
    const t = orderTotals(order({ jpy: 1200 }), 130, 125, true);
    expect(t.due).toBe(0);
    expect(t.totalOwed).toBe(156000);
  });

  it("keeps an order's totals when the Settings kurs changes if it has its own kurs", () => {
    // Stored kursJualCustom 140 + kursBeli 126: the totals must be
    // identical at the old defaults (130/125) and the new ones (160/150).
    const o = order({ jpy: 1200, kursJualCustom: 140, kursBeli: 126 });
    const before = orderTotals(o, 130, 125);
    const after = orderTotals(o, 160, 150);
    expect(before).toEqual(after);
    expect(before.sell).toBe(168000);
    expect(before.modal).toBe(151200);
    expect(before.profitKurs).toBe(16800);
  });

  it("prices a not-yet-saved draft at the passed default (formation)", () => {
    // No stored kurs (kursJualCustom 0, kursBeli 0) is a draft being
    // formed: the passed kj/kb is the formation default. The store
    // stamps the kurs on save, so a persisted order never reaches
    // this branch — its stored kurs always wins (see the test above).
    const o = order({ jpy: 1200, kursJualCustom: 0, kursBeli: 0 });
    expect(orderTotals(o, 130, 125).sell).toBe(156000);
    expect(orderTotals(o, 130, 125).modal).toBe(150000);
    expect(orderTotals(o, 160, 150).sell).toBe(192000);
    expect(orderTotals(o, 160, 150).modal).toBe(180000);
  });
});

describe("isLunas", () => {
  it("is lunas only when the price is positive and fully paid", () => {
    expect(isLunas(order({ jpy: 0 }), 130)).toBe(false);
    expect(isLunas(order({ jpy: 1200, payments: [{ id: 1, amount: 156000, type: "LUNAS", date: "2025-03-28", note: "" }] }), 130)).toBe(true);
    expect(isLunas(order({ jpy: 1200, payments: [{ id: 1, amount: 100000, type: "DP", date: "2025-03-22", note: "" }] }), 130)).toBe(false);
  });
});

describe("formatting helpers", () => {
  it("rp rounds and formats id-ID", () => {
    expect(rp(156000)).toBe("Rp156.000");
    expect(rp(156000.6)).toBe("Rp156.001");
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
    expect(payValuesNeedSmall(["Rp156.000", "Rp200.000", "Rp0"])).toBe(false);
    // Exactly at the 12-char threshold: "Rp20.000.000" is 12 chars.
    expect(payValuesNeedSmall(["Rp20.000.000", "Rp0", "Rp20.000.000"])).toBe(true);
    expect(payValuesNeedSmall(["Rp100.000.000", "Rp0", "Rp100.000.000"])).toBe(true);
    // One long value anywhere in the row triggers the shrink.
    expect(payValuesNeedSmall(["Rp156.000", "Rp0", "Rp20.000.000"])).toBe(true);
    // 11 chars stays large.
    expect(payValuesNeedSmall(["Rp1.000.000", "Rp0", "Rp1.000.000"])).toBe(false);
  });
});
