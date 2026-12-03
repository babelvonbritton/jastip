"use client";

import { useEffect, useRef, useState } from "react";
import { FadeMarquee } from "@/components/FadeMarquee";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { itemSell, orderTotals, payValuesNeedSmall, rp, staleBadge } from "@/lib/orders/money";
import type { OrdersStore } from "@/lib/orders/store";
import {
  STATUS_LABELS,
  type Order,
  type OrderStatus,
  type Product,
  type StatusFilter,
} from "@/lib/orders/types";
import { orderToSaveInput } from "./saveInput";

// Status badge colors read from the old app's b-* classes.
export const STATUS_BADGE: Record<OrderStatus, string> = {
  UNPURCHASED: "bg-[#f1f5f9] text-[#475569]",
  ORDERED: "bg-[#fef9c3] text-[#713f12]",
  "WAITING SELLER": "bg-[#e0f2fe] text-[#0284c7]",
  "OTW JP WH": "bg-[#f5f3ff] text-[#7c3aed]",
  "ARRIVED JP WH": "bg-[#fffbeb] text-[#92400e]",
  "OTW ID": "bg-[#fce7f3] text-[#9d174d]",
  "WR ID": "bg-[#ede9fe] text-[#5b21b6]",
  "OTW CS": "bg-[#fef3c7] text-[#92400e]",
  DELIVERED: "bg-[#d1fae5] text-[#065f46]",
  CANCELED: "bg-[#fee2e2] text-[#991b1b]",
};

const btnSm =
  "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
// Short date for the card meta line: "2025-03-20" -> "20 Mar 2025".
function formatShortDate(date: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return date;
  return `${d} ${months[m - 1]} ${y}`;
}

