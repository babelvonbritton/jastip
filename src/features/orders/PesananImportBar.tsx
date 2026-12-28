"use client";

import { useRef, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { SuccessCheck, SummaryBox } from "@/features/export-import/ExportImportBar";
import { copyText, formatDiagnostic } from "@/lib/errors/diagnostics";
import { toast } from "@/lib/toast";
import { useSyncState } from "@/lib/sync/useSyncState";
import { isEffectivelyReadOnly } from "@/lib/sync/types";
import type {
  ImportChoice,
  ImportSummary,
  OrdersStore,
  PesananImportPreview,
} from "@/lib/orders/store";

// Import pesanan button with conflict decisions, full-access and super admin only.
export default function PesananImportBar({
  store,
  onRefresh,
}: {
  store: OrdersStore;
  onRefresh: () => Promise<void>;
}) {
  const syncState = useSyncState();
  const canImport = !isEffectivelyReadOnly(syncState);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<PesananImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportChoice>>({});
  const [conflictIndex, setConflictIndex] = useState(0);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [failure, setFailure] = useState<{
    message: string;
    detail: string;
    errorName: string;
    at: string;
  } | null>(null);

  function importFailure(err: unknown) {
    const detail = (err as { detail?: unknown } | null)?.detail;
    setFailure({
      message:
        err instanceof Error && err.message ? err.message : "Gagal import pesanan.",
      detail:
        typeof detail === "string"
          ? detail
          : `error: ${err instanceof Error ? err.name : "unknown"}`,
      errorName: err instanceof Error ? err.name || "Error" : "Error",
      at: new Date().toISOString(),
    });
  }

  async function handleImportFile(file: File | undefined) {
    if (!file || importing) return;
    setImporting(true);
    try {
      const next = await store.previewPesananImport(file);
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
    if (!preview || importing) return;
    setImporting(true);
    try {
      const summary = await store.applyPesananImport(preview, choices);
      setPreview(null);
      setImportSummary(summary);
      await onRefresh();
    } catch (err) {
      setPreview(null);
      importFailure(err);
    } finally {
      setImporting(false);
    }
  }

  const conflict = preview?.conflicts[conflictIndex] ?? null;
  const conflictChoice: ImportChoice = conflict ? (choices[conflict.key] ?? "mine") : "mine";

  if (!canImport) return null;

  return (
    <div className="mt-3">
      <button
        data-mutation
        type="button"
        data-testid="import-pesanan"
        disabled={importing}
        onClick={() => fileRef.current?.click()}
        className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-cream px-3 py-2.5 text-sm font-semibold text-maroon-deep shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
      >
        <AppIcon name="upload" size={16} />
        {importing ? "Membaca file..." : "Import Pesanan"}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".zip,.json,.csv,application/zip,application/json,text/csv"
        className="hidden"
        aria-label="Pilih file import pesanan"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void handleImportFile(file);
        }}
      />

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
        title="Import Pesanan"
      >
        {preview ? (
          <div>
            <p className="text-sm leading-relaxed text-ink2">
              {preview.total} pesanan di file: {preview.newCount} baru,{" "}
              {preview.conflicts.length} sudah ada dan berbeda
              {preview.identicalCount > 0 ? `, ${preview.identicalCount} sama persis` : ""}.
              {preview.newBuyerCount > 0
                ? ` ${preview.newBuyerCount} customer belum ada dan akan dibuat.`
                : ""}
            </p>
            <p className="mt-2 rounded-[10px] border border-dashed border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted">
              Tidak ada data yang berubah sebelum kamu menekan Terapkan import.
            </p>
            {conflict ? (
              <>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-[15px] font-bold text-maroon-deep">
                    {preview.conflicts.length} pesanan sudah ada
                  </span>
                  <span className="text-[12.5px] text-muted">
                    {conflictIndex + 1} dari {preview.conflicts.length}
                  </span>
                </div>
                <div
                  data-testid="import-pesanan-conflict"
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
                        Object.fromEntries(
                          preview.conflicts.map((c) => [c.key, "mine" as ImportChoice]),
                        ),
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
                        Object.fromEntries(
                          preview.conflicts.map((c) => [c.key, "file" as ImportChoice]),
                        ),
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
                data-testid="import-pesanan-apply"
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
        title="Import gagal"
        variant="centered"
      >
        {failure ? (
          <div className="rounded-[14px] border border-[#fecaca] bg-[#fef2f2] p-3.5 dark:border-[#7f1d1d] dark:bg-[#450a0a]">
            <p className="text-sm leading-relaxed text-ink2">{failure.message}</p>
            <p className="mt-2.5 break-words rounded-[9px] border border-line bg-white px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-ink2 dark:bg-cream">
              Kode: IMPORT_PESANAN · Operasi: import.pesanan
              <br />
              Detail: {failure.detail}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    formatDiagnostic({
                      code: "IMPORT_PESANAN",
                      operation: "import.pesanan",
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
