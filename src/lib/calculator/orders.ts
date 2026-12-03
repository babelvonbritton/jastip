// Per-order facts for the calculator, ported from the old
// OrderCalculator.details() (v18.16.9). The nominals reuse the
// existing money math (orderTotals) — nothing is re-derived here.

import { orderTotals } from "@/lib/orders/money";
import { STATUS_LABELS, type Order, type Product } from "@/lib/orders/types";
import type { CalcOperator } from "./evaluate";

export type CalcMode = "total" | "due";

// Per-order nominal: total owed in "total" mode, remaining due in
// "due" mode. The old details() rule that due never goes below zero
// (an overpaid order still owes Rp0 here) is applied on top of
// orderTotals, which already zeroes due for a lunas parent invoice.
export interface CalcOrderAmounts {
  total: number;
  due: number;
  paid: number;
  amount: number;
}

export function calcOrderAmounts(
  order: Order,
  kj: number,
  kb: number,
  invoiceLunas: boolean,
  mode: CalcMode,
): CalcOrderAmounts {
  // The per-order stored kurs beli wins over the default, like every
  // other orderTotals call site (OrderCard, PaymentModal, csv, profit).
  const t = orderTotals(order, kj, order.kursBeli || kb, invoiceLunas);
  const due = Math.max(0, t.due);
  return { total: t.totalOwed, due, paid: t.paid, amount: mode === "due" ? due : t.totalOwed };
}

export interface CalcOrderDetails {
  id: number;
  name: string;
  code: string;
  customer: string;
  city: string;
  status: string;
  date: string;
}

// Display facts for one order in the picker/canvas: name falls back
// to the product, then the code; customer falls back to "Customer
// belum ditentukan".
export function calcOrderDetails(
  order: Order,
  productsById: Map<number, Product>,
): CalcOrderDetails {
  const product = order.productId != null ? productsById.get(order.productId) : undefined;
  return {
    id: order.id,
    name: order.name || product?.name || order.code || `Pesanan #${order.id}`,
    code: order.code || product?.code || "",
    customer: order.buyerName || "Customer belum ditentukan",
    city: order.buyerCity || "",
    status: STATUS_LABELS[order.status] || order.status || "",
    date: order.date || "",
  };
}

// Picker sort: newest date first, then highest id — the old
// renderPicker order.
export function sortCalcOrders(orders: Order[]): Order[] {
  return orders
    .slice()
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.id || 0) - (a.id || 0));
}

// Picker search: name, code, customer, city, status, id, note.
export function matchesCalcQuery(
  order: Order,
  details: CalcOrderDetails,
  query: string,
): boolean {
  const q = query.trim().toLocaleLowerCase("id-ID");
  if (!q) return true;
  return [details.name, details.code, details.customer, details.city, details.status, order.id, order.note]
    .join(" ")
    .toLocaleLowerCase("id-ID")
    .includes(q);
}

// Keep the operators array in step with the canvas: one operator
// between neighbouring items, "+" for any missing slot — the old
// renderCanvas rule.
export function normalizeCalcOperators(
  operators: CalcOperator[],
  itemCount: number,
): CalcOperator[] {
  const want = Math.max(0, itemCount - 1);
  const next = operators.slice(0, want);
  while (next.length < want) next.push("+");
  return next;
}
