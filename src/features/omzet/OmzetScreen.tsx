"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import BackupBar, { downloadBlob } from "@/components/BackupBar";
import { FadeMarquee } from "@/components/FadeMarquee";
import Lightbox from "@/components/Lightbox";
import { ScrollHint, useScrollEdges } from "@/components/ScrollHint";
import { AppIcon, type IconName } from "@/components/icons";
import SearchableSelect from "@/components/SearchableSelect";
import { toast } from "@/lib/toast";
import {
  failProgress,
  finishProgress,
  hideProgress,
  showProgress,
  updateProgress,
} from "@/lib/progress";
import {
  BatchPrintPage,
  BatchPrintPaper,
  batchFileName,
  batchPrintSections,
  measureBatchPrint,
  waitForPaperImages,
} from "./BatchPrintPaper";
import {
  PRINT_SECTION_GAP,
  ROW_BUDGET_PX,
  paginateBatchPrint,
  pdfImagePlacement,
  type PrintPagePlan,
} from "@/lib/omzet/print-pages";
import { itemModal, itemSell, rp } from "@/lib/orders/money";
import { PAGE_SIZE } from "@/lib/orders/filters";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import type {
  BatchPrintMode,
  Buyer,
  InvoiceRef,
  MetaRecord,
  Order,
} from "@/lib/orders/types";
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
  matchMutationDirection,
  monthKeyOf,
  mutationCsvFilename,
  mutationMonthLabel,
  normalizeOps,
  profitOfInv,
  type BatchAggregate,
  type MutFilter,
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

// Old .view-toggle/.vtab and .subtabs/.stab (v18.16.9): transparent
// text tabs riding a paper track; the active tab is a white card
// with maroon text and a shadow. The maroon/white oval pills from
// v0.4.0 are gone here — this is the old look.
const tabTrackCls = "flex gap-1.5 rounded-[10px] bg-paper p-1";
// The base tab carries no background or text colour: the active and
// idle states are exclusive, because Tailwind emits bg-transparent
// after bg-cream (and text-muted after text-maroon), so a base colour
// would silently win over the active one.
const vtabCls =
  "inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-center text-[13px] font-extrabold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
const vtabActiveCls = "bg-cream text-maroon shadow-sm";
const vtabIdleCls = "bg-transparent text-muted";
const subtabTrackCls =
  "no-scrollbar flex gap-1 overflow-x-auto rounded-[10px] bg-paper p-1";
const stabCls =
  "shrink-0 whitespace-nowrap rounded-[7px] px-2 py-1.5 text-[11px] font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]";
const stabActiveCls = "bg-cream text-maroon shadow-sm";
const stabIdleCls = "bg-transparent text-muted";

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-cream p-3 shadow-sm ${className ?? ""}`}>
      {children}
    </div>
  );
}

// Old .chip (v18.16.9 L494-504): small-caps label over a bold
// value, optional sub-line. Plain chips are white; .ct is solid
// teal, .cp solid maroon, .ca solid amber — all with white text.
// Chips live in a 2-column grid, never three in a row.
const chipsGridCls = "grid grid-cols-2 gap-2";

// Shared with the customer profile stat chips (same component,
// same tones — teal for Total Belanja, amber for a positive Sisa).
export function Chip({
  label,
  value,
  sub,
  tone,
  className,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "net" | "kurs" | "amber";
  className?: string;
}) {
  const toneCls =
    tone === "net"
      ? "border-transparent bg-maroon text-white"
      : tone === "kurs"
        ? "border-transparent bg-teal-brand text-white"
        : tone === "amber"
          ? "border-transparent bg-amber text-white"
          : "border-line bg-cream text-ink";
  const labelCls = tone ? "text-white" : "text-muted";
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-2.5 shadow-sm ${toneCls}${className ? ` ${className}` : ""}`}>
      <div className={`text-[10px] font-bold uppercase tracking-[0.06em] ${labelCls}`}>
        {label}
      </div>
      <div className="text-base font-extrabold">{value}</div>
      {sub ? (
        <div className={`mt-0.5 text-[10px] font-semibold ${labelCls}`}>{sub}</div>
      ) : null}
    </div>
  );
}

