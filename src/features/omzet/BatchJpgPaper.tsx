// The batch JPG export paper (v1.0.2): the old-app invoice paper
// precedent (InvoicePrintPaper) applied to Omzet Per Batch. The live
// card body cannot be captured — its Ptbl tables live inside
// overflow-x-auto scrollers with ScrollHint overlays, so html2canvas
// only sees the visible clip and bakes the fade + chevron in (Rein's
// batch-___1.jpg: 604x2816, tables cut at the right edge, buttons
// clipped at the top). This paper renders the same batch content
// statically at full width (680px tables, plain wrapping Kode cells,
// no scrollers, no ScrollHint, no buttons) and is captured off-screen
// instead. Hex tokens only, so html2canvas renders it — no
// default-palette oklch utilities. The export is always the light
// format, like the invoice paper, so it is deterministic in either
// theme. The on-screen card is untouched.

import type { RefObject } from "react";
import { itemModal, itemSell, rp } from "@/lib/orders/money";
import type { Order } from "@/lib/orders/types";
import type { BatchAggregate } from "@/lib/omzet/profit";

// Batch export filename (old convention batch-{key}.{ext}): the key
// is sanitized to filesystem-safe ASCII — the default 🛒 batch used
// to come out as `batch-🛒.jpg`, which Android's download manager
// mangled to `batch-___1.jpg`. An empty result falls back to "umum".
export function batchFileName(bk: string, ext: "jpg" | "csv"): string {
  const clean = bk
    .replace(/\s+/g, "_")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^\.+|\.+$/g, "");
  return `batch-${clean || "umum"}.${ext}`;
}

// The on-screen Chip's look in fixed hex (light paper only), so the
// capture is deterministic in either theme.
function PaperChip({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "net" | "kurs";
}) {
  const bg = tone === "net" ? "#7c2d12" : tone === "kurs" ? "#0d9488" : "#fffcf5";
  const fg = tone ? "#ffffff" : "#111827";
  const labelFg = tone ? "#ffffff" : "#6b7280";
  return (
    <div
      className="min-w-0 rounded-lg border px-3 py-2.5"
      style={{ backgroundColor: bg, color: fg, borderColor: tone ? "transparent" : "#e7e0d4" }}
    >
      <div
        className="text-[10px] font-bold uppercase tracking-[0.06em]"
        style={{ color: labelFg }}
      >
        {label}
      </div>
      <div className="text-base font-extrabold">{value}</div>
    </div>
  );
}

const COLS = [170, 150, 120, 120, 120];
const HEAD = ["Kode", "¥ / KB", "Jual", "Modal", "Profit"];

export default function BatchJpgPaper({
  bk,
  bd,
  ordersById,
  kursJual,
  kursBeli,
  paperRef,
}: {
  bk: string;
  bd: BatchAggregate;
  ordersById: Map<number, Order>;
  kursJual: number;
  kursBeli: number;
  paperRef: RefObject<HTMLDivElement | null>;
}) {
  const invLinks = bd.invs.map((i) => `#INV${i.invNo} (${i.buyerName})`).join(" · ");
  return (
    // Laid out but off-screen (same as the invoice print paper):
    // html2canvas captures it directly.
    <div aria-hidden="true" style={{ position: "absolute", left: -9999, top: 0, width: 712 }}>
      <div
        ref={paperRef}
        data-testid="batch-jpg-paper"
        className="paper-light w-[712px] bg-[#fffcf5] p-4 font-sans text-[#111827]"
      >
        <div className="mb-3">
          <div className="text-[15px] font-extrabold text-[#431407]">{bk}</div>
          <div className="text-xs text-[#6b7280]">
            {bd.invs.length} invoice · ¥{bd.tJPY.toLocaleString("id-ID")} · {invLinks}
          </div>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <PaperChip
            label="Total ¥ / Modal"
            value={`¥${bd.tJPY.toLocaleString("id-ID")} / ${rp(bd.tModal)}`}
          />
          <PaperChip label="Net Profit" value={rp(bd.tNet)} tone="net" />
          <PaperChip label="Profit Kurs" value={rp(bd.tPK)} tone="kurs" />
          {bd.tOngkir > 0 ? <PaperChip label="Ongkir JP-ID" value={`+${rp(bd.tOngkir)}`} /> : null}
          {bd.tDiskon > 0 ? <PaperChip label="Diskon" value={`−${rp(bd.tDiskon)}`} /> : null}
          {bd.tOngkir2 > 0 ? (
            <PaperChip label="Ongkir Domestik" value={`+${rp(bd.tOngkir2)}`} />
          ) : null}
          {bd.tOngkir3 > 0 ? (
            <PaperChip label="Ongkir Domestik JP" value={`+${rp(bd.tOngkir3)}`} />
          ) : null}
          {bd.tExtra > 0 ? <PaperChip label="Shipping JP-ID" value={`+${rp(bd.tExtra)}`} /> : null}
          {bd.manualPriceCount > 0 ? (
            <PaperChip
              label={`Harga Khusus${bd.manualPriceCount > 1 ? ` (${bd.manualPriceCount} inv)` : ""}`}
              value={rp(bd.tManualPrice)}
            />
          ) : null}
        </div>
        {bd.invs.map((inv) => {
          const orders = inv.orderIds
            .map((id) => ordersById.get(id))
            .filter(Boolean) as Order[];
          if (!orders.length) return null;
          return (
            <div key={inv.id} className="mb-3 last:mb-0">
              <div className="mb-1 text-xs font-extrabold text-[#6b7280]">
                #INV{inv.invNo} – {inv.buyerName}
              </div>
              <table
                style={{ width: 680, tableLayout: "fixed", borderCollapse: "collapse" }}
                className="text-[13px]"
              >
                <colgroup>
                  {COLS.map((w, i) => (
                    <col key={i} style={{ width: w }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {HEAD.map((h, i) => (
                      <th
                        key={h}
                        className={`whitespace-nowrap bg-[#fef3c7] px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#431407] ${
                          i >= 2 ? "text-right" : "text-left"
                        }`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const j = o.jpy || 0;
                    const kb = o.kursBeli || kursBeli;
                    const { sell, extra, qty } = itemSell(o, kursJual);
                    const modal = itemModal(o, kb);
                    const pk = sell + extra - modal;
                    return (
                      <tr key={o.id} className="border-b border-[#e7e0d4] last:border-b-0">
                        <td className="px-2.5 py-1.5 text-[#6b7280]">
                          {o.code || "—"}
                          {qty > 1 ? <span className="text-[#431407]"> ×{qty}</span> : null}
                          {extra > 0 ? (
                            <span className="block text-[11px] text-[#0d9488]">
                              +Shipping JP-ID {rp(extra)}
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-[#6b7280]">
                          ¥{j.toLocaleString("id-ID")} · KB {kb}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right">{rp(sell)}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right text-[#6b7280]">
                          {rp(modal)}
                          {Number(o.diskonModal) > 0 ? (
                            <span className="block text-[11px] text-[#0d9488]">
                              −{o.diskonModal}% Diskon Modal
                            </span>
                          ) : null}
                        </td>
                        <td
                          className={`whitespace-nowrap px-2.5 py-1.5 text-right font-bold ${
                            pk >= 0 ? "text-[#059669]" : "text-[#dc2626]"
                          }`}
                        >
                          {rp(pk)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </div>
  );
}
