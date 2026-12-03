"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createJastipDatabase } from "@/lib/db/index";
import { lunasInvoiceIds } from "@/lib/orders/filters";
import { OrdersStore, type OrdersData } from "@/lib/orders/store";
import type { Order, Product } from "@/lib/orders/types";
import BottomNav from "@/components/BottomNav";
import ToastHost from "@/components/ToastHost";
import InvoicesScreen from "@/features/invoices/InvoicesScreen";
import InvoiceFormModal, { type InvoiceFormState } from "@/features/invoices/InvoiceFormModal";
import OrdersScreen from "./OrdersScreen";
import OrderFormModal, { type OrderFormState } from "./OrderFormModal";
import PaymentModal from "./PaymentModal";

// Beranda owns the lifted modal state: the add/edit/reorder form and
// the payment modal, plus the orders data the screen renders.
export default function BerandaShell() {
  const store = useMemo(() => OrdersStore.create(createJastipDatabase()), []);
  const [data, setData] = useState<OrdersData | null>(null);
  const [orderForm, setOrderForm] = useState<OrderFormState | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [invoiceForm, setInvoiceForm] = useState<InvoiceFormState | null>(null);
  const [invoicePreviewRequest, setInvoicePreviewRequest] = useState<{
    id: number;
    nonce: number;
  } | null>(null);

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
    <>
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
            lunasInvoiceIds={lunasIds}
          />
        ) : (
          <p className="py-10 text-center text-sm text-muted">Memuat...</p>
        )}
      </section>
      {data ? (
        <InvoicesScreen
          data={data}
          store={store}
          onRefresh={refresh}
          onEdit={(form) => setInvoiceForm(form)}
          previewRequest={invoicePreviewRequest}
          onPreviewRequestConsumed={() => setInvoicePreviewRequest(null)}
        />
      ) : null}
      <BottomNav
        onAddOrder={() => setOrderForm({ mode: "add" })}
        onAddInvoice={() => setInvoiceForm({ mode: "create" })}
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
        <InvoiceFormModal
          form={invoiceForm}
          data={data}
          store={store}
          onClose={() => setInvoiceForm(null)}
          onSaved={async (invoiceId, isNew) => {
            await refresh();
            if (isNew) setInvoicePreviewRequest({ id: invoiceId, nonce: Date.now() });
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
    </>
  );
}
