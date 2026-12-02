// Rebuild a SaveOrderInput from a stored order, so a card-level action
// (clearing the order photo) can go through the same saveOrder path as
// the form instead of touching Dexie directly.
import type { OrdersStore, SaveOrderInput } from "@/lib/orders/store";
import type { Order } from "@/lib/orders/types";

export function orderToSaveInput(
  order: Order,
  overrides: Partial<SaveOrderInput> = {},
): SaveOrderInput {
  const paid = (order.payments ?? []).reduce((a, p) => a + p.amount, 0);
  return {
    editId: order.id,
    buyerId: order.buyerId,
    buyerPickerValue: order.buyerId != null ? String(order.buyerId) : "",
    buyerName: order.buyerName,
    buyerCity: order.buyerCity,
    code: order.code,
    priceCurrency: order.currency,
    priceInput: order.currency === "idr" ? order.idr : order.jpy,
    qty: order.qty,
    kursJualCustom: order.kursJualCustom,
    kursBeli: order.kursBeli,
    hargaBeliInput: order.hargaBeli,
    hargaBeliCurrency: "idr",
    diskonModal:
      typeof order.diskonModal === "number"
        ? order.diskonModal
        : parseFloat(String(order.diskonModal)) || 0,
    extraFeeCurrency: order.extraFeeCurrency,
    extraFeeInput:
      order.extraFeeCurrency === "idr" ? order.extraFeeIdr : order.extraFeeJpy,
    weight: order.weight,
    reseller: order.reseller ?? "",
    status: order.status,
    date: order.date,
    invNo: order.invNo,
    note: order.note,
    img: order.img,
    photoDeleted: false,
    dibayar: paid,
    prevPaid: paid,
    productId: order.productId,
    ...overrides,
  };
}

export type { OrdersStore };
