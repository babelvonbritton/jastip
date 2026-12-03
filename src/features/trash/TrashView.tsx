// Trash screen (old goScreen('trash'), screen-trash, TrashManager):
// trashed items grouped by kind with the original name/code,
// deleted-at + days-left countdown; per-item Pulihkan / Hapus
// Permanen, Pulihkan Semua, Kosongkan Sampah (confirm first).
// Expired items (>7 days) are auto-purged when the screen opens.
"use client";

import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon, type IconName } from "@/components/icons";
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
          <button
            type="button"
            onClick={() => void restoreAll()}
            disabled={!count}
            className="inline-flex min-h-9 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
          >
            Pulihkan Semua
          </button>
          <button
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
                        className="rounded-xl border border-line bg-cream p-3 shadow-sm"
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
                            <button
                              type="button"
                              onClick={() => void restore(item.id)}
                              className="inline-flex min-h-9 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                            >
                              Pulihkan
                            </button>
                            <button
                              type="button"
                              aria-label={`Hapus permanen ${labelFor(item)}`}
                              onClick={() => setDeleteId(item.id)}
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
