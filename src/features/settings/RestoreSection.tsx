"use client";

import { useRef, useState } from "react";
import Modal from "@/components/Modal";
import { AppIcon } from "@/components/icons";
import { toast } from "@/lib/toast";
import { ERROR_MESSAGES } from "@/lib/errors/codes";
import type { LegacyBackupData } from "@/lib/db/types";
import type {
  BackupKindCounts,
  BackupSummary,
  RestoreResult,
} from "@/lib/backup/restore";
import type { OrdersStore } from "@/lib/orders/store";
import { downloadBlob } from "@/components/BackupBar";

type Phase =
  | { step: "idle" }
  | { step: "reading" }
  | { step: "preview"; summary: BackupSummary; data: LegacyBackupData }
  | { step: "running"; mode: "merge" | "replace" }
  | { step: "done"; result: RestoreResult };

const KIND_ROWS: { key: keyof BackupKindCounts; label: string }[] = [
  { key: "orders", label: "Pesanan" },
  { key: "invoices", label: "Invoice" },
  { key: "buyers", label: "Pelanggan" },
  { key: "products", label: "Produk" },
  { key: "trash", label: "Sampah" },
];

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "Tidak diketahui";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export default function RestoreSection({
  store,
  onRestored,
  onLogChanged,
}: {
  store: OrdersStore;
  onRestored: () => Promise<unknown>;
  onLogChanged?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPhase({ step: "reading" });
    try {
      const { summary, data } = await store.previewRestore(file);
      setPhase({ step: "preview", summary, data });
    } catch (err) {
      setError(
        err instanceof Error && "detail" in err
          ? err.message
          : ERROR_MESSAGES.D03,
      );
      setPhase({ step: "idle" });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
      onLogChanged?.();
    }
  }

  async function runRestore() {
    if (phase.step !== "preview") return;
    if (mode === "replace" && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setConfirmReplace(false);
    setPhase({ step: "running", mode });
    try {
      const result =
        mode === "merge"
          ? await store.restoreMerge(phase.data)
          : await store.restoreReplace(phase.data);
      if (result.safetyBackup) {
        downloadBlob(result.safetyBackup.blob, result.safetyBackup.filename);
      }
      await onRestored();
      setPhase({ step: "done", result });
      toast(
        mode === "merge"
          ? `Backup digabungkan: ${result.added.orders} pesanan baru.`
          : `Data diganti dari backup: ${result.added.orders} pesanan.`,
      );
    } catch (err) {
      setError(
        err instanceof Error && "detail" in err
          ? err.message
          : ERROR_MESSAGES.D03,
      );
      setPhase({ step: "idle" });
    }
    onLogChanged?.();
  }

  function reset() {
    setPhase({ step: "idle" });
    setMode("merge");
    setConfirmReplace(false);
    setError(null);
  }

  const summary = phase.step === "preview" ? phase.summary : null;

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-label="Pilih file backup ZIP"
        onChange={(e) => {
          void pickFile(e.target.files?.[0]);
        }}
      />
      {phase.step === "idle" || phase.step === "reading" ? (
        <>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={phase.step === "reading"}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            <AppIcon name="upload" size={16} />
            {phase.step === "reading" ? "Membaca file..." : "Pulihkan dari ZIP"}
          </button>
          <p className="mt-3 text-xs leading-5 text-muted">
            Pilih file backup ZIP untuk melihat isinya sebelum dipulihkan.
          </p>
          {error ? (
            <p role="alert" className="mt-2 text-sm font-semibold text-[#dc2626]">
              {error} Pilih file backup ZIP yang valid.
            </p>
          ) : null}
        </>
      ) : null}

      {summary ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-ink">{summary.fileName}</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            {formatSize(summary.fileSize)} · Backup {formatDate(summary.backupAt)}
            {summary.dateRange.from
              ? ` · Pesanan ${formatShortDate(summary.dateRange.from)} sampai ${formatShortDate(summary.dateRange.to)}`
              : ""}
          </p>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="py-1 pr-2 font-semibold">
                  Data
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-semibold">
                  Di backup
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-semibold">
                  Sekarang
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  Gabung: baru
                </th>
              </tr>
            </thead>
            <tbody>
              {KIND_ROWS.map((row) => (
                <tr key={row.key} className="border-t border-line">
                  <td className="py-1.5 pr-2 text-ink2">{row.label}</td>
                  <td className="py-1.5 pr-2 text-right font-semibold text-ink">
                    {summary.backup[row.key]}
                  </td>
                  <td className="py-1.5 pr-2 text-right text-ink">
                    {summary.current[row.key]}
                  </td>
                  <td className="py-1.5 text-right font-semibold text-teal-brand">
                    +{summary.mergeAdds[row.key]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-4 space-y-2" role="radiogroup" aria-label="Cara memulihkan">
            <button
              type="button"
              role="radio"
              aria-checked={mode === "merge"}
              onClick={() => setMode("merge")}
              className={`block w-full rounded-xl border p-3 text-left motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] ${
                mode === "merge" ? "border-maroon bg-amber-pale" : "border-line bg-cream"
              }`}
            >
              <span className="block text-sm font-bold text-ink">Gabungkan Data</span>
              <span className="mt-1 block text-xs leading-5 text-muted">
                Data backup ditambahkan ke data yang ada. Data yang sama dilewati, data
                lama tidak diubah.
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === "replace"}
              onClick={() => setMode("replace")}
              className={`block w-full rounded-xl border p-3 text-left motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99] ${
                mode === "replace" ? "border-maroon bg-amber-pale" : "border-line bg-cream"
              }`}
            >
              <span className="block text-sm font-bold text-ink">Ganti Semua Data</span>
              <span className="mt-1 block text-xs leading-5 text-muted">
                Data yang ada diganti isi backup setelah backup pengaman data sekarang
                diunduh otomatis. Pengaturan toko dan kurs tetap tersimpan.
              </span>
            </button>
          </div>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => void runRestore()}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              <AppIcon name="upload" size={16} />
              {mode === "merge" ? "Gabungkan" : "Ganti Data"}
            </button>
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              Batal
            </button>
          </div>
        </div>
      ) : null}

      {phase.step === "running" ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-ink2" role="status">
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-maroon"
          />
          {phase.mode === "merge" ? "Menggabungkan data..." : "Mengganti data..."}
        </div>
      ) : null}

      {phase.step === "done" ? (
        <div className="mt-3 rounded-xl border border-line bg-paper p-3">
          <p className="text-sm font-bold text-ink">
            {phase.result.mode === "merge" ? "Backup berhasil digabungkan." : "Data berhasil diganti dari backup."}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink2">
            Ditambahkan: {phase.result.added.orders} pesanan, {phase.result.added.invoices}{" "}
            invoice, {phase.result.added.buyers} pelanggan, {phase.result.added.products}{" "}
            produk
            {phase.result.mode === "merge" && phase.result.skipped.orders + phase.result.skipped.invoices + phase.result.skipped.buyers + phase.result.skipped.products > 0
              ? `. Dilewati (sudah ada): ${phase.result.skipped.orders} pesanan, ${phase.result.skipped.invoices} invoice, ${phase.result.skipped.buyers} pelanggan, ${phase.result.skipped.products} produk.`
              : "."}
          </p>
          {phase.result.safetyBackup ? (
            <p className="mt-1 text-sm leading-relaxed text-ink2">
              Backup pengaman data sebelumnya terunduh:{" "}
              {phase.result.safetyBackup.filename}
            </p>
          ) : null}
          <button
            type="button"
            onClick={reset}
            className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Selesai
          </button>
        </div>
      ) : null}

      <Modal
        open={confirmReplace}
        onClose={() => setConfirmReplace(false)}
        title="Ganti Semua Data?"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Data pesanan, invoice, pelanggan, produk, dan sampah yang ada sekarang akan
          dihapus dan diganti isi backup. Pengaturan toko dan kurs tetap tersimpan.
          Backup pengaman data sekarang akan dibuat dan diunduh otomatis sebelum
          penggantian.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmReplace(false)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void runRestore()}
            className="inline-flex min-h-11 items-center rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Ya, Ganti Data
          </button>
        </div>
      </Modal>
    </div>
  );
}
