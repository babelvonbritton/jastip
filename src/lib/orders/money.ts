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

export function itemModal(o: Order, kb: number): number {
  const qty = o.qty > 0 ? o.qty : 1;
  const kbEff = o.kursBeli > 0 ? o.kursBeli : kb;
  const base = o.hargaBeli > 0 ? o.hargaBeli : Math.round(o.jpy * kbEff);
  const d = Math.min(100, Math.max(0, parseFloat(String(o.diskonModal)) || 0));
  return Math.round(base * ((100 - d) / 100)) * qty;
}

export function itemModalYen(o: Order, kb: number): number {
  const qty = o.qty > 0 ? o.qty : 1;
  const kbEff = o.kursBeli > 0 ? o.kursBeli : kb;
  const base = o.jpy > 0 ? o.jpy : Math.round(o.hargaBeli / kbEff);
  const d = Math.min(100, Math.max(0, parseFloat(String(o.diskonModal)) || 0));
  return Math.round(base * ((100 - d) / 100)) * qty;
}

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

export function staleBadge(date: string, now = new Date()): string | null {
  if (!date) return null;
  const ms = now.getTime() - new Date(date + "T00:00:00").getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  const hours = ms / 36e5;
  if (hours < 24) return Math.max(1, Math.floor(hours)) + "j";
  if (hours < 720) return Math.floor(hours / 24) + "h";
  return Math.floor(hours / 24 / 30) + "b";
}
