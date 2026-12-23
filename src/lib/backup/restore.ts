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
  /** Safety backup of the pre-replace data, for download by the caller. */
  safetyBackup?: { blob: Blob; filename: string };
}

// Backup failed structural validation; detail names the field, never values.
export class BackupValidationError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(
      `Backup tidak valid (${detail}). Data yang ada tidak berubah.`,
    );
    this.name = "BackupValidationError";
    this.detail = detail;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validId(v: unknown): boolean {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= 1;
}

// Validates the collections a replace would write, before anything is deleted.
export function validateReplaceBackup(data: LegacyBackupData): void {
  const fail = (detail: string): never => {
    throw new BackupValidationError(detail);
  };
  if (!isRecord(data)) fail("backup bukan objek");
  const root = data as Record<string, unknown>;
  for (const key of ["orders", "buyers", "invoices", "products"] as const) {
    if (!Array.isArray(root[key])) fail(`${key} bukan daftar`);
  }
  for (const key of ["folders", "trash"] as const) {
    if (root[key] !== undefined && !Array.isArray(root[key])) {
      fail(`${key} bukan daftar`);
    }
  }
  for (const key of ["meta", "settings"] as const) {
    if (root[key] !== undefined && root[key] !== null && !isRecord(root[key])) {
      fail(`${key} bukan objek`);
    }
  }
  const checkRows = (
    key: string,
    nested: { field: string; rows?: boolean }[] = [],
  ): Record<string, unknown>[] => {
    const rows = root[key] as unknown[];
    const seen = new Set<number>();
    rows.forEach((rawRow, i) => {
      if (!isRecord(rawRow)) fail(`${key}[${i}] bukan objek`);
      const row = rawRow as Record<string, unknown>;
      if (!validId(row.id)) fail(`${key}[${i}].id tidak valid`);
      const id = Number(row.id);
      if (seen.has(id)) fail(`${key} id ${id} ganda`);
      seen.add(id);
      for (const { field, rows: isRows } of nested) {
        const value = row[field];
        if (value === undefined || value === null) continue;
        if (isRows) {
          if (!Array.isArray(value)) fail(`${key}[${i}].${field} bukan daftar`);
          (value as unknown[]).forEach((entry, j) => {
            if (!isRecord(entry)) fail(`${key}[${i}].${field}[${j}] bukan objek`);
          });
        } else if (field === "img" && typeof value !== "string") {
          fail(`${key}[${i}].img bukan teks`);
        }
      }
    });
    return rows as Record<string, unknown>[];
  };
  const orders = checkRows("orders", [
    { field: "payments", rows: true },
    { field: "statusLog", rows: true },
    { field: "img" },
  ]);
  for (const [i, order] of orders.entries()) {
    for (const [j, payment] of legacyArray(order.payments).entries()) {
      if (
        payment.proofImg !== undefined &&
        payment.proofImg !== null &&
        typeof payment.proofImg !== "string"
      ) {
        fail(`orders[${i}].payments[${j}].proofImg bukan teks`);
      }
    }
  }
  checkRows("buyers");
  checkRows("products", [{ field: "img" }]);
  const invoices = checkRows("invoices", [
    { field: "ongkirPayments", rows: true },
  ]);
  invoices.forEach((invoice, i) => {
    if (invoice.orderIds !== undefined && !Array.isArray(invoice.orderIds)) {
      fail(`invoices[${i}].orderIds bukan daftar`);
    }
  });
  const folderIds = new Set<number>();
  legacyArray(root.folders).forEach((row, i) => {
    if (!isRecord(row)) fail(`folders[${i}] bukan objek`);
    if (!validId(row.id) || typeof row.name !== "string" || !row.name) return;
    if (folderIds.has(Number(row.id))) fail(`folders id ${Number(row.id)} ganda`);
    folderIds.add(Number(row.id));
  });
  const trashIds = new Set<string>();
  legacyArray(root.trash).forEach((row, i) => {
    if (!isRecord(row)) fail(`trash[${i}] bukan objek`);
    if (row.data !== undefined && row.data !== null && !isRecord(row.data)) {
      fail(`trash[${i}].data bukan objek`);
    }
    if (!isRecord(row.data) || row.data.id == null) return;
    if (typeof row.id !== "string" || !row.id) fail(`trash[${i}].id tidak valid`);
    if (trashIds.has(row.id as string)) fail(`trash id ganda`);
    trashIds.add(row.id as string);
    const inner = row.data as Record<string, unknown>;
    if (inner.img !== undefined && inner.img !== null && typeof inner.img !== "string") {
      fail(`trash[${i}].data.img bukan teks`);
    }
    if (inner.payments !== undefined && !Array.isArray(inner.payments)) {
      fail(`trash[${i}].data.payments bukan daftar`);
    }
    legacyArray(inner.payments).forEach((payment, j) => {
      if (!isRecord(payment)) fail(`trash[${i}].data.payments[${j}] bukan objek`);
    });
  });
}

// "Jastip_Backup[_TanpaFoto]_YYYYMMDD_HHMMSS.zip" -> ISO timestamp.
export function backupDateFromFilename(fileName: string): string | null {
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(fileName);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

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
