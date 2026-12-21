"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createJastipDatabase } from "@/lib/db/index";
import { lunasInvoiceIds } from "@/lib/orders/filters";
import { OrdersStore, errorAlreadyReported, type OrdersData } from "@/lib/orders/store";
import type {
  Buyer,
  Order,
  PayFilter,
  Product,
  StatusFilter,
} from "@/lib/orders/types";
import type { ActivityEntry } from "@/lib/activity";
import { applyDarkMode } from "@/lib/settings";
import BottomNav, { type TabId } from "@/components/BottomNav";
import AppUpdateProvider from "@/components/AppUpdateProvider";
import { MarqueeProvider } from "@/components/FadeMarquee";
import ToastHost from "@/components/ToastHost";
import BuyerModal, { type BuyerFormState } from "@/features/buyers/BuyerModal";
import ProductModal, { type ProductFormState } from "@/features/products/ProductModal";
import CalculatorScreen from "@/features/calculator/CalculatorScreen";
import InvoicesScreen from "@/features/invoices/InvoicesScreen";
import InvoiceFormModal, { type InvoiceFormState } from "@/features/invoices/InvoiceFormModal";
import OmzetScreen from "@/features/omzet/OmzetScreen";
import SettingsView from "@/features/settings/SettingsView";
import TrashView from "@/features/trash/TrashView";
import ArchiveView from "@/features/archive/ArchiveView";
import OrdersScreen from "./OrdersScreen";
import DashboardScreen from "@/features/dashboard/DashboardScreen";
import ActivityListView from "@/features/dashboard/ActivityListView";
import BerandaTour from "@/features/dashboard/BerandaTour";
import OrderFormModal, { type OrderFormState } from "./OrderFormModal";
import PaymentModal from "./PaymentModal";
import { syncEngine } from "@/lib/sync/engine";
import { useSyncState } from "@/lib/sync/useSyncState";

