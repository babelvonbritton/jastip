"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import {
  CALC_OPERATORS,
  calcExpression,
  calcFundSummary,
  calcResultNote,
  evaluateCalc,
  formatCalcResult,
  safeFormatCalcResult,
  type CalcOperator,
} from "@/lib/calculator/evaluate";
import {
  calcOrderAmounts,
  calcOrderDetails,
  matchesCalcQuery,
  normalizeCalcOperators,
  sortCalcOrders,
  type CalcMode,
} from "@/lib/calculator/orders";
import { PAGE_SIZE } from "@/lib/orders/filters";
import { rp } from "@/lib/orders/money";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import { FadeMarquee } from "@/components/FadeMarquee";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";

// The old "Order Calculator" screen (v18.16.9, screen-calculator):
// pick orders into a canvas, join them with + − × ÷, compare the
// sum against the fund the customer handed over. The canvas is
// READ-ONLY — it never modifies order data, it only reads nominals
// through the shared money math. This screen is never a nav tab.

const calcIcon = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    width="20"
    height="20"
    aria-hidden="true"
    className="inline-block shrink-0 align-middle"
  >
    <rect x="4" y="2" width="16" height="20" rx="2" />
    <line x1="8" y1="6" x2="16" y2="6" />
    <line x1="8" y1="10" x2="10" y2="10" />
    <line x1="14" y1="10" x2="16" y2="10" />
    <line x1="8" y1="14" x2="10" y2="14" />
    <line x1="14" y1="14" x2="16" y2="14" />
    <line x1="8" y1="18" x2="10" y2="18" />
    <line x1="14" y1="18" x2="16" y2="18" />
  </svg>
);

