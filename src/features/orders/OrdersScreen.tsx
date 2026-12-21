"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BackupBar, { downloadBlob } from "@/components/BackupBar";
import Modal from "@/components/Modal";
import ModalPicker from "@/components/ModalPicker";
import { toast } from "@/lib/toast";
import { buildSelectedCsv } from "@/lib/orders/csv";
import {
  applyOrderFilters,
  countActiveAdvanced,
  EMPTY_ADVANCED,
  PAGE_SIZE,
  sortOrders,
  unpaidSummary,
  type AdvancedFilters,
} from "@/lib/orders/filters";
import { rp } from "@/lib/orders/money";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import {
  STATUSES,
  SUBTABS,
  type Buyer,
  type Order,
  type OrderSortMode,
  type OrderStatus,
  type PayFilter,
  type Product,
  type StatusFilter,
} from "@/lib/orders/types";
import OrderCard from "./OrderCard";
import { batchDisplayName, batchKeyOf } from "@/lib/dashboard";
import CustomersView from "@/features/buyers/CustomersView";
import ProductsView from "@/features/products/ProductsView";
import { AppIcon, type IconName } from "@/components/icons";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";
const actionBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-[10px] px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
// Status subtabs ride the old .subtabs/.stab track: a paper track
// with small square-ish tabs, the active one white with a shadow.
const subtabBtn =
  "inline-flex min-h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] px-2 py-1.5 text-[11px] font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

