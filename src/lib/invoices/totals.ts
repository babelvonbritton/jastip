// Invoice money math, read from the old app (v18.16.9 InvoiceManager +
// buildInvoicePreview + copyWA + copyUnpaidInvoices). Pure functions —
// no DB or UI — so every formula is unit-testable on its own.
//
// The v18.15.0 labeling split is a presentation rule only: the totals
// are split into "Total Barang" (sell) and "Total Shipping JP-ID"
// (extra), but the money math is unchanged.

import { itemSell, rp } from "../orders/money";
import type { AppSettings, InvoiceRef, Order } from "../orders/types";

export interface InvoiceTotals {
  subSell: number;
  subShip: number;
  sub: number;
  adj: number;
  grand: number;
  paid: number;
  ongkirPaid: number;
  totalPaid: number;
  due: number;
  ongkirTotal: number;
  ongkirSisa: number;
  ongkirLunas: boolean;
  hasOngkir: boolean;
  isLunas: boolean;
}

// sub = sum of itemSell sell+extra; adj = manualPrice when set, else
// (ongkir + ongkir2 + ongkir3 - diskon); grand = sub + adj; due = grand
// minus item payments and ongkir payments.
export function invoiceTotals(inv: InvoiceRef, orders: Order[], kursJual: number): InvoiceTotals {
  let subSell = 0;
  let subShip = 0;
  for (const o of orders) {
    const { sell, extra } = itemSell(o, kursJual);
    subSell += sell;
    subShip += extra;
  }
  const sub = subSell + subShip;
  const adj =
    inv.manualPrice != null
      ? inv.manualPrice
      : (inv.ongkir || 0) + (inv.ongkir2 || 0) + (inv.ongkir3 || 0) - (inv.diskon || 0);
  const grand = sub + adj;
  const paid = orders.reduce(
    (a, o) => a + (o.payments ?? []).reduce((b, p) => b + p.amount, 0),
    0,
  );
  const ongkirPaid = (inv.ongkirPayments ?? []).reduce((a, p) => a + p.amount, 0);
  const totalPaid = paid + ongkirPaid;
  const due = grand - totalPaid;
  const ongkirTotal =
    inv.manualPrice != null
      ? inv.manualPrice
      : (inv.ongkir || 0) + (inv.ongkir2 || 0) + (inv.ongkir3 || 0);
  const ongkirSisa = Math.max(0, ongkirTotal - ongkirPaid);
  const ongkirLunas = ongkirTotal > 0 && ongkirSisa <= 0;
  const hasOngkir =
    (inv.ongkir || 0) > 0 ||
    (inv.ongkir2 || 0) > 0 ||
    (inv.ongkir3 || 0) > 0 ||
    (inv.manualPrice != null && inv.manualPrice > 0);
  const isLunas = grand > 0 && due <= 0;
  return {
    subSell,
    subShip,
    sub,
    adj,
    grand,
    paid,
    ongkirPaid,
    totalPaid,
    due,
    ongkirTotal,
    ongkirSisa,
    ongkirLunas,
    hasOngkir,
    isLunas,
  };
}

// Per-item remaining on the preview paper: item price + shipping minus
// its payments; a fully-lunas parent invoice forces every item to 0.
export function invoiceItemDue(o: Order, kursJual: number, invoiceLunas: boolean): number {
  if (invoiceLunas) return 0;
  const { sell, extra } = itemSell(o, kursJual);
  const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
  return sell + extra - paid;
}

// Selesai (history): every item DELIVERED or CANCELED and the invoice
// lunas. The old list hides these by default behind a toggle banner.
export function isInvoiceSelesai(inv: InvoiceRef, orders: Order[], kursJual: number): boolean {
  if (orders.length === 0) return false;
  const allDone = orders.every((o) => o.status === "DELIVERED" || o.status === "CANCELED");
  if (!allDone) return false;
  return invoiceTotals(inv, orders, kursJual).isLunas;
}

// Weight groups for the preview paper: by the first code segment
// (B = Bundle, O = Other, anything else = Lainnya), A-Z with Lainnya last.
export interface WeightGroup {
  key: string;
  label: string;
  grams: number;
}

const PREFIX_LABELS: Record<string, string> = { B: "Bundle", O: "Other" };

export function weightGroups(orders: Order[]): WeightGroup[] {
  const groups = new Map<string, number>();
  for (const o of orders) {
    const w = o.weight || 0;
    if (w <= 0) continue;
    const parts = (o.code || "").split("-");
    const prefix =
      parts.length >= 2 && /^[A-Z]$/i.test(parts[0]) ? parts[0].toUpperCase() : "__other__";
    groups.set(prefix, (groups.get(prefix) ?? 0) + w);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === "__other__") return 1;
      if (b === "__other__") return -1;
      return a.localeCompare(b);
    })
    .map(([key, grams]) => ({
      key,
      label: key === "__other__" ? "Lainnya" : (PREFIX_LABELS[key] ?? key),
      grams,
    }));
}

const MONTHS_LONG = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

// "2025-03-25" -> "25 Maret 2025" (old buildInvoicePreview format).
export function formatInvoiceDate(iso: string): string {
  const parts = (iso || "").split("-");
  if (parts.length !== 3) return iso || "";
  const month = MONTHS_LONG[parseInt(parts[1], 10) - 1];
  if (!month) return iso;
  return `${parseInt(parts[2], 10)} ${month} ${parts[0]}`;
}

export interface PaymentLedgerEntry {
  orderCode: string;
  date: string;
  type: string;
  amount: number;
  source: "order" | "ongkir";
}