export default function CalculatorScreen({
  data,
  store,
  lunasInvoiceIds,
  open,
  onBack,
}: {
  data: OrdersData;
  store: OrdersStore;
  lunasInvoiceIds: Set<number>;
  open: boolean;
  onBack: () => void;
}) {
  const { products, invoices } = data;
  const settings = data.meta.settings;
  const kursJual = settings.kursJual || 130;
  const kursBeli = settings.kursBeli || 125;

  // Canvas state lives here and survives tab switches: the screen
  // stays mounted in the shell (display:none when inactive).
  const [orderIds, setOrderIds] = useState<number[]>([]);
  const [operators, setOperators] = useState<CalcOperator[]>([]);
  const [mode, setMode] = useState<CalcMode>("total");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [fund, setFund] = useState("");
  const [pickerPage, setPickerPage] = useState(1);
  const [isDrop, setIsDrop] = useState(false);
  const canvasPanelRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // The picker shows every order, not the trimmed Beranda list —
  // the old picker reads the whole order table. Reload when the
  // screen opens and whenever the data changes under it.
  const [fullOrders, setFullOrders] = useState(data.orders);
  // Confirm before clearing the canvas: the picked orders and the
  // operators between them are discarded (re-adding them is manual).
  const [clearConfirm, setClearConfirm] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void store.loadFull().then((next) => {
      if (live) setFullOrders(next.orders);
    });
    return () => {
      live = false;
    };
  }, [open, store, data]);

  // Search debounces 180ms, like the old searchOrders.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPickerPage(1);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );
  const ordersById = useMemo(
    () => new Map(fullOrders.map((o) => [o.id, o])),
    [fullOrders],
  );
  // Parent-invoice lookup for the lunas override (due 0), like the
  // Beranda card's isInvoiceLunas.
  const invoiceIdByOrder = useMemo(() => {
    const map = new Map<number, number>();
    for (const inv of invoices) for (const id of inv.orderIds) map.set(id, inv.id);
    return map;
  }, [invoices]);

  function isInvoiceLunas(orderId: number): boolean {
    const invId = invoiceIdByOrder.get(orderId);
    return invId != null && lunasInvoiceIds.has(invId);
  }

  const pickerOrders = useMemo(() => {
    // Archived orders are history, not calculable (v0.11.0).
    const sorted = sortCalcOrders(fullOrders.filter((o) => !o.archived));
    if (!debouncedQuery.trim()) return sorted;
    return sorted.filter((o) =>
      matchesCalcQuery(o, calcOrderDetails(o, productsById), debouncedQuery),
    );
  }, [fullOrders, debouncedQuery, productsById]);

  const shownPicker = pickerOrders.slice(0, pickerPage * PAGE_SIZE);
  const pickerHasMore = shownPicker.length < pickerOrders.length;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !pickerHasMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) setPickerPage((p) => p + 1);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pickerHasMore, pickerOrders.length, pickerPage]);

  // Canvas items, in canvas order; an order that no longer exists
  // (deleted elsewhere) drops out, like the old renderCanvas.
  const items = useMemo(
    () =>
      orderIds
        .map((id) => {
          const order = ordersById.get(id);
          if (!order) return null;
          return {
            order,
            details: calcOrderDetails(order, productsById),
            amounts: calcOrderAmounts(order, kursJual, kursBeli, isInvoiceLunas(id), mode),
          };
        })
        .filter(Boolean) as {
        order: (typeof fullOrders)[number];
        details: ReturnType<typeof calcOrderDetails>;
        amounts: ReturnType<typeof calcOrderAmounts>;
      }[],
    [orderIds, ordersById, productsById, kursJual, kursBeli, mode, invoiceIdByOrder, lunasInvoiceIds],
  );
  const ops = normalizeCalcOperators(operators, items.length);
  const values = items.map((it) => it.amounts.amount);
  const selectedTotal = values.reduce((s, v) => s + v, 0);
  const evaluated = items.length > 1 ? evaluateCalc(values, ops) : null;
  const expression = items.length ? calcExpression(values, ops) : "Belum ada pesanan di kanvas.";
  const resultText =
    items.length === 0
      ? "Rp0"
      : items.length === 1
        ? formatCalcResult(values[0])
        : evaluated && "result" in evaluated
          ? formatCalcResult(evaluated.result)
          : "—";
  const note =
    evaluated && "error" in evaluated
      ? evaluated.error
      : calcResultNote(items.length, mode);
  const fundSummary = calcFundSummary(fund, selectedTotal);

  function addOrder(id: number) {
    if (!ordersById.has(id)) return;
    if (orderIds.some((x) => x === id)) {
      toast("Pesanan sudah ada di kanvas.");
      return;
    }
    setOrderIds((prev) => [...prev, id]);
  }

  function removeOrder(id: number) {
    const index = orderIds.findIndex((x) => x === id);
    if (index < 0) return;
    const nextOps = ops.slice();
    if (index < nextOps.length) nextOps.splice(index, 1);
    else if (index > 0) nextOps.splice(index - 1, 1);
    setOperators(nextOps);
    setOrderIds((prev) => prev.filter((x) => x !== id));
  }

  function setOperator(index: number, op: CalcOperator) {
    if (index < 0 || index >= ops.length) return;
    const next = ops.slice();
    next[index] = op;
    setOperators(next);
  }

  function clearCanvas() {
    setOrderIds([]);
    setOperators([]);
  }

  function jumpToCanvas() {
    canvasPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const amountLabel = mode === "due" ? "Sisa tagihan" : "Tagihan";

  return (
    <section id="modul-kalkulator" aria-labelledby="judul-kalkulator">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1
              id="judul-kalkulator"
              className="flex items-center gap-2 font-serif text-lg font-bold leading-6 text-maroon-deep"
            >
              {calcIcon} Kalkulator Pesanan
            </h1>
            <p className="text-xs leading-4 text-muted">
              Hitung gabungan tagihan tanpa mengubah data pesanan
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            title="Kembali ke daftar pesanan"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-2 text-sm font-bold text-ink2 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            <AppIcon name="back" size={16} />
            Pesanan
          </button>
        </div>
      </header>

      <div className="mt-3 grid items-start gap-3 min-[800px]:grid-cols-[minmax(290px,0.92fr)_minmax(340px,1.08fr)]">
        <section
          className="min-w-0 rounded-xl border border-line bg-cream p-3 shadow-sm min-[481px]:p-3.5"
          aria-labelledby="calc-picker-title"
        >
          <div className="mb-3 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 id="calc-picker-title" className="text-[15px] font-extrabold text-maroon-deep">
                Pilih pesanan
              </h2>
              <p className="mt-0.5 text-[11px] leading-snug text-muted">
                Tekan Tambah, atau seret pesanan ke kanvas di desktop.
              </p>
            </div>
            <button
              type="button"
              onClick={jumpToCanvas}
              className="shrink-0 rounded-full border border-line bg-paper px-2.5 py-1.5 text-[11px] font-extrabold text-maroon-deep motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Kanvas · {items.length}
            </button>
          </div>
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border-[1.5px] border-line bg-cream px-3 py-2">
            <span className="shrink-0 text-muted" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                width="18"
                height="18"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari produk atau customer..."
              autoComplete="off"
              aria-label="Cari pesanan untuk kalkulator"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            />
          </div>
          <div
            className="flex max-h-[46vh] flex-col gap-2 overflow-auto py-0.5 pr-0.5 min-[800px]:max-h-[62vh]"
            aria-live="polite"
          >
            {shownPicker.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-line px-3 py-6 text-center text-xs leading-relaxed text-muted">
                {debouncedQuery
                  ? "Tidak ada pesanan yang cocok. Coba kata kunci lain."
                  : "Belum ada pesanan untuk dihitung."}
              </div>
            ) : (
              shownPicker.map((o) => {
                const d = calcOrderDetails(o, productsById);
                const a = calcOrderAmounts(o, kursJual, kursBeli, isInvoiceLunas(o.id), mode);
                const selected = orderIds.includes(o.id);
                const meta = [d.customer, d.code ? `· ${d.code}` : "", d.date ? `· ${d.date}` : ""]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <article
                    key={o.id}
                    draggable={!selected}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", String(o.id));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    className="flex items-center gap-2.5 rounded-[10px] border border-line bg-paper px-3 py-2.5 motion-safe:transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <FadeMarquee className="text-xs font-extrabold text-ink">
                        <span title={d.name}>{d.name}</span>
                      </FadeMarquee>
                      <FadeMarquee className="mt-0.5 text-[10px] text-muted">
                        <span title={meta}>{meta || "Tanpa detail tambahan"}</span>
                      </FadeMarquee>
                      <div className="mt-1 flex flex-col gap-0.5 text-[10px] text-ink2">
                        <span>
                          {amountLabel}:{" "}
                          <strong className="text-xs text-maroon-deep">{rp(a.amount)}</strong>
                        </span>
                        <span>
                          Dibayar {rp(a.paid)} · Sisa {rp(a.due)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={selected}
                      aria-pressed={selected}
                      onClick={() => addOrder(o.id)}
                      className={`min-w-[69px] shrink-0 rounded-lg border px-2 py-1.5 text-[11px] font-extrabold motion-safe:transition-all motion-safe:duration-150 ${
                        selected
                          ? "border-green-brand bg-green-pale text-green-brand"
                          : "border-maroon bg-cream text-maroon motion-safe:active:scale-[0.98]"
                      }`}
                    >
                      {selected ? "✓ Dipilih" : "+ Tambah"}
                    </button>
                  </article>
                );
              })
            )}
            {pickerHasMore ? (
              <div ref={sentinelRef} className="py-3 text-center text-xs text-muted">
                Gulir untuk memuat pesanan berikutnya…
              </div>
            ) : null}
          </div>
        </section>

        <section
          ref={canvasPanelRef}
          className="min-w-0 scroll-mt-28 rounded-xl border border-line bg-cream p-3 shadow-sm min-[481px]:p-3.5"
          aria-labelledby="calc-canvas-title"
        >
          <div className="mb-3 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 id="calc-canvas-title" className="text-[15px] font-extrabold text-maroon-deep">
                Kanvas hitung
              </h2>
              <p className="mt-0.5 text-[11px] leading-snug text-muted">
                Tambahkan beberapa pesanan lalu pilih operasi di antaranya.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (orderIds.length > 0) setClearConfirm(true);
              }}
              title="Kosongkan kanvas"
              className="shrink-0 rounded-lg border border-line bg-cream px-2 py-1.5 text-[11px] font-extrabold text-ink2 motion-safe:transition-all motion-safe:duration-150 hover:border-red-400 hover:bg-[#fef2f2] hover:text-[#b91c1c] motion-safe:active:scale-[0.98]"
            >
              Bersihkan
            </button>
          </div>

          <div
            className="mb-3 flex items-center justify-between gap-2 rounded-[10px] bg-paper p-2.5 max-[480px]:flex-col max-[480px]:items-stretch"
            role="group"
            aria-label="Pilih nominal yang dihitung"
          >
            <span className="text-[11px] font-extrabold text-ink2">Nominal yang dihitung</span>
            <div className="flex gap-1 rounded-lg border border-line bg-cream p-0.5 max-[480px]:w-full">
              {(
                [
                  { value: "total", label: "Tagihan total" },
                  { value: "due", label: "Sisa tagihan" },
                ] as const
              ).map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={mode === m.value}
                  onClick={() => setMode(m.value)}
                  className={`whitespace-nowrap rounded-md px-2 py-1.5 text-[10px] font-extrabold motion-safe:transition-colors max-[480px]:flex-1 ${
                    mode === m.value ? "bg-maroon text-white" : "bg-transparent text-muted"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-3 rounded-[10px] border border-line bg-paper p-2.5">
            <label
              htmlFor="calc-customer-fund"
              className="mb-1.5 block text-[11px] font-extrabold text-ink2"
            >
              Dana customer yang dipegang
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-extrabold text-muted">Rp</span>
              <input
                id="calc-customer-fund"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                placeholder="Masukkan dana customer"
                aria-describedby="calc-fund-help"
                value={fund}
                onChange={(e) => setFund(e.target.value)}
                className="w-full min-w-0 rounded-lg border border-line bg-cream px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-muted focus:border-maroon focus:[box-shadow:0_0_0_2px_var(--color-amber-pale)]"
              />
            </div>
            <p id="calc-fund-help" className="mt-1 text-[10px] leading-snug text-muted">
              Sisa atau kekurangan dibandingkan dengan total nominal pesanan terpilih; hasil operasi
              kanvas ditampilkan terpisah.
            </p>
          </div>

          <div
            className={`min-h-[190px] rounded-xl border-[1.5px] border-dashed p-2 transition-colors max-[480px]:min-h-[160px] ${
              isDrop ? "border-maroon bg-amber-pale" : "border-line"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
              setIsDrop(true);
            }}
            onDragLeave={(e) => {
              if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node))
                setIsDrop(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDrop(false);
              const id = Number(e.dataTransfer?.getData("text/plain") || "");
              if (id) addOrder(id);
            }}
          >
            {items.length === 0 ? (
              <div className="flex min-h-[155px] flex-col items-center justify-center px-4 py-4 text-center text-xs leading-relaxed text-muted">
                <span className="mb-2 flex h-[42px] w-[42px] items-center justify-center rounded-[13px] bg-amber-pale text-maroon">
                  {calcIcon}
                </span>
                <strong className="text-ink">Kanvas masih kosong</strong>
                <span>Pilih pesanan dengan tombol Tambah, atau seret kartu pesanan ke sini.</span>
              </div>
            ) : (
              items.map((it, index) => (
                <div key={it.order.id}>
                  <div className="flex items-center gap-2.5 rounded-[10px] border border-line bg-cream px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <FadeMarquee className="text-xs font-extrabold text-ink">
                        {it.details.name}
                      </FadeMarquee>
                      <FadeMarquee className="mt-0.5 text-[10px] text-muted">
                        {it.details.customer}
                        {it.details.code ? ` · ${it.details.code}` : ""}
                      </FadeMarquee>
                    </div>
                    <div className="shrink-0 text-right text-xs font-extrabold text-maroon-deep">
                      {rp(it.amounts.amount)}
                      <small className="mt-0.5 block text-[9px] font-semibold text-muted">
                        {amountLabel}
                      </small>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeOrder(it.order.id)}
                      aria-label={`Hapus ${it.details.name} dari kanvas`}
                      title="Hapus dari kanvas"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-transparent text-lg text-muted motion-safe:transition-colors hover:bg-[#fee2e2] hover:text-[#b91c1c]"
                    >
                      ×
                    </button>
                  </div>
                  {index < items.length - 1 ? (
                    <div
                      className="flex items-center justify-center gap-1 py-1"
                      role="group"
                      aria-label="Pilih operasi sebelum pesanan berikutnya"
                    >
                      <span aria-hidden="true" className="h-px flex-1 bg-line" />
                      {CALC_OPERATORS.map((op) => (
                        <button
                          key={op.value}
                          type="button"
                          aria-label={`Operasi ${op.symbol}`}
                          aria-pressed={ops[index] === op.value}
                          onClick={() => setOperator(index, op.value)}
                          className={`h-[29px] w-[31px] rounded-lg border text-sm font-extrabold motion-safe:transition-colors ${
                            ops[index] === op.value
                              ? "border-maroon bg-maroon text-white shadow-[0_2px_6px_rgba(124,45,18,0.18)]"
                              : "border-line bg-cream text-ink2"
                          }`}
                        >
                          {op.symbol}
                        </button>
                      ))}
                      <span aria-hidden="true" className="h-px flex-1 bg-line" />
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <div
            className="mt-3 rounded-xl border border-amber-brand bg-amber-pale p-3"
            aria-live="polite"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-maroon-deep">
                Hasil
              </span>
              <strong className="break-words text-right text-xl font-black leading-tight text-maroon-deep">
                {resultText}
              </strong>
            </div>
            <div className="mt-1 break-words text-[10px] leading-relaxed text-ink2">
              {expression}
            </div>
            <div className="mt-2 grid gap-1 border-t border-amber-brand pt-2">
              <div className="flex items-center justify-between gap-2 text-[10px] text-ink2">
                <span>Dana customer</span>
                <strong className="text-[11px] text-ink">{fundSummary.fundLabel}</strong>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-ink2">
                <span>
                  Total pesanan terpilih ({mode === "due" ? "sisa tagihan" : "tagihan total"})
                </span>
                <strong className="text-[11px] text-ink">{safeFormatCalcResult(selectedTotal)}</strong>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-ink2">
                <span>Pesanan dihitung</span>
                <strong className="text-[11px] text-ink">{items.length} pesanan</strong>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-ink2">
                <span className="font-extrabold text-maroon-deep">Sisa dana / kekurangan</span>
                <strong
                  className={`text-[11px] ${fundSummary.isNegative ? "text-[#b91c1c]" : "text-ink"}`}
                >
                  {fundSummary.remainingLabel}
                </strong>
              </div>
              {fundSummary.alert ? (
                <div
                  className="mt-1 flex items-start gap-1.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-2.5 py-2 text-[11px] font-extrabold leading-snug text-[#991b1b]"
                  role="status"
                  aria-live="polite"
                >
                  <AppIcon name="warn" size={16} className="mt-px shrink-0" />
                  <span>{fundSummary.alert}</span>
                </div>
              ) : null}
            </div>
            <div className="mt-1.5 text-[10px] leading-snug text-muted">{note}</div>
          </div>
        </section>
      </div>

      <Modal
        open={clearConfirm}
        onClose={() => setClearConfirm(false)}
        title="Bersihkan Kanvas?"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Semua pesanan yang dipilih ({orderIds.length} pesanan) beserta
          operator di antaranya akan dihapus dari kanvas. Data pesanan
          tidak berubah — pesanan bisa ditambahkan lagi secara manual.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setClearConfirm(false)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              clearCanvas();
              setClearConfirm(false);
            }}
            className="inline-flex min-h-11 items-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Bersihkan
          </button>
        </div>
      </Modal>
    </section>
  );
}
