// Beranda dashboard aggregates (v1.3.0): pure functions over the
// loaded orders/invoices so every card number is unit-testable and
// matches the filtered list its shortcut opens.
import { invoiceTotals } from "./invoices/totals";
import { lunasInvoiceIds } from "./orders/filters";
import { isLunas, itemSell, rp } from "./orders/money";
import type { InvoiceRef, Order, OrderStatus } from "./orders/types";
import { monthKeyOf, profitOfInv } from "./omzet/profit";

// Compact rupiah for dashboard cards: "Rp 3,2 jt" at a million and
// up, the full grouped value below that.
export function rpCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    const jt = (n / 1_000_000).toFixed(1).replace(".", ",").replace(/,0$/, "");
    return `Rp ${jt} jt`;
  }
  return rp(n).replace(/^Rp/, "Rp ");
}

// The batch an order belongs to: its invoice's batch name when
// invoiced, else the order's own batch marker. The default marker
// reads as "Batch Umum" on the dashboard.
export function batchKeyOf(order: Order, invoices: InvoiceRef[]): string {
  if (order.invNo) {
    const inv = invoices.find((x) => x.invNo === order.invNo && !x.merged);
    if (inv?.batch) return inv.batch;
  }
  return order.batch || "🛒";
}

export function batchDisplayName(key: string): string {
  return key === "🛒" ? "🛒 Batch Umum" : key;
}

const FINISHED: OrderStatus[] = ["DELIVERED", "CANCELED"];

export interface BatchCard {
  key: string;
  name: string;
  total: number;
  delivered: number;
  unfinished: number;
  buyers: number;
  amount: number;
}

export interface PipelineStage {
  status: OrderStatus;
  label: string;
  count: number;
  // Connector from the previous stage: dashed where the flow
  // branches (OTW CS into the HC leg), solid elsewhere.
  linkBefore?: "dashed";
}

export const PIPELINE_STAGES: {
  status: OrderStatus;
  label: string;
  linkBefore?: "dashed";
}[] = [
  { status: "UNPURCHASED", label: "Belum Dibeli" },
  { status: "ORDERED", label: "Ordered" },
  { status: "WAITING SELLER", label: "Waiting" },
  { status: "OTW JP WH", label: "OTW JP" },
  { status: "ARRIVED JP WH", label: "WR JP" },
  { status: "OTW ID", label: "OTW ID" },
  { status: "WR ID", label: "WR ID" },
  { status: "OTW CS", label: "OTW CS" },
  { status: "OTW HC", label: "OTW HC", linkBefore: "dashed" },
  { status: "ARRIVED HC", label: "Arrived HC" },
];

export interface DashboardStats {
  batchBelumTuntas: number;
  tanpaInvoice: number;
  belumLunasAmount: number;
  belumLunasCount: number;
  invoiceBelumLunas: number;
  pipeline: PipelineStage[];
  batches: BatchCard[];
  monthLabel: string;
  monthOmzet: number;
  monthProfit: number;
  latestOrders: Order[];
}

export function computeDashboard(input: {
  orders: Order[];
  invoices: InvoiceRef[];
  kursJual: number;
  kursBeli: number;
  now?: Date;
}): DashboardStats {
  const { orders, invoices, kursJual, kursBeli } = input;
  const now = input.now ?? new Date();
  const active = orders.filter((o) => !o.archived);
  const ordersById = new Map(orders.map((o) => [o.id, o]));
  const lunasIds = lunasInvoiceIds(invoices, orders, kursJual);
  const invoiceIdByOrder = new Map<number, number>();
  for (const inv of invoices)
    for (const id of inv.orderIds) invoiceIdByOrder.set(id, inv.id);

  // Batch cards: one per batch key over active, non-canceled
  // orders; a batch is "belum tuntas" while any order in it is
  // neither delivered nor canceled.
  const byBatch = new Map<string, Order[]>();
  for (const o of active) {
    if (o.status === "CANCELED") continue;
    const key = batchKeyOf(o, invoices);
    const list = byBatch.get(key) ?? [];
    list.push(o);
    byBatch.set(key, list);
  }
  const batches: BatchCard[] = [...byBatch.entries()]
    .map(([key, list]) => ({
      key,
      name: batchDisplayName(key),
      total: list.length,
      delivered: list.filter((o) => o.status === "DELIVERED").length,
      unfinished: list.filter((o) => !FINISHED.includes(o.status)).length,
      buyers: new Set(list.map((o) => o.buyerId ?? o.buyerName)).size,
      amount: list.reduce((sum, o) => {
        const { sell, extra } = itemSell(o, kursJual);
        return sum + sell + extra;
      }, 0),
    }))
    .filter((b) => b.unfinished > 0)
    .sort((a, b) => b.unfinished - a.unfinished || b.amount - a.amount);

  let belumLunasAmount = 0;
  let belumLunasCount = 0;
  for (const o of active) {
    const invId = invoiceIdByOrder.get(o.id);
    const lunas = isLunas(o, kursJual, invId != null && lunasIds.has(invId));
    if (lunas) continue;
    belumLunasCount++;
    const { sell, extra } = itemSell(o, kursJual);
    const paid = (o.payments ?? []).reduce((a, p) => a + p.amount, 0);
    belumLunasAmount += Math.max(0, sell + extra - paid);
  }

  const activeInvoices = invoices.filter((inv) => !inv.merged);
  const itemsFor = (inv: InvoiceRef) =>
    inv.orderIds.map((id) => ordersById.get(id)).filter(Boolean) as Order[];
  const invoiceBelumLunas = activeInvoices.filter(
    (inv) => !invoiceTotals(inv, itemsFor(inv), kursJual).isLunas,
  ).length;

  // Bulan ini follows the Omzet screen's own month key (invoice
  // month), omzet = invoice grand totals, profit = net profit.
  const monthKey = monthKeyOf(now);
  let monthOmzet = 0;
  let monthProfit = 0;
  for (const inv of activeInvoices) {
    if ((inv.month || "") !== monthKey) continue;
    monthOmzet += invoiceTotals(inv, itemsFor(inv), kursJual).grand;
    monthProfit += profitOfInv(inv, itemsFor(inv), kursJual, kursBeli).net;
  }
  const monthLabel = new Intl.DateTimeFormat("id-ID", { month: "long" }).format(now);

  return {
    batchBelumTuntas: batches.length,
    tanpaInvoice: active.filter((o) => !o.invNo).length,
    belumLunasAmount,
    belumLunasCount,
    invoiceBelumLunas,
    pipeline: PIPELINE_STAGES.map((stage) => ({
      ...stage,
      count: active.filter((o) => o.status === stage.status).length,
    })),
    batches,
    monthLabel,
    monthOmzet,
    monthProfit,
    latestOrders: active
      .filter((o) => o.status !== "CANCELED")
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id)
      .slice(0, 3),
  };
}
