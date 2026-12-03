"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BackupBar from "@/components/BackupBar";
import { AppIcon } from "@/components/icons";
import Modal from "@/components/Modal";
import { toast } from "@/lib/toast";
import { rp } from "@/lib/orders/money";
import { PAGE_SIZE } from "@/lib/orders/filters";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { InvoiceRef, Order } from "@/lib/orders/types";
import { buildUnpaidText, invoiceTotals, isInvoiceSelesai } from "@/lib/invoices/totals";
import InvoiceCard from "./InvoiceCard";
import InvoicePreview from "./InvoicePreview";
import InvoiceStatusModal from "./InvoiceStatusModal";
import OngkirPaymentModal from "./OngkirPaymentModal";
import type { InvoiceFormState } from "./InvoiceFormModal";

// The invoices screen (old screen-invoices, Daftar view): header +
// backup bar, search, pay filter, unpaid-summary card, invoice cards
// with PAGE_SIZE 20 + IntersectionObserver sentinel, and the
// "selesai" hiding rule (completed invoices hidden by default, except
// while searching). Tapping Lihat first shows the old preview-confirm
// overlay, then the paper. Batch view, merge and move-batch live in a
// later slice — they are not faked here.
type PayFilter = "all" | "paid" | "unpaid";

const pillBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

