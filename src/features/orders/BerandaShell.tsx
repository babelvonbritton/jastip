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
import SessionBanner from "@/components/SessionBanner";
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
import { isEffectivelyReadOnly } from "@/lib/sync/types";

export default function BerandaShell() {
  const db = useMemo(() => createJastipDatabase(), []);
  const store = useMemo(() => OrdersStore.create(db), [db]);
  const syncState = useSyncState();
  const readOnly = isEffectivelyReadOnly(syncState);
  const [data, setData] = useState<OrdersData | null>(null);
  const [loadError, setLoadError] = useState(false);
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
  const [calcOpen, setCalcOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [orderForm, setOrderForm] = useState<OrderFormState | null>(null);
  const [buyerForm, setBuyerForm] = useState<BuyerFormState | null>(null);
  const [customersNonce, setCustomersNonce] = useState(0);
  const [productsNonce, setProductsNonce] = useState(0);
  const [productForm, setProductForm] = useState<ProductFormState | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [invoiceForm, setInvoiceForm] = useState<InvoiceFormState | null>(null);
  const [invoicePreviewRequest, setInvoicePreviewRequest] = useState<{
    id: number;
    nonce: number;
  } | null>(null);

  const refresh = useCallback(async () => {
    let next: OrdersData;
    try {
      next = await store.load();
    } catch (err) {
      setLoadError(true);
      throw err;
    }
    setLoadError(false);
    setData(next);
    setPaymentOrder((current) =>
      current ? (next.orders.find((o) => o.id === current.id) ?? null) : current,
    );
    return next;
  }, [store]);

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
    void refresh().catch(() => {});
  }, [refresh]);

  useEffect(() => {
    syncEngine.onDataChanged = () => {
      void refresh();
    };
    void syncEngine.init(db);
  }, [db, refresh]);

  useEffect(() => {
    if (data) applyDarkMode(!!data.meta.settings.darkMode);
  }, [data]);

  useEffect(() => {
    document.documentElement.classList.toggle("read-only-mode", readOnly);
  }, [readOnly]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, calcOpen, trashOpen, archiveOpen, activityOpen]);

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

  const loadFallback = loadError ? (
    <div className="py-10 text-center">
      <p className="text-sm font-semibold text-maroon-deep">
        Data gagal dimuat dari perangkat ini.
      </p>
      <p className="mt-1 text-sm text-muted">
        Data tidak berubah. Coba muat ulang; bila tetap gagal, periksa Log Error di Pengaturan.
      </p>
      <button
        type="button"
        onClick={() => void refresh().catch(() => {})}
        className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-maroon px-5 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
      >
        Coba lagi
      </button>
    </div>
  ) : (
    <p className="py-10 text-center text-sm text-muted">Memuat...</p>
  );

  return (
    <AppUpdateProvider>
    <MarqueeProvider>
      {readOnly ? (
        <div className="flex justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+8px)]">
          <span className="rounded-full bg-[#075985] px-3 py-1 text-xs font-bold text-white shadow">
            Mode hanya lihat
          </span>
        </div>
      ) : null}
      <SessionBanner />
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
          loadFallback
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
          loadFallback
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
              loadFallback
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
          loadFallback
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
          loadFallback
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
          loadFallback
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
          loadFallback
        )}
      </div>
      <div className={activeTab === "omzet" && !trashOpen && !archiveOpen && !activityOpen ? "animate-screen-enter" : "hidden"}>
        {data ? (
          <OmzetScreen data={data} store={store} onRefresh={refresh} onOpenTrash={() => setTrashOpen(true)} />
        ) : (
          loadFallback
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
          loadFallback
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
