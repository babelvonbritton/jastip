"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createJastipDatabase } from "@/lib/db/index";
import { lunasInvoiceIds } from "@/lib/orders/filters";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import type { Buyer, Order, Product } from "@/lib/orders/types";
import BottomNav, { type TabId } from "@/components/BottomNav";
import { MarqueeProvider } from "@/components/FadeMarquee";
import ToastHost from "@/components/ToastHost";
import BuyerModal, { type BuyerFormState } from "@/features/buyers/BuyerModal";
import ProductModal, { type ProductFormState } from "@/features/products/ProductModal";
import CalculatorScreen from "@/features/calculator/CalculatorScreen";
import InvoicesScreen from "@/features/invoices/InvoicesScreen";
import InvoiceFormModal, { type InvoiceFormState } from "@/features/invoices/InvoiceFormModal";
import OmzetScreen from "@/features/omzet/OmzetScreen";
import OrdersScreen from "./OrdersScreen";
import OrderFormModal, { type OrderFormState } from "./OrderFormModal";
import PaymentModal from "./PaymentModal";

// A not-yet-built module's screen: the old screen's header (title
// + subtitle from v18.16.9) plus its "Segera hadir" badge and the
// description from the roadmap list. No new copy is invented here.
function PlaceholderScreen({
  title,
  sub,
  text,
  headingId,
}: {
  title: string;
  sub: string;
  text: string;
  headingId: string;
}) {
  return (
    <section aria-labelledby={headingId}>
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <h1 id={headingId} className="font-serif text-lg font-bold leading-6 text-maroon-deep">
          {title}
        </h1>
        <p className="text-xs leading-4 text-muted">{sub}</p>
      </header>
      <div className="py-8">
        <p>
          <span className="rounded bg-paper px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">
            Segera hadir
          </span>
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">{text}</p>
      </div>
    </section>
  );
}

// Modules still to come, shown under the Beranda screen only. Omzet
// and Setting have their own screens now, so they are not listed here.
// Kalkulator landed in v0.5.0, Pembeli in v0.6.0 and Produk in
// v0.7.0, so their entries open the real screens instead of a
// "Segera hadir" badge.
const upcoming = [
  { id: "modul-kalkulator", title: "Kalkulator", text: "Hitung gabungan tagihan tanpa mengubah data pesanan.", done: true, open: "kalkulator" as const },
  { id: "modul-pembeli", title: "Pembeli", text: "Daftar pembeli beserta kota dan riwayat pesanannya.", done: true, open: "pembeli" as const },
  { id: "modul-produk", title: "Produk", text: "Katalog produk titipan beserta fotonya.", done: true, open: "produk" as const },
  { id: "modul-sampah", title: "Sampah", text: "Pulihkan atau hapus permanen pesanan dan produk yang terhapus." },
  { id: "modul-arsip", title: "Arsip", text: "Arsipkan pesanan lama dan bersihkan foto lama secara berkala." },
  { id: "modul-backup", title: "Backup dan Restore", text: "Ekspor dan impor seluruh data sebagai file ZIP, atau sebagai teks untuk disalin." },
];

