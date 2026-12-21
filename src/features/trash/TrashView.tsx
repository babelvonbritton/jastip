// Trash screen (old goScreen('trash'), screen-trash, TrashManager):
// trashed items grouped by kind with the original name/code,
// deleted-at + days-left countdown; per-item Pulihkan / Hapus
// Permanen, Pulihkan Semua, Kosongkan Sampah (confirm first).
// Expired items (>7 days) are auto-purged when the screen opens.
"use client";

import { useCallback, useEffect, useState } from "react";
import Lightbox from "@/components/Lightbox";
import Modal from "@/components/Modal";
import { AppIcon, type IconName } from "@/components/icons";
import { invoiceTotals, type InvoiceTotals } from "@/lib/invoices/totals";
import { itemSell, rp } from "@/lib/orders/money";
import type { Buyer, InvoiceRef, Order, Product } from "@/lib/orders/types";
import { productPriceRp } from "@/features/products/products";
import { toast } from "@/lib/toast";
import type { LegacyTrashEntry } from "@/lib/db/types";
import type { OrdersStore } from "@/lib/orders/store";

const KIND_ORDER = ["order", "invoice", "product", "buyer", "folder"] as const;
const KIND_LABEL: Record<string, string> = {
  order: "Pesanan",
  invoice: "Invoice",
  product: "Produk",
  buyer: "Pembeli",
  folder: "Folder",
};
const KIND_ICON: Record<string, IconName> = {
  order: "package",
  invoice: "invoice",
  product: "cart",
  buyer: "user",
  folder: "folder",
};

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

// Short date for the detail modal: "2025-03-20" -> "20 Mar 2025"
// (same helper as the order card).
function shortDate(date: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return date;
  return `${d} ${months[m - 1]} ${y}`;
}

// The old TrashManager.labelFor, per kind.
function labelFor(item: LegacyTrashEntry): string {
  const d = item.data ?? {};
  if (item.kind === "order") {
    return `${str(d.name) || "Pesanan"}${d.buyerName ? ` — ${str(d.buyerName)}` : ""}`;
  }
  if (item.kind === "invoice") {
    return `#INV${d.invNo ?? ""}${d.buyerName ? ` — ${str(d.buyerName)}` : ""}`;
  }
  if (item.kind === "product") return str(d.name) || "Produk";
  if (item.kind === "buyer") return str(d.name) || "Pembeli";
  if (item.kind === "folder") return str(d.name) || "Folder";
  return "Item";
}

// Old TrashManager._dateStr: dd/MM/yyyy HH:mm.
function dateStr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysLeft(item: LegacyTrashEntry): number {
  return Math.ceil(
    (new Date(String(item.expiresAt || "")).getTime() - Date.now()) / 86400000,
  );
}

