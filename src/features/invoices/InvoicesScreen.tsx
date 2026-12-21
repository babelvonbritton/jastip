"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BackupBar from "@/components/BackupBar";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";
import { AppIcon } from "@/components/icons";
import Modal from "@/components/Modal";
import { toast } from "@/lib/toast";
import { rp } from "@/lib/orders/money";
import { PAGE_SIZE } from "@/lib/orders/filters";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { InvoiceFolder, InvoiceRef, Order } from "@/lib/orders/types";
import { buildUnpaidText, invoiceTotals, isInvoiceSelesai } from "@/lib/invoices/totals";
import InvoiceBatchView from "./InvoiceBatchView";
import InvoiceCard from "./InvoiceCard";
import InvoicePreview from "./InvoicePreview";
import InvoiceStatusModal from "./InvoiceStatusModal";
import MonthPicker from "./MonthPicker";
import OngkirPaymentModal from "./OngkirPaymentModal";
import type { InvoiceFormState } from "./InvoiceFormModal";

// The invoices screen (old screen-invoices): header + backup bar,
// Daftar/Batch view tabs, search, pay filter, unpaid-summary card,
// invoice cards with PAGE_SIZE 20 + IntersectionObserver sentinel,
// and the "selesai" hiding rule (completed invoices hidden by
// default, except while searching). Tapping Lihat first shows the
// old preview-confirm overlay, then the paper.
//
// Daftar view also holds the old FolderManager UI (folder grid at
// root, breadcrumb inside a folder, ⋮ menus) and the checkbox bulk
// select with its Gabung / Pindah Batch bar (old #inv-select-bar).
type PayFilter = "all" | "paid" | "unpaid";
type InvView = "list" | "batch";

const pillBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

// View tabs ride the old .vtab track (Omzet pattern): the base tab
// carries no colour, active/idle are exclusive.
const tabTrackCls = "flex gap-1.5 rounded-[10px] bg-paper p-1";
const vtabCls =
  "inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-center text-[13px] font-extrabold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
const vtabActiveCls = "bg-cream text-maroon shadow-sm";
const vtabIdleCls = "bg-transparent text-muted";
const actionBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-[10px] px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";

