"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import type { OrdersStore } from "@/lib/orders/store";
import { useAppUpdate } from "./AppUpdateProvider";
import { AppIcon } from "./icons";
import UpdateBanner from "./UpdateBanner";

// The sticky backup bar shared by the Beranda, Invoice and Omzet
// screens (the old app repeats it on every screen): last-backup
// label, Export ZIP wired to the real legacy export, and the trash
// button with its live count, opening the Sampah screen. The trash
// button bounces (tb-bounce) when the parent bumps trashBounce
// after an item lands in trash.
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function BackupBar({
  store,
  lastBackupLabel,
  trashCount,
  trashBounce,
  onRefresh,
  onOpenTrash,
}: {
  store: OrdersStore;
  lastBackupLabel: string;
  trashCount: number;
  trashBounce: number;
  onRefresh: () => Promise<void>;
  onOpenTrash: () => void;
}) {
  const [exporting, setExporting] = useState(false);
  const { showBanner } = useAppUpdate();

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { blob, filename } = await store.exportZip();
      downloadBlob(blob, filename);
      await store.markBackedUp();
      toast("Backup ZIP berhasil diexport!");
      await onRefresh();
    } catch {
      toast("Gagal export ZIP");
    } finally {
      setExporting(false);
    }
  }

  // The update banner (v1.0.4) is a sibling BELOW the sticky bar,
  // in normal document flow: it scrolls away with the page and the
  // content below shifts down while it shows, returning to its exact
  // position when dismissed. It is never inside the sticky bar.
  return (
    <>
      <div className="sticky top-[56px] z-30 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-xs text-muted">
            <AppIcon name="save" size={16} />
            Terakhir backup: {lastBackupLabel}
          </span>
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-maroon px-3 py-1.5 text-xs font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            <AppIcon name="save" size={14} />
            {exporting ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" width="14" height="14" aria-hidden="true" className="animate-imp-spin">
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
            ) : null}
            Export ZIP
          </button>
          <button
            key={trashBounce}
            type="button"
            aria-label={`Sampah, ${trashCount} item`}
            title="Sampah"
            onClick={onOpenTrash}
            className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-cream text-muted motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95 ${
              trashBounce > 0 ? "animate-tb-bounce" : ""
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18" aria-hidden="true">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
            {trashCount > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-maroon px-1 text-[10px] font-bold text-white">
                {trashCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>
      {showBanner ? <UpdateBanner /> : null}
    </>
  );
}