export default function TrashView({
  store,
  onRefresh,
  onBack,
  open,
}: {
  store: OrdersStore;
  onRefresh: () => Promise<unknown>;
  onBack: () => void;
  // The screen stays mounted while hidden (like the other screens),
  // so the purge + load must re-run on every open, not just on mount.
  open: boolean;
}) {
  const [items, setItems] = useState<LegacyTrashEntry[] | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);
  // Detail peek: the whole row opens a modal with the snapshot's
  // fields (v0.10.1). Photo + invoice totals load on open — the
  // snapshot carries no image and only orderIds.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailPhoto, setDetailPhoto] = useState("");
  const [detailPhotoOpen, setDetailPhotoOpen] = useState(false);
  const [detailInv, setDetailInv] = useState<{ totals: InvoiceTotals; count: number } | null>(null);
  const [detailKursJual, setDetailKursJual] = useState<number | null>(null);

  const load = useCallback(async () => {
    setItems(await store.listTrash());
  }, [store]);

  // Opening the screen purges expired items first (old openTrash),
  // then renders the rest.
  useEffect(() => {
    if (!open) return;
    void (async () => {
      const purged = await store.purgeExpiredTrash();
      if (purged > 0) {
        toast(`${purged} item kedaluwarsa dihapus permanen.`);
        await onRefresh();
      }
      await load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, load, open]);

  const deleteItem = deleteId ? items?.find((x) => x.id === deleteId) : undefined;
  const detailItem = detailId ? items?.find((x) => x.id === detailId) : undefined;

  // Detail data loads when a row opens: shop kurs (snapshots carry
  // kursJualCustom, not the global kurs), the photo from the images
  // store (snapshots store img: ''), and the invoice totals from
  // the still-existing unlinked orders.
  useEffect(() => {
    if (!detailItem) {
      setDetailPhoto("");
      setDetailPhotoOpen(false);
      setDetailInv(null);
      setDetailKursJual(null);
      return;
    }
    const d = detailItem.data ?? {};
    const origId = num(detailItem.origId);
    let cancelled = false;
    void (async () => {
      const settings = await store.getSettings();
      if (cancelled) return;
      const kj = settings.kursJual || 130;
      setDetailKursJual(kj);
      if (detailItem.kind === "order" && origId) {
        const img = await store.getOrderImage(origId);
        if (!cancelled) setDetailPhoto(img || "");
      } else if (detailItem.kind === "product" && origId) {
        const img = await store.getProductImage(origId);
        if (!cancelled) setDetailPhoto(img || "");
      }
      if (detailItem.kind === "invoice") {
        const inv = d as unknown as InvoiceRef;
        const orders = await store.getOrdersByIds((inv.orderIds ?? []) as number[]);
        if (!cancelled) {
          setDetailInv({
            totals: invoiceTotals(inv, orders, inv.kursJual || kj),
            count: orders.length,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [detailItem, store]);

  async function restore(id: string) {
    const item = items?.find((x) => x.id === id);
    const ok = await store.restoreTrash(id);
    toast(ok ? `Dipulihkan: ${item ? labelFor(item) : "item"}` : "Item sudah ada — tidak dipulihkan.");
    await load();
    await onRefresh();
  }

  async function restoreAll() {
    const n = await store.restoreAllTrash();
    toast(n > 0 ? `${n} item dipulihkan.` : "Tidak ada item yang dipulihkan.");
    await load();
    await onRefresh();
  }

  async function confirmDeleteForever() {
    if (!deleteId) return;
    await store.deleteTrashForever(deleteId);
    toast("Dihapus permanen.");
    setDeleteId(null);
    await load();
    await onRefresh();
  }

  async function confirmEmpty() {
    await store.emptyTrash();
    toast("Sampah dikosongkan.");
    setEmptyOpen(false);
    await load();
    await onRefresh();
  }

  const groups = KIND_ORDER.map((kind) => ({
    kind,
    items: (items ?? []).filter((x) => x.kind === kind),
  })).filter((g) => g.items.length > 0);
  const count = items?.length ?? 0;

  // Snapshot fields per kind for the detail peek (the snapshot is
  // the deleted record itself, so the values match what the list
  // showed before the delete).
  const detailRows: { label: string; value: string }[] = (() => {
    if (!detailItem) return [];
    const d = detailItem.data ?? {};
    if (detailItem.kind === "order") {
      const o = d as unknown as Order;
      const kj = detailKursJual ?? 130;
      const sell = itemSell(o, kj);
      const price =
        o.currency === "idr" && o.idr
          ? `${rp(o.idr)}${sell.qty > 1 ? ` ×${sell.qty}` : ""}`
          : o.jpy
            ? `¥${o.jpy.toLocaleString("id-ID")}${sell.qty > 1 ? ` ×${sell.qty}` : ""} → ${rp(sell.sell)}`
            : "—";
      return [
        { label: "Kode", value: str(o.code) || str(o.name) || "—" },
        { label: "Pembeli", value: str(o.buyerName) || "—" },
        { label: "Harga", value: price },
        { label: "Status", value: str(o.status) || "—" },
        { label: "Tanggal", value: shortDate(str(o.date)) },
        { label: "Berat", value: o.weight ? `${o.weight}g` : "—" },
      ];
    }
    if (detailItem.kind === "buyer") {
      const b = d as unknown as Buyer;
      return [
        { label: "Nama", value: str(b.name) || "—" },
        { label: "ID", value: str(b.custId) || "—" },
        { label: "Kota", value: str(b.city) || "Kota tidak diisi" },
        { label: "WhatsApp", value: str(b.wa) || "—" },
        { label: "Catatan", value: str(b.note) || "—" },
      ];
    }
    if (detailItem.kind === "product") {
      const p = d as unknown as Product;
      const kj = detailKursJual ?? 130;
      return [
        { label: "Kode", value: str(p.code) || "—" },
        { label: "Nama", value: str(p.name) || "—" },
        { label: "Harga Jual", value: rp(productPriceRp(p, kj)) },
        { label: "Modal", value: p.hargaBeli ? rp(p.hargaBeli) : "—" },
        { label: "Berat", value: p.weight ? `${p.weight}g` : "—" },
      ];
    }
    if (detailItem.kind === "invoice") {
      const inv = d as unknown as InvoiceRef;
      const rows = [
        { label: "Nomor", value: `#INV${inv.invNo ?? ""}` },
        { label: "Pembeli", value: str(inv.buyerName) || "—" },
        { label: "Batch", value: str(inv.batch) || "—" },
        { label: "Tanggal", value: shortDate(str(inv.date)) },
        {
          label: "Pesanan",
          value: detailInv
            ? `${detailInv.count} pesanan`
            : `${(inv.orderIds ?? []).length} pesanan`,
        },
      ];
      if (detailInv) {
        rows.push(
          { label: "Total", value: rp(detailInv.totals.grand) },
          { label: "Dibayar", value: rp(detailInv.totals.totalPaid) },
          { label: "Sisa", value: rp(detailInv.totals.due) },
        );
      }
      return rows;
    }
    if (detailItem.kind === "folder") {
      const members =
        (detailItem.meta as { memberInvoiceIds?: unknown[] } | undefined)
          ?.memberInvoiceIds ?? [];
      return [
        { label: "Nama", value: str(d.name) || "—" },
        {
          label: "Dibuat",
          value: str(d.createdAt) ? shortDate(str(d.createdAt).slice(0, 10)) : "—",
        },
        { label: "Invoice", value: `${members.length} invoice` },
      ];
    }
    return [];
  })();

  return (
    <section aria-labelledby="judul-sampah">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1
              id="judul-sampah"
              className="font-serif text-lg font-bold leading-6 text-maroon-deep"
            >
              Sampah
            </h1>
            <p className="text-xs leading-4 text-muted">
              Item terhapus tersimpan 7 hari, lalu dihapus permanen.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            <AppIcon name="back" size={14} />
            Kembali
          </button>
        </div>
      </header>

      <div className="pt-4">
        <p className="rounded-xl border border-line bg-cream px-3 py-2.5 text-xs leading-5 text-ink2 shadow-sm">
          Item yang dihapus (pesanan, invoice, produk, pembeli, folder) masuk ke sini
          dan bisa dipulihkan selama <strong>7 hari</strong>. Setelah itu dihapus
          permanen otomatis, termasuk fotonya.
        </p>

        <div className="mt-3 flex items-center gap-2">
          <span className="flex-1 text-xs font-bold text-ink2">
            {items === null ? "Memuat..." : count ? `${count} item di Sampah` : "Sampah kosong"}
          </span>
          <button data-mutation
            type="button"
            onClick={() => void restoreAll()}
            disabled={!count}
            className="inline-flex min-h-9 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
          >
            Pulihkan Semua
          </button>
          <button data-mutation
            type="button"
            onClick={() => setEmptyOpen(true)}
            disabled={!count}
            className="inline-flex min-h-9 items-center rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
          >
            Kosongkan Sampah
          </button>
        </div>

        {items === null ? (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        ) : count === 0 ? (
          <div className="mt-3 rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm">
            <p className="font-bold text-maroon-deep">Sampah kosong.</p>
            <p className="mt-1 text-sm text-muted">
              Item yang dihapus akan muncul di sini dan bisa dipulihkan selama 7 hari.
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            {groups.map((group) => (
              <div key={group.kind}>
                <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-maroon-deep">
                  <AppIcon name={KIND_ICON[group.kind]} size={15} />
                  {KIND_LABEL[group.kind]}{" "}
                  <span className="font-semibold text-muted">({group.items.length})</span>
                </h2>
                <ul className="space-y-2">
                  {group.items.map((item) => {
                    const days = daysLeft(item);
                    const soon = days <= 1;
                    return (
                      <li
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Detail ${labelFor(item)}`}
                        onClick={() => setDetailId(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setDetailId(item.id);
                          }
                        }}
                        className="cursor-pointer rounded-xl border border-line bg-cream p-3 shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-ink">
                              {labelFor(item)}
                            </p>
                            <p className="mt-0.5 text-xs leading-5 text-muted">
                              Dihapus {dateStr(String(item.deletedAt || ""))} ·{" "}
                              <span className={soon ? "font-bold text-[#dc2626]" : ""}>
                                {days <= 0 ? "Kedaluwarsa hari ini" : `Sisa ${days} hari`}
                              </span>
                            </p>
                          </div>
                          <div className="flex shrink-0 gap-1.5">
                            <button data-mutation
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void restore(item.id);
                              }}
                              className="inline-flex min-h-9 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                            >
                              Pulihkan
                            </button>
                            <button data-mutation
                              type="button"
                              aria-label={`Hapus permanen ${labelFor(item)}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteId(item.id);
                              }}
                              className="inline-flex min-h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                            >
                              <AppIcon name="trash" size={15} />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={detailItem !== undefined}
        onClose={() => setDetailId(null)}
        title={detailItem ? labelFor(detailItem) : "Detail"}
        autofocusClose={false}
      >
        {detailItem ? (
          <>
            {detailPhoto ? (
              <button
                type="button"
                aria-label="Lihat foto"
                onClick={() => setDetailPhotoOpen(true)}
                className="mb-3 block overflow-hidden rounded-lg border border-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                <img src={detailPhoto} alt="Foto item" className="h-20 w-20 object-cover" />
              </button>
            ) : null}
            <dl>
              {detailRows.map((r) => (
                <div
                  key={r.label}
                  className="flex items-start justify-between gap-3 border-b border-line/70 py-2 text-sm last:border-b-0"
                >
                  <dt className="shrink-0 font-semibold text-muted">{r.label}</dt>
                  <dd className="text-right font-medium text-ink">{r.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs leading-5 text-muted">
              Dihapus {dateStr(String(detailItem.deletedAt || ""))} ·{" "}
              {daysLeft(detailItem) <= 0
                ? "Kedaluwarsa hari ini"
                : `Sisa ${daysLeft(detailItem)} hari`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button data-mutation
                type="button"
                onClick={() => {
                  void restore(detailItem.id).then(() => setDetailId(null));
                }}
                className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Pulihkan
              </button>
              <button data-mutation
                type="button"
                onClick={() => {
                  setDetailId(null);
                  setDeleteId(detailItem.id);
                }}
                className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Hapus Permanen
              </button>
            </div>
          </>
        ) : null}
      </Modal>
      <Lightbox
        src={detailPhoto || null}
        alt={detailItem ? `Foto ${labelFor(detailItem)}` : "Foto"}
        open={detailPhotoOpen}
        onClose={() => setDetailPhotoOpen(false)}
      />

      <Modal
        open={deleteId !== null}
        onClose={() => setDeleteId(null)}
        title="Hapus Permanen?"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed text-ink2">
          Item ini akan dihapus permanen dan tidak bisa dipulihkan
          {deleteItem ? `: ${labelFor(deleteItem)}` : ""}.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteId(null)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmDeleteForever()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Permanen
          </button>
        </div>
      </Modal>

      <Modal
        open={emptyOpen}
        onClose={() => setEmptyOpen(false)}
        title="Kosongkan Sampah?"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed text-ink2">
          {count} item di Sampah akan dihapus permanen dan tidak bisa dipulihkan.
          Lanjutkan?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setEmptyOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmEmpty()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Kosongkan Sampah
          </button>
        </div>
      </Modal>
    </section>
  );
}
