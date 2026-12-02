// Bulk CSV export for selected orders — byte-for-byte the old
// OrderManager.bulkExportCSV format (v18.16.9), including the BOM and
// the 'jastip-selected-N.csv' filename.

import type { Order } from "./types";
import { itemModal, itemSell } from "./money";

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