// Beranda owns the lifted modal state: the add/edit/reorder form and
// the payment modal, plus the orders data the screen renders.
export default function BerandaShell() {
  const store = useMemo(() => OrdersStore.create(createJastipDatabase()), []);
  const [data, setData] = useState<OrdersData | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("beranda");
  // Kalkulator is a screen, never a nav tab (old app): it opens over
  // Beranda and the back button returns. It stays mounted like the
  // other screens, so its canvas survives tab switches.
  const [calcOpen, setCalcOpen] = useState(false);
  const [orderForm, setOrderForm] = useState<OrderFormState | null>(null);
  const [buyerForm, setBuyerForm] = useState<BuyerFormState | null>(null);
  // Bumped to switch the Beranda screen to the Customer view and
  // reset its filter + page (after a buyer save, or from the
  // roadmap "Pembeli" entry).
  const [customersNonce, setCustomersNonce] = useState(0);
  // Same for the Products view (after a product save, or from the
  // roadmap "Produk" entry).
  const [productsNonce, setProductsNonce] = useState(0);
  const [productForm, setProductForm] = useState<ProductFormState | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [invoiceForm, setInvoiceForm] = useState<InvoiceFormState | null>(null);
  const [invoicePreviewRequest, setInvoicePreviewRequest] = useState<{
    id: number;
    nonce: number;
  } | null>(null);
  // (The old FAB jump-to-roadmap path is gone: all four FAB actions
  // open their real modals now, so a tab switch always goes to top.)

  // Reload after every mutation; the payment modal keeps pointing at
  // the fresh copy of its order so its Sisa updates after each payment.
  // Returns the fresh snapshot so a caller can re-point its own
  // modal state (e.g. the ongkir modal, which stays open after a save).
  const refresh = useCallback(async () => {
    const next = await store.load();
    setData(next);
    setPaymentOrder((current) =>
      current ? (next.orders.find((o) => o.id === current.id) ?? null) : current,
    );
    return next;
  }, [store]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Switching tabs always starts at the top, like the old goScreen.
  // Opening or closing the calculator scrolls to the top too.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, calcOpen]);

  function selectTab(tab: TabId) {
    setCalcOpen(false);
    setActiveTab(tab);
  }

  function openCustomers() {
    setCalcOpen(false);
    setActiveTab("beranda");
    setCustomersNonce((n) => n + 1);
  }

  function openProducts() {
    setCalcOpen(false);
    setActiveTab("beranda");
    setProductsNonce((n) => n + 1);
  }

  const lunasIds = useMemo(
    () => (data ? lunasInvoiceIds(data.invoices, data.orders) : new Set<number>()),
    [data],
  );

  const paymentInvoiceLunas = useMemo(() => {
    if (!data || !paymentOrder?.invNo) return false;
    const inv = data.invoices.find((x) => x.invNo === paymentOrder.invNo);
    return inv ? lunasIds.has(inv.id) : false;
  }, [data, paymentOrder, lunasIds]);

  return (
    // One marquee plays at a time across all screens (see
    // FadeMarquee): the provider wraps the whole shell.
    <MarqueeProvider>
      {/* All four screens stay mounted and only the active one is
          shown (display:none, like the old app's .screen elements).
          Re-mounting on every switch (key={activeTab}) froze the UI
          for ~200ms inside the click — the "heavy" feel Rein
          reported — because the whole screen rendered synchronously
          before the first animated frame. Toggling visibility is a
          cheap class change; the enter animation replays because the
          class is re-added when the screen is shown. Filter/search
          state also survives a switch now. */}
      <div className={activeTab === "beranda" && !calcOpen ? "animate-screen-enter" : "hidden"}>
        <section id="beranda" aria-labelledby="judul-beranda">
            <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
              <h1 id="judul-beranda" className="font-serif text-lg font-bold leading-6 text-maroon-deep">
                Beranda
              </h1>
              <p className="text-xs leading-4 text-muted">Daftar Pesanan</p>
            </header>
            {data ? (
              <OrdersScreen
                data={data}
                store={store}
                onRefresh={async () => { await refresh(); }}
                onEdit={(order) => setOrderForm({ mode: "edit", order })}
                onReorder={(product: Product) => setOrderForm({ mode: "reorder", product })}
                onPay={(order) => setPaymentOrder(order)}
                onCreateInvoice={(ids) => setInvoiceForm({ mode: "create", preCheckedIds: ids })}
                onOpenCalculator={() => setCalcOpen(true)}
                onEditBuyer={(buyer: Buyer) => setBuyerForm({ mode: "edit", buyer })}
                onEditProduct={(product: Product) => setProductForm({ mode: "edit", product })}
                onQuickAddOrder={(buyerId: number) => setOrderForm({ mode: "add", buyerId })}
                onOpenInvoice={(invoiceId: number) => {
                  setInvoicePreviewRequest({ id: invoiceId, nonce: Date.now() });
                  setActiveTab("invoice");
                }}
                customersResetNonce={customersNonce}
                productsResetNonce={productsNonce}
                lunasInvoiceIds={lunasIds}
              />
            ) : (
              <p className="py-10 text-center text-sm text-muted">Memuat...</p>
            )}
            <section aria-labelledby="judul-segera" className="border-t border-line py-8">
              <h2 id="judul-segera" className="text-xl font-bold">
                Yang sedang dibangun
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Pesanan sudah bisa dipakai di atas. Modul di bawah ini menyusul pada versi berikutnya,
                dengan tampilan dan fitur yang sama seperti aplikasi lama.
              </p>
              <ul className="mt-6 space-y-5">
                {upcoming.map((item) =>
                  item.done ? (
                    <li key={item.id} className="scroll-mt-28">
                      <button
                        type="button"
                        onClick={() => {
                          if (item.open === "pembeli") openCustomers();
                          else if (item.open === "produk") openProducts();
                          else setCalcOpen(true);
                        }}
                        className="block w-full border-l-2 border-maroon pl-4 text-left motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                      >
                        <p className="font-semibold text-maroon-deep">
                          {item.title}{" "}
                          <span className="ml-1 font-bold text-maroon">Buka ›</span>
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-muted">{item.text}</p>
                      </button>
                    </li>
                  ) : (
                    <li key={item.id} id={item.id} className="scroll-mt-28 border-l-2 border-maroon pl-4">
                      <p className="font-semibold">
                        {item.title}{" "}
                        <span className="ml-1 rounded bg-paper px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">
                          Segera hadir
                        </span>
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{item.text}</p>
                    </li>
                  ),
                )}
              </ul>
            </section>
          </section>
      </div>
      <div className={calcOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <CalculatorScreen
            data={data}
            store={store}
            lunasInvoiceIds={lunasIds}
            open={calcOpen}
            onBack={() => setCalcOpen(false)}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "invoice" ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <InvoicesScreen
              data={data}
              store={store}
              onRefresh={refresh}
              onEdit={(form) => setInvoiceForm(form)}
              previewRequest={invoicePreviewRequest}
              onPreviewRequestConsumed={() => setInvoicePreviewRequest(null)}
            />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "omzet" ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <OmzetScreen data={data} store={store} onRefresh={refresh} />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "setting" ? "animate-screen-enter" : "hidden"}>
        <PlaceholderScreen
            title="Setting"
            sub="Toko & Data"
            text="Pengaturan toko, kurs, impor CSV, dan manajemen data."
            headingId="judul-setting"
          />
      </div>
      <BottomNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        onAddOrder={() => setOrderForm({ mode: "add" })}
        onAddInvoice={() => setInvoiceForm({ mode: "create" })}
        onAddBuyer={() => setBuyerForm({ mode: "add" })}
        onAddProduct={() => setProductForm({ mode: "add" })}
      />
      <ToastHost />
      {data ? (
        <OrderFormModal
          form={orderForm}
          data={data}
          store={store}
          onClose={() => setOrderForm(null)}
          onSaved={async () => { await refresh(); }}
        />
      ) : null}
      {data ? (
        <BuyerModal
          form={buyerForm}
          buyers={data.buyers}
          store={store}
          onClose={() => setBuyerForm(null)}
          onSaved={async () => {
            await refresh();
            setCustomersNonce((n) => n + 1);
          }}
        />
      ) : null}
      {data ? (
        <ProductModal
          form={productForm}
          store={store}
          kursJual={data.meta.settings.kursJual || 130}
          onClose={() => setProductForm(null)}
          onSaved={async () => {
            await refresh();
            setProductsNonce((n) => n + 1);
          }}
        />
      ) : null}
      {data ? (
        <InvoiceFormModal
          form={invoiceForm}
          data={data}
          store={store}
          onClose={() => setInvoiceForm(null)}
          onSaved={async (invoiceId, isNew) => {
            await refresh();
            if (isNew) {
              setInvoicePreviewRequest({ id: invoiceId, nonce: Date.now() });
              // The preview-confirm overlay lives in InvoicesScreen,
              // so show that screen for the new invoice's preview.
              setActiveTab("invoice");
            }
          }}
        />
      ) : null}
      {data ? (
        <PaymentModal
          order={paymentOrder}
          kursJual={data.meta.settings.kursJual || 130}
          kursBeli={data.meta.settings.kursBeli || 125}
          invoiceLunas={paymentInvoiceLunas}
          store={store}
          onClose={() => setPaymentOrder(null)}
          onSaved={async () => { await refresh(); }}
        />
      ) : null}
    </MarqueeProvider>
  );
}
