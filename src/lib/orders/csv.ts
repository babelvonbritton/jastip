// Bulk CSV export for selected orders — byte-for-byte the old
// OrderManager.bulkExportCSV format (v18.16.9), including the BOM and
// the 'jastip-selected-N.csv' filename.

import type { Buyer, InvoiceRef, Order } from "./types";
import { itemModal, itemSell, todayLocal } from "./money";

export const CSV_HEADER =
  "No,Customer,Kode,Qty,¥,Kurs Jual,Kurs Beli,Harga Rp,Biaya Tambahan,Modal Rp,Profit,Status,Tanggal,Berat,Catatan";

export function buildSelectedCsv(
  orders: Order[],
  kursJual: number,
  kursBeliDefault: number,
): { csv: string; filename: string } {
  const rows = [CSV_HEADER];
  orders.forEach((o, i) => {
    const isX = itemSell(o, kursJual);
    const modal = itemModal(o, o.kursBeli || kursBeliDefault);
    rows.push(
      [
        i + 1,
        `"${o.buyerName}"`,
        `"${o.code || ""}"`,
        isX.qty,
        "¥" + (o.jpy || 0),
        o.kursJualCustom > 0 ? o.kursJualCustom : kursJual,
        o.kursBeli || 125,
        isX.sell,
        isX.extra,
        modal,
        isX.sell + isX.extra - modal,
        `"${o.status}"`,
        `"${o.date || ""}"`,
        o.weight || 0,
        `"${o.note || ""}"`,
      ].join(","),
    );
  });
  return {
    csv: "﻿" + rows.join("\n"),
    filename: `jastip-selected-${orders.length}.csv`,
  };
}

// ── Full export (Setting → Export CSV) ──────────────────────────
// Byte-for-byte the old DataManager.exportCSV format (v18.16.9
// buildCSV): the 20-column header, invoiced orders first (grouped by
// invoice), then un-invoiced orders — each row at its order's FROZEN
// kurs (v1.0.1 freeze rule). The old _buildCSV priced every row at the
// current general kurs (invKJ = kj); that no longer holds for an
// existing order — only the invoice's stored kursJual is still never
// used. The old worker built this off-thread; the rebuild builds it in
// the main thread — same columns, same quoting, same DD/MM/YYYY dates.
// The BOM is added at download time (store.exportCsv), like the old Blob.

export const FULL_CSV_HEADER =
  "No Invoice,Batch,Customer,Customer ID,Kode,Qty,Harga Yen,Kurs Jual,Kurs Beli,Harga Rp,Biaya Tambahan,Modal,Profit Kurs,Status,Tanggal,Keterangan,Berat,Dibayar,Status Log,Diskon Modal (%)";

function csvEscape(value: unknown): string {
  const s = value == null ? "" : String(value);
  return s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")
    ? '"' + s.replace(/"/g, '""') + '"'
    : s;
}

function toDisplayDate(iso: string): string {
  if (!iso) return "";
  const p = iso.split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

export function buildFullCsv(
  orders: Order[],
  invoices: InvoiceRef[],
  buyers: Buyer[],
  kursJual: number,
  kursBeliDefault: number,
): { csv: string; filename: string } {
  const kjDefault = kursJual || 130;
  const kbDefault = kursBeliDefault || 125;
  const custIdOf = (buyerId: number | null): string => {
    const b = buyers.find((x) => x.id === buyerId);
    return b?.custId || "";
  };
  const rowFor = (o: Order, invLabel: string, batch: string, kj: number): string => {
    const kb = o.kursBeli || kbDefault;
    // Frozen kurs (v1.0.1): the row's Kurs Jual column AND its amounts
    // use the order's stored kurs, never the passed live default — the
    // passed kj is the formation fallback only (see money.ts).
    const kjEff = o.kursJualCustom > 0 ? o.kursJualCustom : kj;
    const isX = itemSell(o, kjEff);
    const modal = itemModal(o, kb);
    const paid = (o.payments || []).reduce((a, p) => a + p.amount, 0);
    return [
      invLabel,
      batch,
      o.buyerName,
      custIdOf(o.buyerId),
      o.code || "",
      isX.qty,
      o.jpy || 0,
      kjEff,
      kb,
      isX.sell,
      isX.extra,
      modal,
      isX.sell + isX.extra - modal,
      o.status,
      toDisplayDate(o.date),
      o.note || "",
      o.weight || "",
      paid,
      JSON.stringify(o.statusLog || []),
      o.diskonModal || 0,
    ]
      .map(csvEscape)
      .join(",");
  };

  const rows = [FULL_CSV_HEADER];
  const seen = new Set<number>();
  for (const inv of invoices) {
    // Invoiced orders export at each order's frozen kurs (v1.0.1) —
    // never the invoice's stored kursJual, which stays unused here
    // like the old _buildCSV. The passed kjDefault is the formation
    // fallback only; rowFor resolves the stored kurs first.
    const invKJ = kjDefault;
    for (const id of inv.orderIds || []) seen.add(id);
    orders
      .filter((o) => (inv.orderIds || []).includes(o.id))
      .forEach((o) => rows.push(rowFor(o, "INV" + inv.invNo, inv.batch || "", invKJ)));
  }
  orders
    .filter((o) => !seen.has(o.id))
    .forEach((o) => rows.push(rowFor(o, "", "", kjDefault)));
  return {
    csv: rows.join("\n"),
    filename: `jastip-export-${todayLocal().replaceAll("-", "")}.csv`,
  };
}
