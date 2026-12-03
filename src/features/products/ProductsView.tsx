"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { FadeMarquee } from "@/components/FadeMarquee";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { PAGE_SIZE } from "@/lib/orders/filters";
import { rp } from "@/lib/orders/money";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { Product } from "@/lib/orders/types";
import { filterProducts, productOrderCount, productPriceRp } from "./products";

const btnSm =
  "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

// Lazy product thumb (old prod-thumb + data-plid): a package icon
// placeholder until the photo loads from the images store
// ('prod-<id>'); tap the photo opens the lightbox, like the order
// card. The thumb re-fetches when a fresh product object arrives
// after a save, so an edited photo shows without a reload.
function ProductThumb({ product, store }: { product: Product; store: OrdersStore }) {
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const thumbRef = useRef<HTMLDivElement>(null);
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const lastProductRef = useRef(product);

  useEffect(() => {
    if (lastProductRef.current !== product) {
      lastProductRef.current = product;
      if (imgLoaded) {
        setImgLoaded(false);
        setImgSrc(null);
      }
    }
  }, [product, imgLoaded]);

  useEffect(() => {
    const el = thumbRef.current;
    if (!el || imgLoaded) return;
    if (typeof IntersectionObserver === "undefined") {
      setImgLoaded(true);
      void store.getProductImage(product.id).then((b64) => setImgSrc(b64 || ""));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        setImgLoaded(true);
        void store.getProductImage(product.id).then((b64) => setImgSrc(b64 || ""));
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [imgLoaded, product.id, store]);

  useEffect(() => {
    const dialog = lightboxRef.current;
    if (!dialog) return;
    if (lightboxOpen && !dialog.open) dialog.showModal();
    if (!lightboxOpen && dialog.open) dialog.close();
  }, [lightboxOpen]);

  return (
    <>
      <div
        ref={thumbRef}
        onClick={(e) => {
          e.stopPropagation();
          if (imgSrc) setLightboxOpen(true);
        }}
        className="flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-line bg-paper text-muted"
        role={imgSrc ? "button" : undefined}
        aria-label={imgSrc ? `Lihat foto ${product.code || "produk"}` : undefined}
      >
        {imgSrc ? (
          <img src={imgSrc} alt={`Foto ${product.code || "produk"}`} className="h-full w-full object-cover" />
        ) : (
          <AppIcon name="package" size={20} />
        )}
      </div>
      <dialog
        ref={lightboxRef}
        aria-label={`Foto ${product.code || "produk"}`}
        onClick={(event) => {
          if (event.target === lightboxRef.current) setLightboxOpen(false);
        }}
        onClose={() => setLightboxOpen(false)}
        className="max-w-[92vw] rounded-xl border-0 bg-transparent p-0"
      >
        {imgSrc ? (
          <div className="animate-lb-fade">
            <img src={imgSrc} alt={`Foto ${product.code || "produk"}`} className="max-h-[80vh] max-w-full rounded-xl object-contain" />
          </div>
        ) : null}
      </dialog>
    </>
  );
}

export default function ProductsView({
  data,
  store,
  onRefresh,
  onEditProduct,
  onReorder,
  resetNonce,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<void>;
  onEditProduct: (product: Product) => void;
  onReorder: (product: Product) => void;
  resetNonce: number;
}) {
  const kursJual = data.meta.settings.kursJual || 130;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [pages, setPages] = useState(1);
  // Order counts come from the FULL Dexie data, not the trimmed
  // 6-month list — same reason as the buyer badges in v0.6.0.
  const [fullData, setFullData] = useState<OrdersData | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ product: Product; used: number } | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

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
  }, [debouncedSearch]);

  // After a product save (or the roadmap "Produk" entry): reset the
  // search + page so the saved product is visible in the list.
  const resetNonceRef = useRef(resetNonce);
  useEffect(() => {
    if (resetNonceRef.current === resetNonce) return;
    resetNonceRef.current = resetNonce;
    setSearch("");
    setPages(1);
  }, [resetNonce]);

  const products = data.products;
  const filtered = filterProducts(products, debouncedSearch);
  const visible = filtered.slice(0, pages * PAGE_SIZE);
  const hasMore = visible.length < filtered.length;
  const fullOrders = fullData?.orders ?? data.orders;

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

  async function askDelete(product: Product) {
    const used = await store.countOrdersForProduct(product.id);
    setDeleteTarget({ product, used });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const { product } = deleteTarget;
    setDeleteTarget(null);
    try {
      await store.deleteProductToTrash(product.id);
      toast("Produk dipindahkan ke Sampah.");
      await onRefresh();
    } catch {
      toast("Gagal menghapus produk");
    }
  }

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
          placeholder="Cari kode atau nama produk..."
          aria-label="Cari produk"
          className="min-h-11 w-full min-w-0 bg-transparent py-2 text-sm outline-none placeholder:text-muted"
        />
      </div>

      <div id="products-list" className="mt-2">
        {visible.length === 0 ? (
          <div className="py-10 text-center text-muted">
            <p aria-hidden="true">
              <AppIcon name="package" size={32} />
            </p>
            <p className="mt-2 font-bold text-ink2">Belum ada produk</p>
            <p className="mt-1 text-sm">Tap + untuk tambah produk baru</p>
          </div>
        ) : (
          visible.map((p) => {
            const price = productPriceRp(p, kursJual);
            const cost = p.hargaBeli || 0;
            const orderCount = productOrderCount(fullOrders, p.id);
            return (
              <article
                key={p.id}
                id={`pi-${p.id}`}
                onClick={() => onEditProduct(p)}
                className="mb-2 cursor-pointer rounded-xl border border-line bg-cream px-4 py-3 shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
              >
                <div className="flex items-start gap-3">
                  <ProductThumb product={p} store={store} />
                  <div className="min-w-0 flex-1">
                    <FadeMarquee className="text-sm font-bold text-maroon-deep">{p.code}</FadeMarquee>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted">
                      <span>{rp(price)}</span>
                      <span>· Modal {cost > 0 ? rp(cost) : "—"}</span>
                      {p.weight ? (
                        <span className="inline-flex items-center gap-0.5">
                          · <AppIcon name="balance" size={12} />
                          {p.weight}g
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-0.5">
                        · <AppIcon name="cart" size={12} />
                        {orderCount} pesanan
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => onReorder(p)}
                    className={`${btnSm} bg-maroon text-white`}
                  >
                    <AppIcon name="refresh" size={14} />
                    Pesan Ulang
                  </button>
                  <button
                    type="button"
                    onClick={() => void askDelete(p)}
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

      <Modal open={deleteTarget != null} onClose={() => setDeleteTarget(null)} title="Hapus Produk" autofocusClose={false}>
        <p className="whitespace-pre-line text-sm leading-relaxed">
          {deleteTarget
            ? deleteTarget.used > 0
              ? `Produk ini dipakai di ${deleteTarget.used} pesanan. Pindahkan produk ke Sampah (pesanan tetap ada)?`
              : `Pindahkan produk "${deleteTarget.product.name}" ke Sampah? Bisa dipulihkan selama 7 hari.`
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
            Hapus Produk
          </button>
        </div>
      </Modal>
    </div>
  );
}
