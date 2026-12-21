// Arsip screen (v0.11.0): archived orders + both archive actions in
// one place. The old app kept archiving in Settings cards (Arsip
// Pesanan Lama + Bersihkan Foto Lama, v18.16.9 L2044-2090) and the
// orders bulk bar — there was no dedicated archive list. The rebuild
// gives it its own screen so "Batalkan Arsip" is one tap away from
// the list, and the two Settings cards live here instead of in
// Settings (their badges + confirms are ported verbatim in behavior).
"use client";

import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { PAGE_SIZE } from "@/lib/orders/filters";
import { itemSell, rp } from "@/lib/orders/money";
import type { Order } from "@/lib/orders/types";
import type { OldPhotoScan, OrdersStore } from "@/lib/orders/store";
import { toast } from "@/lib/toast";

// Short date: "2025-03-20" -> "20 Mar 2025" (same helper as the
// order card and the trash detail modal).
function shortDate(date: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return date;
  return `${d} ${months[m - 1]} ${y}`;
}

// Card price line, same shape as the trash detail peek: jpy shows
// "¥{jpy} ×{qty} → Rp{sell}", idr shows "Rp{idr} ×{qty}".
function priceLine(o: Order, kursJual: number): string {
  const sell = itemSell(o, kursJual);
  if (o.currency === "idr" && o.idr) {
    return `${rp(o.idr)}${sell.qty > 1 ? ` ×${sell.qty}` : ""}`;
  }
  if (o.jpy) {
    return `¥${o.jpy.toLocaleString("id-ID")}${sell.qty > 1 ? ` ×${sell.qty}` : ""} → ${rp(sell.sell)}`;
  }
  return "—";
}

