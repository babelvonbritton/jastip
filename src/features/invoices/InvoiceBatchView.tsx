"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { downloadBlob } from "@/components/BackupBar";
import { AppIcon } from "@/components/icons";
import {
  formatSize,
  SuccessCheck,
  SummaryBox,
} from "@/features/export-import/ExportImportBar";
import { copyText, formatDiagnostic } from "@/lib/errors/diagnostics";
import { toast } from "@/lib/toast";
import { useSyncState } from "@/lib/sync/useSyncState";
import { isEffectivelyReadOnly } from "@/lib/sync/types";
import type {
  ImportChoice,
  ImportSummary,
  InvoiceImportPreview,
  OrdersStore,
  TransferExportResult,
} from "@/lib/orders/store";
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
  store,
  onRefresh,
}: {
  invoices: InvoiceRef[];
  orders: Order[];
  kursJual: number;
  search: string;
  onView: (inv: InvoiceRef) => void;
  store?: OrdersStore;
  onRefresh?: () => Promise<unknown>;
}) {
  const syncState = useSyncState();
  const canExport = !isEffectivelyReadOnly(syncState);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportSummary, setExportSummary] = useState<TransferExportResult | null>(null);
  const [failure, setFailure] = useState<{
    message: string;
    detail: string;
    errorName: string;
    at: string;
    action: "export" | "import";
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<InvoiceImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportChoice>>({});
  const [conflictIndex, setConflictIndex] = useState(0);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);

  async function handleExport(batch: string) {
    if (exporting) return;
    setExporting(batch);
    try {
      const result = await store!.exportInvoiceBatch(batch);
      downloadBlob(result.blob, result.filename);
      setExportSummary(result);
      await onRefresh?.();
    } catch (err) {
      const detail = (err as { detail?: unknown } | null)?.detail;
      setFailure({
        message:
          err instanceof Error && err.message
            ? err.message
            : "Gagal export invoice batch.",
        detail:
          typeof detail === "string"
            ? detail
            : `error: ${err instanceof Error ? err.name : "unknown"}`,
        errorName: err instanceof Error ? err.name || "Error" : "Error",
        at: new Date().toISOString(),
        action: "export",
      });
    } finally {
      setExporting(null);
    }
  }

  function importFailure(err: unknown) {
    const detail = (err as { detail?: unknown } | null)?.detail;
    setFailure({
      message:
        err instanceof Error && err.message ? err.message : "Gagal import invoice batch.",
      detail:
        typeof detail === "string"
          ? detail
          : `error: ${err instanceof Error ? err.name : "unknown"}`,
      errorName: err instanceof Error ? err.name || "Error" : "Error",
      at: new Date().toISOString(),
      action: "import",
    });
  }

  async function handleImportFile(file: File | undefined) {
    if (!file || importing || !store) return;
    setImporting(true);
    try {
      const next = await store.previewInvoiceImport(file);
      setChoices({});
      setConflictIndex(0);
      setPreview(next);
    } catch (err) {
      importFailure(err);
    } finally {
      setImporting(false);
    }
  }

  async function handleApplyImport() {
    if (!preview || importing || !store) return;
    setImporting(true);
    try {
      const summary = await store.applyInvoiceImport(preview, choices);
      setPreview(null);
      setImportSummary(summary);
      await onRefresh?.();
    } catch (err) {
      setPreview(null);
      importFailure(err);
    } finally {
      setImporting(false);
    }
  }

  const conflict = preview?.conflicts[conflictIndex] ?? null;
  const conflictChoice: ImportChoice = conflict ? (choices[conflict.key] ?? "mine") : "mine";

  const [batchStatus, setBatchStatus] = useState<BatchStatus>("all");
  const [pages, setPages] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    setPages(1);
  }, [search, batchStatus]);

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
      group.complete =
        orderCount > 0 &&
        group.invs.every((inv) =>
          itemsFor(inv).every((o) => o.status === "DELIVERED" || o.status === "CANCELED"),
        );
      group.totalRp = totalRp;
      group.paidRp = paidRp;
    }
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
      {canExport && store ? (
        <div className="mb-2 flex">
          <button
            data-mutation
            type="button"
            data-testid="import-invoice-batch"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-cream px-3 py-2.5 text-sm font-semibold text-maroon-deep shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            <AppIcon name="upload" size={16} />
            {importing ? "Membaca file..." : "Import Invoice Batch"}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.json,.csv,application/zip,application/json,text/csv"
            className="hidden"
            aria-label="Pilih file import invoice batch"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleImportFile(file);
            }}
          />
        </div>
      ) : null}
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
                {canExport && store ? (
                  <div className="border-t border-line px-3 py-2">
                    <button
                      data-mutation
                      type="button"
                      data-testid={`export-batch-${group.key}`}
                      disabled={exporting !== null}
                      onClick={() => void handleExport(group.key)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-bold text-maroon-deep motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
                    >
                      <AppIcon name="download" size={14} />
                      {exporting === group.key ? "Mengexport..." : "Export Batch"}
                    </button>
                  </div>
                ) : null}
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
      <Modal
        open={exportSummary !== null}
        onClose={() => setExportSummary(null)}
        title="Export selesai"
        variant="centered"
      >
        {exportSummary ? (
          <div className="text-center">
            <SuccessCheck />
            <p className="mt-2 break-all text-[12.5px] text-muted">
              {exportSummary.filename} · {formatSize(exportSummary.sizeBytes)}
            </p>
            <div className="mt-3.5 flex gap-2.5">
              <SummaryBox value={exportSummary.count} label="invoice" />
              <SummaryBox value={2} label="format file" />
              <SummaryBox value={exportSummary.failed} label="gagal" />
            </div>
            <button
              type="button"
              onClick={() => setExportSummary(null)}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-maroon px-4 py-2.5 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Selesai
            </button>
          </div>
        ) : null}
      </Modal>


      <Modal
        open={importSummary !== null}
        onClose={() => setImportSummary(null)}
        title="Import selesai"
        variant="centered"
      >
        {importSummary ? (
          <div className="text-center">
            <SuccessCheck />
            <div className="mt-3.5 flex gap-2.5">
              <SummaryBox value={importSummary.added} label="baru masuk" />
              <SummaryBox value={importSummary.updated} label="diperbarui" />
              <SummaryBox value={importSummary.skipped} label="dilewati" />
            </div>
            <button
              type="button"
              onClick={() => setImportSummary(null)}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-maroon px-4 py-2.5 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Selesai
            </button>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title="Import Invoice Batch"
      >
        {preview ? (
          <div>
            <p className="text-sm leading-relaxed text-ink2">
              {preview.total} invoice di file: {preview.newCount} baru,{" "}
              {preview.conflicts.length} sudah ada dan berbeda
              {preview.identicalCount > 0 ? `, ${preview.identicalCount} sama persis` : ""}.
            </p>
            <p className="mt-2 rounded-[10px] border border-dashed border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted">
              Tidak ada data yang berubah sebelum kamu menekan Terapkan import.
            </p>
            {conflict ? (
              <>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-[15px] font-bold text-maroon-deep">
                    {preview.conflicts.length} invoice sudah ada
                  </span>
                  <span className="text-[12.5px] text-muted">
                    {conflictIndex + 1} dari {preview.conflicts.length}
                  </span>
                </div>
                <div
                  data-testid="import-invoice-conflict"
                  className="mt-3 rounded-[14px] border border-amber bg-[#fffbeb] p-3.5 dark:bg-paper"
                >
                  <b className="break-words text-sm text-ink">{conflict.title}</b>
                  <div className="mt-2.5 flex gap-2.5">
                    {(["mine", "file"] as const).map((side) => (
                      <div
                        key={side}
                        className="min-w-0 flex-1 rounded-[11px] border border-line bg-white p-2.5 text-[12.5px] leading-relaxed text-ink2 dark:bg-cream"
                      >
                        <b className="mb-1 block text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                          {side === "mine" ? "Data saya" : "Dari file"}
                        </b>
                        {conflict.diffs.map((d) => (
                          <span key={d.field} className="block break-words">
                            {d.label}:{" "}
                            <span className="font-semibold text-[#b91c1c] dark:text-[#fca5a5]">
                              {side === "mine" ? d.mine : d.file}
                            </span>
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    {(
                      [
                        ["mine", "Pakai data saya"],
                        ["file", "Pakai dari file"],
                        ["skip", "Lewati"],
                      ] as [ImportChoice, string][]
                    ).map(([choice, text]) => (
                      <button
                        key={choice}
                        type="button"
                        aria-pressed={conflictChoice === choice}
                        onClick={() =>
                          setChoices((current) => ({ ...current, [conflict.key]: choice }))
                        }
                        className={`min-h-11 flex-1 rounded-[10px] border px-1 py-2 text-[12.5px] font-semibold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                          conflictChoice === choice
                            ? "border-[#0f766e] bg-[#0f766e] text-white dark:border-teal-brand dark:bg-teal-brand dark:text-[#042f2e]"
                            : "border-line bg-white text-ink2 dark:bg-cream"
                        }`}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={conflictIndex === 0}
                    onClick={() => setConflictIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2 disabled:opacity-60"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={conflictIndex >= preview.conflicts.length - 1}
                    onClick={() =>
                      setConflictIndex((i) => Math.min(preview.conflicts.length - 1, i + 1))
                    }
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2 disabled:opacity-60"
                  >
                    Berikutnya
                  </button>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setChoices(
                        Object.fromEntries(preview.conflicts.map((c) => [c.key, "mine" as ImportChoice])),
                      )
                    }
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2"
                  >
                    Semua: data saya
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setChoices(
                        Object.fromEntries(preview.conflicts.map((c) => [c.key, "file" as ImportChoice])),
                      )
                    }
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2"
                  >
                    Semua: dari file
                  </button>
                </div>
              </>
            ) : null}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setPreview(null)}
                disabled={importing}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2 disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                data-testid="import-invoice-apply"
                onClick={() => void handleApplyImport()}
                disabled={importing}
                className="inline-flex min-h-11 flex-[2] items-center justify-center rounded-xl bg-maroon px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {importing ? "Menerapkan..." : "Terapkan import"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={failure !== null}
        onClose={() => setFailure(null)}
        title={failure?.action === "import" ? "Import gagal" : "Export gagal"}
        variant="centered"
      >
        {failure ? (
          <div className="rounded-[14px] border border-[#fecaca] bg-[#fef2f2] p-3.5 dark:border-[#7f1d1d] dark:bg-[#450a0a]">
            <p className="text-sm leading-relaxed text-ink2">{failure.message}</p>
            <p className="mt-2.5 break-words rounded-[9px] border border-line bg-white px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-ink2 dark:bg-cream">
              Kode: {failure.action === "import" ? "IMPORT_INVOICE" : "EXPORT_INVOICE"} · Operasi: {failure.action === "import" ? "import.invoice" : "export.invoice-batch"}
              <br />
              Detail: {failure.detail}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    formatDiagnostic({
                      code: failure.action === "import" ? "IMPORT_INVOICE" : "EXPORT_INVOICE",
                      operation:
                        failure.action === "import" ? "import.invoice" : "export.invoice-batch",
                      detail: failure.detail,
                      errorName: failure.errorName,
                      at: failure.at,
                    }),
                  ).then((ok) =>
                    toast(ok ? "Detail error disalin" : "Gagal menyalin detail"),
                  )
                }
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                <AppIcon name="copy" size={14} />
                Salin detail
              </button>
              <button
                type="button"
                onClick={() => setFailure(null)}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-maroon px-4 py-2.5 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
