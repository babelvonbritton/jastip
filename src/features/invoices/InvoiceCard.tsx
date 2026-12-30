"use client";

import { useEffect, useRef, useState } from "react";
import { FadeMarquee } from "@/components/FadeMarquee";
import { rp } from "@/lib/orders/money";
import { AppIcon } from "@/components/icons";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import type { InvoiceTotals } from "@/lib/invoices/totals";

const btn =
  "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-[10px] px-3 text-sm font-extrabold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
const menuBtn =
  "flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left text-sm font-semibold text-ink2 motion-safe:animate-menu-item-in motion-safe:transition-all motion-safe:duration-150 hover:bg-amber-pale hover:pl-4 active:bg-amber-pale active:scale-[0.99]";

// Kartu invoice: sisa sebagai angka utama, aksi utama berlabel, aksi lain di menu.
export default function InvoiceCard({
  inv,
  totals,
  orders,
  checked,
  folderName,
  foldersExist,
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
  folderName?: string | null;
  foldersExist?: boolean;
  onToggleCheck: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStatus: () => void;
  onOngkir: () => void;
  onFolderMenu: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuUp, setMenuUp] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);
  // Menu menutup dengan animasi sebelum aksi dijalankan.
  const pendingAction = useRef<(() => void) | undefined>(undefined);
  const finishClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setMenuOpen(false);
    setMenuClosing(false);
    pendingAction.current?.();
    pendingAction.current = undefined;
  };
  const closeMenu = (action?: () => void) => {
    if (menuClosing) return;
    pendingAction.current = action;
    setMenuClosing(true);
    closeTimer.current = setTimeout(finishClose, 220);
  };
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeMenu(); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen, menuClosing]);
  const lunas = totals.due <= 0;
  const showStatus = orders.length > 0;
  const statusInMainRow = showStatus && !totals.hasOngkir;
  return (
    <article id={`ivi-${inv.id}`} className={`relative rounded-xl border border-line bg-cream p-3 shadow-sm ${menuOpen ? "z-30" : ""}`}>
      <div className="flex items-start gap-1">
        <button
          type="button"
          aria-pressed={checked}
          aria-label={`Pilih invoice #INV${inv.invNo}`}
          onClick={onToggleCheck}
          className="-ml-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center"
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-md border text-[11px] font-bold motion-safe:transition-colors ${
              checked ? "border-maroon bg-maroon text-white" : "border-line bg-paper text-transparent"
            }`}
          >
            ✓
          </span>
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
          {folderName ? (
            <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-paper px-2.5 py-1 text-[11px] font-bold text-ink2 ring-1 ring-line">
              <AppIcon name="folder" size={12} className="text-amber-brand" />
              {folderName}
            </span>
          ) : foldersExist ? (
            <p className="mt-1 text-xs text-muted">Belum masuk folder</p>
          ) : null}
          <p className="mt-1 text-xs leading-5 text-ink2">
            Item dibayar: <strong className="text-green-brand">{rp(totals.paid)}</strong>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-base font-extrabold leading-5 text-maroon-deep">{rp(totals.grand)}</p>
          <p className="mt-0.5 text-xs text-muted">Total tagihan</p>
        </div>
      </div>

      <div
        className={`mt-2.5 flex items-baseline justify-between gap-3 rounded-[10px] px-3 py-2.5 ${
          lunas ? "bg-green-pale" : "bg-amber-pale"
        }`}
      >
        <span
          className={`text-xs font-bold uppercase tracking-wide ${
            lunas ? "text-green-brand" : "text-amber-brand"
          }`}
        >
          {lunas ? "Lunas" : "Sisa"}
        </span>
        <span className="text-right">
          <strong
            className={`block text-xl font-extrabold leading-6 ${
              lunas ? "text-green-brand" : "text-maroon"
            }`}
          >
            {rp(Math.max(0, totals.due))}
          </strong>
          {totals.hasOngkir ? (
            <small className="block text-[11px] font-semibold text-muted">
              {totals.ongkirLunas ? "Ongkir lunas" : `Ongkir sisa ${rp(totals.ongkirSisa)}`}
            </small>
          ) : null}
        </span>
      </div>

      <div className="relative mt-2.5 flex gap-2">
        <button
          type="button"
          aria-label={`Lihat invoice #INV${inv.invNo}`}
          onClick={onView}
          className={`${btn} flex-[1.35] whitespace-nowrap bg-maroon px-2 text-white hover:bg-maroon-dark`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="17" height="17" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          Lihat Invoice
        </button>
        {statusInMainRow ? (
          <button data-mutation
            type="button"
            onClick={onStatus}
            className={`${btn} flex-1 whitespace-nowrap bg-paper px-2 text-[13px] text-ink2 ring-1 ring-line hover:bg-amber-pale`}
          >
            <AppIcon name="refresh" size={15} />
            Ubah Status
          </button>
        ) : null}
        <button data-mutation
          ref={triggerRef}
          type="button"
          aria-label={`Aksi lain invoice #INV${inv.invNo}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            if (menuOpen) return closeMenu();
            const r = triggerRef.current?.getBoundingClientRect();
            setMenuUp(!!r && window.innerHeight - r.bottom < 210);
            setMenuOpen(true);
          }}
          className={`${btn} w-12 shrink-0 px-0 ring-1 motion-safe:active:scale-90 ${
            menuOpen
              ? "bg-amber-pale text-maroon ring-amber-brand shadow-[0_0_0_3px_var(--color-amber-pale)]"
              : "bg-paper text-ink2 ring-line hover:bg-amber-pale hover:text-maroon"
          }`}
        >
          <span className={`inline-flex motion-safe:transition-transform motion-safe:duration-200 ${menuOpen ? "rotate-90" : ""}`}>
            <AppIcon name="moreVertical" size={18} />
          </span>
        </button>
      {menuOpen ? (
        <div
          ref={menuRef}
          role="menu"
          onAnimationEnd={(e) => { if (menuClosing && e.target === e.currentTarget) finishClose(); }}
          className={`absolute right-0 z-20 w-60 ${menuUp ? "bottom-full mb-2 origin-bottom-right" : "top-full mt-2 origin-top-right"} overflow-hidden rounded-xl border border-line bg-cream shadow-xl ring-1 ring-black/5 ${
            menuClosing ? "motion-safe:animate-menu-pop-out" : "motion-safe:animate-menu-pop-in"
          }`}
        >
          <button data-mutation
            type="button"
            aria-label={`Edit invoice #INV${inv.invNo}`}
            onClick={() => closeMenu(onEdit)}
            className={menuBtn}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
              <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
            </svg>
            Edit Invoice
          </button>
          <button data-mutation
            type="button"
            aria-label={`Opsi folder invoice #INV${inv.invNo}`}
            onClick={() => closeMenu(onFolderMenu)}
            style={{ animationDelay: "35ms" }}
            className={`${menuBtn} border-t border-line`}
          >
            <AppIcon name="folder" size={16} className="text-amber-brand" />
            Pindah ke Folder
          </button>
          <button data-mutation
            type="button"
            aria-label={`Hapus invoice #INV${inv.invNo}`}
            onClick={() => closeMenu(onDelete)}
            style={{ animationDelay: "70ms" }}
            className={`${menuBtn} border-t border-line text-red-600 hover:bg-red-50 active:bg-red-50`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15" aria-hidden="true">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
            Hapus Invoice
          </button>
        </div>
      ) : null}
      </div>

      {totals.hasOngkir ? (
        <div className="mt-2 flex gap-2">
          {showStatus ? (
            <button data-mutation
              type="button"
              onClick={onStatus}
              className={`${btn} flex-1 whitespace-nowrap bg-paper px-2 text-[13px] text-ink2 ring-1 ring-line hover:bg-amber-pale`}
            >
              <AppIcon name="refresh" size={15} />
              Ubah Status
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOngkir}
            className={`${btn} flex-1 whitespace-nowrap bg-teal-pale px-2 text-[13px] text-teal-brand ring-1 ring-teal-brand/30 hover:bg-teal-brand/10`}
          >
            <AppIcon name="truck" size={15} />
            Bayar Ongkir
          </button>
        </div>
      ) : null}
    </article>
  );
}