function formatLogAt(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function OrderCard({
  order,
  kursJual,
  kursBeli,
  invoiceLunas,
  statusFilter,
  products,
  checked,
  onToggleCheck,
  onEdit,
  onReorder,
  onPay,
  onCreateInvoice,
  onTrashed,
  store,
}: {
  order: Order;
  kursJual: number;
  kursBeli: number;
  invoiceLunas: boolean;
  statusFilter: StatusFilter;
  products: Product[];
  checked: boolean;
  onToggleCheck: (id: number) => void;
  onEdit: (order: Order) => void;
  onReorder: (product: Product) => void;
  onPay: (order: Order) => void;
  onCreateInvoice: () => void;
  onTrashed: () => void;
  store: OrdersStore;
}) {
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPhotoDelete, setConfirmPhotoDelete] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const lastOrderRef = useRef(order);

  // After a save the parent reloads from Dexie and hands the card a
  // fresh order object (same id, new identity) while the photo lives in
  // the images store — the order record itself stays lean (img: '').
  // Drop the cached empty result so the lazy loader re-fetches the
  // photo. Untouched cards keep their cached result: filter/search
  // renders reuse the same order objects, so identity only changes on
  // a reload. A deleted photo cannot come back this way — its delete
  // clears the images store, so the re-fetch still returns ''.
  useEffect(() => {
    if (lastOrderRef.current !== order) {
      lastOrderRef.current = order;
      if (imgLoaded) {
        setImgLoaded(false);
        setImgSrc(null);
      }
    }
  }, [order, imgLoaded]);

  // Lazy-load the order photo only once the thumb scrolls near the
  // viewport, like the old ImageLoader observer.
  useEffect(() => {
    const el = thumbRef.current;
    if (!el || imgLoaded) return;
    if (typeof IntersectionObserver === "undefined") {
      setImgLoaded(true);
      void store.getOrderImage(order.id).then((b64) => setImgSrc(b64 || ""));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        setImgLoaded(true);
        void store.getOrderImage(order.id).then((b64) => setImgSrc(b64 || ""));
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [imgLoaded, order.id, store]);

  useEffect(() => {
    const dialog = lightboxRef.current;
    if (!dialog) return;
    if (lightboxOpen && !dialog.open) dialog.showModal();
    if (!lightboxOpen && dialog.open) dialog.close();
  }, [lightboxOpen]);

  // The old card uses kbEff = order.kursBeli || settings.kursBeli || 125.
  const totals = orderTotals(order, kursJual, order.kursBeli || kursBeli, invoiceLunas);
  // The pay box is the card's money summary, so its values run large
  // (16px) while the price line above shrinks to 13px — unless any
  // value is long, in which case all three shrink together (see
  // payValuesNeedSmall) so the row keeps one size.
  const payValueCls = payValuesNeedSmall([
    rp(totals.totalOwed),
    rp(totals.paid),
    rp(totals.due),
  ])
    ? "text-[13px]"
    : "text-[16px]";
  const sell = itemSell(order, kursJual);
  const stale = staleBadge(order.date);
  const product = order.productId != null
    ? products.find((p) => p.id === order.productId)
    : undefined;
  const priceHint =
    order.currency === "idr" && order.idr
      ? `${rp(order.idr)}${sell.qty > 1 ? ` ×${sell.qty}` : ""} → ¥${(order.jpy || 0).toLocaleString("id-ID")}`
      : order.jpy
        ? `¥${order.jpy.toLocaleString("id-ID")}${sell.qty > 1 ? ` ×${sell.qty}` : ""} → ${rp(sell.sell)}${order.kursJualCustom > 0 ? " (kurs custom)" : ""}`
        : "";

  async function confirmDeleteOrder() {
    setConfirmDelete(false);
    setRemoving(true);
    const el = cardRef.current;
    if (el) {
      const h = el.offsetHeight;
      el.style.height = `${h}px`;
      requestAnimationFrame(() => {
        el.style.height = "0px";
        el.style.opacity = "0";
        el.style.marginTop = "0";
        el.style.marginBottom = "0";
        el.style.paddingTop = "0";
        el.style.paddingBottom = "0";
        el.style.borderWidth = "0";
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 280));
    try {
      await store.deleteToTrash([order.id]);
      toast("Pesanan dipindahkan ke Sampah");
      onTrashed();
    } catch {
      toast("Gagal menghapus pesanan");
      setRemoving(false);
    }
  }

  async function confirmDeletePhoto() {
    setConfirmPhotoDelete(false);
    try {
      await store.saveOrder(
        orderToSaveInput(order, { photoDeleted: true, img: "" }),
      );
      setImgSrc("");
      toast("Foto dihapus");
    } catch {
      toast("Gagal menghapus foto");
    }
  }

  return (
    <article
      ref={cardRef}
      id={`oi-${order.id}`}
      className={`mb-3 rounded-xl border border-line bg-cream p-3 shadow-sm animate-screen-enter${removing ? " item-removing" : ""}`}
    >
      <div className="flex gap-3">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            aria-label={`Pilih pesanan ${order.code || order.id}`}
            onClick={() => onToggleCheck(order.id)}
            className={`flex h-5 w-5 items-center justify-center rounded-[5px] border-2 text-white motion-safe:transition-all motion-safe:duration-150 ${
              checked ? "border-maroon bg-maroon" : "border-line bg-cream"
            }`}
          >
            {checked ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" width="12" height="12" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : null}
          </button>
          <div
            ref={thumbRef}
            className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-line bg-paper ${imgSrc ? "loaded" : ""}`}
          >
            {imgSrc ? (
              <>
                <button
                  type="button"
                  aria-label={`Lihat foto ${order.code || "pesanan"}`}
                  onClick={() => setLightboxOpen(true)}
                  className="block h-full w-full"
                >
                  <img src={imgSrc} alt="" className="h-full w-full object-cover" />
                </button>
                <button
                  type="button"
                  aria-label="Hapus foto"
                  title="Hapus foto"
                  onClick={(event) => {
                    event.stopPropagation();
                    setConfirmPhotoDelete(true);
                  }}
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-ink/70 text-xs text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
                >
                  ✕
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label="Tambah foto"
                title="Tambah foto"
                onClick={() => onEdit(order)}
                className="flex h-full w-full items-center justify-center border-2 border-dashed border-line bg-cream text-muted motion-safe:transition-colors hover:border-maroon hover:text-maroon"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20" aria-hidden="true">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
            )}
          </div>
          {order.weight ? (
            <span className="flex w-14 items-center justify-center gap-0.5 whitespace-nowrap text-[11px] font-semibold text-muted">
              <AppIcon name="balance" size={12} />
              {order.weight}g
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <FadeMarquee className="text-[15px] font-bold text-maroon-deep">
                {order.code || product?.name || "Tanpa kode"}
                {sell.qty > 1 ? (
                  <span className="ml-1 rounded bg-amber-pale px-1.5 py-0.5 align-middle text-[11px] font-bold text-amber-brand">
                    Qty {sell.qty}
                  </span>
                ) : null}
                {order.invNo ? (
                  <span className="ml-1 rounded bg-amber-pale px-1.5 py-0.5 align-middle text-[11px] font-bold text-amber-brand">
                    #INV{order.invNo}
                  </span>
                ) : null}
              </FadeMarquee>
              <FadeMarquee className="mt-0.5 text-xs text-muted">
                {order.buyerName}
                {order.buyerCity ? ` · ${order.buyerCity}` : ""}
              </FadeMarquee>
              {order.reseller ? (
                <span className="mt-1 inline-block rounded bg-amber-pale px-1.5 py-0.5 text-[11px] font-semibold text-amber-brand">
                  RS: {order.reseller}
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <div className="flex flex-wrap items-center justify-end gap-1">
                <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE[order.status]}`}>
                  {STATUS_LABELS[order.status] ?? order.status}
                </span>
                {stale ? (
                  <span className="rounded bg-paper px-1.5 py-0.5 text-[11px] font-bold text-muted ring-1 ring-line">
                    {stale}
                  </span>
                ) : null}
                {!order.invNo && statusFilter === "noinv" ? (
                  <span className="rounded border border-dashed border-line bg-paper px-1.5 py-0.5 text-[11px] font-bold text-muted">
                    Tanpa Invoice
                  </span>
                ) : null}
              </div>
              {order.date ? (
                <span className="whitespace-nowrap text-[11px] text-muted">
                  {formatShortDate(order.date)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-2.5 border-t border-line pt-2.5">
            {priceHint ? (
              <div className="text-[13px] font-semibold text-ink">{priceHint}</div>
            ) : null}
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
              {sell.extra > 0 ? (
                <span className="font-medium text-teal-brand">+ Shipping JP-ID {rp(sell.extra)}</span>
              ) : null}
              <span className="font-semibold text-teal-brand">+{rp(totals.profitKurs)} kurs</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-3 rounded-lg border border-line bg-paper p-2.5">
        <div>
          <p className="text-[10px] font-bold tracking-wide text-muted">TOTAL</p>
          <p className={`${payValueCls} whitespace-nowrap font-bold`}>{rp(totals.totalOwed)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold tracking-wide text-muted">DIBAYAR</p>
          <p className={`${payValueCls} whitespace-nowrap font-bold text-green-brand`}>{rp(totals.paid)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold tracking-wide text-muted">SISA</p>
          <p
            className={`${payValueCls} whitespace-nowrap font-bold ${
              totals.due > 0 ? "text-maroon" : "text-green-brand"
            }`}
          >
            {rp(totals.due)}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onPay(order)} className={`${btnSm} bg-violet-100 text-violet-800`}>
          <AppIcon name="payment" size={14} />
          Bayar
        </button>
        <button type="button" onClick={() => onEdit(order)} className={`${btnSm} bg-amber-pale text-amber-brand`}>
          <AppIcon name="edit" size={14} />
          Edit
        </button>
        {product ? (
          <button
            type="button"
            onClick={() => onReorder(product)}
            className={`${btnSm} bg-violet-100 text-violet-800`}
          >
            ↻ Ulang
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Hapus pesanan"
          onClick={() => setConfirmDelete(true)}
          className={`${btnSm} bg-red-50 text-red-600`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14" aria-hidden="true">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </button>
        {statusFilter === "noinv" ? (
          <button
            type="button"
            onClick={onCreateInvoice}
            className={`${btnSm} bg-maroon text-white`}
          >
            Invoice
          </button>
        ) : null}
        {(order.statusLog?.length ?? 0) > 1 ? (
          <button
            type="button"
            aria-expanded={showLog}
            onClick={() => setShowLog((v) => !v)}
            className={`${btnSm} bg-amber-pale text-amber-brand`}
          >
            Riwayat
          </button>
        ) : null}
      </div>

      {showLog ? (
        <div className="mt-2 space-y-1 border-t border-line pt-2">
          {[...(order.statusLog ?? [])].reverse().map((entry, i) => (
            <div key={`${entry.at}-${i}`} className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE[entry.status]}`}>
                {entry.status}
              </span>
              <span className="text-muted">{formatLogAt(entry.at)}</span>
              {entry.note ? <span className="text-ink2">{entry.note}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      <dialog
        ref={lightboxRef}
        aria-label={`Foto ${order.code || "pesanan"}`}
        onClick={(event) => {
          if (event.target === lightboxRef.current) setLightboxOpen(false);
        }}
        onClose={() => setLightboxOpen(false)}
        className="max-w-[92vw] rounded-xl border-0 bg-transparent p-0"
      >
        {imgSrc ? (
          <div className="animate-lb-fade">
            <img src={imgSrc} alt={`Foto ${order.code || "pesanan"}`} className="max-h-[80vh] max-w-full rounded-xl object-contain" />
          </div>
        ) : null}
      </dialog>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Hapus Pesanan"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed">
          Pesanan ini akan dipindahkan ke Sampah. Bisa dipulihkan selama 7 hari.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmDelete(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmDeleteOrder()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Pesanan
          </button>
        </div>
      </Modal>

      <Modal
        open={confirmPhotoDelete}
        onClose={() => setConfirmPhotoDelete(false)}
        title="Hapus Foto"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed">
          Hapus foto pesanan ini? Data pesanan tetap tersimpan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmPhotoDelete(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmDeletePhoto()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Foto
          </button>
        </div>
      </Modal>
    </article>
  );
}
