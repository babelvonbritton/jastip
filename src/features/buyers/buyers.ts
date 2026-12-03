// Pure helpers for the Pembeli slice (old BuyerManager): list
// filtering, alpha bar, counts, profile totals, change-log dates.
// No DOM, no React — unit-testable.

import { itemSell, rp } from "@/lib/orders/money";
import type { Buyer, InvoiceRef, Order } from "@/lib/orders/types";

export const ALPHA_LETTERS = ["#", ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))];

// First letter of a name for the alpha bar: A-Z, or '#' for anything
// else (digits, symbols, empty) — like the old buildAlphaBar.
export function alphaLetterOf(name: string): string {
  const ch = (name || "").trim()[0];
  if (!ch) return "#";
  return /[A-Za-z]/.test(ch) ? ch.toUpperCase() : "#";
}

// Letters that have at least one buyer (the rest render dimmed).
export function presentAlphaLetters(buyers: Buyer[]): Set<string> {
  const set = new Set<string>();
  for (const b of buyers) set.add(alphaLetterOf(b.name));
  return set;
}

// List filter (old renderCustomersTab): the query matches the name
// OR the custId (lowercase); the alpha filter matches the first
// letter of the name; '#' means all. Sorted A-Z via localeCompare 'id'.
export function filterBuyers(buyers: Buyer[], query: string, letter: string): Buyer[] {
  const q = (query || "").trim().toLowerCase();
  const out = buyers.filter((b) => {
    if (q && !(b.name.toLowerCase().includes(q) || (b.custId || "").toLowerCase().includes(q))) return false;
    if (letter !== "#" && alphaLetterOf(b.name) !== letter) return false;
    return true;
  });
  return out.sort((a, b) => a.name.localeCompare(b.name, "id"));
}

// Order/invoice counts for a buyer card (old renderCustomersTab +
// the async IDB count that corrects the badges to all-time values).
// Match by buyerId, fallback to buyerName when buyerId is null.
export function buyerCounts(
  orders: Order[],
  invoices: InvoiceRef[],
  buyer: Buyer,
): { orders: number; invoices: number } {
  const mine = (o: { buyerId: number | null; buyerName: string }) =>
    o.buyerId === buyer.id || (!o.buyerId && !!buyer.name && o.buyerName === buyer.name);
  return {
    orders: orders.filter((o) => mine(o) && !o.archived).length,
    invoices: invoices.filter((inv) => mine(inv) && !(inv as { merged?: boolean }).merged).length,
  };
}

// Profile totals (old openCustomerProfile): totalBelanja = sum of
// sell + extra per order (buyerId match only, no name fallback —
// unlike the card badges); totalDibayar = sum of payments;
// sisa = belanja - dibayar.
export function profileTotals(orders: Order[], kursJual: number): {
  totalBelanja: number;
  totalDibayar: number;
  sisa: number;
} {
  let totalBelanja = 0;
  let totalDibayar = 0;
  for (const o of orders) {
    const { sell, extra } = itemSell(o, kursJual);
    totalBelanja += sell + extra;
    totalDibayar += (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
  }
  return { totalBelanja, totalDibayar, sisa: totalBelanja - totalDibayar };
}

// Change-log date (old card render): toLocaleDateString('id-ID',
// day 2-digit, month short, year 2-digit) + time HH:mm —
// e.g. "03 Des 26 10:48".
export function formatChangeLogDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const tgl = d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "2-digit" });
  const jam = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  return `${tgl} ${jam}`;
}

// Earliest order date ("Sejak ..."), or null when the buyer has no orders.
export function firstOrderDate(orders: Order[]): string | null {
  let min: string | null = null;
  for (const o of orders) {
    if (!o.date) continue;
    if (!min || o.date < min) min = o.date;
  }
  return min;
}

// Chat WA link (old profile header): wa.me + digits only; null when
// no WhatsApp number is set.
export function waLink(wa: string): string | null {
  const digits = (wa || "").replace(/[^0-9]/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}

export { rp };
