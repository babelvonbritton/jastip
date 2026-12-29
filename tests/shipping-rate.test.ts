import { describe, expect, it } from "vitest";
import { initFormState } from "@/features/orders/OrderFormModal";
import { formatRate, rateFromShipping, shippingFromRate } from "@/lib/orders/shipping";
import type { Order } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 7,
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
    kursJualCustom: 120,
    kursBeli: 100,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 300,
    status: "OTW ID",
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

describe("shipping per gram", () => {
  it("calculates shipping in yen and rupiah rates alike", () => {
    expect(shippingFromRate(300, 2)).toBe(600);
    expect(shippingFromRate(300, 250)).toBe(75000);
    expect(shippingFromRate(0, 250)).toBe(0);
    expect(shippingFromRate(300, 0)).toBe(0);
  });

  it("back-calculates the rate from a manual shipping edit", () => {
    expect(rateFromShipping(600, 300)).toBe(2);
    expect(formatRate(rateFromShipping(1000, 300))).toBe("3.33");
    expect(rateFromShipping(600, 0)).toBe(0);
  });

  it("prefills a new order form with the template rate in rupiah", () => {
    const init = initFormState({ mode: "add" }, [], { kursBeli: 150 });
    expect(init.shippingRateInput).toBe("250");
    expect(init.shippingRateCurrency).toBe("idr");
    expect(init.extraFeeCurrency).toBe("idr");
    expect(init.extraFeeInput).toBe("");
    expect(shippingFromRate(300, parseFloat(init.shippingRateInput))).toBe(75000);
  });

  it("derives the rate display for a legacy order without a stored rate", () => {
    const init = initFormState(
      { mode: "edit", order: order({ extraFeeJpy: 600 }) },
      [],
      { kursBeli: 150 },
    );
    expect(init.shippingRateInput).toBe("2");
    expect(init.shippingRateCurrency).toBe("jpy");
    expect(init.extraFeeInput).toBe("600");
  });

  it("prefers the stored rate and its currency", () => {
    const init = initFormState(
      {
        mode: "edit",
        order: order({
          extraFeeIdr: 75000,
          extraFeeCurrency: "idr",
          shippingRatePerGram: 250,
          shippingRateCurrency: "idr",
        }),
      },
      [],
      { kursBeli: 150 },
    );
    expect(init.shippingRateInput).toBe("250");
    expect(init.shippingRateCurrency).toBe("idr");
  });
});
