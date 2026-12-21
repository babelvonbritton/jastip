// Log exports (catatan akses + log error): one ZIP, DEFLATE 9, with
// structured JSON + CSV inside, same shape as the customer/produk
// transfer files. Audit records carry chip name plus email
// (Rein, 2026-12-21: email in Lihat semua and the export file
// only; the inline Pengaturan list stays chip-name only).
import JSZip from "jszip";
import { version as APP_VERSION } from "../../../package.json";
import { formatDisplayTime } from "../errors/diagnostics";
import type { ErrorLogEntry } from "../errors/log";
import type { AuditWire } from "../sync/api";

export type LogKind = "catatan-akses" | "log-error";

export interface AuditExportRecord {
  id: number;
  at: string;
  waktu_lokal: string;
  aktor: string;
  aktor_email: string;
  target: string;
  target_email: string;
  aksi: string;
  keterangan: string;
}

export interface ErrorExportRecord {
  at: string;
  waktu_lokal: string;
  kode: string;
  operasi: string;
  error: string;
  detail: string;
  versi_app: string;
}

// Shapes one audit entry for export: chip name, email, and the
// plain Indonesian line, so the file identifies accounts exactly.
export function auditExportRecord(
  entry: AuditWire,
  aktor: string,
  target: string,
  keterangan: string,
): AuditExportRecord {
  return {
    id: entry.id,
    at: entry.at,
    waktu_lokal: formatDisplayTime(entry.at),
    aktor,
    aktor_email: entry.actor_email ?? "",
    target,
    target_email: entry.target_email ?? "",
    aksi: entry.action,
    keterangan,
  };
}

// Shapes one error entry for export with the app version attached.
export function errorExportRecord(entry: ErrorLogEntry): ErrorExportRecord {
  return {
    at: entry.at,
    waktu_lokal: formatDisplayTime(entry.at),
    kode: entry.code,
    operasi: entry.operation,
    error: entry.errorName,
    detail: entry.detail ?? "",
    versi_app: APP_VERSION,
  };
}

export function logFilename(kind: LogKind, date = new Date()): string {
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  return `${kind}-byshu-${ymd}.zip`;
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Builds the export ZIP: <kind>.json envelope + <kind>.csv rows.
export async function buildLogZip(
  kind: LogKind,
  records: readonly object[],
): Promise<{ blob: Blob; filename: string; count: number }> {
  const envelope = {
    app: "byshu",
    kind,
    version: 1,
    exportedAt: new Date().toISOString(),
    records,
  };
  const keys = records.length > 0 ? Object.keys(records[0]) : [];
  const csv = [
    keys.join(","),
    ...records.map((r) =>
      keys.map((k) => csvCell((r as Record<string, string | number>)[k] ?? "")).join(","),
    ),
  ].join("\n");
  const zip = new JSZip();
  zip.file(`${kind}.json`, JSON.stringify(envelope, null, 2));
  zip.file(`${kind}.csv`, csv);
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  return { blob, filename: logFilename(kind), count: records.length };
}