// The preview paper's "Riwayat Pembayaran": order payments plus ongkir
// payments, newest last, without REVERSED / REVERSAL entries (the full
// trail stays in Mutasi — the invoice shows only live payments).
export function buildPaymentLedger(inv: InvoiceRef, orders: Order[]): PaymentLedgerEntry[] {
  const entries: PaymentLedgerEntry[] = [];
  for (const o of orders) {
    for (const p of o.payments ?? []) {
      if (p.status === "REVERSED" || p.type === "REVERSAL") continue;
      entries.push({
        orderCode: o.code || "—",
        date: p.actualDate || p.date || "",
        type: p.type || "DP",
        amount: p.amount,
        source: "order",
      });
    }
  }
  for (const p of inv.ongkirPayments ?? []) {
    entries.push({
      orderCode: "—",
      date: p.date || "",
      type: "ONGKIR",
      amount: p.amount,
      source: "ongkir",
    });
  }
  entries.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  return entries;
}

// The old copyWA text, verbatim structure: bold shop name + invoice
// header, numbered items with ¥ and Shipping JP-ID, the Total Barang /
// Total Shipping split, Total, Dibayar/Sisa, note, WA footer.
export function buildWaText(
  inv: InvoiceRef,
  orders: Order[],
  settings: AppSettings,
  kursJual: number,
): string {
  const t = invoiceTotals(inv, orders, kursJual);
  let txt =
    `*INVOICE ${settings.name || ""}*\n` +
    `No. #INV${inv.invNo}${inv.batch ? ` | Batch: ${inv.batch}` : ""}\n` +
    `Customer: ${inv.buyerName}\n\n` +
    `*Daftar Pesanan:*\n`;
  orders.forEach((o, i) => {
    const { sell, extra } = itemSell(o, kursJual);
    txt += `${i + 1}. ${o.code || "-"} — ¥${o.jpy || 0} (${rp(sell)})${extra > 0 ? ` [+Shipping JP-ID ${rp(extra)}]` : ""}\n`;
  });
  if (t.subShip > 0) txt += `\nTotal Barang: ${rp(t.subSell)}\nTotal Shipping JP-ID: ${rp(t.subShip)}`;
  txt += `\nTotal: *${rp(t.grand)}*`;
  if (t.totalPaid > 0) txt += `\nDibayar: ${rp(t.totalPaid)}\nSisa: *${rp(Math.max(0, t.due))}*`;
  if (inv.note) txt += `\n\nCatatan: ${inv.note}`;
  txt += `\n\nWA: ${settings.wa || ""} · Terima kasih!`;
  return txt;
}

function fmtPlain(n: number): string {
  return Math.round(n).toLocaleString("id-ID");
}

// The old copyUnpaidInvoices text: unpaid invoices grouped by batch
// (invoice-number order; the default 🛒 / no-batch group always last),
// each line "Name <sisa>" with plain numbers, no Rp prefix per line.
export function buildUnpaidText(
  invoices: InvoiceRef[],
  orders: Order[],
  kursJual: number,
): string | null {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const unpaid = invoices.filter((inv) => {
    const items = inv.orderIds.map((id) => byId.get(id)).filter(Boolean) as Order[];
    const t = invoiceTotals(inv, items, kursJual);
    return t.grand > 0 && t.due > 0;
  });
  if (unpaid.length === 0) return null;
  const dueOf = (inv: InvoiceRef): number => {
    const items = inv.orderIds.map((id) => byId.get(id)).filter(Boolean) as Order[];
    return Math.max(0, invoiceTotals(inv, items, kursJual).due);
  };
  const sorted = unpaid.slice().sort((a, b) => a.invNo - b.invNo);
  const groups = new Map<string, InvoiceRef[]>();
  const groupOrder: string[] = [];
  for (const inv of sorted) {
    const key = inv.batch ? inv.batch : "—";
    if (!groups.has(key)) {
      groups.set(key, []);
      groupOrder.push(key);
    }
    groups.get(key)!.push(inv);
  }
  const isDefaultKey = (k: string): boolean => k === "🛒" || k === "—";
  const orderedKeys = groupOrder.filter((k) => !isDefaultKey(k)).concat(groupOrder.filter(isDefaultKey));
  const totalDue = unpaid.reduce((s, inv) => s + dueOf(inv), 0);
  let txt = `Update tagihan belum lunas\n\n• Total Invoice: ${unpaid.length}\n• Total kurang payment: Rp${fmtPlain(totalDue)}\n`;
  let counter = 1;
  for (const key of orderedKeys) {
    txt += `\n• ${key === "—" ? "Belum dikirim" : key}\n`;
    for (const inv of groups.get(key)!) {
      const name = inv.buyerName || `#INV${inv.invNo}`;
      txt += `${counter}. ${name} ${fmtPlain(dueOf(inv))}\n`;
      counter++;
    }
  }
  return txt.trim();
}

// Payment badge classes for the ledger table (old pay-badge colors,
// as theme hex tokens so html2canvas can render the paper).
export function ledgerBadgeClass(type: string): string {
  switch (type) {
    case "LUNAS":
      return "bg-green-pale text-green-brand";
    case "DP":
      return "bg-amber-pale text-amber-brand";
    case "ONGKIR":
      return "bg-teal-pale text-teal-brand";
    case "REFUND":
      return "bg-[#fee2e2] text-[#991b1b]";
    default:
      return "bg-paper text-ink2";
  }
}
