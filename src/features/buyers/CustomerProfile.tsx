"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { buildGlobalMutationLedger, buildMutationLedger, type MutationEntry } from "@/lib/omzet/profit";
import { itemSell, rp } from "@/lib/orders/money";
import type { OrdersData } from "@/lib/orders/store";
import { STATUS_LABELS, type Buyer } from "@/lib/orders/types";
import { STATUS_BADGE } from "@/features/orders/OrderCard";
import { Chip } from "@/features/omzet/OmzetScreen";
import { firstOrderDate, profileTotals, waLink } from "./buyers";

type ProfileTab = "orders" | "invoices" | "payments";

const tabBtn =
  "min-h-8 flex-1 whitespace-nowrap rounded-[7px] px-2 py-1.5 text-[11px] font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

// Read-only customer profile (old BuyerManager.openCustomerProfile):
// header + Chat WA, stat chips, and the Pesanan / Invoice /
// Pembayaran tabs. Orders and totals match by buyerId only (no name
// fallback — unlike the card badges). The Pembayaran tab reuses the
// global mutation ledger, filtered by buyerId.
export default function CustomerProfile({
  buyer,
  data,
  kursJual,
  onClose,
  onOpenInvoice,
}: {
  buyer: Buyer;
  data: OrdersData;
  kursJual: number;
  onClose: () => void;
  onOpenInvoice: (invoiceId: number) => void;
}) {
  const [tab, setTab] = useState<ProfileTab>("orders");
  const buyerOrders = useMemo(
    () => data.orders.filter((o) => o.buyerId === buyer.id && !o.archived),
    [data.orders, buyer.id],
  );
  const buyerInvoices = useMemo(
    () =>
      data.invoices
        .filter((i) => i.buyerId === buyer.id && !(i as unknown as { merged?: boolean }).merged)
        .sort((a, b) => b.invNo - a.invNo),
    [data.invoices, buyer.id],
  );
  const totals = useMemo(() => profileTotals(buyerOrders, kursJual), [buyerOrders, kursJual]);
  const since = firstOrderDate(buyerOrders);
  const chatWa = waLink(buyer.wa);

  // Pembayaran tab: the global ledger filtered by buyerId — item
  // entries by the buyer's orders, ongkir entries by the buyer's
  // invoices — newest first (the old code reverses the ledger).
  const ledgerEntries = useMemo((): MutationEntry[] => {
    const ordersById = new Map(data.orders.map((o) => [o.id, o]));
    const global = buildGlobalMutationLedger(buyerInvoices, ordersById, data.buyers);
    const invoicedIds = new Set(buyerInvoices.flatMap((i) => i.orderIds));
    const unInvoiced = buyerOrders.filter((o) => !invoicedIds.has(o.id));
    const extra = buildMutationLedger(null, unInvoiced, data.buyers);
    const orderIds = new Set(buyerOrders.map((o) => o.id));
    const invIds = new Set(buyerInvoices.map((i) => i.id));
    const all = [...global.entries, ...extra.entries].filter((e) =>
      e.source === "item" ? orderIds.has(e.orderId ?? -1) : invIds.has(e.invId ?? -1),
    );
    all.sort((a, b) => {
      if (a.at !== b.at) return a.at > b.at ? -1 : 1;
      return (b.payId || 0) - (a.payId || 0);
    });
    return all;
  }, [data, buyerOrders, buyerInvoices]);

  const sortedOrders = useMemo(
    () => [...buyerOrders].sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [buyerOrders],
  );

  return (
    <Modal open onClose={onClose} title="Profil Customer" scrollResetKey={tab}>
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-maroon-deep">{buyer.name}</span>
              {buyer.custId ? (
                <span className="rounded-[5px] bg-amber-pale px-1.5 py-0.5 text-[11px] font-bold text-maroon">
                  {buyer.custId}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-xs text-muted">
              <AppIcon name="pin" size={12} />
              {buyer.city || "Kota tidak diisi"}
              {since ? ` · Sejak ${since}` : ""}
            </div>
          </div>
          {chatWa ? (
            <a
              href={chatWa}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-maroon px-2.5 py-1.5 text-xs font-semibold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              <AppIcon name="phone" size={14} />
              Chat WA
            </a>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Chip label="Total Belanja" value={rp(totals.totalBelanja)} tone="kurs" />
          <Chip label="Sudah Dibayar" value={rp(totals.totalDibayar)} />
          <Chip
            label="Sisa Tagihan"
            value={rp(totals.sisa)}
            tone={totals.sisa > 0 ? "amber" : "kurs"}
            className="col-span-2"
          />
        </div>

        <div className="flex gap-1 rounded-[10px] bg-paper p-1" role="tablist" aria-label="Tab profil customer">
          {(
            [
              { value: "orders", label: "Pesanan" },
              { value: "invoices", label: "Invoice" },
              { value: "payments", label: "Pembayaran" },
            ] as const
          ).map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className={`${tabBtn} ${tab === t.value ? "bg-cream text-maroon shadow-sm" : "bg-transparent text-muted"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "orders" ? (
          sortedOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Belum ada pesanan</p>
          ) : (
            <div>
              {sortedOrders.map((o) => {
                const { sell, extra } = itemSell(o, kursJual);
                return (
                  <div key={o.id} className="border-b border-line py-2 last:border-b-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-ink">{o.code || "—"}</span>
                      <span className="text-sm font-bold text-ink">{rp(sell + extra)}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                      <span>{o.date || "—"}</span>
                      <span>·</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE[o.status]}`}>
                        {STATUS_LABELS[o.status]}
                      </span>
                      {o.invNo ? (
                        <>
                          <span>·</span>
                          <span>#INV{o.invNo}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : null}

        {tab === "invoices" ? (
          buyerInvoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Belum ada invoice</p>
          ) : (
            <div>
              {buyerInvoices.map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => onOpenInvoice(inv.id)}
                  className="block w-full border-b border-line py-2 text-left last:border-b-0 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">#INV{inv.invNo}</span>
                    <span className="text-sm font-bold text-ink">{inv.orderIds.length} item</span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    {inv.date || "—"}
                    {inv.batch ? ` · ${inv.batch}` : ""}
                  </div>
                </button>
              ))}
            </div>
          )
        ) : null}

        {tab === "payments" ? (
          ledgerEntries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Belum ada riwayat pembayaran</p>
          ) : (
            <div>
              {ledgerEntries.map((e) => {
                const isIn = e.amount >= 0;
                return (
                  <div key={e.id} className="border-b border-line py-2 last:border-b-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-ink">
                        {e.type} · {e.orderCode}
                      </span>
                      <span className={`text-sm font-bold ${isIn ? "text-green-brand" : "text-red-600"}`}>
                        {isIn ? "+" : "−"}
                        {rp(Math.abs(e.amount))}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted">
                      {e.date || "—"}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : null}
      </div>
    </Modal>
  );
}