// Old .profit-box (v18.16.9 L617-626): the old app's maroon blend
// is not used here — this is SOLID #431407 (var(--p2)), white text.
// Rows are .81rem with a dimmed label; the big row has a faint
// white top border and its value in Georgia serif 1.15rem.
function ProfitBox({
  rows,
  totalLabel,
  totalValue,
}: {
  rows: { label: string; value: string }[];
  totalLabel: string;
  totalValue: string;
}) {
  return (
    <div className="mt-3 rounded-xl bg-maroon-deep px-[1.1rem] py-4 text-white dark:bg-maroon-dark">
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex items-center justify-between gap-2 py-[0.2rem] text-[13px]"
        >
          <span className="font-semibold text-white/80">{r.label}</span>
          <span className="font-extrabold">{r.value}</span>
        </div>
      ))}
      <div className="mt-[0.3rem] flex items-center justify-between gap-2 border-t border-white/20 pt-[0.45rem] text-[15px] font-extrabold">
        <span>{totalLabel}</span>
        <span className="font-serif text-[18px]">{totalValue}</span>
      </div>
    </div>
  );
}

// Old .ptbl (v18.16.9 L942-955): the header is a yellow band —
// #fef3c7 background, #431407 text, uppercase .61rem w800.
// The table is horizontally scrollable on mobile: columns are
// FIXED px widths (table-layout fixed) and never squeeze to the
// viewport, so no information is ever cut off — the user scrolls
// instead (Rein's call, 2026-12-03, corrected: auto layout was
// dropped because the browser distributes leftover width unevenly
// and breaks column symmetry). A ScrollHint fade + chevron marks
// the scrollable edge, like the status strip and bulk bar.
/** Shared 5-column table: table-layout fixed (see globals.css
 *  .ptbl) with per-table FIXED px widths via <colgroup> — one
 *  alignment per column, same for header and every cell, uniform
 *  padding + align-middle. The table width is set explicitly to
 *  the sum of the column widths: width max-content would let the
 *  table grow past the fixed widths when content is longer (the
 *  surplus lands in the overflowing column), and min-w-full would
 *  let the browser stretch columns unevenly — both break the
 *  fixed widths, so neither is used. `moneyFrom` is the 0-based
 *  index where the right-aligned money columns start (Detail:
 *  2 = Jual; Semua: 3 = Profit Kurs — Tgl stays left). The
 *  overflow-x-auto wrapper handles the horizontal scroll,
 *  ScrollHint on the wrapper. */
