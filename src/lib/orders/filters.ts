import type {
  Buyer,
  InvoiceRef,
  Order,
  OrderSortMode,
  PayFilter,
  StatusFilter,
} from "./types";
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
  kursJual: number;
}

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

export function orderUpdatedAt(order: Order): string {
  if (order.updatedAt) return order.updatedAt;
  let latest = "";
  for (const entry of order.statusLog ?? []) {
    if (entry.at && entry.at > latest) latest = entry.at;
  }
  for (const payment of order.payments ?? []) {
    if (payment.at && payment.at > latest) latest = payment.at;
  }
  if (latest) return latest;
  return order.date ? `${order.date}T00:00:00.000Z` : "";
}

export function sortOrders(
  orders: Order[],
  mode: OrderSortMode = "updated-desc",
): Order[] {
  const pri = (s: OrderStatus) => STATUSES.indexOf(s);
  return [...orders].sort((a, b) => {
    if (mode === "status") {
      const p = pri(a.status) - pri(b.status);
      if (p !== 0) return p;
      const d = (b.date ?? "").localeCompare(a.date ?? "");
      return d !== 0 ? d : b.id - a.id;
    }
    if (mode === "date-desc") {
      const d = (b.date ?? "").localeCompare(a.date ?? "");
      return d !== 0 ? d : b.id - a.id;
    }
    const cmp = orderUpdatedAt(a).localeCompare(orderUpdatedAt(b));
    if (cmp !== 0) return mode === "updated-asc" ? cmp : -cmp;
    return mode === "updated-asc" ? a.id - b.id : b.id - a.id;
  });
}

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

export function unpaidSummary(orders: Order[], kursJual: number): number {
  return orders.reduce((sum, o) => {
    const { sell, extra } = itemSell(o, kursJual);
    const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
    return sum + Math.max(0, sell + extra - paid);
  }, 0);
}
