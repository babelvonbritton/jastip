"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import BackupBar, { downloadBlob } from "@/components/BackupBar";
import { AppIcon, type IconName } from "@/components/icons";
import SearchableSelect from "@/components/SearchableSelect";
import { toast } from "@/lib/toast";
import { itemModal, itemSell, rp } from "@/lib/orders/money";
import { PAGE_SIZE } from "@/lib/orders/filters";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type { Buyer, InvoiceRef, MetaRecord, Order } from "@/lib/orders/types";
import {
  buildBatchCsv,
  buildBatchMap,
  buildGlobalMutationLedger,
  buildMonthlyAggregates,
  buildMutationCsv,
  buildOpsResult,
  defaultOps,
  filterEntriesByRange,
  formatMonthKey,
  monthKeyOf,
  mutationCsvFilename,
  mutationMonthLabel,
  normalizeOps,
  profitOfInv,
  type BatchAggregate,
  type MutationEntry,
  type MutationRangeMode,
  type OpsCurrency,
  type OpsEntry,
  type ProfitOfInv,
} from "@/lib/omzet/profit";

// The Omzet screen (old screen-profit): header + backup bar, three
// views — Profit (4 subtabs), Operasional, Mutasi. All screens stay
// mounted in the shell (display:none), so this component keeps its
// view state locally and builds everything from props, never from
// mount-time fetching.

type OmzetView = "profit" | "ops" | "mutation";
type ProfitTab = "current" | "batch" | "monthly" | "all";

const pillBtn =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-cream p-3 shadow-sm ${className ?? ""}`}>
      {children}
    </div>
  );
}

// Old .chip: small-caps label over a bold value, optional sub-line.
function Chip({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "net" | "kurs";
}) {
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-line bg-cream px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div
        className={`truncate text-sm font-extrabold ${
          tone === "net" ? "text-maroon-deep" : tone === "kurs" ? "text-teal-brand" : "text-ink"
        }`}
      >
        {value}
      </div>
      {sub ? <div className="truncate text-[11px] text-muted">{sub}</div> : null}
    </div>
  );
}

// Old .profit-box: label/value rows with a big total row at the end.
function ProfitBox({
  rows,
  totalLabel,
  totalValue,
}: {
  rows: { label: string; value: string; tone?: "neg" | "pos" }[];
  totalLabel: string;
  totalValue: string;
}) {
  return (
    <Card className="mt-3">
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex items-center justify-between gap-2 border-b border-line py-2 text-sm first:pt-0 last:border-b-0"
        >
          <span className="text-ink2">{r.label}</span>
          <span
            className={`font-bold ${
              r.tone === "neg" ? "text-red-600" : r.tone === "pos" ? "text-green-brand" : "text-ink"
            }`}
          >
            {r.value}
          </span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 border-t-2 border-maroon/30 pt-2 text-sm font-extrabold text-maroon-deep">
        <span>{totalLabel}</span>
        <span>{totalValue}</span>
      </div>
    </Card>
  );
}

// Old .ptbl: small table with a muted uppercase header, horizontally
// scrollable on mobile.
function Ptbl({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[380px] border-collapse text-sm">
        <thead>
          <tr>
            {head.map((h) => (
              <th
                key={h}
                className="whitespace-nowrap border-b border-line px-2 py-1.5 text-left text-[11px] font-bold uppercase tracking-wide text-muted"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const moneyCell = "px-2 py-1.5 whitespace-nowrap";
const posNeg = (n: number) => (n >= 0 ? "text-green-brand" : "text-red-600");

export default function OmzetScreen({
  data,
  store,
  onRefresh,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<OrdersData>;
}) {
  const { orders, buyers, invoices, meta, trashCount } = data;
  const settings = meta.settings;
  const kursJual = settings.kursJual || 130;
  const kursBeli = settings.kursBeli || 125;
  const [view, setView] = useState<OmzetView>("profit");
  const [trashBounce, setTrashBounce] = useState(0);

  const ordersById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  // Merged-away invoices are excluded everywhere here, like the
  // invoice list: their orders now belong to the surviving invoice,
  // so counting them again would double-count the profit.
  const activeInvoices = useMemo(
    () =>
      invoices.filter((inv) => !(inv as unknown as { merged?: boolean }).merged),
    [invoices],
  );
  const itemsFor = useCallback(
    (inv: InvoiceRef): Order[] =>
      inv.orderIds.map((id) => ordersById.get(id)).filter(Boolean) as Order[],
    [ordersById],
  );
  const profitById = useMemo(() => {
    const m = new Map<number, ProfitOfInv>();
    for (const inv of activeInvoices)
      m.set(inv.id, profitOfInv(inv, itemsFor(inv), kursJual, kursBeli));
    return m;
  }, [activeInvoices, itemsFor, kursJual, kursBeli]);
  const batchMap = useMemo(
    () => buildBatchMap(activeInvoices, ordersById, kursJual, kursBeli),
    [activeInvoices, ordersById, kursJual, kursBeli],
  );

  const lastBackupLabel = meta.settings.lastBackup
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(meta.settings.lastBackup))
    : "—";

  return (
    <section id="modul-omzet" aria-labelledby="judul-omzet" className="scroll-mt-28">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <h1 id="judul-omzet" className="font-serif text-lg font-bold leading-6 text-maroon-deep">
          Omzet
        </h1>
        <p className="text-xs leading-4 text-muted">Profit &amp; Operasional</p>
      </header>
      <BackupBar
        store={store}
        lastBackupLabel={lastBackupLabel}
        trashCount={trashCount}
        trashBounce={trashBounce}
        onRefresh={async () => {
          await onRefresh();
        }}
      />
      <div className="mt-3 flex gap-2" role="tablist" aria-label="Tampilan omzet">
        {(
          [
            { value: "profit", label: "Profit", icon: "trending" as IconName },
            { value: "ops", label: "Operasional", icon: "layers" as IconName },
            { value: "mutation", label: "Mutasi", icon: "currency" as IconName },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={view === tab.value}
            onClick={() => setView(tab.value)}
            className={`${pillBtn} flex-1 justify-center ${
              view === tab.value ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            <AppIcon name={tab.icon} size={14} />
            {tab.label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {view === "profit" ? (
          <ProfitView
            invoices={activeInvoices}
            ordersById={ordersById}
            profitById={profitById}
            batchMap={batchMap}
            kursJual={kursJual}
            kursBeli={kursBeli}
          />
        ) : null}
        {view === "ops" ? (
          <OpsView
            invoices={activeInvoices}
            profitById={profitById}
            batchMap={batchMap}
            meta={meta}
            kursBeli={kursBeli}
            store={store}
          />
        ) : null}
        {view === "mutation" ? (
          <MutationView
            invoices={activeInvoices}
            ordersById={ordersById}
            buyers={buyers}
            store={store}
          />
        ) : null}
      </div>
    </section>
  );
}

