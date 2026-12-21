"use client";

import { FadeMarquee } from "@/components/FadeMarquee";
import { rp } from "@/lib/orders/money";
import { AppIcon } from "@/components/icons";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import type { InvoiceTotals } from "@/lib/invoices/totals";

// One invoice card, mirroring the old renderInvoiceList row: number +
// buyer, date · item count · batch, item-paid + ongkir status + sisa,
// grand total on the right, and the old action buttons. The checkbox
// (bulk select for Gabung / Pindah Batch) and the ⋮ folder menu are
// the old invCbBox / openInvoiceFolderMenu, same positions.
const btnSm =
  "inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.97]";

export default function InvoiceCard({
  inv,
  totals,
  orders,
  checked,
  onToggleCheck,
  onView,
  onEdit,
  onDelete,
  onStatus,
  onOngkir,
  onFolderMenu,
}: {
  inv: InvoiceRef;
  totals: InvoiceTotals;
  orders: Order[];
  checked: boolean;
  onToggleCheck: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStatus: () => void;
  onOngkir: () => void;
  onFolderMenu: () => void;
}) {
  return (
    <article id={`ivi-${inv.id}`} className="rounded-xl border border-line bg-cream p-3 shadow-sm">
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          aria-pressed={checked}
          aria-label={`Pilih invoice #INV${inv.invNo}`}
          onClick={onToggleCheck}
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold motion-safe:transition-colors ${
            checked ? "border-maroon bg-maroon text-white" : "border-line bg-paper text-transparent"
          }`}
        >
          ✓
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-serif text-base font-bold leading-5 text-maroon-deep">
            #INV{inv.invNo}
          </p>
          <FadeMarquee className="mt-0.5 text-sm font-semibold text-ink">
            {inv.buyerName || "—"}
          </FadeMarquee>
          <p className="mt-0.5 text-xs text-muted">
            {inv.date} · {orders.length} item{inv.batch ? ` · ${inv.batch}` : ""}
          </p>
          <p className="mt-1 text-xs leading-5 text-ink2">
            Item: <strong className="text-green-brand">{rp(totals.paid)}</strong>
            {totals.hasOngkir ? (
              totals.ongkirLunas ? (
                <>
                  {" · "}Ongkir: <strong className="text-green-brand">LUNAS</strong>
                </>
              ) : (
                <>
                  {" · "}Ongkir sisa: <strong className="text-maroon">{rp(totals.ongkirSisa)}</strong>
                </>
              )
            ) : null}
            {" · "}Sisa:{" "}
            <strong className={totals.due > 0 ? "text-maroon" : "text-green-brand"}>
              {rp(totals.due)}
            </strong>
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <p className="text-base font-extrabold leading-5 text-maroon-deep">{rp(totals.grand)}</p>
          <div className="flex gap-1.5">
            <button
              type="button"
              aria-label={`Lihat invoice #INV${inv.invNo}`}
              onClick={onView}
              className={`${btnSm} bg-maroon text-white hover:bg-maroon-dark`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15" aria-hidden="true">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </button>
            <button data-mutation
              type="button"
              aria-label={`Edit invoice #INV${inv.invNo}`}
              onClick={onEdit}
              className={`${btnSm} bg-paper text-ink2 ring-1 ring-line hover:bg-amber-pale`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15" aria-hidden="true">
                <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
              </svg>
            </button>
            <button data-mutation
              type="button"
              aria-label={`Opsi folder invoice #INV${inv.invNo}`}
              onClick={onFolderMenu}
              className={`${btnSm} bg-paper text-ink2 ring-1 ring-line hover:bg-amber-pale`}
            >
              <AppIcon name="moreVertical" size={15} />
            </button>
            <button data-mutation
              type="button"
              aria-label={`Hapus invoice #INV${inv.invNo}`}
              onClick={onDelete}
              className={`${btnSm} bg-red-50 text-red-600`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15" aria-hidden="true">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <div className="mt-2 space-y-1.5">
        {orders.length > 0 ? (
          <button data-mutation
            type="button"
            onClick={onStatus}
            className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-paper text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-amber-pale"
          >
            <AppIcon name="refresh" size={14} />
            Ubah Status
          </button>
        ) : null}
        {totals.hasOngkir ? (
          <button
            type="button"
            onClick={onOngkir}
            className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-teal-pale text-xs font-bold text-teal-brand ring-1 ring-teal-brand/30 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-teal-brand/10"
          >
            <AppIcon name="truck" size={14} />
            Bayar Ongkir
          </button>
        ) : null}
      </div>
    </article>
  );
}