export default function OrdersScreen({
  data,
  store,
  onRefresh,
  onEdit,
  onReorder,
  onPay,
  onCreateInvoice,
  onOpenCalculator,
  onEditBuyer,
  onEditProduct,
  onQuickAddOrder,
  onOpenInvoice,
  onOpenTrash,
  customersResetNonce,
  productsResetNonce,
  lunasInvoiceIds,
  filterRequest,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<void>;
  onEdit: (order: Order) => void;
  onReorder: (product: Product) => void;
  onPay: (order: Order) => void;
  onCreateInvoice: (orderIds: number[]) => void;
  onOpenCalculator: () => void;
  onEditBuyer: (buyer: Buyer) => void;
  onEditProduct: (product: Product) => void;
  onQuickAddOrder: (buyerId: number) => void;
  onOpenInvoice: (invoiceId: number) => void;
  onOpenTrash: () => void;
  customersResetNonce: number;
  productsResetNonce: number;
  lunasInvoiceIds: Set<number>;
  // Dashboard shortcut (v1.3.0): land on the orders view with the
  // requested status/pay/batch filter applied. Nonce-keyed so the
  // same shortcut can fire twice.
  filterRequest?: {
    status?: StatusFilter;
    pay?: PayFilter;
    batch?: string;
    nonce: number;
  } | null;
}) {
  const { orders, buyers, products, invoices, meta, trashCount } = data;
  const kursJual = meta.settings.kursJual || 130;
  const kursBeli = meta.settings.kursBeli || 125;

  const [mainView, setMainView] = useState<"orders" | "customers" | "products">("orders");
  // A buyer save (or the roadmap "Pembeli" entry) switches to the
  // Customer view and resets its filter + page, like the old
  // saveBuyer. The nonce changes identity on each request.
  const customersNonceRef = useRef(customersResetNonce);
  useEffect(() => {
    if (customersNonceRef.current === customersResetNonce) return;
    customersNonceRef.current = customersResetNonce;
    setMainView("customers");
  }, [customersResetNonce]);
  // Same for a product save (or the roadmap "Produk" entry).
  const productsNonceRef = useRef(productsResetNonce);
  useEffect(() => {
    if (productsNonceRef.current === productsResetNonce) return;
    productsNonceRef.current = productsResetNonce;
    setMainView("products");
  }, [productsResetNonce]);
  // Scroll affordance for the two horizontal strips: one shared
  // hook + component each, so the chevron can never hide on one
  // strip and not the other.
  const statusScroll = useScrollEdges();
  const bulkScroll = useScrollEdges();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [payFilter, setPayFilter] = useState<PayFilter>("all");
  const [batchFilter, setBatchFilter] = useState<string | null>(null);
  // Switching sub-menu or list filter always starts at the top
  // (v1.4.2, like the main tabs in BerandaShell). Search typing and
  // the sort picker deliberately do not reset.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [mainView, statusFilter, payFilter, batchFilter]);
  const filterRequestNonceRef = useRef(0);
  useEffect(() => {
    if (!filterRequest || filterRequest.nonce === filterRequestNonceRef.current)
      return;
    filterRequestNonceRef.current = filterRequest.nonce;
    setMainView("orders");
    setStatusFilter(filterRequest.status ?? "all");
    setPayFilter(filterRequest.pay ?? "all");
    setBatchFilter(filterRequest.batch ?? null);
    setChecked(new Set());
    setPages(1);
  }, [filterRequest]);
  // Order list sort (v1.3.2): persisted in settings, latest
  // updated first unless the user picks another order.
  const [orderSort, setOrderSort] = useState<OrderSortMode>(
    meta.settings.orderSort ?? "updated-desc",
  );
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [advanced, setAdvanced] = useState<AdvancedFilters>(EMPTY_ADVANCED);
  const [draftAdvanced, setDraftAdvanced] = useState<AdvancedFilters>(EMPTY_ADVANCED);
  const [filterOpen, setFilterOpen] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [pages, setPages] = useState(1);
  const [trashBounce, setTrashBounce] = useState(0);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkStatusValue, setBulkStatusValue] = useState("");
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Parent-invoice lookup for the lunas override (card Sisa 0).
  const invoiceIdByOrder = useMemo(() => {
    const map = new Map<number, number>();
    for (const inv of invoices) for (const id of inv.orderIds) map.set(id, inv.id);
    return map;
  }, [invoices]);

  function isInvoiceLunas(order: Order): boolean {
    const invId = invoiceIdByOrder.get(order.id);
    return invId != null && lunasInvoiceIds.has(invId);
  }

  // Search debounces 180ms, like the old scheduleSearch.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Toggling a status filter, the search, or the advanced filter resets
  // the pay filter to 'all' and clears the selection (old filterOrders).
  function resetPayAndSelection() {
    setPayFilter("all");
    setChecked(new Set());
  }

  function handleStatusFilter(value: StatusFilter) {
    setStatusFilter(value);
    resetPayAndSelection();
    setPages(1);
  }

  useEffect(() => {
    // Runs when the debounced search actually changes, not on each keystroke.
    resetPayAndSelection();
    setPages(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  useEffect(() => {
    setPages(1);
  }, [statusFilter, payFilter, advanced]);

  const filtered = useMemo(
    () =>
      sortOrders(
        applyOrderFilters({
          orders,
          buyers,
          products,
          invoices,
          search: debouncedSearch,
          advanced,
          status: statusFilter,
          pay: payFilter,
          kursJual,
        }).filter(
          (o) => batchFilter == null || batchKeyOf(o, invoices) === batchFilter,
        ),
        orderSort,
      ),
    [orders, buyers, products, invoices, debouncedSearch, advanced, statusFilter, payFilter, batchFilter, kursJual, orderSort],
  );

  const visible = filtered.slice(0, pages * PAGE_SIZE);
  const hasMore = visible.length < filtered.length;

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

  const activeAdvancedCount = countActiveAdvanced(advanced);
  const unpaidTotal = payFilter === "unpaid" ? unpaidSummary(filtered, kursJual) : 0;
  const allChecked = filtered.length > 0 && filtered.every((o) => checked.has(o.id));
  const someChecked = filtered.some((o) => checked.has(o.id));
  const selectedOrders = filtered.filter((o) => checked.has(o.id));

  function toggleCheck(id: number) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setChecked((current) => {
      const next = new Set(current);
      if (allChecked) {
        for (const o of filtered) next.delete(o.id);
      } else {
        for (const o of filtered) next.add(o.id);
      }
      return next;
    });
  }

  function bumpTrash() {
    setTrashBounce((k) => k + 1);
  }

  async function handleRefreshAfterTrash() {
    bumpTrash();
    await onRefresh();
  }

  function handleBulkCsv() {
    if (!selectedOrders.length) {
      toast("Pilih pesanan dulu!");
      return;
    }
    const { csv, filename } = buildSelectedCsv(selectedOrders, kursJual, kursBeli);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
    toast("CSV berhasil diunduh!");
  }

  // Bulk archive (old archiveSelectedOrders, flag version — see
  // store.archiveOrders): the orders leave the active list but keep
  // their invoice link and photos, so the archive is reversible
  // from the Arsip screen.
  async function confirmBulkArchive() {
    setBulkArchiveOpen(false);
    const ids = selectedOrders.map((o) => o.id);
    if (!ids.length) return;
    try {
      const { archived } = await store.archiveOrders(ids);
      toast(`${archived} pesanan diarsipkan.`);
      setChecked(new Set());
      await onRefresh();
    } catch {
      toast("Gagal mengarsipkan pesanan");
    }
  }

  async function confirmBulkDelete() {
    setBulkDeleteOpen(false);
    const ids = selectedOrders.map((o) => o.id);
    if (!ids.length) return;
    try {
      await store.deleteToTrash(ids);
      toast(`${ids.length} pesanan dipindahkan ke Sampah.`);
      setChecked(new Set());
      bumpTrash();
      await onRefresh();
    } catch {
      toast("Gagal menghapus pesanan");
    }
  }

  async function applyBulkStatus() {
    if (!bulkStatusValue) {
      toast("Pilih status baru dulu!");
      return;
    }
    const ids = selectedOrders.map((o) => o.id);
    try {
      await store.applyBulkStatus(ids, bulkStatusValue as OrderStatus);
      toast(`${ids.length} pesanan diperbarui ke ${bulkStatusValue}!`);
      setChecked(new Set());
      setBulkStatusOpen(false);
      setBulkStatusValue("");
      await onRefresh();
    } catch {
      toast("Gagal mengubah status");
    }
  }

  const lastBackupLabel = meta.settings.lastBackup
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(meta.settings.lastBackup))
    : "—";

  return (
    <div>
      <BackupBar
        store={store}
        lastBackupLabel={lastBackupLabel}
        trashCount={trashCount}
        trashBounce={trashBounce}
        onRefresh={onRefresh}
        onOpenTrash={onOpenTrash}
      />

      <div className="mt-3 flex gap-2" role="tablist" aria-label="Tampilan utama">
        {(
          [
            { value: "orders", label: "Pesanan", icon: "package" as IconName },
            { value: "customers", label: "Customer", icon: "user" as IconName },
            { value: "products", label: "Produk", icon: "cart" as IconName },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={mainView === tab.value}
            onClick={() => setMainView(tab.value)}
            className={`${actionBtn} flex-1 justify-center ${
              mainView === tab.value
                ? "bg-maroon text-white shadow-sm"
                : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            <AppIcon name={tab.icon} size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {mainView === "customers" ? (
        <CustomersView
          data={data}
          store={store}
          onRefresh={onRefresh}
          onEditBuyer={onEditBuyer}
          onQuickAddOrder={onQuickAddOrder}
          onOpenInvoice={onOpenInvoice}
          resetNonce={customersResetNonce}
        />
      ) : mainView === "products" ? (
        <ProductsView
          data={data}
          store={store}
          onRefresh={onRefresh}
          onEditProduct={onEditProduct}
          onReorder={onReorder}
          resetNonce={productsResetNonce}
        />
      ) : (
        <>
          <div className="relative mt-3" data-testid="status-strip">
            <div
              ref={statusScroll.scrollRef}
              className="no-scrollbar flex gap-1 overflow-x-auto rounded-[10px] bg-paper p-1"
              role="tablist"
              aria-label="Filter status"
            >
              {SUBTABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.value}
                  onClick={() => handleStatusFilter(tab.value)}
                  className={`${subtabBtn} ${
                    statusFilter === tab.value
                      ? "bg-cream text-maroon shadow-sm"
                      : "bg-transparent text-muted"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <ScrollHint
              fadeTo="var(--color-paper)"
              atStart={statusScroll.atStart}
              atEnd={statusScroll.atEnd}
            />
          </div>

          <div className="mt-2 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-cream px-3">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true" className="shrink-0 text-muted">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk atau customer..."
                aria-label="Cari pesanan"
                className="min-h-11 w-full min-w-0 bg-transparent py-2 text-sm outline-none placeholder:text-muted"
              />
            </div>
            <button
              type="button"
              title="Filter pesanan"
              aria-label={activeAdvancedCount > 0 ? `Filter pesanan, ${activeAdvancedCount} kriteria aktif` : "Filter pesanan"}
              onClick={() => {
                setDraftAdvanced(advanced);
                setFilterOpen(true);
              }}
              className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                activeAdvancedCount > 0
                  ? "border-maroon bg-amber-pale text-maroon"
                  : "border-line bg-cream text-ink2"
              }`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
                <path d="M4 5h16l-6.5 7.5v5l-3 1.5v-6.5L4 5z" />
              </svg>
              {activeAdvancedCount > 0 ? (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-maroon px-1 text-[11px] font-bold text-white">
                  {activeAdvancedCount}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              title="Buka kalkulator pesanan"
              aria-label="Buka kalkulator pesanan"
              onClick={onOpenCalculator}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-cream text-ink2 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
                <rect x="4" y="2" width="16" height="20" rx="2" />
                <line x1="8" y1="6" x2="16" y2="6" />
                <line x1="8" y1="10" x2="10" y2="10" />
                <line x1="14" y1="10" x2="16" y2="10" />
                <line x1="8" y1="14" x2="10" y2="14" />
                <line x1="14" y1="14" x2="16" y2="14" />
                <line x1="8" y1="18" x2="10" y2="18" />
                <line x1="14" y1="18" x2="16" y2="18" />
              </svg>
            </button>
          </div>

          {batchFilter != null ? (
            <div className="mt-3 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-pale px-3 py-1.5 text-xs font-bold text-maroon">
                Batch: {batchDisplayName(batchFilter)}
                <button
                  type="button"
                  aria-label="Hapus filter batch"
                  onClick={() => setBatchFilter(null)}
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-maroon text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-90"
                >
                  <AppIcon name="close" size={11} />
                </button>
              </span>
            </div>
          ) : null}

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
                className={`${actionBtn} flex-1 justify-center ${
                  payFilter === tab.value
                    ? "bg-maroon text-white shadow-sm"
                    : "bg-cream text-ink2 ring-1 ring-line"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span className="shrink-0 text-xs font-bold uppercase tracking-wide text-muted">
              Urutkan
            </span>
            <ModalPicker
              id="order-sort"
              label="Urutkan pesanan"
              value={orderSort}
              onChange={(value) => {
                const next = value as OrderSortMode;
                setOrderSort(next);
                setPages(1);
                void store
                  .saveSettings({ orderSort: next })
                  .catch(() => toast("Gagal menyimpan urutan pesanan"));
              }}
              options={[
                { value: "updated-desc", label: "Terbaru diubah" },
                { value: "updated-asc", label: "Terlama diubah" },
                { value: "status", label: "Status pesanan" },
                { value: "date-desc", label: "Tanggal pesanan" },
              ]}
              className="min-w-0 flex-1"
            />
          </div>

          {payFilter === "unpaid" && filtered.length > 0 ? (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-line bg-cream px-4 py-3 shadow-sm">
              <span className="text-xs font-bold uppercase tracking-wide text-muted">Total Sisa Tagihan</span>
              <span className="text-base font-bold text-maroon">{rp(unpaidTotal)}</span>
            </div>
          ) : null}

          {filtered.length > 0 ? (
            <label data-mutation className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                ref={(el) => {
                  if (el) el.indeterminate = someChecked && !allChecked;
                }}
                checked={allChecked}
                onChange={toggleSelectAll}
                className="h-5 w-5 shrink-0 accent-[#7c2d12]"
              />
              Pilih semua ({filtered.length} pesanan)
            </label>
          ) : null}

          <div className="mt-2">
            {visible.length === 0 ? (
              <div className="py-10 text-center text-muted">
                <p className="text-2xl" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="32" height="32" className="mx-auto">
                    <line x1="16.5" y1="9.4" x2="7.5" y2="4.21" />
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                    <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                    <line x1="12" y1="22.08" x2="12" y2="12" />
                  </svg>
                </p>
                <p className="mt-2 font-bold text-ink2">Tidak ada pesanan</p>
              </div>
            ) : (
              visible.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  kursJual={kursJual}
                  kursBeli={kursBeli}
                  invoiceLunas={isInvoiceLunas(order)}
                  statusFilter={statusFilter}
                  products={products}
                  checked={checked.has(order.id)}
                  onToggleCheck={toggleCheck}
                  onEdit={onEdit}
                  onReorder={onReorder}
                  onPay={onPay}
                  onCreateInvoice={() => onCreateInvoice([order.id])}
                  onTrashed={() => void handleRefreshAfterTrash()}
                  store={store}
                />
              ))
            )}
            {hasMore ? (
              <div ref={sentinelRef} className="py-4 text-center text-sm text-muted">
                Memuat...
              </div>
            ) : null}
          </div>
        </>
      )}

      {checked.size > 0 ? (
        <div
          className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] z-30"
          data-testid="bulk-bar"
        >
          <div
            ref={bulkScroll.scrollRef}
            className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t-[1.5px] border-line bg-cream px-4 py-2.5 shadow-[0_-2px_12px_rgba(0,0,0,0.08)]"
          >
            <span className="mr-auto shrink-0 text-xs font-bold">{checked.size} dipilih</span>
            <button data-mutation
              type="button"
              onClick={() => onCreateInvoice(selectedOrders.map((o) => o.id))}
              className={`${actionBtn} bg-maroon text-white`}
            >
              <AppIcon name="invoice" size={14} />
              Invoice
            </button>
            <button data-mutation type="button" onClick={() => setBulkArchiveOpen(true)} className={`${actionBtn} bg-ink text-white`}>
              <AppIcon name="archive" size={14} />
              Arsip
            </button>
            <button data-mutation type="button" onClick={() => setBulkStatusOpen(true)} className={`${actionBtn} bg-amber-pale text-amber-brand`}>
              <AppIcon name="tag" size={14} />
              Status
            </button>
            <button type="button" onClick={handleBulkCsv} className={`${actionBtn} bg-teal-brand text-white`}>
              <AppIcon name="download" size={14} />
              CSV
            </button>
            <button data-mutation type="button" onClick={() => setBulkDeleteOpen(true)} className={`${actionBtn} bg-red-50 text-red-600`}>
              <AppIcon name="trash" size={14} />
              Hapus
            </button>
            <button type="button" onClick={() => setChecked(new Set())} className={`${actionBtn} bg-amber-pale text-amber-brand`}>
              <AppIcon name="close" size={14} />
              Batal
            </button>
          </div>
          <ScrollHint
            fadeTo="var(--color-cream)"
            atStart={bulkScroll.atStart}
            atEnd={bulkScroll.atEnd}
            flush
          />
        </div>
      ) : null}

      <Modal open={filterOpen} onClose={() => setFilterOpen(false)} title="Filter Pesanan">
        <div className="animate-order-filter-pop space-y-3">
          <p className="text-xs leading-relaxed text-muted">
            Isi satu atau beberapa kriteria sekaligus. Kriteria kosong diabaikan; kriteria yang diisi harus cocok semua.
          </p>
          <div>
            <label className={labelCls} htmlFor="order-filter-product">Produk / pesanan</label>
            <input
              id="order-filter-product"
              type="search"
              className={inputCls}
              value={draftAdvanced.product}
              onChange={(e) => setDraftAdvanced((d) => ({ ...d, product: e.target.value }))}
              placeholder="Nama, kode produk, atau ID pesanan"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="order-filter-buyer">Nama pembeli</label>
            <input
              id="order-filter-buyer"
              type="search"
              className={inputCls}
              value={draftAdvanced.buyer}
              onChange={(e) => setDraftAdvanced((d) => ({ ...d, buyer: e.target.value }))}
              placeholder="Cari nama pembeli"
              autoComplete="off"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="order-filter-city">Kota pembeli</label>
            <input
              id="order-filter-city"
              type="search"
              className={inputCls}
              value={draftAdvanced.city}
              onChange={(e) => setDraftAdvanced((d) => ({ ...d, city: e.target.value }))}
              placeholder="Cari kota"
              autoComplete="off"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setDraftAdvanced(EMPTY_ADVANCED);
                setAdvanced(EMPTY_ADVANCED);
                resetPayAndSelection();
                setPages(1);
                setFilterOpen(false);
              }}
              className="min-h-11 flex-1 rounded-full bg-amber-pale px-4 py-2 text-sm font-semibold text-amber-brand motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                setAdvanced(draftAdvanced);
                resetPayAndSelection();
                setPages(1);
                setFilterOpen(false);
              }}
              className="min-h-11 flex-1 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
            >
              Terapkan Filter
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={bulkStatusOpen} onClose={() => setBulkStatusOpen(false)} title="Ubah Status Massal">
        <p className="text-sm leading-relaxed">
          Pilih status baru untuk {selectedOrders.length} pesanan terpilih:
        </p>
        <div className="mt-3">
          <label className={labelCls} htmlFor="bulk-status-sel">Status Baru</label>
          <ModalPicker
            id="bulk-status-sel"
            label="Status Baru"
            value={bulkStatusValue}
            onChange={setBulkStatusValue}
            placeholder="— Pilih Status —"
            options={[
              { value: "", label: "— Pilih Status —" },
              ...STATUSES.map((s) => ({ value: s, label: s })),
            ]}
          />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button data-mutation
            type="button"
            onClick={() => setBulkStatusOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button data-mutation
            type="button"
            onClick={() => void applyBulkStatus()}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
          >
            Terapkan
          </button>
        </div>
      </Modal>

      <Modal open={bulkArchiveOpen} onClose={() => setBulkArchiveOpen(false)} title="Arsipkan Pesanan?" autofocusClose={false}>
        <p className="text-sm leading-relaxed">
          {selectedOrders.length} pesanan akan diarsipkan dan dihapus dari daftar aktif.
          {selectedOrders.some((o) => o.invNo)
            ? ` ${selectedOrders.filter((o) => o.invNo).length} pesanan terhubung ke invoice — data invoice tetap utuh.`
            : ""}
        </p>
        <p className="mt-2 text-sm leading-relaxed">
          Pesanan terarsip bisa dikembalikan dari layar Arsip.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setBulkArchiveOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmBulkArchive()}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Arsipkan {selectedOrders.length} Pesanan
          </button>
        </div>
      </Modal>

      <Modal open={bulkDeleteOpen} onClose={() => setBulkDeleteOpen(false)} title="Hapus Massal" autofocusClose={false}>
        <p className="text-sm leading-relaxed">
          {selectedOrders.length} pesanan akan dipindahkan ke Sampah. Bisa dipulihkan selama 7 hari.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setBulkDeleteOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmBulkDelete()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus {selectedOrders.length} Pesanan
          </button>
        </div>
      </Modal>
    </div>
  );
}
