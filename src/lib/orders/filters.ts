// Orders list filtering, search and sort — the old renderOrders pipeline
// (v18.16.9), as pure functions so the list behavior is unit-testable.

import type { Buyer, InvoiceRef, Order, PayFilter, StatusFilter } from "./types";
import { STATUSES, type OrderStatus } from "./types";
import { isLunas, itemSell } from "./money";

export const PAGE_SIZE = 20;

export interface AdvancedFilters {
  product: string;
  buyer: string;
  city: string;
}

export const EMPTY_ADVANCED: AdvancedFilters = { product: "", buyer: "", city: "" };

export function countActiveAdvanced(f: AdvancedFilters): number {
  return [f.product, f.buyer, f.city].filter((v) => v.trim()).length;
}

export function buyerDisplayName(
  buyers: Buyer[],
  buyerId: number | null,
  fallback: string,
): string {
  return buyers.find((b) => b.id === buyerId)?.name ?? fallback;
}

export function buyerDisplayCity(
  buyers: Buyer[],
  buyerId: number | null,
  fallback: string,
): string {
  return buyers.find((b) => b.id === buyerId)?.city ?? fallback;
}

export interface FilterInput {
  orders: Order[];
  buyers: Buyer[];
  products: { id: number; code: string; name: string }[];
  invoices: InvoiceRef[];
  search: string;
  advanced: AdvancedFilters;
  status: StatusFilter;
  pay: PayFilter;
  // Formation default only (v1.0.1 freeze rule): persisted orders
  // resolve their stored kurs inside itemSell/isLunas.
  kursJual: number;
}

// Parent-invoice-lunas lookup: an order on a fully-lunas invoice counts
// as lunas for the pay filter and shows Sisa 0 on its card. The lunas
// check uses each order's FROZEN kurs (v1.0.1 freeze rule, resolved
// inside itemSell from the stored kursJualCustom) — never the invoice's
// stored kursJual, which is only a creation-time snapshot, and never
// the live general kurs. The passed kursJual is the formation default
// only: a Settings change after an order exists must not flip lunas.
export function lunasInvoiceIds(invoices: InvoiceRef[], orders: Order[], kursJual: number): Set<number> {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const out = new Set<number>();
  for (const inv of invoices) {
    if (inv.orderIds.length === 0) continue;
    const items = inv.orderIds.map((id) => byId.get(id)).filter(Boolean) as Order[];
    if (items.length === 0) continue;
    const allPaid = items.every((o) => {
      const { sell, extra } = itemSell(o, kursJual);
      const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
      return sell + extra > 0 && paid >= sell + extra;
    });
    if (allPaid) out.add(inv.id);
  }
  return out;
}

function productText(
  o: Order,
  products: { id: number; code: string; name: string }[],
): string {
  const p = products.find((x) => x.id === o.productId);
  return [o.name ?? "", o.code ?? "", p?.name ?? "", p?.code ?? ""].join(" ");
}

export function applyOrderFilters(input: FilterInput): Order[] {
  const { orders, buyers, products, invoices, search, advanced, status, pay, kursJual } = input;
  const lunasInv = lunasInvoiceIds(invoices, orders, kursJual);
  const orderInvoice = new Map<number, number>();
  for (const inv of invoices) for (const id of inv.orderIds) orderInvoice.set(id, inv.id);
  const terms = search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return orders.filter((o) => {
    // Archived orders live only on the Arsip screen (v0.11.0):
    // every active list — Beranda, search, status subtabs, pay
    // filter — hides them. Money math is untouched: invoice totals,
    // profit and Mutasi still read them via their invoice.
    if (o.archived) return false;
    if (status === "noinv") {
      if (o.invNo) return false;
    } else if (status !== "all") {
      if (o.status !== status) return false;
    }
    if (pay !== "all") {
      const lunas = isLunas(o, kursJual, orderInvoice.has(o.id) && lunasInv.has(orderInvoice.get(o.id)!));
      if (pay === "paid" && !lunas) return false;
      if (pay === "unpaid" && lunas) return false;
    }
    if (terms.length > 0) {
      const hay = [
        productText(o, products),
        "pesanan " + o.id,
        "#" + o.id,
        o.reseller ?? "",
        buyerDisplayName(buyers, o.buyerId, o.buyerName),
        buyerDisplayCity(buyers, o.buyerId, o.buyerCity),
      ]
        .join(" ")
        .toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    if (advanced.product.trim() && !productText(o, products).toLowerCase().includes(advanced.product.trim().toLowerCase())) return false;
    if (advanced.buyer.trim() && !buyerDisplayName(buyers, o.buyerId, o.buyerName).toLowerCase().includes(advanced.buyer.trim().toLowerCase())) return false;
    if (advanced.city.trim() && !buyerDisplayCity(buyers, o.buyerId, o.buyerCity).toLowerCase().includes(advanced.city.trim().toLowerCase())) return false;
    return true;
  });
}

// Old sort: status priority by STATUSES index, then date descending.
export function sortOrders(orders: Order[]): Order[] {
  const pri = (s: OrderStatus) => STATUSES.indexOf(s);
  return [...orders].sort((a, b) => {
    const p = pri(a.status) - pri(b.status);
    if (p !== 0) return p;
    return (b.date ?? "").localeCompare(a.date ?? "");
  });
}

// Partial load (trimOrdersToRecent): after a full load, keep in memory
// only orders dated within the recent window, undated ones, or ones
// referenced by a non-frozen invoice's orderIds.
export function trimToRecent(
  orders: Order[],
  invoices: InvoiceRef[],
  cutoff: string,
): Order[] {
  const referenced = new Set<number>();
  for (const inv of invoices) {
    if (inv.frozen) continue;
    for (const id of inv.orderIds) referenced.add(id);
  }
  return orders.filter(
    (o) => !o.date || o.date >= cutoff || referenced.has(o.id),
  );
}

// Unpaid summary card: sum of max(0, price - paid) over the filtered
// list. No invoice-lunas override here — the old summary uses raw due.
export function unpaidSummary(orders: Order[], kursJual: number): number {
  return orders.reduce((sum, o) => {
    const { sell, extra } = itemSell(o, kursJual);
    const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
    return sum + Math.max(0, sell + extra - paid);
  }, 0);
}
