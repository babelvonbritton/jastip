"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { FadeMarquee } from "@/components/FadeMarquee";
import { AppIcon } from "@/components/icons";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";
import { toast } from "@/lib/toast";
import { PAGE_SIZE } from "@/lib/orders/filters";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { Buyer } from "@/lib/orders/types";
import {
  ALPHA_LETTERS,
  buyerCounts,
  filterBuyers,
  formatChangeLogDate,
  presentAlphaLetters,
} from "./buyers";
import CustomerProfile from "./CustomerProfile";
import ExportImportBar from "@/features/export-import/ExportImportBar";

const btnSm =
  "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

export default function CustomersView({
  data,
  store,
  onRefresh,
  onEditBuyer,
  onQuickAddOrder,
  onOpenInvoice,
  resetNonce,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<void>;
  onEditBuyer: (buyer: Buyer) => void;
  onQuickAddOrder: (buyerId: number) => void;
  onOpenInvoice: (invoiceId: number) => void;
  resetNonce: number;
}) {
  const kursJual = data.meta.settings.kursJual || 130;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [letter, setLetter] = useState("#");
  const [pages, setPages] = useState(1);
  // The alphabet filter swaps the list: start at the top (v1.4.2).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [letter]);
  // Counts and the profile need the FULL Dexie data, not the trimmed
  // 6-month list — same reason as the old app's async IDB count that
  // corrects the badges to all-time values.
  const [fullData, setFullData] = useState<OrdersData | null>(null);
  const [profileBuyerId, setProfileBuyerId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ buyer: Buyer; active: number } | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const alphaScroll = useScrollEdges();

  useEffect(() => {
    let live = true;
    void store.loadFull().then((full) => {
      if (live) setFullData(full);
    });
    return () => {
      live = false;
    };
  }, [store, data]);

  // Search debounces 180ms, like the old scheduleSearch.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPages(1);
  }, [debouncedSearch, letter]);

  // After a buyer save (old saveBuyer): reset the alpha filter to '#'
  // and the page to 1, so the saved buyer is visible in the list.
  const resetNonceRef = useRef(resetNonce);
  useEffect(() => {
    if (resetNonceRef.current === resetNonce) return;
    resetNonceRef.current = resetNonce;
    setLetter("#");
    setPages(1);
  }, [resetNonce]);

  const buyers = fullData?.buyers ?? data.buyers;
  const presentLetters = useMemo(() => presentAlphaLetters(buyers), [buyers]);
  const filtered = useMemo(
    () => filterBuyers(buyers, debouncedSearch, letter),
    [buyers, debouncedSearch, letter],
  );
  const visible = filtered.slice(0, pages * PAGE_SIZE);
  const hasMore = visible.length < filtered.length;

  // Badge counts from the full data, per buyer.
  const counts = useMemo(() => {
    const full = fullData ?? data;
    const map = new Map<number, { orders: number; invoices: number }>();
    for (const b of buyers) map.set(b.id, buyerCounts(full.orders, full.invoices, b));
    return map;
  }, [buyers, fullData, data]);

  // Append-only paging: the sentinel appends the next page when it
  // scrolls into view, like the old VirtualScroll.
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
  }, [hasMore, filtered.length, pages]);

  async function askDelete(buyer: Buyer) {
    const active = await store.countActiveOrdersForBuyer(buyer.id);
    setDeleteTarget({ buyer, active });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const { buyer } = deleteTarget;
    setDeleteTarget(null);
    try {
      await store.deleteBuyerToTrash(buyer.id);
      toast(`${buyer.name} dipindahkan ke Sampah`);
      await onRefresh();
    } catch {
      toast("Gagal menghapus pembeli");
    }
  }

  const profileBuyer = profileBuyerId != null ? buyers.find((b) => b.id === profileBuyerId) ?? null : null;

  return (
    <div className="animate-screen-enter">
      <div className="mt-3 flex min-w-0 items-center gap-2 rounded-lg border border-line bg-cream px-3">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true" className="shrink-0 text-muted">
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama atau CUST-..."
          aria-label="Cari customer"
          className="min-h-11 w-full min-w-0 bg-transparent py-2 text-sm outline-none placeholder:text-muted"
        />
      </div>

      <ExportImportBar kind="customer" store={store} onRefresh={onRefresh} />

      <div className="relative mt-2" data-testid="alpha-bar">
        <div
          ref={alphaScroll.scrollRef}
          className="no-scrollbar flex gap-1 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Filter huruf awal"
        >
          {ALPHA_LETTERS.map((l) => {
            const has = l === "#" || presentLetters.has(l);
            const active = letter === l;
            return (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={l === "#" ? "Semua huruf" : `Huruf ${l}`}
                onClick={() => setLetter(l)}
                style={has ? undefined : { opacity: 0.3 }}
                className={`inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-1 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                  active ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
                }`}
              >
                {l}
              </button>
            );
          })}
        </div>
        <ScrollHint fadeTo="var(--color-paper)" atStart={alphaScroll.atStart} atEnd={alphaScroll.atEnd} />
      </div>

      <div id="customers-tab-list" className="mt-2">
        {visible.length === 0 ? (
          <div className="py-10 text-center text-muted">
            <p aria-hidden="true">
              <AppIcon name="user" size={32} />
            </p>
            <p className="mt-2 font-bold text-ink2">Belum ada data customer</p>
          </div>
        ) : (
          visible.map((b) => {
            const c = counts.get(b.id) ?? { orders: 0, invoices: 0 };
            const logs = (b.changeLog || []).slice().reverse();
            const shownLogs = logs.slice(0, 3);
            const moreLogs = logs.length - 3;
            return (
              <article
                key={b.id}
                id={`ci-${b.id}`}
                onClick={() => setProfileBuyerId(b.id)}
                className="mb-2 cursor-pointer rounded-xl border border-line bg-cream px-4 py-3 shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FadeMarquee className="text-sm font-bold text-maroon-deep">{b.name}</FadeMarquee>
                      {b.custId ? (
                        <span className="shrink-0 rounded-[5px] bg-amber-pale px-1.5 py-0.5 text-[11px] font-bold text-maroon">
                          {b.custId}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                      <AppIcon name="pin" size={12} />
                      {b.city || "Kota tidak diisi"}
                    </div>
                    {shownLogs.length > 0 ? (
                      <div className="mt-2 rounded-md border-l-2 border-amber-brand bg-paper px-2 py-1.5 text-[11px] leading-relaxed text-muted">
                        <span className="mb-0.5 flex items-center gap-1 font-bold text-amber-brand">
                          <AppIcon name="clipboard" size={12} />
                          Riwayat Perubahan
                        </span>
                        {shownLogs.map((cl, i) => (
                          <span key={`${cl.at}-${i}`} className="block">
                            <AppIcon name="edit" size={11} /> {cl.field} · {formatChangeLogDate(cl.at)}
                          </span>
                        ))}
                        {moreLogs > 0 ? <span className="opacity-60">+{moreLogs} perubahan lainnya</span> : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="rounded-full bg-[#e0f2fe] px-2 py-0.5 text-[11px] font-bold text-[#0284c7]">
                      {c.orders} Pesanan
                    </span>
                    <span className="rounded-full bg-[#d1fae5] px-2 py-0.5 text-[11px] font-bold text-[#065f46]">
                      {c.invoices} Invoice
                    </span>
                  </div>
                </div>
                {(b.wa || b.note) && (
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                    {b.wa ? (
                      <span className="inline-flex items-center gap-1">
                        <AppIcon name="phone" size={12} />
                        {b.wa}
                      </span>
                    ) : null}
                    {b.note ? (
                      <span className="inline-flex items-center gap-1">
                        <AppIcon name="edit" size={12} />
                        {b.note}
                      </span>
                    ) : null}
                  </div>
                )}
                <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
                  <button data-mutation
                    type="button"
                    onClick={() => onQuickAddOrder(b.id)}
                    className={`${btnSm} bg-maroon text-white`}
                  >
                    <AppIcon name="plus" size={14} />
                    Pesanan
                  </button>
                  <button data-mutation
                    type="button"
                    onClick={() => onEditBuyer(b)}
                    className={`${btnSm} bg-green-pale text-[#065f46] dark:text-green-brand`}
                  >
                    <AppIcon name="edit" size={14} />
                    Edit Profil
                  </button>
                  <button data-mutation
                    type="button"
                    onClick={() => void askDelete(b)}
                    className={`${btnSm} bg-red-50 text-red-600`}
                  >
                    <AppIcon name="trash" size={14} />
                    Hapus
                  </button>
                </div>
              </article>
            );
          })
        )}
        {hasMore ? (
          <div ref={sentinelRef} className="py-4 text-center text-sm text-muted">
            Memuat...
          </div>
        ) : null}
      </div>

      <Modal open={deleteTarget != null} onClose={() => setDeleteTarget(null)} title="Hapus Pembeli" autofocusClose={false}>
        <p className="whitespace-pre-line text-sm leading-relaxed">
          {deleteTarget
            ? deleteTarget.active > 0
              ? `${deleteTarget.buyer.name} masih punya ${deleteTarget.active} pesanan aktif (belum DELIVERED).\n\nPesanan tidak akan terhapus, tapi nama customer akan hilang dari daftar. Pindahkan ke Sampah?`
              : `Data ${deleteTarget.buyer.name} akan dipindahkan ke Sampah. Bisa dipulihkan selama 7 hari.`
            : ""}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteTarget(null)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Pembeli
          </button>
        </div>
      </Modal>

      {profileBuyer ? (
        <CustomerProfile
          buyer={profileBuyer}
          data={fullData ?? data}
          kursJual={kursJual}
          onClose={() => setProfileBuyerId(null)}
          onOpenInvoice={(invoiceId) => {
            setProfileBuyerId(null);
            onOpenInvoice(invoiceId);
          }}
        />
      ) : null}
    </div>
  );
}
