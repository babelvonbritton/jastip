import { describe, expect, it } from "vitest";
import { initFormState } from "@/features/orders/OrderFormModal";
import type { Order } from "@/lib/orders/types";

function order(partial: Partial<Order> = {}): Order {
  return {
    id: 7,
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
    kursJualCustom: 140,
    kursBeli: 126,
    hargaBeli: 0,
    diskonModal: 0,
    extraFeeJpy: 0,
    extraFeeIdr: 0,
    extraFeeCurrency: "jpy",
    weight: 300,
    status: "OTW ID",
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

// Kurs rule: editing an order without touching the kurs fields must
// preserve its stored kurs, even after the Settings kurs changed.
describe("initFormState kurs prefill", () => {
  it("prefills the edit form with the order's stored kurs, not the current default", () => {
    const init = initFormState({ mode: "edit", order: order() }, [], { kursBeli: 150 });
    expect(init.kursBeli).toBe("126");
    expect(init.kursJualCustom).toBe("140");
  });

  it("falls back to the current default when the order has no stored kurs", () => {
    const init = initFormState(
      { mode: "edit", order: order({ kursBeli: 0, kursJualCustom: 0 }) },
      [],
      { kursBeli: 150 },
    );
    expect(init.kursBeli).toBe("150");
    expect(init.kursJualCustom).toBe("");
  });

  it("prefills a new order with the current Settings default", () => {
    const init = initFormState({ mode: "add" }, [], { kursBeli: 150 });
    expect(init.kursBeli).toBe("150");
    expect(init.kursJualCustom).toBe("");
  });
});
