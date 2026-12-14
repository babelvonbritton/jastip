// Pure money math, read from the old app's Utils (v18.16.9). No DB or UI
// here, so every formula is unit-testable on its own.

import type { Order } from "./types";

export function rp(n: number): string {
  return "Rp" + Math.round(n).toLocaleString("id-ID");
}

export function yen(n: number): string {
  return "¥" + Math.round(n).toLocaleString("id-ID");
}

export function todayLocal(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Cutoff for the old app's partial load: keep orders dated within the
// last `months` months (default 6), plus undated ones.
export function recentCutoff(months = 6, d = new Date()): string {
  const c = new Date(d.getFullYear(), d.getMonth() - months, d.getDate());
  return todayLocal(c);
}

export interface SellBreakdown {
  sell: number;
  extra: number;
  qty: number;
  unitSell: number;
}

// Kurs freeze (v1.0.1, Rein's rule): an order's kurs is fixed at
// formation. A persisted order always carries both kurs values — the
// store stamps them on save and backfills legacy rows — so the passed
// kj/kb below is only the FORMATION default: a new order being formed
// prices at it, and a draft preview uses it. It must never reprice a
// persisted order; a Settings change applies to new orders only.

// Utils.itemSell: sell is unit price x qty; Shipping JP-ID ("extra") is a
// flat fee, NOT multiplied by qty. A custom kurs jual wins over the default.
export function itemSell(o: Order, kj: number): SellBreakdown {
  const qty = o.qty > 0 ? o.qty : 1;
  const kjEff = o.kursJualCustom > 0 ? o.kursJualCustom : kj;
  const unitSell =
    o.currency === "idr" && o.idr ? o.idr : Math.round(o.jpy * kjEff);
  const sell = unitSell * qty;
  const extra =
    o.extraFeeCurrency === "idr" && o.extraFeeIdr
      ? o.extraFeeIdr
      : Math.round(o.extraFeeJpy * kjEff);
  return { sell, extra, qty, unitSell };
}

// Utils.itemModal: hargaBeli wins when set, else JPY x kurs beli;
// diskon modal clamps to 0-100% and applies per unit. A stored
// per-order kursBeli wins over the passed default, mirroring itemSell's
// kursJualCustom rule — so the rule holds inside the money math itself
// and no caller can silently recompute an old order at a new default.
// (The old Utils.itemModal left this to each caller; every old caller
// passed o.kursBeli || settings, so the values are unchanged.)
// The passed kb is the formation default only (see the freeze note
// above itemSell): a persisted order always carries its own kursBeli.
export function itemModal(o: Order, kb: number): number {
  const qty = o.qty > 0 ? o.qty : 1;
  const kbEff = o.kursBeli > 0 ? o.kursBeli : kb;
  const base = o.hargaBeli > 0 ? o.hargaBeli : Math.round(o.jpy * kbEff);
  const d = Math.min(100, Math.max(0, parseFloat(String(o.diskonModal)) || 0));
  return Math.round(base * ((100 - d) / 100)) * qty;
}

// Harga Beli in Yen for the 3-column batch print (v1.4.0, from the
// old app's Utils.itemModalYen): the mirror of itemModal — the JPY
// price is the base, and an Rp-only order (hargaBeli set, no JPY)
// converts back at kurs beli. Diskon modal clamps and applies per
// unit exactly like itemModal, so the two always describe the same
// purchase price in the two currencies.
export function itemModalYen(o: Order, kb: number): number {
  const qty = o.qty > 0 ? o.qty : 1;
  const kbEff = o.kursBeli > 0 ? o.kursBeli : kb;
  const base = o.jpy > 0 ? o.jpy : Math.round(o.hargaBeli / kbEff);
  const d = Math.min(100, Math.max(0, parseFloat(String(o.diskonModal)) || 0));
  return Math.round(base * ((100 - d) / 100)) * qty;
}

// Freeze an order's kurs at its formation values: a stored kurs
// always wins; one that is missing (legacy data, a backup from before
// the freeze) is stamped with the Settings kurs in effect at the
// moment of the freeze — there is no kurs history, so that is the
// honest value — and never changes after. Pure: returns a new order
// only when something was stamped.
export function freezeOrderKurs(
  o: Order,
  kj: number,
  kb: number,
): { order: Order; changed: boolean } {
  const kursJualCustom = o.kursJualCustom > 0 ? o.kursJualCustom : kj;
  const kursBeli = o.kursBeli > 0 ? o.kursBeli : kb;
  if (kursJualCustom === o.kursJualCustom && kursBeli === o.kursBeli) {
    return { order: o, changed: false };
  }
  return { order: { ...o, kursJualCustom, kursBeli }, changed: true };
}

export function freezeOrdersKurs(
  orders: Order[],
  kj: number,
  kb: number,
): { orders: Order[]; changed: Order[] } {
  const changed: Order[] = [];
  const next = orders.map((o) => {
    const r = freezeOrderKurs(o, kj, kb);
    if (r.changed) changed.push(r.order);
    return r.order;
  });
  return { orders: next, changed };
}

export interface OrderTotals {
  sell: number;
  extra: number;
  totalOwed: number;
  paid: number;
  due: number;
  modal: number;
  profitKurs: number;
  qty: number;
}

// Card totals: due is total owed minus paid; a fully-lunas parent invoice
// forces due to 0 (the old isInvoiceLunas override).
export function orderTotals(
  o: Order,
  kj: number,
  kb: number,
  invoiceLunas = false,
): OrderTotals {
  const { sell, extra, qty } = itemSell(o, kj);
  const totalOwed = sell + extra;
  const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
  const due = invoiceLunas ? 0 : totalOwed - paid;
  const modal = itemModal(o, kb);
  return { sell, extra, totalOwed, paid, due, modal, profitKurs: totalOwed - modal, qty };
}

// Pay-box values are one unbreakable token each: at the large 16px
// size a 12+ char value ("Rp20.000.000") reaches the column edge and
// longer ones overflow into the next column. When any value is that
// long, all three shrink to 13px together — one size per row, never
// mixed sizes.
export const PAY_VALUE_LONG_LEN = 12;

export function payValuesNeedSmall(values: readonly string[]): boolean {
  return values.some((v) => v.length >= PAY_VALUE_LONG_LEN);
}

// Pay filter predicate: lunas when the price is positive and fully paid.
export function isLunas(o: Order, kj: number, invoiceLunas = false): boolean {
  if (invoiceLunas) return true;
  const { sell, extra } = itemSell(o, kj);
  const priceRp = sell + extra;
  const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
  return priceRp > 0 && paid >= priceRp;
}

// Stale badge on the card: age from the order date in hours (<24), days
// (<720h), else months — "Nj" / "Nh" / "Nb".
export function staleBadge(date: string, now = new Date()): string | null {
  if (!date) return null;
  const ms = now.getTime() - new Date(date + "T00:00:00").getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  const hours = ms / 36e5;
  if (hours < 24) return Math.max(1, Math.floor(hours)) + "j";
  if (hours < 720) return Math.floor(hours / 24) + "h";
  return Math.floor(hours / 24 / 30) + "b";
}