// The shell owns the lifted modal state: the add/edit/reorder form
// and the payment modal, plus the orders data the screens render.
// Tabs (v1.3.0): Beranda is the dashboard, Toko is the order list
// (Pesanan/Customer/Produk inside), Setting opens from the Beranda
// header gear on mobile and stays on the desktop rail.
export default function BerandaShell() {
  const db = useMemo(() => createJastipDatabase(), []);
  const store = useMemo(() => OrdersStore.create(db), [db]);
  const syncState = useSyncState();
  const readOnly =
    syncState.account?.role === "read_only" && syncState.phase !== "off";
  const [data, setData] = useState<OrdersData | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("toko");
  const [activityOpen, setActivityOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tokoRequest, setTokoRequest] = useState<{
    status?: StatusFilter;
    pay?: PayFilter;
    batch?: string;
    nonce: number;
  } | null>(null);
  const [invoicePayRequest, setInvoicePayRequest] = useState<{
    pay: "unpaid";
    nonce: number;
  } | null>(null);
  const landingAppliedRef = useRef(false);
  // Kalkulator is a screen, never a nav tab (old app): it opens over
  // Beranda and the back button returns. It stays mounted like the
  // other screens, so its canvas survives tab switches.
  const [calcOpen, setCalcOpen] = useState(false);
  // Sampah is the same kind of overlay screen (old goScreen('trash')):
  // opened from any backup bar, closed by its own back button or by
  // switching tabs.
  const [trashOpen, setTrashOpen] = useState(false);
  // Arsip is the same kind of overlay screen (v0.11.0), opened from
  // Settings (v0.12.0) — the Beranda module list that used to open it
  // is gone, deleted with every module once all of them were done.
  const [archiveOpen, setArchiveOpen] = useState(false);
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

  // Global safety net: uncaught errors and unhandled rejections land
  // in the error log (code UNKNOWN, operation "app.global") so nothing
  // fails silently. Errors already logged by a guarded store method
  // carry the reported mark and are skipped here.
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      if (errorAlreadyReported(event.error)) return;
      store.reportError("UNKNOWN", "app.global", event.error ?? event.message);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (errorAlreadyReported(event.reason)) return;
      store.reportError("UNKNOWN", "app.global", event.reason);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [store]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Cloud sync (v1.5.0): engine init reads the persisted switch.
  // Off (default) makes zero /api calls; on verifies the session
  // and syncs. Remote changes refresh the screens.
  useEffect(() => {
    syncEngine.onDataChanged = () => {
      void refresh();
    };
    void syncEngine.init(db);
  }, [db, refresh]);

  // The dark-mode toggle lives in meta.settings: apply it to <html>
  // whenever the data loads (and keep the first-paint mirror in sync
  // — see layout.tsx). The Setting screen's toggle calls the same
  // helper, so the theme never depends on which screen is showing.
  useEffect(() => {
    if (data) applyDarkMode(!!data.meta.settings.darkMode);
  }, [data]);

  useEffect(() => {
    document.documentElement.classList.toggle("read-only-mode", readOnly);
  }, [readOnly]);

  // Switching tabs always starts at the top, like the old goScreen.
  // Opening or closing an overlay screen scrolls to the top too.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, calcOpen, trashOpen, archiveOpen, activityOpen]);

  // Landing tab + one-time tour, decided once on first data load:
  // the tour runs on Beranda the first time this version opens;
  // otherwise the Halaman awal setting picks the landing tab
  // (Toko unless deliberately switched). Later loads in the same
  // session never yank the user to another tab.
  useEffect(() => {
    if (!data || landingAppliedRef.current) return;
    landingAppliedRef.current = true;
    if (!data.meta.settings.tourBerandaSeen) {
      setActiveTab("beranda");
      setTourOpen(true);
    } else if (data.meta.settings.halamanAwal === "beranda") {
      setActiveTab("beranda");
    }
  }, [data]);

  function selectTab(tab: TabId) {
    setCalcOpen(false);
    setTrashOpen(false);
    setArchiveOpen(false);
    setActivityOpen(false);
    setActiveTab(tab);
  }

  async function finishTour() {
    setTourOpen(false);
    await store.saveSettings({ tourBerandaSeen: true });
    await refresh();
  }

  function openToko(request: {
    status?: StatusFilter;
    pay?: PayFilter;
    batch?: string;
  }) {
    setTokoRequest({ ...request, nonce: Date.now() });
    selectTab("toko");
  }

  function openActivityEntry(entry: ActivityEntry) {
    setActivityOpen(false);
    if (entry.refType === "order" && entry.refId != null) {
      const order = data?.orders.find((o) => o.id === Number(entry.refId));
      if (order) {
        setOrderForm({ mode: "edit", order });
        return;
      }
      selectTab("toko");
    } else if (entry.refType === "invoice" && entry.refId != null) {
      setInvoicePreviewRequest({ id: Number(entry.refId), nonce: Date.now() });
      selectTab("invoice");
    } else if (entry.refType === "buyer") {
      setCustomersNonce((n) => n + 1);
      selectTab("toko");
    } else if (entry.refType === "product") {
      setProductsNonce((n) => n + 1);
      selectTab("toko");
    } else if (entry.refType === "batch" && typeof entry.refId === "string") {
      openToko({ batch: entry.refId });
    }
  }

  const lunasIds = useMemo(
    () =>
      data
        ? lunasInvoiceIds(data.invoices, data.orders, data.meta.settings.kursJual || 130)
        : new Set<number>(),
    [data],
  );

  const paymentInvoiceLunas = useMemo(() => {
    if (!data || !paymentOrder?.invNo) return false;
    const inv = data.invoices.find((x) => x.invNo === paymentOrder.invNo);
    return inv ? lunasIds.has(inv.id) : false;
  }, [data, paymentOrder, lunasIds]);

  return (
    // Update state (v1.0.4) wraps the whole shell: the banner lives
    // in the shared BackupBar and the Settings entry in SettingsView.
    <AppUpdateProvider>
    {/* One marquee plays at a time across all screens (see
      FadeMarquee): the provider wraps the whole shell. */}
    <MarqueeProvider>
      {readOnly ? (
        <div className="flex justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+8px)]">
          <span className="rounded-full bg-[#075985] px-3 py-1 text-xs font-bold text-white shadow">
            Mode hanya lihat
          </span>
        </div>
      ) : null}
      {/* All four screens stay mounted and only the active one is
          shown (display:none, like the old app's .screen elements).
          Re-mounting on every switch (key={activeTab}) froze the UI
          for ~200ms inside the click — the "heavy" feel Rein
          reported — because the whole screen rendered synchronously
          before the first animated frame. Toggling visibility is a
          cheap class change; the enter animation replays because the
          class is re-added when the screen is shown. Filter/search
          state also survives a switch now. */}
      <div className={activeTab === "beranda" && !calcOpen && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <DashboardScreen
            data={data}
            store={store}
            active={activeTab === "beranda" && !calcOpen && !trashOpen && !archiveOpen && !activityOpen}
            onRefresh={async () => { await refresh(); }}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenSetting={() => selectTab("setting")}
            onOpenToko={openToko}
            onOpenInvoiceUnpaid={() => {
              setInvoicePayRequest({ pay: "unpaid", nonce: Date.now() });
              selectTab("invoice");
            }}
            onOpenOmzet={() => selectTab("omzet")}
            onOpenOrder={(order) => setOrderForm({ mode: "edit", order })}
            onOpenActivity={() => setActivityOpen(true)}
            onOpenActivityEntry={openActivityEntry}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <ActivityListView
            activity={data.activity}
            onBack={() => setActivityOpen(false)}
            onOpenEntry={openActivityEntry}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "toko" && !calcOpen && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        <section id="toko" aria-labelledby="judul-toko">
            <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
              <h1 id="judul-toko" className="font-serif text-lg font-bold leading-6 text-maroon-deep">
                Toko
              </h1>
              <p className="text-xs leading-4 text-muted">Pesanan · Customer · Produk</p>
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
                onOpenTrash={() => setTrashOpen(true)}
                customersResetNonce={customersNonce}
                productsResetNonce={productsNonce}
                lunasInvoiceIds={lunasIds}
                filterRequest={tokoRequest}
              />
            ) : (
              <p className="py-10 text-center text-sm text-muted">Memuat...</p>
            )}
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
      <div className={trashOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <TrashView
            store={store}
            onRefresh={refresh}
            onBack={() => setTrashOpen(false)}
            open={trashOpen}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={archiveOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <ArchiveView
            store={store}
            onRefresh={refresh}
            onBack={() => setArchiveOpen(false)}
            open={archiveOpen}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "invoice" && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <InvoicesScreen
              data={data}
              store={store}
              onRefresh={refresh}
              onEdit={(form) => setInvoiceForm(form)}
              previewRequest={invoicePreviewRequest}
              onPreviewRequestConsumed={() => setInvoicePreviewRequest(null)}
              onOpenTrash={() => setTrashOpen(true)}
              payFilterRequest={invoicePayRequest}
            />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "omzet" && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <OmzetScreen data={data} store={store} onRefresh={refresh} onOpenTrash={() => setTrashOpen(true)} />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <div className={activeTab === "setting" && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <SettingsView
            data={data}
            store={store}
            onRefresh={refresh}
            onOpenArchive={() => setArchiveOpen(true)}
            onReplayTour={() => {
              selectTab("beranda");
              setTourOpen(true);
            }}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </div>
      <BottomNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        logoData={data?.meta.logoData ?? ""}
        onAddOrder={() => setOrderForm({ mode: "add" })}
        onAddInvoice={() => setInvoiceForm({ mode: "create" })}
        onAddBuyer={() => setBuyerForm({ mode: "add" })}
        onAddProduct={() => setProductForm({ mode: "add" })}
      />
      <ToastHost />
      {tourOpen && activeTab === "beranda" && !activityOpen ? (
        <BerandaTour onDone={() => void finishTour()} />
      ) : null}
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
    </AppUpdateProvider>
  );
}