// ── Profit ───────────────────────────────────────────────────────────

function ProfitView({
  invoices,
  ordersById,
  profitById,
  batchMap,
  kursJual,
  kursBeli,
}: {
  invoices: InvoiceRef[];
  ordersById: Map<number, Order>;
  profitById: Map<number, ProfitOfInv>;
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  kursJual: number;
  kursBeli: number;
}) {
  const [tab, setTab] = useState<ProfitTab>("current");
  // The old view defaults to the newest invoice in db order.
  const [currentInvId, setCurrentInvId] = useState<string>(() =>
    invoices.length ? String(invoices[invoices.length - 1].id) : "",
  );
  const [batchPages, setBatchPages] = useState(1);
  const [monthlyPages, setMonthlyPages] = useState(1);
  const [allPage, setAllPage] = useState(1);
  const [openBatches, setOpenBatches] = useState<Set<string>>(new Set());

  const subtabs: { value: ProfitTab; label: string }[] = [
    { value: "current", label: "Invoice Ini" },
    { value: "batch", label: "Per Batch" },
    { value: "monthly", label: "Per Bulan" },
    { value: "all", label: "Semua" },
  ];

  function switchTab(next: ProfitTab) {
    setTab(next);
    setBatchPages(1);
    setMonthlyPages(1);
    setAllPage(1);
  }

  if (!invoices.length) {
    return <p className="py-10 text-center text-sm text-muted">Belum ada invoice</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Jenis profit">
        {subtabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => switchTab(t.value)}
            className={`${pillBtn} ${
              tab === t.value ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {tab === "current" ? (
          <CurrentProfit
            invoices={invoices}
            ordersById={ordersById}
            profitById={profitById}
            currentInvId={currentInvId}
            onSelectInv={setCurrentInvId}
            kursJual={kursJual}
            kursBeli={kursBeli}
          />
        ) : null}
        {tab === "batch" ? (
          <BatchProfit
            batchMap={batchMap}
            ordersById={ordersById}
            pages={batchPages}
            onMore={() => setBatchPages((p) => p + 1)}
            openBatches={openBatches}
            onToggleBatch={(bk) =>
              setOpenBatches((prev) => {
                const next = new Set(prev);
                if (next.has(bk)) next.delete(bk);
                else next.add(bk);
                return next;
              })
            }
            kursJual={kursJual}
            kursBeli={kursBeli}
          />
        ) : null}
        {tab === "monthly" ? (
          <MonthlyProfit
            batchMap={batchMap}
            pages={monthlyPages}
            onMore={() => setMonthlyPages((p) => p + 1)}
          />
        ) : null}
        {tab === "all" ? (
          <AllProfit
            invoices={invoices}
            profitById={profitById}
            page={allPage}
            onPage={setAllPage}
          />
        ) : null}
      </div>
    </div>
  );
}

// "Invoice Ini": pick one invoice, then its chips, breakdown box and
// per-item table. Profit Kurs per item is sell−modal; the flat
// Shipping JP-ID shows on its own breakdown row.
function CurrentProfit({
  invoices,
  ordersById,
  profitById,
  currentInvId,
  onSelectInv,
  kursJual,
  kursBeli,
}: {
  invoices: InvoiceRef[];
  ordersById: Map<number, Order>;
  profitById: Map<number, ProfitOfInv>;
  currentInvId: string;
  onSelectInv: (id: string) => void;
  kursJual: number;
  kursBeli: number;
}) {
  const inv =
    invoices.find((x) => String(x.id) === currentInvId) ?? invoices[invoices.length - 1];
  const p = profitById.get(inv.id);
  if (!p) return null;
  const rows = p.orders.map((o) => {
    const j = o.jpy || 0;
    const kb = o.kursBeli || kursBeli;
    const { sell, extra, qty } = itemSell(o, kursJual);
    const modal = itemModal(o, kb);
    return { o, j, kb, sell, extra, qty, modal, pk: sell - modal };
  });
  const breakdown: { label: string; value: string; tone?: "neg" | "pos" }[] = [
    { label: "Subtotal Jual", value: rp(p.tSell) },
  ];
  if (p.tExtra > 0) breakdown.push({ label: "+ Shipping JP-ID", value: `+${rp(p.tExtra)}` });
  breakdown.push({ label: "− Modal Beli", value: `−${rp(p.tModal)}` });
  if (inv.manualPrice != null) {
    breakdown.push({ label: "+ Harga Khusus", value: `+${rp(inv.manualPrice)}` });
  } else {
    if (inv.ongkir) breakdown.push({ label: "+ Ongkir JP-ID", value: `+${rp(inv.ongkir)}` });
    if (inv.ongkir3) breakdown.push({ label: "+ Ongkir Domestik JP", value: `+${rp(inv.ongkir3)}` });
    if (inv.ongkir2) breakdown.push({ label: "+ Ongkir Domestik", value: `+${rp(inv.ongkir2)}` });
    if (inv.diskon) breakdown.push({ label: "− Diskon", value: `−${rp(inv.diskon)}`, tone: "neg" });
  }
  return (
    <div>
      <div className="mb-3">
        <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">
          Pilih Invoice
        </div>
        <SearchableSelect
          id="profit-inv"
          value={currentInvId}
          onChange={onSelectInv}
          options={invoices
            .slice()
            .reverse()
            .map((iv) => ({ value: String(iv.id), label: `#INV${iv.invNo} – ${iv.buyerName}` }))}
          placeholder="— Pilih Invoice —"
          searchPlaceholder="Ketik untuk cari invoice..."
        />
      </div>
      <div className="flex gap-2">
        <Chip label="Total ¥" value={`¥${p.tJPY.toLocaleString("id-ID")}`} />
        <Chip label="Profit Kurs" value={rp(p.tPK)} sub={`Kurs jual Rp${kursJual}`} tone="kurs" />
        <Chip label="Net Profit" value={rp(p.net)} tone="net" />
      </div>
      <ProfitBox rows={breakdown} totalLabel="Net Profit" totalValue={rp(p.net)} />
      <Card className="mt-3">
        <div className="mb-2 text-sm font-bold text-maroon-deep">Detail per Item</div>
        <Ptbl head={["Kode", "¥ / KB", "Jual", "Modal", "Profit Kurs"]}>
          {rows.map((r) => (
            <tr key={r.o.id} className="border-b border-line last:border-b-0">
              <td className={`${moneyCell} font-bold text-maroon-deep`}>
                {r.o.code || "—"}
                {r.qty > 1 ? <span className="font-semibold text-muted"> ×{r.qty}</span> : null}
                {r.extra > 0 ? (
                  <span className="block text-[11px] font-semibold text-teal-brand">
                    +Shipping JP-ID {rp(r.extra)}
                  </span>
                ) : null}
              </td>
              <td className={moneyCell}>
                ¥{r.j.toLocaleString("id-ID")}
                <span className="block text-[11px] text-muted">KB: Rp{r.kb}</span>
              </td>
              <td className={moneyCell}>{rp(r.sell)}</td>
              <td className={`${moneyCell} text-muted`}>
                {rp(r.modal)}
                {Number(r.o.diskonModal) > 0 ? (
                  <span className="block text-[11px] text-teal-brand">
                    −{r.o.diskonModal}% Diskon Modal
                  </span>
                ) : null}
              </td>
              <td className={`${moneyCell} font-bold ${posNeg(r.pk)}`}>{rp(r.pk)}</td>
            </tr>
          ))}
        </Ptbl>
      </Card>
    </div>
  );
}

// "Per Batch": one collapsible card per batch. The body's Profit
// column is sell+extra−modal (shipping included), unlike "Invoice
// Ini" where Profit Kurs is sell−modal.
function BatchProfit({
  batchMap,
  ordersById,
  pages,
  onMore,
  openBatches,
  onToggleBatch,
  kursJual,
  kursBeli,
}: {
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  ordersById: Map<number, Order>;
  pages: number;
  onMore: () => void;
  openBatches: Set<string>;
  onToggleBatch: (bk: string) => void;
  kursJual: number;
  kursBeli: number;
}) {
  const { byBatch, batchKeys } = batchMap;
  const gNet = batchKeys.reduce((s, k) => s + byBatch[k].tNet, 0);
  const shown = Math.min(pages * PAGE_SIZE, batchKeys.length);
  const hasMore = shown < batchKeys.length;
  // Refs to the open batch-card bodies, for the JPG capture.
  const refs = useMemo(() => new Map<string, HTMLDivElement | null>(), []);

  async function downloadJpg(bk: string) {
    const el = refs.get(bk);
    if (!el) {
      toast("Kartu batch tidak ditemukan.");
      return;
    }
    try {
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#fffcf5" });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92),
      );
      if (!blob) throw new Error("canvas kosong");
      downloadBlob(blob, `batch-${bk.replace(/\s+/g, "_")}.jpg`);
    } catch {
      toast("Gagal membuat JPG batch");
    }
  }

  function downloadCsv(bk: string) {
    const bd = byBatch[bk];
    if (!bd) {
      toast("Data batch tidak ditemukan.");
      return;
    }
    const csv = buildBatchCsv(bd, ordersById, kursJual, kursBeli);
    downloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
      `batch-${bk.replace(/\s+/g, "_")}.csv`,
    );
    toast("CSV batch diexport!");
  }

  return (
    <div>
      <div className="mb-3 flex gap-2">
        <Chip label="Total Net Profit" value={rp(gNet)} tone="net" />
      </div>
      {batchKeys.slice(0, shown).map((bk) => {
        const bd = byBatch[bk];
        const open = openBatches.has(bk);
        const invLinks = bd.invs.map((i) => `#INV${i.invNo} (${i.buyerName})`).join(" · ");
        return (
          <Card key={bk} className="mb-3">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => onToggleBatch(bk)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-maroon-deep">{bk}</span>
                <span className="block truncate text-xs text-muted">
                  {bd.invs.length} invoice · ¥{bd.tJPY.toLocaleString("id-ID")} · {invLinks}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                    bd.tNet >= 0 ? "bg-green-pale text-green-brand" : "bg-[#fee2e2] text-red-600"
                  }`}
                >
                  {rp(bd.tNet)}
                </span>
                <span
                  aria-hidden="true"
                  className={`text-muted motion-safe:transition-transform motion-safe:duration-200 ${
                    open ? "rotate-180" : ""
                  }`}
                >
                  ▼
                </span>
              </span>
            </button>
            {open ? (
              <div
                ref={(el) => {
                  refs.set(bk, el);
                }}
                className="mt-3 border-t border-line pt-3"
              >
                <div className="mb-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void downloadJpg(bk)}
                    className={`${pillBtn} flex-1 justify-center bg-maroon text-white`}
                  >
                    JPG
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadCsv(bk)}
                    className={`${pillBtn} flex-1 justify-center bg-cream text-ink2 ring-1 ring-line`}
                  >
                    CSV
                  </button>
                </div>
                <div className="mb-3 flex flex-wrap gap-2">
                  <Chip
                    label="Total ¥ / Modal"
                    value={`¥${bd.tJPY.toLocaleString("id-ID")} / ${rp(bd.tModal)}`}
                  />
                  <Chip label="Net Profit" value={rp(bd.tNet)} tone="net" />
                  <Chip label="Profit Kurs" value={rp(bd.tPK)} tone="kurs" />
                  {bd.tOngkir > 0 ? <Chip label="Ongkir JP-ID" value={`+${rp(bd.tOngkir)}`} /> : null}
                  {bd.tDiskon > 0 ? <Chip label="Diskon" value={`−${rp(bd.tDiskon)}`} /> : null}
                  {bd.tOngkir2 > 0 ? (
                    <Chip label="Ongkir Domestik" value={`+${rp(bd.tOngkir2)}`} />
                  ) : null}
                  {bd.tOngkir3 > 0 ? (
                    <Chip label="Ongkir Domestik JP" value={`+${rp(bd.tOngkir3)}`} />
                  ) : null}
                  {bd.tExtra > 0 ? <Chip label="Shipping JP-ID" value={`+${rp(bd.tExtra)}`} /> : null}
                  {bd.manualPriceCount > 0 ? (
                    <Chip
                      label={`Harga Khusus${bd.manualPriceCount > 1 ? ` (${bd.manualPriceCount} inv)` : ""}`}
                      value={rp(bd.tManualPrice)}
                    />
                  ) : null}
                </div>
                {bd.invs.map((inv) => {
                  const orders = inv.orderIds
                    .map((id) => ordersById.get(id))
                    .filter(Boolean) as Order[];
                  if (!orders.length) return null;
                  return (
                    <div key={inv.id} className="mb-3 last:mb-0">
                      <div className="mb-1 text-xs font-extrabold text-muted">
                        #INV{inv.invNo} – {inv.buyerName}
                      </div>
                      <Ptbl head={["Kode", "¥ / KB", "Jual", "Modal", "Profit"]}>
                        {orders.map((o) => {
                          const j = o.jpy || 0;
                          const kb = o.kursBeli || kursBeli;
                          const { sell, extra, qty } = itemSell(o, kursJual);
                          const modal = itemModal(o, kb);
                          const pk = sell + extra - modal;
                          return (
                            <tr key={o.id} className="border-b border-line text-xs last:border-b-0">
                              <td className={`${moneyCell} text-muted`}>
                                {o.code || "—"}
                                {qty > 1 ? <span className="text-maroon-deep"> ×{qty}</span> : null}
                                {extra > 0 ? (
                                  <span className="text-teal-brand"> +Shipping JP-ID {rp(extra)}</span>
                                ) : null}
                              </td>
                              <td className={`${moneyCell} text-muted`}>
                                ¥{j.toLocaleString("id-ID")} · KB {kb}
                              </td>
                              <td className={moneyCell}>{rp(sell)}</td>
                              <td className={`${moneyCell} text-muted`}>
                                {rp(modal)}
                                {Number(o.diskonModal) > 0 ? (
                                  <span className="block text-[11px] text-teal-brand">
                                    −{o.diskonModal}% Diskon Modal
                                  </span>
                                ) : null}
                              </td>
                              <td className={`${moneyCell} font-bold ${posNeg(pk)}`}>{rp(pk)}</td>
                            </tr>
                          );
                        })}
                      </Ptbl>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </Card>
        );
      })}
      {hasMore ? (
        <div className="py-2 text-center">
          <button
            type="button"
            onClick={onMore}
            className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line`}
          >
            ↓ Muat Lebih Banyak <span className="opacity-60">{batchKeys.length - shown} lagi</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

// "Per Bulan": month cards reusing the batch map, so the per-batch
// breakdown inside each month matches the "Per Batch" tab.
function MonthlyProfit({
  batchMap,
  pages,
  onMore,
}: {
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  pages: number;
  onMore: () => void;
}) {
  const byM = useMemo(() => buildMonthlyAggregates(batchMap), [batchMap]);
  const months = useMemo(() => Object.keys(byM).sort().reverse(), [byM]);
  const shown = Math.min(pages * PAGE_SIZE, months.length);
  const hasMore = shown < months.length;
  if (!months.length) {
    return <p className="py-10 text-center text-sm text-muted">Belum ada data</p>;
  }
  return (
    <div>
      {months.slice(0, shown).map((m) => {
        const md = byM[m];
        return (
          <Card key={m} className="mb-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="font-serif text-[15px] font-semibold text-maroon-deep">
                {formatMonthKey(m)}
              </div>
              <div className="text-sm font-extrabold text-maroon">{rp(md.tNet)}</div>
            </div>
            <div className="mb-2 flex gap-2">
              <Chip label="Total ¥" value={`¥${md.tJPY.toLocaleString("id-ID")}`} />
              <Chip label="Profit Kurs" value={rp(md.tPK)} tone="kurs" />
              <Chip label="Net Profit" value={rp(md.tNet)} tone="net" />
            </div>
            <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wide text-muted">
              {md.batches.length} Batch Bulan Ini
            </div>
            {md.batches.map((b) => (
              <div
                key={b.key}
                className="flex items-center justify-between gap-2 border-b border-dashed border-line py-1.5 text-sm last:border-b-0"
              >
                <span className="min-w-0 truncate text-muted">
                  {b.key} <span className="opacity-70">({b.invCount} invoice)</span>
                </span>
                <span className={`shrink-0 font-bold ${posNeg(b.net)}`}>{rp(b.net)}</span>
              </div>
            ))}
            <div className="mt-2 text-xs text-muted">
              {md.invs.length} invoice · {md.invs.map((i) => `#INV${i.invNo}`).join(", ")}
            </div>
          </Card>
        );
      })}
      {hasMore ? (
        <div className="py-2 text-center">
          <button
            type="button"
            onClick={onMore}
            className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line`}
          >
            ↓ Muat Lebih Banyak <span className="opacity-60">{months.length - shown} lagi</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

// "Semua": grand chips, total box, and a paged table of every invoice.
function AllProfit({
  invoices,
  profitById,
  page,
  onPage,
}: {
  invoices: InvoiceRef[];
  profitById: Map<number, ProfitOfInv>;
  page: number;
  onPage: (p: number) => void;
}) {
  let gJPY = 0;
  let gPK = 0;
  let gNet = 0;
  for (const inv of invoices) {
    const p = profitById.get(inv.id);
    if (!p) continue;
    gJPY += p.tJPY;
    gPK += p.tPK;
    gNet += p.net;
  }
  const allInvs = invoices.slice().reverse();
  const totalPages = Math.max(1, Math.ceil(allInvs.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const pageInvs = allInvs.slice(start, start + PAGE_SIZE);
  const pager =
    totalPages > 1 ? (
      <div className="flex items-center justify-between gap-2 py-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPage(safePage - 1)}
          className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line disabled:opacity-40`}
        >
          ‹ Prev
        </button>
        <span className="text-xs font-bold text-muted">
          Hal {safePage} / {totalPages}{" "}
          <span className="font-medium">({allInvs.length} invoice)</span>
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPage(safePage + 1)}
          className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line disabled:opacity-40`}
        >
          Next ›
        </button>
      </div>
    ) : null;
  return (
    <div>
      <div className="flex gap-2">
        <Chip label="Total ¥" value={`¥${gJPY.toLocaleString("id-ID")}`} />
        <Chip label="Profit Kurs" value={rp(gPK)} tone="kurs" />
        <Chip label="Net Profit" value={rp(gNet)} tone="net" />
      </div>
      <ProfitBox rows={[]} totalLabel="Total Net Profit" totalValue={rp(gNet)} />
      <Card className="mt-3">
        <div className="mb-1 text-sm font-bold text-maroon-deep">Semua Invoice</div>
        {pager}
        <Ptbl head={["No", "Customer", "Tgl", "Profit Kurs", "Net Profit"]}>
          {pageInvs.map((inv) => {
            const p = profitById.get(inv.id);
            return (
              <tr key={inv.id} className="border-b border-line last:border-b-0">
                <td className={`${moneyCell} font-bold text-maroon-deep`}>#INV{inv.invNo}</td>
                <td className={moneyCell}>{inv.buyerName}</td>
                <td className={`${moneyCell} text-muted`}>{inv.date || ""}</td>
                <td className={`${moneyCell} font-bold ${posNeg(p?.tPK ?? 0)}`}>{rp(p?.tPK ?? 0)}</td>
                <td className={`${moneyCell} font-bold ${posNeg(p?.net ?? 0)}`}>{rp(p?.net ?? 0)}</td>
              </tr>
            );
          })}
        </Ptbl>
        {pager}
      </Card>
    </div>
  );
}

// ── Operasional ──────────────────────────────────────────────────────

// OpsManager._opsRowsHtml fields, in the old order: value key, label,
// currency key.
const OPS_FIELDS: { id: string; label: string; valKey: keyof OpsEntry; curKey: keyof OpsEntry }[] = [
  { id: "hc", label: "HC (Hand Carry)", valKey: "hc", curKey: "cur_hc" },
  { id: "ship", label: "Shipping to HC", valKey: "shippingHC", curKey: "cur_ship" },
  { id: "subongkir", label: "Subsidi Ongkir", valKey: "subsidiOngkir", curKey: "cur_subongkir" },
  { id: "logistik", label: "Logistik", valKey: "logistik", curKey: "cur_logistik" },
  { id: "admin", label: "Biaya Admin", valKey: "biayaAdmin", curKey: "cur_admin" },
  { id: "gantirugi", label: "Ganti Rugi", valKey: "gantiRugi", curKey: "cur_gantirugi" },
  { id: "diskon", label: "Diskon", valKey: "diskon", curKey: "cur_diskon" },
];

function OpsView({
  invoices,
  profitById,
  batchMap,
  meta,
  kursBeli,
  store,
}: {
  invoices: InvoiceRef[];
  profitById: Map<number, ProfitOfInv>;
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  meta: MetaRecord;
  kursBeli: number;
  store: OrdersStore;
}) {
  const [mode, setMode] = useState<"month" | "batch">(() =>
    meta._opsMode === "batch" ? "batch" : "month",
  );
  const [batchPages, setBatchPages] = useState(1);
  const [monthPages, setMonthPages] = useState(1);
  // Local copy of every ops record, keyed by month ("2025-03") or
  // batch key. Values are always stored as Rp; the ¥/Rp toggle only
  // changes how a field is displayed, like the old data-cur flag.
  const [opsLocal, setOpsLocal] = useState<Record<string, OpsEntry>>(() => {
    const out: Record<string, OpsEntry> = {};
    for (const [k, v] of Object.entries(meta.ops)) out[k] = normalizeOps(v);
    for (const [k, v] of Object.entries(meta.opsBatch)) out[k] = normalizeOps(v);
    return out;
  });
  // Persist is debounced per group: rapid keystrokes collapse into
  // one Dexie write with the latest value (the old app wrote
  // synchronously to localStorage on every keystroke; Dexie writes
  // are async and two overlapping writes could clobber each other).
  const saveTimers = useRef(new Map<string, number>());
  useEffect(() => () => {
    for (const t of saveTimers.current.values()) window.clearTimeout(t);
  }, []);

  function scheduleSave(groupMode: "month" | "batch", key: string, ops: OpsEntry) {
    const prev = saveTimers.current.get(key);
    if (prev) window.clearTimeout(prev);
    saveTimers.current.set(
      key,
      window.setTimeout(() => {
        saveTimers.current.delete(key);
        void store.saveOps(groupMode, key, ops).catch(() => toast("Gagal menyimpan biaya ops"));
      }, 250),
    );
  }

  function updateOps(groupMode: "month" | "batch", key: string, next: OpsEntry) {
    setOpsLocal((prev) => ({ ...prev, [key]: next }));
    scheduleSave(groupMode, key, next);
  }

  function switchMode(next: "month" | "batch") {
    setMode(next);
    setBatchPages(1);
    setMonthPages(1);
    void store.saveOpsMode(next).catch(() => {});
  }

  const omzetOfMonth = useCallback(
    (m: string) => {
      let omzet = 0;
      for (const inv of invoices) {
        if ((inv.month || monthKeyOf()) !== m) continue;
        omzet += profitById.get(inv.id)?.net ?? 0;
      }
      return omzet;
    },
    [invoices, profitById],
  );

  const monthKeys = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invoices) set.add(inv.month || monthKeyOf());
    set.add(monthKeyOf());
    return [...set].sort().reverse();
  }, [invoices]);

  const batchKeys = batchMap.batchKeys;
  const shownMonths = Math.min(monthPages * PAGE_SIZE, monthKeys.length);
  const shownBatches = Math.min(batchPages * PAGE_SIZE, batchKeys.length);

  return (
    <div>
      <div className="flex gap-2" role="tablist" aria-label="Mode operasional">
        {(
          [
            { value: "month", label: "Per Bulan", icon: "calendar" as IconName },
            { value: "batch", label: "Per Batch", icon: "package" as IconName },
          ] as const
        ).map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={mode === t.value}
            onClick={() => switchMode(t.value)}
            className={`${pillBtn} flex-1 justify-center ${
              mode === t.value ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            <AppIcon name={t.icon} size={14} />
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {mode === "month" ? (
          monthKeys.slice(0, shownMonths).map((m) => (
            <OpsCard
              key={m}
              title={formatMonthKey(m)}
              ops={opsLocal[m] ?? defaultOps()}
              omzet={omzetOfMonth(m)}
              isBatch={false}
              kursBeli={kursBeli}
              onChange={(next) => updateOps("month", m, next)}
            />
          ))
        ) : batchKeys.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">Belum ada invoice/batch</p>
        ) : (
          batchKeys.slice(0, shownBatches).map((bk) => {
            const bd = batchMap.byBatch[bk];
            return (
              <OpsCard
                key={bk}
                title={bk}
                ops={opsLocal[bk] ?? defaultOps()}
                omzet={bd.tNet}
                isBatch
                kursBeli={kursBeli}
                onChange={(next) => updateOps("batch", bk, next)}
              />
            );
          })
        )}
      </div>
      {mode === "month" && shownMonths < monthKeys.length ? (
        <div className="py-2 text-center">
          <button
            type="button"
            onClick={() => setMonthPages((p) => p + 1)}
            className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line`}
          >
            ↓ Muat Lebih Banyak <span className="opacity-60">{monthKeys.length - shownMonths} lagi</span>
          </button>
        </div>
      ) : null}
      {mode === "batch" && shownBatches < batchKeys.length ? (
        <div className="py-2 text-center">
          <button
            type="button"
            onClick={() => setBatchPages((p) => p + 1)}
            className={`${pillBtn} bg-cream text-ink2 ring-1 ring-line`}
          >
            ↓ Muat Lebih Banyak <span className="opacity-60">{batchKeys.length - shownBatches} lagi</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

// One ops group (a month or a batch): 7 cost rows with ¥/Rp toggles,
// then the summary rows. Typing saves immediately (debounced persist);
// the summary recomputes from local state on every keystroke.
function OpsCard({
  title,
  ops,
  omzet,
  isBatch,
  kursBeli,
  onChange,
}: {
  title: string;
  ops: OpsEntry;
  omzet: number;
  isBatch: boolean;
  kursBeli: number;
  onChange: (next: OpsEntry) => void;
}) {
  const result = buildOpsResult(ops, omzet, isBatch);
  return (
    <Card className="mb-3">
      <div className="mb-2 font-serif text-[15px] font-semibold text-maroon-deep">{title}</div>
      <div>
        {OPS_FIELDS.map((f) => (
          <OpsRow
            key={f.id}
            label={f.label}
            valueRp={ops[f.valKey] as number}
            cur={ops[f.curKey] as OpsCurrency}
            kursBeli={kursBeli}
            onValue={(rpVal) => onChange({ ...ops, [f.valKey]: rpVal })}
            onToggleCur={(nextCur) => onChange({ ...ops, [f.curKey]: nextCur })}
          />
        ))}
      </div>
      <div className="mt-2 border-t border-line pt-2">
        <div className="flex items-center justify-between py-1 text-sm">
          <span className="text-ink2">Omzet</span>
          <span className="font-bold">{rp(omzet)}</span>
        </div>
        <div className="flex items-center justify-between py-1 text-sm">
          <span className="text-ink2">Total Biaya Ops</span>
          <span className="font-bold text-red-600">−{rp(result.totalOps)}</span>
        </div>
        <div className="flex items-center justify-between py-1 text-sm">
          <span className="text-ink2">Profit</span>
          <span className="font-bold text-blue-brand">{rp(result.profit)}</span>
        </div>
        {isBatch ? (
          <div className="flex items-center justify-between py-1 text-sm">
            <span className="text-ink2">Fee 15%</span>
            <span className="font-bold text-red-600">−{rp(result.fee)}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between border-t-2 border-maroon/30 pt-2 text-sm font-extrabold">
          <span className="text-maroon-deep">Net</span>
          <span className={result.net >= 0 ? "text-green-brand" : "text-red-600"}>
            {rp(result.net)}
          </span>
        </div>
      </div>
      <div className="mt-1 text-[11px] text-muted">Rp atau ¥ · Ketik untuk langsung menyimpan</div>
    </Card>
  );
}

// One cost row: label, a ¥/Rp toggle, and an uncontrolled number
// input (the old app reads the DOM value on input, so the field never
// fights the user's keystrokes). The stored value is always Rp;
// toggling only re-expresses the displayed number at kurs beli.
function OpsRow({
  label,
  valueRp,
  cur,
  kursBeli,
  onValue,
  onToggleCur,
}: {
  label: string;
  valueRp: number;
  cur: OpsCurrency;
  kursBeli: number;
  onValue: (rpVal: number) => void;
  onToggleCur: (next: OpsCurrency) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const displayVal = cur === "jpy" ? (valueRp > 0 ? Math.round(valueRp / kursBeli) : 0) : valueRp;
  return (
    <div>
      <div className="flex items-center justify-between gap-2 py-1.5">
        <span className="min-w-0 flex-1 truncate text-sm text-ink2">{label}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label={`Mata uang ${label}: ${cur === "jpy" ? "Yen" : "Rupiah"}`}
            onClick={() => {
              const raw = parseFloat(inputRef.current?.value || "") || 0;
              const nextCur: OpsCurrency = cur === "jpy" ? "idr" : "jpy";
              // Re-express the displayed number in the new currency;
              // the stored Rp value does not change on a toggle.
              const displayNext =
                nextCur === "jpy"
                  ? raw > 0
                    ? Math.round(raw / kursBeli)
                    : 0
                  : raw > 0
                    ? Math.round(raw * kursBeli)
                    : 0;
              if (inputRef.current) inputRef.current.value = String(displayNext);
              onToggleCur(nextCur);
            }}
            className={`flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-bold motion-safe:transition-colors ${
              cur === "jpy" ? "bg-maroon text-white" : "bg-paper text-ink2 ring-1 ring-line"
            }`}
          >
            {cur === "jpy" ? "¥" : "Rp"}
          </button>
          <input
            ref={inputRef}
            type="number"
            defaultValue={displayVal}
            placeholder="0"
            inputMode="decimal"
            aria-label={label}
            onChange={() => {
              const raw = parseFloat(inputRef.current?.value || "") || 0;
              onValue(cur === "jpy" ? Math.round(raw * kursBeli) : raw);
            }}
            className="h-9 w-28 rounded-lg border border-line bg-cream px-2 py-1.5 text-right text-sm text-ink outline-none focus:border-maroon"
          />
        </div>
      </div>
      <div className="pr-1 text-right text-[11px] text-muted">
        {cur === "jpy" && valueRp > 0 ? `= ${rp(valueRp)}` : ""}
      </div>
    </div>
  );
}

// ── Mutasi ───────────────────────────────────────────────────────────

type MutFilter = "all" | "in" | "out" | "reversed";

// PaymentManager.renderMutationList: the global ledger (every invoice)
// with range chips, a month navigator, search + direction filters,
// and a PAGE_SIZE sentinel. Totals follow the active range, not
// all-time. Proof thumbnails load on demand from the images store.
function MutationView({
  invoices,
  ordersById,
  buyers,
  store,
}: {
  invoices: InvoiceRef[];
  ordersById: Map<number, Order>;
  buyers: Buyer[];
  store: OrdersStore;
}) {
  const [rangeMode, setRangeMode] = useState<MutationRangeMode>("month");
  const [monthOffset, setMonthOffset] = useState(0);
  const [filter, setFilter] = useState<MutFilter>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [pages, setPages] = useState(1);
  const [proofImg, setProofImg] = useState<string | null>(null);
  const proofRef = useRef<HTMLDialogElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Search debounces 180ms, like the other screens.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPages(1);
  }, [rangeMode, monthOffset, filter, debouncedSearch]);

  // The proof lightbox mirrors OrderCard's dialog pattern.
  useEffect(() => {
    const dialog = proofRef.current;
    if (!dialog) return;
    if (proofImg && !dialog.open) dialog.showModal();
    if (!proofImg && dialog.open) dialog.close();
  }, [proofImg]);

  const ledger = useMemo(
    () => buildGlobalMutationLedger(invoices, ordersById, buyers),
    [invoices, ordersById, buyers],
  );
  const inRange = useMemo(
    () => filterEntriesByRange(ledger.entries, rangeMode, monthOffset),
    [ledger, rangeMode, monthOffset],
  );
  const rangeTotals = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    for (const e of inRange) {
      if (e.amount >= 0) masuk += e.amount;
      else keluar += -e.amount;
    }
    return { masuk, keluar };
  }, [inRange]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return inRange
      .filter((e) => {
        if (filter === "in" && e.amount < 0) return false;
        if (filter === "out" && e.amount >= 0) return false;
        if (filter === "reversed" && e.status !== "REVERSED") return false;
        if (q) {
          const hay = `${e.note || ""} ${e.orderCode || ""} ${e.type || ""} ${e.customerName || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice()
      .reverse(); // newest first
  }, [inRange, filter, debouncedSearch]);

  const shown = filtered.slice(0, pages * PAGE_SIZE);
  const hasMore = shown.length < filtered.length;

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

  function setRange(mode: MutationRangeMode, offset: number) {
    setRangeMode(mode);
    if (mode === "month") setMonthOffset(offset);
  }

  function navMonth(dir: number) {
    // Navigating from another mode starts at this month, like the old
    // navMutationMonth.
    if (rangeMode !== "month") {
      setRangeMode("month");
      setMonthOffset(0);
      return;
    }
    setMonthOffset((o) => o + dir);
  }

  function exportCsv() {
    if (!inRange.length) {
      toast("Belum ada mutasi untuk diexport di rentang ini.");
      return;
    }
    downloadBlob(
      new Blob(["\uFEFF" + buildMutationCsv(inRange)], { type: "text/csv;charset=utf-8" }),
      mutationCsvFilename(rangeMode, monthOffset),
    );
    toast("CSV mutasi diexport!");
  }

  async function openProof(e: MutationEntry) {
    if (e.orderId === null) return;
    try {
      const b64 = await store.getPaymentProof(e.orderId, e.payId);
      if (!b64) {
        toast("Bukti tidak ditemukan.");
        return;
      }
      setProofImg(b64);
    } catch {
      toast("Gagal memuat bukti.");
    }
  }

  // The "search found nothing in this range" hint: offer to widen to
  // all time when the query would match outside the range.
  const q = debouncedSearch.trim().toLowerCase();
  const wouldMatchOutside =
    q !== "" &&
    rangeMode !== "all" &&
    filtered.length === 0 &&
    ledger.entries.some((e) => {
      if (filter === "in" && e.amount < 0) return false;
      if (filter === "out" && e.amount >= 0) return false;
      if (filter === "reversed" && e.status !== "REVERSED") return false;
      const hay = `${e.note || ""} ${e.orderCode || ""} ${e.type || ""} ${e.customerName || ""}`.toLowerCase();
      return hay.includes(q);
    });

  const rangeChips: { id: string; label: string; mode: MutationRangeMode; offset: number }[] = [
    { id: "month0", label: "Bulan Ini", mode: "month", offset: 0 },
    { id: "month-1", label: "Bulan Lalu", mode: "month", offset: -1 },
    { id: "3months", label: "3 Bulan", mode: "3months", offset: 0 },
    { id: "all", label: "Semua Waktu", mode: "all", offset: 0 },
  ];
  const chipActive = (c: { id: string; mode: MutationRangeMode; offset: number }) =>
    (c.id === "month0" && rangeMode === "month" && monthOffset === 0) ||
    (c.id === "month-1" && rangeMode === "month" && monthOffset === -1) ||
    (c.id === "3months" && rangeMode === "3months") ||
    (c.id === "all" && rangeMode === "all");

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Rentang mutasi">
        {rangeChips.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={chipActive(c)}
            onClick={() => setRange(c.mode, c.offset)}
            className={`${pillBtn} ${
              chipActive(c) ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {rangeMode === "month" ? (
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            onClick={() => navMonth(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-cream text-lg text-maroon-deep ring-1 ring-line motion-safe:active:scale-95"
          >
            ‹
          </button>
          <span className="text-sm font-bold text-maroon-deep">{mutationMonthLabel(monthOffset)}</span>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            onClick={() => navMonth(1)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-cream text-lg text-maroon-deep ring-1 ring-line motion-safe:active:scale-95"
          >
            ›
          </button>
        </div>
      ) : null}
      <div className="mt-3 flex gap-2">
        <Chip label="Total Masuk" value={rp(rangeTotals.masuk)} tone="kurs" />
        <Chip label="Total Keluar" value={rp(rangeTotals.keluar)} />
      </div>
      <div className="mt-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama customer, catatan, no. referensi..."
          autoComplete="off"
          aria-label="Cari mutasi"
          className="min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-maroon"
        />
        <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label="Filter arah mutasi">
          {(
            [
              { value: "all", label: "Semua" },
              { value: "in", label: "Masuk" },
              { value: "out", label: "Keluar" },
              { value: "reversed", label: "Dibalik" },
            ] as const
          ).map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={`${pillBtn} ${
                filter === f.value ? "bg-maroon text-white shadow-sm" : "bg-cream text-ink2 ring-1 ring-line"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className={`${pillBtn} mt-2 w-full justify-center bg-cream text-ink2 ring-1 ring-line`}
        >
          Export CSV
        </button>
      </div>
      <div className="mt-3">
        {shown.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted">
            <p className="font-bold">Belum ada mutasi</p>
            {wouldMatchOutside ? (
              <p className="mt-2">
                Tidak ditemukan di rentang ini.{" "}
                <button
                  type="button"
                  onClick={() => setRange("all", 0)}
                  className="font-bold text-maroon underline"
                >
                  Cari di semua waktu?
                </button>
              </p>
            ) : null}
          </div>
        ) : (
          shown.map((e) => {
            const isIn = e.amount >= 0;
            const isReversed = e.status === "REVERSED";
            const inputStr = e.at
              ? new Date(e.at).toLocaleString("id-ID", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : e.date || "—";
            const methodStr = e.method || "—";
            return (
              <div key={e.id} className={`mb-2 rounded-xl border border-line bg-cream p-3 shadow-sm ${isReversed ? "opacity-70" : ""}`}>
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-bold ${
                      isIn ? "bg-green-pale text-green-brand" : "bg-[#fee2e2] text-red-600"
                    }`}
                  >
                    {isIn ? "↓" : "↑"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-ink">{e.customerName || "—"}</div>
                    <div className="text-xs leading-5 text-muted">
                      {e.type} · {e.orderCode} · {methodStr}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-sm font-extrabold ${isIn ? "text-green-brand" : "text-red-600"}`}
                  >
                    {isIn ? "+" : "−"}
                    {rp(Math.abs(e.amount))}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-[46px]">
                  <span className="rounded bg-paper px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line">
                    Input: {inputStr}
                  </span>
                  {e.actualDate ? (
                    <span className="rounded bg-paper px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line">
                      Waktu Bayar: {e.actualDate}
                    </span>
                  ) : null}
                  {isReversed ? (
                    <span className="rounded bg-[#fee2e2] px-1.5 py-0.5 text-[11px] font-bold text-[#991b1b]">
                      Dibalik
                    </span>
                  ) : null}
                  {e.hasProof ? (
                    <button
                      type="button"
                      aria-label="Lihat bukti transaksi"
                      title="Lihat bukti transaksi"
                      onClick={() => void openProof(e)}
                      className="flex h-7 w-7 items-center justify-center rounded-md bg-paper text-muted ring-1 ring-line motion-safe:active:scale-95"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="15" height="15" aria-hidden="true">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
        {hasMore ? (
          <div ref={sentinelRef} className="py-4 text-center text-sm text-muted">
            Memuat...
          </div>
        ) : null}
      </div>
      <dialog
        ref={proofRef}
        aria-label="Bukti transaksi"
        className="max-w-[92vw] rounded-xl border-0 bg-transparent p-0"
        onClick={(event) => {
          if (event.target === proofRef.current) setProofImg(null);
        }}
      >
        {proofImg ? (
          <img src={proofImg} alt="Bukti transaksi" className="max-h-[80vh] w-auto rounded-xl" />
        ) : null}
      </dialog>
    </div>
  );
}