function Ptbl({ head, widths, moneyFrom, children }: { head: string[]; widths: number[]; moneyFrom: number; children: ReactNode }) {
  const tblScroll = useScrollEdges();
  const total = widths.reduce((a, b) => a + b, 0);
  // The hint is a SIBLING of the scroll element, never a child of
  // it: an absolutely-positioned descendant of a scroller scrolls
  // with the content, so a hint inside the scroller drifts
  // mid-table once scrolled (v0.10.1, Omzet Per Batch — the chevron
  // sat over the ¥/KB column instead of at the right edge).
  return (
    <div className="relative">
      <div ref={tblScroll.scrollRef} className="overflow-x-auto">
        <table className={`ptbl border-collapse text-sm ${moneyFrom === 2 ? "ptbl-m2" : "ptbl-m3"}`} style={{ width: total }}>
        <colgroup>
          {widths.map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th
                key={h}
                className={`whitespace-nowrap bg-amber-pale px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] text-maroon-deep ${
                  i >= moneyFrom ? "text-right" : "text-left"
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      </div>
      <ScrollHint
        fadeTo="var(--color-cream)"
        atStart={tblScroll.atStart}
        atEnd={tblScroll.atEnd}
        flush
      />
    </div>
  );
}

const moneyCell = "px-2.5 py-1.5 whitespace-nowrap";
const posNeg = (n: number) => (n >= 0 ? "text-green-brand" : "text-red-600");

export default function OmzetScreen({
  data,
  store,
  onRefresh,
  onOpenTrash,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<OrdersData>;
  onOpenTrash: () => void;
}) {
  const { orders, buyers, invoices, meta, trashCount } = data;
  const settings = meta.settings;
  const kursJual = settings.kursJual || 130;
  const kursBeli = settings.kursBeli || 125;
  // Batch print columns (v1.4.0): the choice lives here, above the
  // tab switch that unmounts BatchProfit, and persists in settings
  // so every batch card shares the last choice across sessions.
  const [printMode, setPrintMode] = useState<BatchPrintMode>(
    settings.batchPrintMode === "3col" ? "3col" : "all",
  );
  function changePrintMode(next: BatchPrintMode) {
    setPrintMode(next);
    void store.saveSettings({ batchPrintMode: next });
  }
  const [view, setView] = useState<OmzetView>("profit");
  const [trashBounce, setTrashBounce] = useState(0);
  // Switching sub-menu always starts at the top (v1.4.2, like the
  // main tabs in BerandaShell).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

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
        onOpenTrash={onOpenTrash}
      />
      <div className={`mt-3 ${tabTrackCls}`} role="tablist" aria-label="Tampilan omzet">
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
            className={`${vtabCls} ${view === tab.value ? vtabActiveCls : vtabIdleCls}`}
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
            store={store}
            printMode={printMode}
            onPrintModeChange={changePrintMode}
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
  store,
  printMode,
  onPrintModeChange,
}: {
  invoices: InvoiceRef[];
  ordersById: Map<number, Order>;
  profitById: Map<number, ProfitOfInv>;
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  kursJual: number;
  kursBeli: number;
  store: OrdersStore;
  printMode: BatchPrintMode;
  onPrintModeChange: (next: BatchPrintMode) => void;
}) {
  const [tab, setTab] = useState<ProfitTab>("current");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);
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
      <div className={subtabTrackCls} role="tablist" aria-label="Jenis profit">
        {subtabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => switchTab(t.value)}
            className={`${stabCls} ${tab === t.value ? stabActiveCls : stabIdleCls}`}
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
            store={store}
            printMode={printMode}
            onPrintModeChange={onPrintModeChange}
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
  const breakdown: { label: string; value: string }[] = [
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
    if (inv.diskon) breakdown.push({ label: "− Diskon", value: `−${rp(inv.diskon)}` });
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
      <div className={chipsGridCls}>
        <Chip label="Total ¥" value={`¥${p.tJPY.toLocaleString("id-ID")}`} />
        <Chip label="Profit Kurs" value={rp(p.tPK)} sub={`Kurs jual Rp${kursJual}`} tone="kurs" />
        <Chip label="Net Profit" value={rp(p.net)} tone="net" />
      </div>
      <ProfitBox rows={breakdown} totalLabel="Net Profit" totalValue={rp(p.net)} />
      <Card className="mt-3">
        <div className="mb-2 text-sm font-bold text-maroon-deep">Detail per Item</div>
        <Ptbl head={["Kode", "¥ / KB", "Jual", "Modal", "Profit Kurs"]} widths={[170, 150, 120, 120, 120]} moneyFrom={2}>
          {rows.map((r) => (
            <tr key={r.o.id} className="border-b border-line last:border-b-0">
              <td className={`${moneyCell} font-bold text-maroon-deep`}>
                <FadeMarquee>
                  {r.o.code || "—"}
                  {r.qty > 1 ? <span className="font-semibold text-muted"> ×{r.qty}</span> : null}
                </FadeMarquee>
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
// Ini" where Profit Kurs is sell−modal. The expanded card carries
// the print choice (v1.4.0): Hasil cetak 3 kolom / Semua kolom,
// then JPG / PDF / CSV — JPG and PDF follow the choice, CSV stays
// the full-data export.
const JPG_STAGES = [
  "Menyiapkan data batch",
  "Merender gambar",
  "Menyimpan file JPG",
  "Selesai",
];
const PDF_STAGES = [
  "Menyiapkan data batch",
  "Merender halaman",
  "Menyimpan file PDF",
  "Selesai",
];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
// Two frames: one for React to mount the off-screen paper, one for
// layout, before measuring or capturing it.
const nextFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

interface PrintJob {
  bk: string;
  mode: BatchPrintMode;
  images: Map<number, string>;
  // null while the full paper is mounted (JPG capture / PDF
  // measuring); the page plans once PDF pagination is decided.
  pages: PrintPagePlan[] | null;
}

function BatchProfit({
  batchMap,
  ordersById,
  pages,
  onMore,
  openBatches,
  onToggleBatch,
  kursJual,
  kursBeli,
  store,
  printMode,
  onPrintModeChange,
}: {
  batchMap: { byBatch: Record<string, BatchAggregate>; batchKeys: string[] };
  ordersById: Map<number, Order>;
  pages: number;
  onMore: () => void;
  openBatches: Set<string>;
  onToggleBatch: (bk: string) => void;
  kursJual: number;
  kursBeli: number;
  store: OrdersStore;
  printMode: BatchPrintMode;
  onPrintModeChange: (next: BatchPrintMode) => void;
}) {
  const { byBatch, batchKeys } = batchMap;
  const gNet = batchKeys.reduce((s, k) => s + byBatch[k].tNet, 0);
  const shown = Math.min(pages * PAGE_SIZE, batchKeys.length);
  const hasMore = shown < batchKeys.length;
  // The batch being printed: the off-screen paper mounts for it
  // (BatchPrintPaper), never the live card body — the live body's
  // tables sit inside overflow-x-auto scrollers with ScrollHint
  // overlays, so capturing it clips the tables and bakes the fade +
  // chevron in (v1.0.2).
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const printingRef = useRef(false);

  // Product photos for the 3-column print, resolved in stage 1:
  // the order's own photo, then the linked product's, else the
  // paper renders its placeholder box.
  async function resolveImages(bd: BatchAggregate): Promise<Map<number, string>> {
    const orders = batchPrintSections(bd, ordersById).flatMap((s) => s.orders);
    const entries = await Promise.all(
      orders.map(async (o) => {
        let img = o.img || "";
        if (!img) img = await store.getOrderImage(o.id);
        if (!img && o.productId) img = await store.getProductImage(o.productId);
        return [o.id, img] as const;
      }),
    );
    return new Map(entries.filter(([, img]) => img));
  }

  // Success closes the overlay itself after a beat (all stages
  // checked, "Selesai!" at 100), then the toast lands.
  async function finishPrint(toastMessage: string) {
    finishProgress({ step: "Selesai!" });
    await sleep(550);
    hideProgress();
    toast(toastMessage);
  }

  function failPrint(format: "JPG" | "PDF", err: unknown) {
    failProgress(
      "Gagal — lihat detail di bawah.",
      err instanceof Error ? err.message : String(err),
    );
    toast(`Gagal membuat ${format} batch`);
  }

  async function downloadJpg(bk: string) {
    const bd = byBatch[bk];
    if (!bd) {
      toast("Data batch tidak ditemukan.");
      return;
    }
    if (printingRef.current) return;
    printingRef.current = true;
    const mode = printMode;
    showProgress({
      title: "Membuat JPG…",
      step: "Menyiapkan data batch…",
      percent: 15,
      stages: JPG_STAGES,
      stageIndex: 0,
    });
    try {
      const images =
        mode === "3col" ? await resolveImages(bd) : new Map<number, string>();
      setPrintJob({ bk, mode, images, pages: null });
      await nextFrames();
      const paper = paperRef.current;
      if (!paper) throw new Error("paper kosong");
      await waitForPaperImages(paper);
      updateProgress({ step: "Merender gambar…", percent: 55, stageIndex: 1 });
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(paper, {
        scale: 2,
        backgroundColor: "#fffcf5",
        width: 712,
      });
      updateProgress({ step: "Menyimpan file JPG…", percent: 90, stageIndex: 2 });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92),
      );
      if (!blob) throw new Error("canvas kosong");
      downloadBlob(blob, batchFileName(bk, "jpg"));
      await finishPrint("JPG batch diexport!");
    } catch (err) {
      failPrint("JPG", err);
    } finally {
      setPrintJob(null);
      printingRef.current = false;
    }
  }

  async function downloadPdf(bk: string) {
    const bd = byBatch[bk];
    if (!bd) {
      toast("Data batch tidak ditemukan.");
      return;
    }
    if (printingRef.current) return;
    printingRef.current = true;
    const mode = printMode;
    showProgress({
      title: "Membuat PDF…",
      step: "Menyiapkan data batch…",
      percent: 15,
      stages: PDF_STAGES,
      stageIndex: 0,
    });
    try {
      const images =
        mode === "3col" ? await resolveImages(bd) : new Map<number, string>();
      setPrintJob({ bk, mode, images, pages: null });
      await nextFrames();
      const paper = paperRef.current;
      if (!paper) throw new Error("paper kosong");
      await waitForPaperImages(paper);
      const plans = paginateBatchPrint({
        ...measureBatchPrint(paper),
        sectionGap: PRINT_SECTION_GAP,
        budget: ROW_BUDGET_PX,
      });
      setPrintJob({ bk, mode, images, pages: plans });
      await nextFrames();
      const container = pagesRef.current;
      if (!container) throw new Error("paper kosong");
      await waitForPaperImages(container);
      const pageEls = [...container.querySelectorAll<HTMLElement>("[data-print-page]")];
      if (!pageEls.length) throw new Error("paper kosong");
      const html2canvas = (await import("html2canvas")).default;
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
      for (let i = 0; i < pageEls.length; i++) {
        updateProgress({
          step: `Merender halaman ${i + 1} / ${pageEls.length}…`,
          percent: Math.round(30 + (55 * (i + 1)) / pageEls.length),
          count: `${i + 1} / ${pageEls.length} halaman`,
          stageIndex: 1,
        });
        const canvas = await html2canvas(pageEls[i], {
          scale: 2,
          backgroundColor: "#fffcf5",
          width: 712,
        });
        if (i > 0) pdf.addPage("a4", "portrait");
        const place = pdfImagePlacement(canvas.width, canvas.height);
        // PNG with FAST compression: uncompressed PNG embeds raw
        // pixels and bloats a long batch to tens of MB.
        pdf.addImage(
          canvas.toDataURL("image/png"),
          "PNG",
          place.x,
          place.y,
          place.width,
          place.height,
          undefined,
          "FAST",
        );
      }
      updateProgress({
        step: "Menyimpan file PDF…",
        percent: 93,
        count: "",
        stageIndex: 2,
      });
      downloadBlob(pdf.output("blob"), batchFileName(bk, "pdf"));
      await finishPrint("PDF batch diexport!");
    } catch (err) {
      failPrint("PDF", err);
    } finally {
      setPrintJob(null);
      printingRef.current = false;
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
      batchFileName(bk, "csv"),
    );
    toast("CSV batch diexport!");
  }

  return (
    <div>
      <div className={`mb-3 ${chipsGridCls}`}>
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
                <FadeMarquee className="text-sm font-bold text-maroon-deep">{bk}</FadeMarquee>
                <FadeMarquee className="text-xs text-muted">
                  {bd.invs.length} invoice · ¥{bd.tJPY.toLocaleString("id-ID")} · {invLinks}
                </FadeMarquee>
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
              <div className="mt-3 border-t border-line pt-3">
                <div className="mb-3">
                  <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-muted">
                    Hasil cetak
                  </div>
                  <div
                    role="group"
                    aria-label="Hasil cetak"
                    className="mt-1.5 flex rounded-full border border-line bg-paper p-[3px]"
                  >
                    {(
                      [
                        ["3col", "3 kolom"],
                        ["all", "Semua kolom"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={printMode === value}
                        onClick={() => onPrintModeChange(value)}
                        className={`min-h-9 flex-1 rounded-full px-2 py-2 text-[13px] font-bold motion-safe:transition-colors motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                          printMode === value
                            ? "bg-maroon text-white"
                            : "bg-transparent text-ink2"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    {printMode === "3col"
                      ? "Gambar · Nama Produk · Harga Beli (¥)"
                      : "Kode · ¥/KB · Jual · Modal · Profit — tanpa gambar"}
                  </p>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void downloadJpg(bk)}
                      className={`${pillBtn} flex-1 justify-center bg-maroon text-white`}
                    >
                      JPG
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadPdf(bk)}
                      className={`${pillBtn} flex-1 justify-center bg-maroon text-white`}
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadCsv(bk)}
                      className={`${pillBtn} flex-1 justify-center bg-cream text-ink2 ring-1 ring-line`}
                    >
                      CSV
                    </button>
                  </div>
                </div>
                <div className={`mb-3 ${chipsGridCls}`}>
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
                      <Ptbl head={["Kode", "¥ / KB", "Jual", "Modal", "Profit"]} widths={[170, 150, 120, 120, 120]} moneyFrom={2}>
                        {orders.map((o) => {
                          const j = o.jpy || 0;
                          const kb = o.kursBeli || kursBeli;
                          const { sell, extra, qty } = itemSell(o, kursJual);
                          const modal = itemModal(o, kb);
                          const pk = sell + extra - modal;
                          return (
                            <tr key={o.id} className="border-b border-line text-xs last:border-b-0">
                              <td className={`${moneyCell} text-muted`}>
                                <FadeMarquee>
                                  {o.code || "—"}
                                  {qty > 1 ? <span className="text-maroon-deep"> ×{qty}</span> : null}
                                </FadeMarquee>
                                {extra > 0 ? (
                                  <span className="block text-[11px] text-teal-brand">
                                    +Shipping JP-ID {rp(extra)}
                                  </span>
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
      {printJob !== null && byBatch[printJob.bk] ? (
        printJob.pages ? (
          <div
            aria-hidden="true"
            ref={pagesRef}
            style={{ position: "absolute", left: -9999, top: 0, width: 712 }}
          >
            {printJob.pages.map((plan, i) => (
              <BatchPrintPage
                key={i}
                plan={plan}
                mode={printJob.mode}
                bk={printJob.bk}
                bd={byBatch[printJob.bk]}
                sections={batchPrintSections(byBatch[printJob.bk], ordersById)}
                kursJual={kursJual}
                kursBeli={kursBeli}
                images={printJob.images}
              />
            ))}
          </div>
        ) : (
          <BatchPrintPaper
            paperRef={paperRef}
            mode={printJob.mode}
            bk={printJob.bk}
            bd={byBatch[printJob.bk]}
            sections={batchPrintSections(byBatch[printJob.bk], ordersById)}
            kursJual={kursJual}
            kursBeli={kursBeli}
            images={printJob.images}
          />
        )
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
            <div className={`mb-2 ${chipsGridCls}`}>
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
                <FadeMarquee className="text-muted">
                  {b.key} <span className="opacity-70">({b.invCount} invoice)</span>
                </FadeMarquee>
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
      <div className={chipsGridCls}>
        <Chip label="Total ¥" value={`¥${gJPY.toLocaleString("id-ID")}`} />
        <Chip label="Profit Kurs" value={rp(gPK)} tone="kurs" />
        <Chip label="Net Profit" value={rp(gNet)} tone="net" />
      </div>
      <ProfitBox rows={[]} totalLabel="Total Net Profit" totalValue={rp(gNet)} />
      <Card className="mt-3">
        <div className="mb-1 text-sm font-bold text-maroon-deep">Semua Invoice</div>
        {pager}
        <Ptbl head={["No", "Customer", "Tgl", "Profit Kurs", "Net Profit"]} widths={[84, 150, 100, 120, 120]} moneyFrom={3}>
          {pageInvs.map((inv) => {
            const p = profitById.get(inv.id);
            return (
              <tr key={inv.id} className="border-b border-line last:border-b-0">
                <td className={`${moneyCell} font-bold text-maroon-deep`}>#INV{inv.invNo}</td>
                <td className={moneyCell}>
                  <FadeMarquee>{inv.buyerName}</FadeMarquee>
                </td>
                <td className={`${moneyCell} text-muted`}>{inv.date || ""}</td>
                <td className={`${moneyCell} font-bold ${posNeg(p?.tPK ?? 0)}`}>
                  {rp(p?.tPK ?? 0)}
                </td>
                <td className={`${moneyCell} font-bold ${posNeg(p?.net ?? 0)}`}>
                  {rp(p?.net ?? 0)}
                </td>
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

// OpsManager._opsRowsHtml fields, in the old order: value key, label
// (with the old row icon), currency key.
const OPS_FIELDS: {
  id: string;
  label: string;
  icon: IconName;
  valKey: keyof OpsEntry;
  curKey: keyof OpsEntry;
}[] = [
  { id: "hc", label: "HC (Hand Carry)", icon: "user", valKey: "hc", curKey: "cur_hc" },
  { id: "ship", label: "Shipping to HC", icon: "truck", valKey: "shippingHC", curKey: "cur_ship" },
  { id: "subongkir", label: "Subsidi Ongkir", icon: "gift", valKey: "subsidiOngkir", curKey: "cur_subongkir" },
  { id: "logistik", label: "Logistik", icon: "logistics", valKey: "logistik", curKey: "cur_logistik" },
  { id: "admin", label: "Biaya Admin", icon: "payment", valKey: "biayaAdmin", curKey: "cur_admin" },
  { id: "gantirugi", label: "Ganti Rugi", icon: "warn", valKey: "gantiRugi", curKey: "cur_gantirugi" },
  { id: "diskon", label: "Diskon", icon: "tag", valKey: "diskon", curKey: "cur_diskon" },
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
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [mode]);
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
    void store.saveOpsMode(next).catch(() => toast("Gagal menyimpan mode biaya ops"));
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
      <div className={tabTrackCls} role="tablist" aria-label="Mode operasional">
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
            className={`${vtabCls} ${mode === t.value ? vtabActiveCls : vtabIdleCls}`}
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
    <Card className="mutation-form mb-3">
      <div className="mb-2 font-serif text-[15px] font-semibold text-maroon-deep">{title}</div>
      {/* Old .ops-box (v18.16.9 L998-1003): the old app's navy blend
          is not used here — this is SOLID #1e293b. The cost rows,
          the summary and the note all live inside the dark box. */}
      <div className="rounded-xl bg-[#1e293b] px-[1.1rem] py-4 text-white">
        <div>
          {OPS_FIELDS.map((f) => (
            <OpsRow
              key={f.id}
              label={f.label}
              icon={f.icon}
              valueRp={ops[f.valKey] as number}
              cur={ops[f.curKey] as OpsCurrency}
              kursBeli={kursBeli}
              onValue={(rpVal) => onChange({ ...ops, [f.valKey]: rpVal })}
              onToggleCur={(nextCur) => onChange({ ...ops, [f.curKey]: nextCur })}
            />
          ))}
        </div>
        <div className="mt-2.5 rounded-lg bg-white/10 px-3 py-2.5">
          <div className="flex items-center justify-between py-[0.15rem] text-[13px]">
            <span className="text-white/80">Omzet</span>
            <span className="font-bold">{rp(omzet)}</span>
          </div>
          <div className="flex items-center justify-between py-[0.15rem] text-[13px]">
            <span className="text-white/80">Total Biaya Ops</span>
            <span className="font-bold text-[#fca5a5]">−{rp(result.totalOps)}</span>
          </div>
          <div className="flex items-center justify-between py-[0.15rem] text-[13px]">
            <span className="text-white/80">Profit</span>
            <span className="font-bold text-[#93c5fd]">{rp(result.profit)}</span>
          </div>
          {isBatch ? (
            <div className="flex items-center justify-between py-[0.15rem] text-[13px]">
              <span className="text-white/80">Fee 15%</span>
              <span className="font-bold text-[#fca5a5]">−{rp(result.fee)}</span>
            </div>
          ) : null}
          <div className="mt-1 flex items-center justify-between border-t border-white/20 pt-[0.4rem] text-[15px] font-extrabold">
            <span>Net</span>
            <span className={result.net >= 0 ? "text-[#86efac]" : "text-[#fca5a5]"}>
              {rp(result.net)}
            </span>
          </div>
        </div>
        <div className="mt-1.5 text-center text-[11px] text-white/55">
          Rp atau ¥ · Ketik untuk langsung menyimpan
        </div>
      </div>
    </Card>
  );
}

// One cost row inside the dark ops box: label with the old row
// icon, a ¥/Rp toggle, and an uncontrolled number input (the old
// app reads the DOM value on input, so the field never fights the
// user's keystrokes). The stored value is always Rp; toggling only
// re-expresses the displayed number at kurs beli.
function OpsRow({
  label,
  icon,
  valueRp,
  cur,
  kursBeli,
  onValue,
  onToggleCur,
}: {
  label: string;
  icon: IconName;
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
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] py-1">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold text-white/75">
          <AppIcon name={icon} size={13} />
          <FadeMarquee className="flex-1">{label}</FadeMarquee>
        </span>
        <div className="flex shrink-0 items-center gap-1">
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
            className={`rounded-[5px] border px-1.5 py-0.5 text-[10px] font-extrabold motion-safe:transition-colors ${
              cur === "jpy"
                ? "border-[#fbbf24] bg-[#fbbf24]/10 text-[#fbbf24]"
                : "border-white/20 bg-transparent text-white/45"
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
            className="h-8 w-[90px] rounded-md border border-white/20 bg-white/10 px-2 py-1 text-right text-[13px] text-white outline-none placeholder:text-white/40 focus:border-white/45 focus:bg-white/[0.18]"
          />
        </div>
      </div>
      <div className="min-h-[0.8rem] pb-0.5 pr-1 text-right text-[9px] text-white/40">
        {cur === "jpy" && valueRp > 0 ? `= ${rp(valueRp)}` : ""}
      </div>
    </div>
  );
}

// ── Mutasi ───────────────────────────────────────────────────────────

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
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Search debounces 180ms, like the other screens.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPages(1);
  }, [rangeMode, monthOffset, filter, debouncedSearch]);

  // Range/filter swaps the list: start at the top (v1.4.2). Month
  // paging and search typing deliberately do not reset.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [rangeMode, filter]);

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
        if (!matchMutationDirection(e, filter)) return false;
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
      if (!matchMutationDirection(e, filter)) return false;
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
      {/* Old .mrc range chips (v18.16.9 L648-650): bordered pills,
          the active one solid teal. The month nav is a white card
          with paper ‹ › buttons. */}
      <div
        className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
        role="tablist"
        aria-label="Rentang mutasi"
      >
        {rangeChips.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={chipActive(c)}
            onClick={() => setRange(c.mode, c.offset)}
            className={`shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-3.5 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
              chipActive(c)
                ? "border-teal-brand bg-teal-brand text-white"
                : "border-line bg-cream text-muted"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {rangeMode === "month" ? (
        <div className="mt-2 flex items-center justify-center gap-4 rounded-lg border border-line bg-cream px-2.5 py-1.5">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            onClick={() => navMonth(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-paper text-base font-extrabold text-ink motion-safe:active:scale-95"
          >
            ‹
          </button>
          <span className="min-w-[110px] text-center text-[13px] font-extrabold text-ink">
            {mutationMonthLabel(monthOffset)}
          </span>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            onClick={() => navMonth(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-paper text-base font-extrabold text-ink motion-safe:active:scale-95"
          >
            ›
          </button>
        </div>
      ) : null}
      <div className={`mt-3 ${chipsGridCls}`}>
        <Chip label="Total Masuk" value={rp(rangeTotals.masuk)} tone="kurs" />
        <Chip label="Total Keluar" value={rp(rangeTotals.keluar)} tone="amber" />
      </div>
      <div className="mt-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama customer, catatan, no. referensi..."
          autoComplete="off"
          aria-label="Cari mutasi"
          className="min-h-11 w-full rounded-lg border-[1.5px] border-line bg-cream px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-maroon"
        />
        {/* Old .mf filter chips: same bordered pills as the range
            chips, but the active one is solid maroon. */}
        <div
          className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Filter arah mutasi"
        >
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
              className={`shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-3.5 py-1.5 text-xs font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                filter === f.value
                  ? "border-maroon bg-maroon text-white"
                  : "border-line bg-cream text-muted"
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
              // Old .mut-item (v18.16.9 L660-676): white card, 34px
              // direction icon, foot row with a dashed top border.
              <div
                key={e.id}
                className={`mb-2 rounded-lg border border-line bg-cream px-3.5 py-2.5 shadow-sm ${
                  isReversed ? "opacity-55" : ""
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-base font-extrabold ${
                      isIn ? "bg-green-pale text-[#065f46] dark:text-green-brand" : "bg-[#fee2e2] text-[#991b1b]"
                    }`}
                  >
                    {isIn ? "↓" : "↑"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <FadeMarquee className="text-[13px] font-extrabold text-ink">
                      {e.customerName || "—"}
                    </FadeMarquee>
                    <FadeMarquee className="mt-0.5 text-[11px] text-muted">
                      {e.type} · {e.orderCode} · {methodStr}
                      {e.note ? ` · ${e.note}` : ""}
                    </FadeMarquee>
                  </div>
                  <div
                    className={`shrink-0 text-right text-sm font-extrabold ${
                      isIn ? "text-green-brand" : "text-red-600"
                    }`}
                  >
                    {isIn ? "+" : "−"}
                    {rp(Math.abs(e.amount))}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-dashed border-line pt-1.5">
                  <span className="rounded-[5px] bg-paper px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                    Input: {inputStr}
                  </span>
                  {e.actualDate ? (
                    <span className="rounded-[5px] bg-paper px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                      Waktu Bayar: {e.actualDate}
                    </span>
                  ) : null}
                  {isReversed ? (
                    <span className="rounded-[5px] bg-[#fee2e2] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#991b1b]">
                      Dibalik
                    </span>
                  ) : null}
                  {e.hasProof ? (
                    <button
                      type="button"
                      aria-label="Lihat bukti transaksi"
                      title="Lihat bukti transaksi"
                      onClick={() => void openProof(e)}
                      className="ml-auto flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border border-line bg-paper text-muted motion-safe:active:scale-95"
                    >
                      <AppIcon name="camera" size={12} />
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
      <Lightbox
        src={proofImg}
        alt="Bukti transaksi"
        open={proofImg !== null}
        onClose={() => setProofImg(null)}
      />
    </div>
  );
}
