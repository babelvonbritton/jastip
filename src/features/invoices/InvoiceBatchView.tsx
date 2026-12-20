// Batch view (old #vtab-inv-batch / #invoice-batch-view /
// renderInvoiceBatchList): invoices grouped by batch with per-batch
// totals and a Tuntas/Belum Tuntas status. Grouping, sort, status
// and search rules are the old ones; the money math reuses
// invoiceTotals, so a batch total can never drift from the
// per-invoice numbers.
"use client";

import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "@/components/icons";
import { rp } from "@/lib/orders/money";
import { PAGE_SIZE } from "@/lib/orders/filters";
import { invoiceTotals } from "@/lib/invoices/totals";
import type { InvoiceRef, Order } from "@/lib/orders/types";

type BatchStatus = "all" | "incomplete" | "complete";

const pillBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

interface BatchGroup {
  key: string;
  month: string;
  invs: InvoiceRef[];
  orderCount: number;
  complete: boolean;
  totalRp: number;
  paidRp: number;
}

export default function InvoiceBatchView({
  invoices,
  orders,
  kursJual,
  search,
  onView,
}: {
  invoices: InvoiceRef[];
  orders: Order[];
  kursJual: number;
  /** Same search input as the Daftar tab. */
  search: string;
  onView: (inv: InvoiceRef) => void;
}) {
  const [batchStatus, setBatchStatus] = useState<BatchStatus>("all");
  const [pages, setPages] = useState(1);
  // Open batches, tracked explicitly: the set starts EMPTY so every
  // batch is closed by default (old app parity — .bp-body is
  // display:none until the header is tapped). A batch that appears
  // later (new invoice, filter/search change) starts closed too,
  // because only explicitly opened keys are in the set.
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    setPages(1);
  }, [search, batchStatus]);

  // The batch-status filter swaps the list: start at the top
  // (v1.4.2). Search typing deliberately does not reset.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [batchStatus]);

  const ordersById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const itemsFor = (inv: InvoiceRef): Order[] =>
    inv.orderIds.map((id) => ordersById.get(id)).filter(Boolean) as Order[];

  const groups = useMemo(() => {
    const byBatch = new Map<string, BatchGroup>();
    for (const inv of invoices) {
      const key = inv.batch || `#INV${inv.invNo}`;
      const group = byBatch.get(key) ?? {
        key,
        month: inv.month || "",
        invs: [],
        orderCount: 0,
        complete: false,
        totalRp: 0,
        paidRp: 0,
      };
      group.invs.push(inv);
      if (!group.month && inv.month) group.month = inv.month;
      byBatch.set(key, group);
    }
    const all = [...byBatch.values()];
    for (const group of all) {
      let orderCount = 0;
      let complete = true;
      let totalRp = 0;
      let paidRp = 0;
      for (const inv of group.invs) {
        const items = itemsFor(inv);
        const t = invoiceTotals(inv, items, kursJual);
        orderCount += items.length;
        totalRp += t.grand;
        paidRp += t.paid + t.ongkirPaid;
      }
      group.orderCount = orderCount;
      // A batch with no orders at all is never complete (old rule).
      group.complete =
        orderCount > 0 &&
        group.invs.every((inv) =>
          itemsFor(inv).every((o) => o.status === "DELIVERED" || o.status === "CANCELED"),
        );
      group.totalRp = totalRp;
      group.paidRp = paidRp;
    }
    // Sort: month desc, then batch key desc (old rule).
    all.sort((a, b) => {
      if (b.month !== a.month) return b.month.localeCompare(a.month);
      return b.key.localeCompare(a.key);
    });
    let list = all;
    if (batchStatus !== "all") {
      list = list.filter((g) => (batchStatus === "complete" ? g.complete : !g.complete));
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (g) =>
          g.key.toLowerCase().includes(q) ||
          g.invs.some(
            (inv) =>
              `#inv${inv.invNo}`.includes(q) ||
              (inv.buyerName || "").toLowerCase().includes(q),
          ),
      );
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, orders, kursJual, batchStatus, search]);

  const shown = groups.slice(0, pages * PAGE_SIZE);
  const hasMore = shown.length < groups.length;

  function toggleOpen(key: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="mt-3">
      <div className="flex gap-1.5" role="tablist" aria-label="Filter status batch">
        {(
          [
            { value: "all", label: "Semua" },
            { value: "incomplete", label: "Belum Tuntas" },
            { value: "complete", label: "Batch Tuntas" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={batchStatus === tab.value}
            onClick={() => setBatchStatus(tab.value)}
            className={`${pillBtn} flex-1 justify-center ${
              batchStatus === tab.value
                ? "bg-maroon text-white shadow-sm"
                : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="mt-3 rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm">
          <p className="font-bold text-maroon-deep">
            {search.trim() ? "Tidak ada batch yang cocok" : "Belum ada invoice"}
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {shown.map((group) => {
            const sisa = group.totalRp - group.paidRp;
            const isOpen = open.has(group.key);
            const rows = [...group.invs].sort((a, b) => b.invNo - a.invNo);
            return (
              <article
                key={group.key}
                className="rounded-xl border border-line bg-cream shadow-sm"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleOpen(group.key)}
                  className="flex w-full items-start justify-between gap-3 p-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-extrabold text-ink">
                      <AppIcon name="package" size={16} className="shrink-0 text-maroon" />
                      <span className="min-w-0 break-words">{group.key}</span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          group.complete
                            ? "bg-green-pale text-green-brand"
                            : "bg-amber-pale text-amber-brand"
                        }`}
                      >
                        {group.complete ? "Tuntas" : "Belum Tuntas"}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {group.invs.length} invoice · {group.orderCount} item
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={`block text-base font-extrabold leading-5 ${
                        sisa > 0 ? "text-maroon" : "text-green-brand"
                      }`}
                    >
                      {rp(sisa)}
                    </span>
                    <span className="block text-[11px] text-muted">sisa tagihan</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`shrink-0 text-muted motion-safe:transition-transform motion-safe:duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  >
                    ▾
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t border-line">
                    {rows.map((inv) => {
                      const t = invoiceTotals(inv, itemsFor(inv), kursJual);
                      return (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => onView(inv)}
                          className="flex w-full items-center justify-between gap-3 border-b border-line px-3 py-2.5 text-left last:border-b-0 motion-safe:transition-colors hover:bg-amber-pale"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-ink">
                              #INV{inv.invNo} · {inv.buyerName || "—"}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {itemsFor(inv).length} item · {inv.date || "—"}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              t.isLunas
                                ? "bg-green-pale text-green-brand"
                                : "bg-amber-pale text-amber-brand"
                            }`}
                          >
                            {t.isLunas ? "Lunas" : "Belum Lunas"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      {hasMore ? (
        <div className="py-4 text-center">
          <button
            type="button"
            onClick={() => setPages((p) => p + 1)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-cream px-4 py-1.5 text-xs font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Muat Lebih Banyak{" "}
            <span className="font-semibold text-muted">
              {groups.length - shown.length} lagi
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