export default function InvoicesScreen({
  data,
  store,
  onRefresh,
  onEdit,
  previewRequest,
  onPreviewRequestConsumed,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<OrdersData>;
  onEdit: (form: InvoiceFormState) => void;
  previewRequest: { id: number; nonce: number } | null;
  onPreviewRequestConsumed: () => void;
}) {
  const { orders, invoices, meta, trashCount } = data;
  const settings = meta.settings;
  const kursJual = settings.kursJual || 130;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [payFilter, setPayFilter] = useState<PayFilter>("all");
  const [showCompleted, setShowCompleted] = useState(false);
  const [pages, setPages] = useState(1);
  const [trashBounce, setTrashBounce] = useState(0);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [statusInv, setStatusInv] = useState<InvoiceRef | null>(null);
  const [ongkirInv, setOngkirInv] = useState<InvoiceRef | null>(null);
  const [deleteInv, setDeleteInv] = useState<InvoiceRef | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // A fresh invoice (from the form) opens its preview-confirm overlay.
  useEffect(() => {
    if (!previewRequest) return;
    setConfirmId(previewRequest.id);
    onPreviewRequestConsumed();
  }, [previewRequest, onPreviewRequestConsumed]);

  // Search debounces 180ms, like the old scheduleSearch.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const ordersById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const itemsFor = (inv: InvoiceRef): Order[] =>
    inv.orderIds.map((id) => ordersById.get(id)).filter(Boolean) as Order[];

  // All active invoices (merged excluded), newest invoice number first.
  const sorted = useMemo(
    () => invoices.filter((inv) => !(inv as unknown as { merged?: boolean }).merged).sort((a, b) => b.invNo - a.invNo),
    [invoices],
  );

  const searched = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (inv) =>
        `#inv${inv.invNo}`.includes(q) ||
        String(inv.invNo).includes(q) ||
        (inv.buyerName || "").toLowerCase().includes(q),
    );
  }, [sorted, debouncedSearch]);

  const payFiltered = useMemo(() => {
    if (payFilter === "all") return searched;
    return searched.filter((inv) => {
      const t = invoiceTotals(inv, itemsFor(inv), kursJual);
      return payFilter === "paid" ? t.isLunas : !t.isLunas;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, payFilter, orders, kursJual]);

  // Selesai hiding: default off, and never while searching.
  const { visible, hiddenCount } = useMemo(() => {
    if (debouncedSearch.trim() || showCompleted) return { visible: payFiltered, hiddenCount: 0 };
    let hidden = 0;
    const vis = payFiltered.filter((inv) => {
      if (isInvoiceSelesai(inv, itemsFor(inv), kursJual)) {
        hidden++;
        return false;
      }
      return true;
    });
    return { visible: vis, hiddenCount: hidden };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payFiltered, debouncedSearch, showCompleted, orders, kursJual]);

  const shown = visible.slice(0, pages * PAGE_SIZE);
  const hasMore = shown.length < visible.length;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) setPages((p) => p + 1);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, visible.length, pages]);

  useEffect(() => {
    setPages(1);
  }, [debouncedSearch, payFilter, showCompleted]);

  // Unpaid summary: global across all active invoices, shown only
  // when the pay filter is "unpaid" and there is anything outstanding.
  const unpaidTotal = useMemo(() => {
    if (payFilter !== "unpaid") return 0;
    return sorted.reduce((sum, inv) => {
      const t = invoiceTotals(inv, itemsFor(inv), kursJual);
      return sum + Math.max(0, t.due);
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, payFilter, orders, kursJual]);

  const lastBackupLabel = meta.settings.lastBackup
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(meta.settings.lastBackup))
    : "—";

  async function copyUnpaid() {
    const txt = buildUnpaidText(sorted, orders, kursJual);
    if (!txt) {
      toast("Tidak ada tagihan belum lunas");
      return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      toast("Ringkasan disalin!");
    } catch {
      toast("Tidak bisa otomatis — salin manual dari ringkasan");
    }
  }

  async function confirmDelete() {
    if (!deleteInv) return;
    try {
      await store.deleteInvoiceToTrash(deleteInv.id);
      toast("Invoice dipindahkan ke Sampah");
      setDeleteInv(null);
      setTrashBounce((k) => k + 1);
      await onRefresh();
    } catch {
      toast("Gagal menghapus invoice");
    }
  }

  const previewInv = previewId != null ? invoices.find((x) => x.id === previewId) : undefined;
  const confirmInv = confirmId != null ? invoices.find((x) => x.id === confirmId) : undefined;

  // The paper view replaces the list, like the old goScreen('preview').
  if (previewInv) {
    const items = itemsFor(previewInv)
      .slice()
      .sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id);
    return (
      <section id="modul-invoice" aria-labelledby="judul-invoice" className="scroll-mt-28">
        <InvoicePreview
          inv={previewInv}
          orders={items}
          settings={settings}
          logoData={meta.logoData || ""}
          store={store}
          onBack={() => setPreviewId(null)}
        />
      </section>
    );
  }

  return (
    <section id="modul-invoice" aria-labelledby="judul-invoice" className="scroll-mt-28">
      <div>
        <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
          <h1 id="judul-invoice" className="font-serif text-lg font-bold leading-6 text-maroon-deep">
            Invoice
          </h1>
          <p className="text-xs leading-4 text-muted">Semua invoice</p>
        </header>
        <BackupBar
          store={store}
          lastBackupLabel={lastBackupLabel}
          trashCount={trashCount}
          trashBounce={trashBounce}
          onRefresh={async () => {
            await onRefresh();
          }}
        />

        <div className="relative mt-3">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            id="inv-search"
            className="min-h-11 w-full rounded-lg border border-line bg-cream py-2 pl-9 pr-3 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 placeholder:text-muted focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. invoice atau nama customer..."
            autoComplete="off"
          />
        </div>

        <div className="mt-3 flex gap-1.5" role="tablist" aria-label="Filter pembayaran">
          {(
            [
              { value: "all", label: "Semua" },
              { value: "paid", label: "Lunas" },
              { value: "unpaid", label: "Belum Lunas" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={payFilter === tab.value}
              onClick={() => {
                setPayFilter(tab.value);
                setPages(1);
              }}
              className={`${pillBtn} flex-1 justify-center ${
                payFilter === tab.value
                  ? "bg-maroon text-white shadow-sm"
                  : "bg-cream text-ink2 ring-1 ring-line"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {payFilter === "unpaid" && unpaidTotal > 0 ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-line bg-cream px-3 py-2.5 shadow-sm">
            <span className="text-xs font-semibold text-muted">Total Sisa Tagihan</span>
            <span className="flex items-center gap-2">
              <span className="text-base font-extrabold text-maroon-deep">{rp(unpaidTotal)}</span>
              <button
                type="button"
                onClick={() => void copyUnpaid()}
                className="inline-flex min-h-8 items-center gap-1 rounded-full bg-paper px-2.5 text-xs font-bold text-maroon ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
              >
                <AppIcon name="mail" size={14} />
                Salin
              </button>
            </span>
          </div>
        ) : null}

        {hiddenCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowCompleted(true)}
            className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-amber-pale px-3 py-2.5 text-left text-xs font-semibold text-ink2 motion-safe:transition-colors hover:bg-amber-pale"
          >
            <span>{hiddenCount} invoice selesai disembunyikan</span>
            <span className="font-bold text-maroon">Tampilkan</span>
          </button>
        ) : showCompleted ? (
          <button
            type="button"
            onClick={() => setShowCompleted(false)}
            className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-amber-pale px-3 py-2.5 text-left text-xs font-semibold text-ink2 motion-safe:transition-colors hover:bg-amber-pale"
          >
            <span>Menampilkan semua invoice (termasuk yang selesai)</span>
            <span className="font-bold text-maroon">Sembunyikan</span>
          </button>
        ) : null}

        {shown.length === 0 ? (
          <div className="mt-3 rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm">
            <p className="font-bold text-maroon-deep">
              {hiddenCount > 0
                ? "Semua invoice sudah selesai"
                : debouncedSearch.trim() || payFilter !== "all"
                  ? "Tidak ada invoice yang cocok"
                  : "Belum ada invoice"}
            </p>
            <p className="mt-1 text-sm text-muted">
              Buat invoice baru dari tombol + di bawah.
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {shown.map((inv) => {
              const items = itemsFor(inv);
              const t = invoiceTotals(inv, items, kursJual);
              return (
                <InvoiceCard
                  key={inv.id}
                  inv={inv}
                  totals={t}
                  orders={items}
                  onView={() => setConfirmId(inv.id)}
                  onEdit={() => onEdit({ mode: "edit", invoice: inv })}
                  onDelete={() => setDeleteInv(inv)}
                  onStatus={() => setStatusInv(inv)}
                  onOngkir={() => setOngkirInv(inv)}
                />
              );
            })}
          </div>
        )}
        {hasMore ? (
          <div ref={sentinelRef} className="py-4 text-center text-sm text-muted">
            Memuat...
          </div>
        ) : null}
      </div>

      {/* Preview-confirm overlay (old viewInvoice): the cost breakdown
          first, then the paper on "Lihat Invoice". */}
      {confirmInv ? (
        <PreviewConfirm
          inv={confirmInv}
          orders={itemsFor(confirmInv)}
          kursJual={kursJual}
          onCancel={() => setConfirmId(null)}
          onOk={() => {
            setConfirmId(null);
            setPreviewId(confirmInv.id);
          }}
        />
      ) : null}

      {statusInv ? (
        <InvoiceStatusModal
          inv={statusInv}
          orders={itemsFor(statusInv)}
          kursJual={kursJual}
          store={store}
          open
          onClose={() => setStatusInv(null)}
          onApplied={() => void onRefresh()}
        />
      ) : null}

      {ongkirInv ? (
        <OngkirPaymentModal
          inv={ongkirInv}
          orders={itemsFor(ongkirInv)}
          kursJual={kursJual}
          store={store}
          open
          onClose={() => setOngkirInv(null)}
          // The modal stays open after a save, so re-point it at the
          // fresh invoice — otherwise it would keep showing the old
          // ongkir history and the stale sisa auto-fill.
          onChanged={async () => {
            const next = await onRefresh();
            setOngkirInv((cur) =>
              cur ? (next.invoices.find((x) => x.id === cur.id) ?? null) : null,
            );
          }}
        />
      ) : null}

      <Modal
        open={deleteInv !== null}
        onClose={() => setDeleteInv(null)}
        title="Hapus Invoice"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed">
          Invoice ini akan dipindahkan ke Sampah. Pesanan akan kembali tanpa nomor invoice. Bisa
          dipulihkan selama 7 hari.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteInv(null)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Invoice
          </button>
        </div>
      </Modal>
    </section>
  );
}

// The old viewInvoice confirm overlay: base rows + cost rows with the
// Total Barang / Total Shipping JP-ID split, then Total, paid and Sisa.
function PreviewConfirm({
  inv,
  orders,
  kursJual,
  onCancel,
  onOk,
}: {
  inv: InvoiceRef;
  orders: Order[];
  kursJual: number;
  onCancel: () => void;
  onOk: () => void;
}) {
  const t = invoiceTotals(inv, orders, kursJual);
  const baseRows: [string, string][] = [
    ["Customer", inv.buyerName || "—"],
    ["Invoice", `#INV${inv.invNo}${inv.batch ? ` · ${inv.batch}` : ""}`],
    ["Jumlah Item", `${orders.length} pesanan`],
    ["Kurs Jual", `Rp${kursJual.toLocaleString("id-ID")}/¥`],
  ];
  const costRows: [string, string, boolean][] = [];
  const hasAdj =
    inv.manualPrice != null || inv.ongkir || inv.ongkir2 || inv.ongkir3 || inv.diskon;
  if (hasAdj || t.subShip > 0) costRows.push(["Total Barang", rp(t.subSell), false]);
  if (t.subShip > 0) costRows.push(["Total Shipping JP-ID", rp(t.subShip), false]);
  if (inv.manualPrice != null) {
    costRows.push(["Harga Khusus", `+${rp(inv.manualPrice)}`, false]);
  } else {
    if (inv.ongkir)
      costRows.push([inv.ongkir2 || inv.ongkir3 ? "Ongkir JP-ID" : "Ongkir", `+${rp(inv.ongkir)}`, false]);
    if (inv.ongkir3) costRows.push(["Ongkir Domestik JP", `+${rp(inv.ongkir3)}`, false]);
    if (inv.ongkir2) costRows.push(["Ongkir Domestik", `+${rp(inv.ongkir2)}`, false]);
    if (inv.diskon) costRows.push(["Diskon", `−${rp(inv.diskon)}`, false]);
  }
  costRows.push(["Total", rp(t.grand), true]);
  if (t.totalPaid > 0) {
    if (t.paid > 0 && t.ongkirPaid > 0) {
      costRows.push(["Dibayar (pesanan)", `−${rp(t.paid)}`, false]);
      costRows.push(["Dibayar (ongkir)", `−${rp(t.ongkirPaid)}`, false]);
      costRows.push(["Total Dibayar", `−${rp(t.totalPaid)}`, false]);
    } else {
      costRows.push(["Sudah Dibayar", `−${rp(t.totalPaid)}`, false]);
    }
  }
  costRows.push(["Sisa", rp(t.due), true]);

  return (
    <Modal open onClose={onCancel} title={`Invoice #INV${inv.invNo}`}>
      <div className="space-y-1.5 text-sm">
        {baseRows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <span className="text-muted">{label}</span>
            <span className="text-right font-semibold text-ink">{value}</span>
          </div>
        ))}
        <div className="my-2 border-t-[1.5px] border-line" />
        {costRows.map(([label, value, strong]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <span className="text-muted">{label}</span>
            <span className={`text-right ${strong ? "font-extrabold text-maroon-deep" : "font-semibold text-ink"}`}>
              {value}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={onOk}
          className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-deep"
        >
          Lihat Invoice
        </button>
      </div>
    </Modal>
  );
}