export default function ArchiveView({
  store,
  onRefresh,
  onBack,
  open,
}: {
  store: OrdersStore;
  onRefresh: () => Promise<unknown>;
  onBack: () => void;
  // The screen stays mounted while hidden (like the other screens),
  // so the load must re-run on every open, not just on mount.
  open: boolean;
}) {
  const [archived, setArchived] = useState<Order[] | null>(null);
  const [archivable, setArchivable] = useState<{ count: number; cutoff: string } | null>(null);
  const [scan, setScan] = useState<OldPhotoScan | null>(null);
  const [kursJual, setKursJual] = useState(130);
  const [pages, setPages] = useState(1);
  const [archiveOldOpen, setArchiveOldOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [list, count, photoScan, settings] = await Promise.all([
      store.listArchivedOrders(),
      store.countArchivable(),
      store.scanOldPhotos(),
      store.getSettings(),
    ]);
    setArchived(list);
    setArchivable(count);
    setScan(photoScan);
    setKursJual(settings.kursJual || 130);
    setPages(1);
  }, [store]);

  useEffect(() => {
    if (!open) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, load, open]);

  async function confirmArchiveOld() {
    if (!archivable) return;
    setBusy(true);
    setArchiveOldOpen(false);
    const { archived: n } = await store.archiveOldOrders();
    toast(n > 0 ? `${n} pesanan diarsipkan.` : "Tidak ada pesanan yang perlu diarsipkan.");
    setBusy(false);
    await load();
    await onRefresh();
  }

  async function confirmCleanup() {
    if (!scan) return;
    setBusy(true);
    setCleanupOpen(false);
    const { orderPhotos, proofs } = await store.cleanupOldPhotos(scan);
    const total = orderPhotos + proofs;
    toast(
      total > 0
        ? `${total} foto dibersihkan (${orderPhotos} foto produk, ${proofs} bukti transaksi).`
        : "Tidak ada foto lama untuk dibersihkan.",
    );
    setBusy(false);
    await load();
    await onRefresh();
  }

  async function unarchive(id: number, code: string) {
    const { restored } = await store.unarchiveOrders([id]);
    toast(restored > 0 ? `Dipulihkan: ${code || "Pesanan"}` : "Pesanan sudah aktif.");
    await load();
    await onRefresh();
  }

  const count = archived?.length ?? 0;
  const visible = (archived ?? []).slice(0, pages * PAGE_SIZE);
  const hasMore = visible.length < count;
  const photoTotal = (scan?.orderPhotoCount ?? 0) + (scan?.proofPhotoCount ?? 0);

  return (
    <section aria-labelledby="judul-arsip">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 id="judul-arsip" className="font-serif text-lg font-bold leading-6 text-maroon-deep">
              Arsip
            </h1>
            <p className="text-xs leading-4 text-muted">
              Pesanan terarsip tidak muncul di daftar aktif. Invoice, profit, dan customer tetap utuh.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            ← Kembali
          </button>
        </div>
      </header>

      <div className="pt-4">
        {/* Arsip Pesanan Lama (old Settings card, v18.16.9 L2044-2063). */}
        <div className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-bold text-maroon-deep">
            <AppIcon name="archive" size={16} />
            Arsip Pesanan Lama
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Pesanan berusia lebih dari <strong>1 tahun</strong> akan diarsipkan — hilang dari daftar aktif,
            tapi data invoice, profit, dan customer <strong>tetap utuh</strong>.
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-amber-pale px-2 py-1 text-xs font-bold text-maroon-deep">
            <AppIcon name="clock" size={14} />
            {archivable === null
              ? "Menghitung..."
              : archivable.count > 0
                ? `${archivable.count} pesanan siap diarsipkan (sebelum ${archivable.cutoff})`
                : "Tidak ada pesanan yang perlu diarsipkan"}
          </p>
          <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold leading-relaxed text-maroon">
            <AppIcon name="warn" size={14} className="mt-0.5 shrink-0" />
            Lakukan backup ZIP terlebih dahulu sebelum mengarsipkan.
          </p>
          <button
            type="button"
            disabled={!archivable || archivable.count === 0 || busy}
            onClick={() => setArchiveOldOpen(true)}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
          >
            <AppIcon name="archive" size={16} />
            Arsipkan Pesanan Lama
          </button>
        </div>

        {/* Bersihkan Foto Lama (old Settings card, v18.16.9 L2065-2090). */}
        <div className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-bold text-maroon-deep">
            <AppIcon name="camera" size={16} />
            Bersihkan Foto Lama
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Foto produk maupun bukti transaksi pada pesanan berusia lebih dari <strong>6 bulan</strong> akan
            dihapus untuk menghemat storage. Data pesanan, invoice, profit, dan histori pembayaran{" "}
            <strong>tetap utuh</strong> — hanya foto yang dihapus.
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-amber-pale px-2 py-1 text-xs font-bold text-maroon-deep">
            <AppIcon name="clock" size={14} />
            {scan === null
              ? "Menghitung..."
              : photoTotal > 0
                ? `${photoTotal} foto siap dibersihkan (sebelum ${scan.cutoff})`
                : "Tidak ada foto lama untuk dibersihkan"}
          </p>
          <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold leading-relaxed text-maroon">
            <AppIcon name="warn" size={14} className="mt-0.5 shrink-0" />
            Foto yang sudah dihapus tidak dapat dikembalikan. Backup ZIP disarankan jika ingin menyimpan
            foto sebelum dibersihkan.
          </p>
          <button
            type="button"
            disabled={!scan || photoTotal === 0 || busy}
            onClick={() => setCleanupOpen(true)}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
          >
            <AppIcon name="trash" size={16} />
            Bersihkan Foto Lama
          </button>
        </div>

        <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-maroon-deep">
          <AppIcon name="archive" size={15} />
          Pesanan Terarsip <span className="font-semibold text-muted">({count})</span>
        </h2>

        {archived === null ? (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        ) : count === 0 ? (
          <div className="rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm">
            <AppIcon name="archive" size={28} className="mx-auto text-muted" />
            <p className="mt-2 font-bold text-maroon-deep">Belum ada pesanan terarsip.</p>
            <p className="mt-1 text-sm text-muted">
              Pesanan yang diarsipkan akan muncul di sini dan bisa dikembalikan kapan saja.
            </p>
          </div>
        ) : (
          <>
            <ul className="space-y-2">
              {visible.map((o) => (
                <li
                  key={o.id}
                  className="rounded-xl border border-line bg-cream p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">
                        {o.code || o.name || "Pesanan"}
                        {o.buyerName ? <span className="font-semibold text-muted"> — {o.buyerName}</span> : null}
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-muted">
                        {priceLine(o, kursJual)} · {shortDate(o.date || "")}
                      </p>
                      <p className="text-xs leading-5 text-muted">
                        <span className="inline-block rounded bg-paper px-1.5 py-0.5 text-[10px] font-bold text-muted ring-1 ring-line">
                          {o.status}
                        </span>{" "}
                        Diarsipkan {o.archivedAt ? shortDate(o.archivedAt) : "—"}
                      </p>
                    </div>
                    <button data-mutation
                      type="button"
                      aria-label={`Batalkan arsip ${o.code || o.name || "pesanan"}`}
                      onClick={() => void unarchive(o.id, o.code || o.name || "")}
                      className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-paper px-3 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                    >
                      Batalkan Arsip
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {hasMore ? (
              <button
                type="button"
                onClick={() => setPages((p) => p + 1)}
                className="mt-3 min-h-11 w-full rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Muat Lebih Banyak
              </button>
            ) : null}
          </>
        )}
      </div>

      <Modal
        open={archiveOldOpen}
        onClose={() => setArchiveOldOpen(false)}
        title="Arsip Pesanan Lama?"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed text-ink2">
          <strong>{archivable?.count ?? 0} pesanan</strong> (sebelum {archivable?.cutoff ?? "—"}) akan
          diarsipkan — hilang dari daftar aktif.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink2">
          Data invoice, profit, dan riwayat bayar <strong>tetap tersimpan lengkap</strong>.
        </p>
        <p className="mt-2 text-sm font-bold leading-relaxed text-maroon">
          Lakukan Export ZIP (backup) terlebih dahulu sebelum melanjutkan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setArchiveOldOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmArchiveOld()}
            className="min-h-11 rounded-full bg-maroon px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Ya, Arsipkan
          </button>
        </div>
      </Modal>

      <Modal
        open={cleanupOpen}
        onClose={() => setCleanupOpen(false)}
        title="Bersihkan Foto Lama?"
        autofocusClose={false}
      >
        <p className="text-sm leading-relaxed text-ink2">
          <strong>{photoTotal} foto</strong> akan dihapus permanen dari pesanan sebelum{" "}
          {scan?.cutoff ?? "—"}:
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink2">
          · {scan?.orderPhotoCount ?? 0} foto produk pesanan
          <br />· {scan?.proofPhotoCount ?? 0} foto bukti transaksi
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink2">
          Data pesanan, invoice, dan histori pembayaran <strong>tidak terpengaruh</strong> — hanya foto yang
          dihapus.
        </p>
        <p className="mt-2 text-sm font-bold leading-relaxed text-maroon">
          Aksi ini tidak dapat dibatalkan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setCleanupOpen(false)}
            className="min-h-11 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void confirmCleanup()}
            className="min-h-11 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Ya, Hapus Foto
          </button>
        </div>
      </Modal>
    </section>
  );
}