export default function InvoicesScreen({
  data,
  store,
  onRefresh,
  onEdit,
  previewRequest,
  onPreviewRequestConsumed,
  onOpenTrash,
  payFilterRequest,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<OrdersData>;
  onEdit: (form: InvoiceFormState) => void;
  previewRequest: { id: number; nonce: number } | null;
  onPreviewRequestConsumed: () => void;
  onOpenTrash: () => void;
  // Dashboard shortcut (v1.3.0): land on the list with the pay
  // filter applied, folders unscoped so nothing hides.
  payFilterRequest?: { pay: PayFilter; nonce: number } | null;
}) {
  const { orders, invoices, folders, meta, trashCount } = data;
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

  // Daftar / Batch (old switchInvoiceView).
  const [invView, setInvView] = useState<InvView>("list");
  // Folder scoping (old FolderManager): null = root.
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  // Switching sub-menu, folder, or pay filter always starts at the
  // top (v1.4.2, like the main tabs in BerandaShell).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [invView, payFilter, currentFolderId]);
  // Checkbox bulk select (old checkedInvIds).
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const bulkScroll = useScrollEdges();
  // ⋮ menus + folder dialogs.
  const [folderMenuInv, setFolderMenuInv] = useState<InvoiceRef | null>(null);
  const [folderMenu, setFolderMenu] = useState<InvoiceFolder | null>(null);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<InvoiceFolder | null>(null);
  const [renameName, setRenameName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<InvoiceFolder | null>(null);
  // Gabung (old MergeManager): picker, then confirm on the target.
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeConfirm, setMergeConfirm] = useState<{
    targetId: number;
    sourceId: number;
  } | null>(null);
  // Pindah Batch (old openBatchMoveModal): form, then confirm.
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const [bmBatch, setBmBatch] = useState("");
  const [bmMonth, setBmMonth] = useState("");
  const [batchMoveConfirm, setBatchMoveConfirm] = useState(false);

  const payRequestNonceRef = useRef(0);
  useEffect(() => {
    if (!payFilterRequest || payFilterRequest.nonce === payRequestNonceRef.current)
      return;
    payRequestNonceRef.current = payFilterRequest.nonce;
    setInvView("list");
    setCurrentFolderId(null);
    setPayFilter(payFilterRequest.pay);
    setPages(1);
  }, [payFilterRequest]);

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
    () => invoices.filter((inv) => !inv.merged).sort((a, b) => b.invNo - a.invNo),
    [invoices],
  );

  // Folder scoping (old renderInvoiceList): inside a folder only
  // that folder's invoices (search stays inside it); at root
  // WITHOUT search only unfiled invoices (folders show as cards);
  // at root WITH search no folder limit at all.
  const folderScoped = useMemo(() => {
    if (invView !== "list") return sorted;
    if (currentFolderId != null) {
      return sorted.filter((inv) => inv.folderId === currentFolderId);
    }
    if (debouncedSearch.trim()) return sorted;
    return sorted.filter((inv) => !inv.folderId);
  }, [sorted, invView, currentFolderId, debouncedSearch]);

  const searched = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return folderScoped;
    return folderScoped.filter(
      (inv) =>
        `#inv${inv.invNo}`.includes(q) ||
        String(inv.invNo).includes(q) ||
        (inv.buyerName || "").toLowerCase().includes(q),
    );
  }, [folderScoped, debouncedSearch]);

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
  }, [debouncedSearch, payFilter, showCompleted, invView, currentFolderId]);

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

  const checkedInvs = useMemo(
    () => sorted.filter((inv) => checked.has(inv.id)),
    [sorted, checked],
  );
  const sortedFolders = useMemo(
    () => [...folders].sort((a, b) => (a.name || "").localeCompare(b.name || "", "id")),
    [folders],
  );
  const currentFolder =
    currentFolderId != null ? folders.find((f) => f.id === currentFolderId) : undefined;
  const showFolderGrid =
    invView === "list" && currentFolderId == null && !debouncedSearch.trim();

  function toggleCheck(id: number) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearChecked() {
    setChecked(new Set());
  }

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
      toast("Tidak bisa otomatis, salin manual dari ringkasan");
    }
  }

  async function confirmDelete() {
    if (!deleteInv) return;
    try {
      await store.deleteInvoiceToTrash(deleteInv.id);
      toast("Invoice dipindahkan ke Sampah");
      setDeleteInv(null);
      setTrashBounce((k) => k + 1);
      clearChecked();
      await onRefresh();
    } catch {
      toast("Gagal menghapus invoice");
    }
  }

  // ── Folders ──

  function openFolderMenu(inv: InvoiceRef) {
    if (!folders.length) {
      toast("Belum ada folder lain. Buat folder dulu di tab Daftar.");
      return;
    }
    setFolderMenuInv(inv);
  }

  async function moveToFolder(invId: number, folderId: number | null) {
    try {
      await store.moveInvoiceToFolder(invId, folderId);
      const folder = folderId != null ? folders.find((f) => f.id === folderId) : undefined;
      toast(
        folderId
          ? `Invoice dipindahkan ke "${folder?.name ?? "folder"}".`
          : "Invoice dikeluarkan dari folder.",
      );
      setFolderMenuInv(null);
      await onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal memindahkan invoice");
    }
  }

  async function createFolder() {
    if (!newFolderName.trim()) {
      toast("Nama folder tidak boleh kosong.");
      return;
    }
    try {
      const folder = await store.createFolder(newFolderName.trim());
      toast(`Folder "${folder.name}" dibuat.`);
      setCreateFolderOpen(false);
      setNewFolderName("");
      setCurrentFolderId(folder.id);
      await onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal membuat folder");
    }
  }

  async function confirmRename() {
    if (!renameTarget) return;
    if (!renameName.trim()) {
      toast("Nama folder tidak boleh kosong.");
      return;
    }
    try {
      await store.renameFolder(renameTarget.id, renameName.trim());
      toast("Nama folder diperbarui.");
      setRenameTarget(null);
      await onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal mengganti nama folder");
    }
  }

  async function confirmDeleteFolder() {
    if (!deleteTarget) return;
    try {
      await store.deleteFolderToTrash(deleteTarget.id);
      toast("Folder dipindahkan ke Sampah.");
      if (currentFolderId === deleteTarget.id) setCurrentFolderId(null);
      setDeleteTarget(null);
      await onRefresh();
    } catch {
      toast("Gagal menghapus folder");
    }
  }

  // ── Gabung ──

  function openMerge() {
    if (checkedInvs.length !== 2) {
      toast("Pilih tepat 2 invoice untuk digabung.");
      return;
    }
    const [a, b] = checkedInvs;
    if (a.buyerId !== b.buyerId) {
      toast("Invoice harus milik customer yang sama.");
      return;
    }
    setMergeConfirm(null);
    setMergeOpen(true);
  }

  async function executeMerge() {
    if (!mergeConfirm) return;
    try {
      const target = await store.mergeInvoices(mergeConfirm.targetId, mergeConfirm.sourceId);
      const source = checkedInvs.find((x) => x.id === mergeConfirm.sourceId);
      toast(`#INV${source?.invNo ?? ""} berhasil digabung ke #INV${target.invNo}.`);
      setMergeOpen(false);
      setMergeConfirm(null);
      clearChecked();
      await onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal menggabungkan invoice");
    }
  }

  // ── Pindah Batch ──

  function openBatchMove() {
    if (checkedInvs.length === 0) {
      toast("Pilih minimal 1 invoice.");
      return;
    }
    setBmBatch("");
    setBmMonth("");
    setBatchMoveConfirm(false);
    setBatchMoveOpen(true);
  }

  async function executeBatchMove() {
    const newBatch = bmBatch.trim();
    const newMonth = bmMonth;
    if (!newBatch && !newMonth) {
      toast("Isi minimal Batch atau Bulan tujuan.");
      return;
    }
    try {
      const n = await store.moveInvoicesBatch(
        checkedInvs.map((x) => x.id),
        newBatch,
        newMonth,
      );
      toast(`${n} invoice dipindahkan ke batch baru`);
      setBatchMoveOpen(false);
      setBatchMoveConfirm(false);
      clearChecked();
      await onRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Gagal memindahkan batch invoice");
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
          onOpenTrash={onOpenTrash}
        />

        <div className={`mt-3 ${tabTrackCls}`} role="tablist" aria-label="Tampilan invoice">
          {(
            [
              { value: "list", label: "Daftar", icon: "clipboard" as const },
              { value: "batch", label: "Batch", icon: "package" as const },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={invView === tab.value}
              onClick={() => setInvView(tab.value)}
              className={`${vtabCls} ${invView === tab.value ? vtabActiveCls : vtabIdleCls}`}
            >
              <AppIcon name={tab.icon} size={14} />
              {tab.label}
            </button>
          ))}
        </div>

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

        {invView === "batch" ? (
          <InvoiceBatchView
            invoices={sorted}
            orders={orders}
            kursJual={kursJual}
            search={debouncedSearch}
            onView={(inv) => setConfirmId(inv.id)}
          />
        ) : (
          <>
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

            {currentFolderId != null ? (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-cream px-3 py-2 shadow-sm">
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(null)}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                >
                  <AppIcon name="back" size={14} />
                  Daftar
                </button>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-bold text-ink2">
                  <AppIcon name="folder" size={15} className="shrink-0 text-amber-brand" />
                  <span className="truncate">{currentFolder?.name ?? "(terhapus)"}</span>
                </span>
                <button data-mutation
                  type="button"
                  aria-label={`Opsi folder ${currentFolder?.name ?? ""}`}
                  onClick={() => currentFolder && setFolderMenu(currentFolder)}
                  className="inline-flex min-h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                >
                  <AppIcon name="moreVertical" size={16} />
                </button>
              </div>
            ) : null}

            {showFolderGrid ? (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {sortedFolders.map((folder) => {
                  const count = sorted.filter((iv) => iv.folderId === folder.id).length;
                  return (
                    <div
                      key={folder.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setCurrentFolderId(folder.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setCurrentFolderId(folder.id);
                      }}
                      className="relative cursor-pointer rounded-xl border border-line bg-cream p-3 shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                    >
                      <AppIcon name="folder" size={26} className="text-amber-brand" />
                      <p className="mt-1.5 truncate pr-5 text-sm font-extrabold text-ink">
                        {folder.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">{count} invoice</p>
                      <button data-mutation
                        type="button"
                        aria-label={`Opsi folder ${folder.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFolderMenu(folder);
                        }}
                        className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                      >
                        <AppIcon name="moreVertical" size={16} />
                      </button>
                    </div>
                  );
                })}
                <button data-mutation
                  type="button"
                  onClick={() => {
                    setNewFolderName("");
                    setCreateFolderOpen(true);
                  }}
                  className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-cream p-3 text-muted shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                >
                  <AppIcon name="plus" size={22} />
                  <span className="mt-1.5 text-sm font-extrabold">Buat Folder</span>
                </button>
              </div>
            ) : null}

            {shown.length === 0 ? (
              <div className="mt-3 rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm">
                <p className="font-bold text-maroon-deep">
                  {hiddenCount > 0
                    ? "Semua invoice sudah selesai"
                    : debouncedSearch.trim() || payFilter !== "all"
                      ? "Tidak ada invoice yang cocok"
                      : currentFolderId != null
                        ? "Belum ada invoice di folder ini"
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
                      checked={checked.has(inv.id)}
                      onToggleCheck={() => toggleCheck(inv.id)}
                      onView={() => setConfirmId(inv.id)}
                      onEdit={() => onEdit({ mode: "edit", invoice: inv })}
                      onDelete={() => setDeleteInv(inv)}
                      onStatus={() => setStatusInv(inv)}
                      onOngkir={() => setOngkirInv(inv)}
                      onFolderMenu={() => openFolderMenu(inv)}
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
          </>
        )}
      </div>

      {/* Bulk select bar (old #inv-select-bar): Gabung needs exactly
          2, Pindah Batch any count. */}
      {checked.size > 0 ? (
        <div
          data-testid="inv-select-bar"
          className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] z-30"
        >
          <div
            ref={bulkScroll.scrollRef}
            className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t-[1.5px] border-line bg-cream px-4 py-2.5 shadow-[0_-2px_12px_rgba(0,0,0,0.08)]"
          >
            <span className="mr-auto shrink-0 text-xs font-bold">{checked.size} dipilih</span>
            <button
              type="button"
              onClick={openMerge}
              disabled={checked.size !== 2}
              className={`${actionBtn} bg-maroon text-white disabled:opacity-50`}
            >
              <AppIcon name="copy" size={14} />
              Gabung
            </button>
            <button
              type="button"
              onClick={openBatchMove}
              className={`${actionBtn} bg-amber-pale text-amber-brand`}
            >
              <AppIcon name="refresh" size={14} />
              Pindah Batch
            </button>
            <button
              type="button"
              onClick={clearChecked}
              className={`${actionBtn} bg-amber-pale text-amber-brand`}
            >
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

      {/* ⋮ menu per invoice (old openInvoiceFolderMenu). */}
      <Modal
        open={folderMenuInv !== null}
        onClose={() => setFolderMenuInv(null)}
        title={folderMenuInv ? `Invoice #INV${folderMenuInv.invNo}` : "Invoice"}
      >
        {folderMenuInv ? (
          <div className="space-y-2">
            {folderMenuInv.folderId ? (
              <button
                type="button"
                onClick={() => void moveToFolder(folderMenuInv.id, null)}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] hover:bg-amber-pale"
              >
                <AppIcon name="close" size={16} className="text-muted" />
                Keluarkan dari Folder
              </button>
            ) : null}
            {sortedFolders
              .filter((f) => f.id !== folderMenuInv.folderId)
              .map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => void moveToFolder(folderMenuInv.id, folder.id)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] hover:bg-amber-pale"
                >
                  <AppIcon name="folder" size={16} className="text-amber-brand" />
                  Pindahkan ke &ldquo;{folder.name}&rdquo;
                </button>
              ))}
          </div>
        ) : null}
      </Modal>

      {/* ⋮ menu per folder (old openFolderMenu). */}
      <Modal
        open={folderMenu !== null}
        onClose={() => setFolderMenu(null)}
        title={folderMenu?.name ?? "Folder"}
      >
        {folderMenu ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setRenameName(folderMenu.name);
                setRenameTarget(folderMenu);
                setFolderMenu(null);
              }}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] hover:bg-amber-pale"
            >
              <AppIcon name="edit" size={16} className="text-muted" />
              Ganti Nama
            </button>
            <button
              type="button"
              onClick={() => {
                setDeleteTarget(folderMenu);
                setFolderMenu(null);
              }}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] hover:bg-red-50"
            >
              <AppIcon name="trash" size={16} />
              Hapus Folder
            </button>
          </div>
        ) : null}
      </Modal>

      {/* Buat folder (old createFolder). */}
      <Modal
        open={createFolderOpen}
        onClose={() => setCreateFolderOpen(false)}
        title="Buat Folder Baru"
      >
        <label className={labelCls} htmlFor="new-folder-name">
          Nama folder
        </label>
        <input
          id="new-folder-name"
          className={inputCls}
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          placeholder="Nama folder"
          autoComplete="off"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setCreateFolderOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button data-mutation
            type="button"
            onClick={() => void createFolder()}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
          >
            Buat Folder
          </button>
        </div>
      </Modal>

      {/* Ganti nama folder (old renameFolder). */}
      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Ganti Nama Folder"
      >
        <label className={labelCls} htmlFor="rename-folder-name">
          Nama folder
        </label>
        <input
          id="rename-folder-name"
          className={inputCls}
          value={renameName}
          onChange={(e) => setRenameName(e.target.value)}
          autoComplete="off"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setRenameTarget(null)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmRename()}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
          >
            Simpan
          </button>
        </div>
      </Modal>

      {/* Hapus folder (old deleteFolder): invoices return to root. */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Folder"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed text-ink2">
          {deleteTarget &&
          sorted.filter((iv) => iv.folderId === deleteTarget.id).length > 0
            ? `Folder "${deleteTarget.name}" masih berisi ${sorted.filter((iv) => iv.folderId === deleteTarget.id).length} invoice. Invoice di dalamnya akan otomatis dikembalikan ke luar folder (root). Pindahkan folder ke Sampah?`
            : `Pindahkan folder "${deleteTarget?.name ?? ""}" ke Sampah? Bisa dipulihkan selama 7 hari.`}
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
            onClick={() => void confirmDeleteFolder()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Folder
          </button>
        </div>
      </Modal>

      {/* Gabung invoice (old MergeManager): pick the target, then confirm. */}
      <Modal
        open={mergeOpen}
        onClose={() => {
          setMergeOpen(false);
          setMergeConfirm(null);
        }}
        title="Gabung Invoice"
      >
        {mergeConfirm ? (
          <MergeConfirmView
            target={checkedInvs.find((x) => x.id === mergeConfirm.targetId)}
            source={checkedInvs.find((x) => x.id === mergeConfirm.sourceId)}
            itemsFor={itemsFor}
            onBack={() => setMergeConfirm(null)}
            onConfirm={() => void executeMerge()}
          />
        ) : (
          <div>
            <p className="text-sm leading-relaxed text-muted">
              Pilih invoice mana yang akan dijadikan tujuan — invoice lainnya akan digabung
              ke dalamnya.
            </p>
            <div className="mt-3 space-y-2">
              {checkedInvs.map((inv) => {
                const other = checkedInvs.find((x) => x.id !== inv.id);
                return (
                  <div key={inv.id} className="rounded-xl border border-line bg-paper p-3">
                    <p className="text-sm font-bold text-ink">#INV{inv.invNo}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {inv.buyerName || "—"} · {itemsFor(inv).length} item · {inv.date || "—"}
                      {inv.batch ? ` · ${inv.batch}` : ""}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        other && setMergeConfirm({ targetId: inv.id, sourceId: other.id })
                      }
                      className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-maroon px-3 py-1.5 text-xs font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                    >
                      <AppIcon name="copy" size={14} />
                      Jadikan Invoice Tujuan
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 rounded-lg bg-amber-pale px-3 py-2 text-xs leading-5 text-ink2">
              Invoice Tujuan akan menerima seluruh item, payment, ongkir, dan catatan dari
              invoice lainnya. Invoice yang tidak dipilih akan ditandai sebagai merged dan
              tidak lagi aktif — namun tetap tersimpan untuk histori/audit (tidak dihapus).
            </p>
          </div>
        )}
      </Modal>

      {/* Pindah Batch (old openBatchMoveModal): form, then confirm. */}
      <Modal
        open={batchMoveOpen}
        onClose={() => {
          setBatchMoveOpen(false);
          setBatchMoveConfirm(false);
        }}
        title="Pindah Batch"
      >
        {batchMoveConfirm ? (
          <div>
            <p className="text-sm leading-relaxed text-ink2">
              Pindahkan <strong>{checkedInvs.length} invoice</strong> ke{" "}
              {bmBatch.trim() ? (
                <>
                  Batch: <strong>{bmBatch.trim()}</strong>
                </>
              ) : null}
              {bmBatch.trim() && bmMonth ? ", " : null}
              {bmMonth ? (
                <>
                  Bulan: <strong>{bmMonth}</strong>
                </>
              ) : null}
              ?
            </p>
            <p className="mt-2 text-xs leading-5 text-muted">
              Hanya field batch/bulan yang berubah, data lain tidak tersentuh.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchMoveConfirm(false)}
                className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={() => void executeBatchMove()}
                className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
              >
                Ya, Pindahkan
              </button>
            </div>
          </div>
        ) : (
          <div>
            <p className="rounded-lg bg-amber-pale px-3 py-2 text-xs leading-5 text-ink2">
              <strong>{checkedInvs.length} invoice</strong> dipilih:{" "}
              {checkedInvs
                .map((inv) => `#INV${inv.invNo}${inv.batch ? ` (${inv.batch})` : ""}`)
                .join(", ")}
              <br />
              Hanya field <strong>Batch</strong> dan/atau <strong>Bulan</strong> yang akan
              diubah — jumlah pesanan, ongkir, diskon, payment, dan data lain{" "}
              <strong>tidak terpengaruh sama sekali</strong>. Kosongkan salah satu field jika
              tidak ingin mengubahnya.
            </p>
            <div className="mt-3 space-y-3">
              <div>
                <label className={labelCls} htmlFor="bm-batch">
                  Batch tujuan
                </label>
                <input
                  id="bm-batch"
                  className={inputCls}
                  value={bmBatch}
                  onChange={(e) => setBmBatch(e.target.value)}
                  placeholder="Nama batch tujuan"
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="bm-month">
                  Bulan tujuan
                </label>
                <MonthPicker id="bm-month" value={bmMonth} onChange={setBmMonth} />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchMoveOpen(false)}
                className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => setBatchMoveConfirm(true)}
                className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
              >
                Lanjut
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

function MergeConfirmView({
  target,
  source,
  itemsFor,
  onBack,
  onConfirm,
}: {
  target?: InvoiceRef;
  source?: InvoiceRef;
  itemsFor: (inv: InvoiceRef) => Order[];
  onBack: () => void;
  onConfirm: () => void;
}) {
  if (!target || !source) return null;
  const srcCount = itemsFor(source).length;
  const tgtCount = itemsFor(target).length;
  return (
    <div>
      <div className="rounded-xl border border-line bg-paper p-3">
        <p className="text-sm font-bold text-ink">
          #INV{source.invNo} <span className="ml-1 rounded-full bg-amber-pale px-2 py-0.5 text-[11px] font-bold text-amber-brand">Sumber</span>
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {srcCount} item, {(source.ongkirPayments ?? []).length} pembayaran ongkir akan
          dipindahkan
        </p>
      </div>
      <p aria-hidden="true" className="py-1 text-center text-lg text-muted">
        ↓
      </p>
      <div className="rounded-xl border border-line bg-paper p-3">
        <p className="text-sm font-bold text-ink">
          #INV{target.invNo} <span className="ml-1 rounded-full bg-green-pale px-2 py-0.5 text-[11px] font-bold text-green-brand">Tujuan</span>
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {tgtCount} item saat ini → menjadi {tgtCount + srcCount} item setelah digabung
        </p>
      </div>
      <p className="mt-3 rounded-lg bg-amber-pale px-3 py-2 text-xs leading-5 text-ink2">
        Ongkir &amp; diskon kedua invoice akan <strong>dijumlahkan</strong>. Catatan akan
        digabung.
      </p>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 flex-1 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          Kembali
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="min-h-11 flex-1 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
        >
          Gabungkan
        </button>
      </div>
    </div>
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
          className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:bg-maroon-dark"
        >
          Lihat Invoice
        </button>
      </div>
    </Modal>
  );
}
