// Visual ZIP restore: parse a legacy backup, show what it holds
// next to the current data, then merge or replace it — the old
// app's ImportManager.previewJSON / _mergeIntoState /
// replaceFromBackup, ported to the Dexie repositories.
//
// Merge semantics are the old app's, NOT a blind upsert: an order
// whose id already exists is SKIPPED (current data is never
// overwritten); buyers dedupe by custId (name fallback), products by
// code+name, invoices by invNo; everything new gets a fresh local id
// with its references remapped. Replace clears the current data
// first (settings + kurs + logo preserved, like the danger zone)
// and imports the backup with its original ids.
//
// Backup folders: replace restores them with their original ids;
// merge ignores them and lands merged-in invoices at root, so no
// invoice can hide inside a folder that does not exist locally.
import type { LegacyBackupData } from "../db/types";

export interface BackupKindCounts {
  orders: number;
  invoices: number;
  buyers: number;
  products: number;
  trash: number;
}

export interface BackupSummary {
  fileName: string;
  fileSize: number;
  /** ISO timestamp from the export filename, or the file's mtime. */
  backupAt: string | null;
  backup: BackupKindCounts & { proofImages: number };
  dateRange: { from: string | null; to: string | null };
  current: BackupKindCounts;
  /** What a merge would add, by the same dedupe rules the merge applies. */
  mergeAdds: BackupKindCounts;
}

export interface RestoreResult {
  mode: "merge" | "replace";
  added: BackupKindCounts;
  skipped: BackupKindCounts;
}

// "Jastip_Backup[_TanpaFoto]_YYYYMMDD_HHMMSS.zip" -> ISO timestamp.
export function backupDateFromFilename(fileName: string): string | null {
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(fileName);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// A backup field that may be missing or not an array (old or
// hand-made backups): never throws, just yields nothing.
export function legacyArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

function asArray(v: unknown): Record<string, unknown>[] {
  return legacyArray(v);
}

function numId(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
}

export function countBackup(data: LegacyBackupData): BackupKindCounts & { proofImages: number } {
  const orders = asArray(data.orders);
  return {
    orders: orders.length,
    invoices: asArray(data.invoices).length,
    buyers: asArray(data.buyers).length,
    products: asArray(data.products).length,
    trash: asArray(data.trash).length,
    proofImages: orders.reduce(
      (total, o) =>
        total + asArray(o.payments).filter((p) => Boolean(p.proofImg)).length,
      0,
    ),
  };
}

export function backupDateRange(data: LegacyBackupData): { from: string | null; to: string | null } {
  const dates = asArray(data.orders)
    .map((o) => String(o.date ?? ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  return { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

// The merge's dedupe rules, applied to counts only: orders skip on
// an existing id, buyers on custId (name fallback), products on
// code+name, invoices on invNo. Trash is not planned: a trashed
// item whose live twin exists is skipped, the rest restores.
export function planMergeAdds(
  data: LegacyBackupData,
  current: {
    orders: { id: number }[];
    buyers: { id: number; custId: string; name: string }[];
    products: { id: number; code: string; name: string }[];
    invoices: { id: number; invNo: number }[];
  },
): BackupKindCounts {
  const orderIds = new Set(current.orders.map((o) => o.id));
  const buyerKeys = new Set(
    current.buyers.map((b) => (b.custId ? `c:${b.custId}` : `n:${b.name}`)),
  );
  const productKeys = new Set(current.products.map((p) => `${p.code}\0${p.name}`));
  const invNos = new Set(current.invoices.map((i) => i.invNo));
  const seenBuyers = new Set<string>();
  const seenProducts = new Set<string>();
  return {
    orders: asArray(data.orders).filter((o) => !orderIds.has(numId(o.id))).length,
    invoices: asArray(data.invoices).filter((i) => !invNos.has(numId(i.invNo))).length,
    buyers: asArray(data.buyers).filter((b) => {
      const key = b.custId ? `c:${b.custId}` : `n:${b.name}`;
      if (buyerKeys.has(key) || seenBuyers.has(key)) return false;
      seenBuyers.add(key);
      return true;
    }).length,
    products: asArray(data.products).filter((p) => {
      const key = `${p.code}\0${p.name}`;
      if (productKeys.has(key) || seenProducts.has(key)) return false;
      seenProducts.add(key);
      return true;
    }).length,
    trash: asArray(data.trash).length,
  };
}

export function summarizeBackup(
  data: LegacyBackupData,
  file: { name: string; size: number; lastModified: number },
  current: {
    orders: { id: number }[];
    buyers: { id: number; custId: string; name: string }[];
    products: { id: number; code: string; name: string }[];
    invoices: { id: number; invNo: number }[];
    trash: number;
  },
): BackupSummary {
  return {
    fileName: file.name,
    fileSize: file.size,
    backupAt:
      backupDateFromFilename(file.name) ??
      (file.lastModified ? new Date(file.lastModified).toISOString() : null),
    backup: countBackup(data),
    dateRange: backupDateRange(data),
    current: {
      orders: current.orders.length,
      invoices: current.invoices.length,
      buyers: current.buyers.length,
      products: current.products.length,
      trash: current.trash,
    },
    mergeAdds: planMergeAdds(data, current),
  };
}
