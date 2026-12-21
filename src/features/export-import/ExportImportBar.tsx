"use client";

import { useRef, useState } from "react";
import Modal from "@/components/Modal";
import { downloadBlob } from "@/components/BackupBar";
import { AppIcon } from "@/components/icons";
import { copyText, formatDiagnostic } from "@/lib/errors/diagnostics";
import { ERROR_MESSAGES, type ErrorCode } from "@/lib/errors/codes";
import { toast } from "@/lib/toast";
import type {
  ImportChoice,
  ImportPreview,
  ImportSummary,
  OrdersStore,
  TransferExportResult,
  TransferKind,
} from "@/lib/orders/store";

const btn =
  "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-cream px-3 py-2.5 text-sm font-semibold text-maroon-deep shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-maroon px-4 py-2.5 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";
const btnPlain =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-cream px-4 py-2.5 text-sm font-semibold text-ink2 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60";

interface TransferFailure {
  action: "export" | "import";
  message: string;
  code: ErrorCode;
  operation: string;
  errorName: string;
  detail: string;
  at: string;
}

// Success mark: SVG check in a teal circle (approved mockup).
function SuccessCheck() {
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true" className="mx-auto">
      <circle cx="26" cy="26" r="24" fill="#0d9488" />
      <path
        d="M16 27l7 7 13-14"
        fill="none"
        stroke="#ffffff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// One number box in a success summary.
function SummaryBox({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex-1 rounded-xl border border-line bg-paper px-1.5 py-2.5 text-center">
      <b className="block text-[19px] leading-tight text-maroon-deep">{value}</b>
      <span className="text-[11.5px] text-muted">{label}</span>
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB`;
}

// Export + Import buttons for one menu (Customer or Produk), with the
// progress overlay driven by the store and the summary, conflict and
// error cards shown here. Import carries data-mutation so read-only
// accounts never see it; export stays available to them.
export default function ExportImportBar({
  kind,
  store,
  onRefresh,
}: {
  kind: TransferKind;
  store: OrdersStore;
  onRefresh: () => Promise<void>;
}) {
  const label = kind === "customer" ? "customer" : "produk";
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | "apply" | null>(null);
  const [exportSummary, setExportSummary] = useState<TransferExportResult | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, ImportChoice>>({});
  const [conflictIndex, setConflictIndex] = useState(0);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [failure, setFailure] = useState<TransferFailure | null>(null);

  function toFailure(action: "export" | "import", err: unknown): TransferFailure {
    const code: ErrorCode =
      action === "export"
        ? kind === "customer"
          ? "EXPORT_CUSTOMER"
          : "EXPORT_PRODUK"
        : kind === "customer"
          ? "IMPORT_CUSTOMER"
          : "IMPORT_PRODUK";
    const detail = (err as { detail?: unknown } | null)?.detail;
    return {
      action,
      message: err instanceof Error && err.message ? err.message : ERROR_MESSAGES[code],
      code,
      operation: `${action}.${kind}`,
      errorName: err instanceof Error ? err.name || "Error" : "Error",
      detail: typeof detail === "string" ? detail : `error: ${err instanceof Error ? err.name : "unknown"}`,
      at: new Date().toISOString(),
    };
  }

  async function handleExport() {
    if (busy) return;
    setBusy("export");
    try {
      const result = await store.exportTransfer(kind);
      downloadBlob(result.blob, result.filename);
      setExportSummary(result);
      await onRefresh();
    } catch (err) {
      setFailure(toFailure("export", err));
    } finally {
      setBusy(null);
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    setBusy("import");
    try {
      const next = await store.previewImport(kind, file);
      setChoices({});
      setConflictIndex(0);
      setPreview(next);
    } catch (err) {
      setFailure(toFailure("import", err));
    } finally {
      setBusy(null);
    }
  }

  async function handleApply() {
    if (!preview || busy) return;
    setBusy("apply");
    try {
      const summary = await store.applyImport(preview, choices);
      setPreview(null);
      setImportSummary(summary);
      await onRefresh();
    } catch (err) {
      setPreview(null);
      setFailure(toFailure("import", err));
    } finally {
      setBusy(null);
    }
  }

  function applyToAll(choice: ImportChoice) {
    if (!preview) return;
    const next: Record<string, ImportChoice> = {};
    for (const conflict of preview.conflicts) next[conflict.key] = choice;
    setChoices(next);
  }

  const conflict = preview?.conflicts[conflictIndex] ?? null;
  const conflictChoice: ImportChoice = conflict ? (choices[conflict.key] ?? "mine") : "mine";

  return (
    <>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          data-testid={`export-${kind}`}
          onClick={() => void handleExport()}
          disabled={busy !== null}
          className={btn}
        >
          <AppIcon name="upload" size={16} />
          {busy === "export" ? "Mengexport..." : "Export"}
        </button>
        <button
          data-mutation
          type="button"
          data-testid={`import-${kind}`}
          onClick={() => fileRef.current?.click()}
          disabled={busy !== null}
          className={btn}
        >
          <AppIcon name="download" size={16} />
          {busy === "import" ? "Membaca file..." : "Import"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,.json,.csv,application/zip,application/json,text/csv"
          className="hidden"
          aria-label={`Pilih file import ${label}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handleFile(file);
          }}
        />
      </div>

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
              <SummaryBox value={exportSummary.count} label={label} />
              <SummaryBox value={2} label="format file" />
              <SummaryBox value={exportSummary.failed} label="gagal" />
            </div>
            <button
              type="button"
              onClick={() => setExportSummary(null)}
              className={`${btnPrimary} mt-4 w-full`}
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
              className={`${btnPrimary} mt-4 w-full`}
            >
              Selesai
            </button>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={`Import ${label === "customer" ? "Customer" : "Produk"}`}
      >
        {preview ? (
          <div>
            <p className="text-sm leading-relaxed text-ink2">
              {preview.total} {label} di file: {preview.newCount} baru,{" "}
              {preview.conflicts.length} sudah ada dan berbeda
              {preview.identicalCount > 0
                ? `, ${preview.identicalCount} sama persis`
                : ""}
              .
            </p>
            <p className="mt-2 rounded-[10px] border border-dashed border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted">
              Tidak ada data yang berubah sebelum kamu menekan Terapkan import.
            </p>

            {conflict ? (
              <>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-[15px] font-bold text-maroon-deep">
                    {preview.conflicts.length} data sudah ada
                  </span>
                  <span className="text-[12.5px] text-muted">
                    {conflictIndex + 1} dari {preview.conflicts.length}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  Pilih versi yang dipertahankan untuk tiap data, atau terapkan satu
                  pilihan ke semuanya.
                </p>
                <div
                  data-testid="import-conflict"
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
                    className={`${btnPlain} flex-1`}
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={conflictIndex >= preview.conflicts.length - 1}
                    onClick={() =>
                      setConflictIndex((i) => Math.min(preview.conflicts.length - 1, i + 1))
                    }
                    className={`${btnPlain} flex-1`}
                  >
                    Berikutnya
                  </button>
                </div>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => applyToAll("mine")} className={`${btnPlain} flex-1`}>
                    Semua: data saya
                  </button>
                  <button type="button" onClick={() => applyToAll("file")} className={`${btnPlain} flex-1`}>
                    Semua: dari file
                  </button>
                </div>
              </>
            ) : null}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setPreview(null)}
                disabled={busy === "apply"}
                className={`${btnPlain} flex-1`}
              >
                Batal
              </button>
              <button
                type="button"
                data-testid="import-apply"
                onClick={() => void handleApply()}
                disabled={busy === "apply"}
                className={`${btnPrimary} flex-[2]`}
              >
                {busy === "apply" ? "Menerapkan..." : "Terapkan import"}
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
              Kode: {failure.code} · Operasi: {failure.operation}
              <br />
              Detail: {failure.detail}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyText(formatDiagnostic(failure)).then((ok) =>
                    toast(ok ? "Detail error disalin" : "Gagal menyalin detail"),
                  )
                }
                className={`${btnPlain} flex-1`}
              >
                <AppIcon name="copy" size={14} />
                Salin detail
              </button>
              {failure.action === "import" ? (
                <button
                  type="button"
                  onClick={() => {
                    setFailure(null);
                    fileRef.current?.click();
                  }}
                  className={`${btnPrimary} flex-1`}
                >
                  Pilih file lain
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setFailure(null)}
                  className={`${btnPrimary} flex-1`}
                >
                  Tutup
                </button>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
