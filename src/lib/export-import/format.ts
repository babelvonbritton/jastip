// File format for the Customer/Produk export-import feature (v1.6.0):
// one ZIP holding <kind>.json + <kind>.csv (product photos as separate
// files under images/, referenced by filename, never base64 in JSON),
// and the matching import readers for that ZIP, a bare JSON envelope,
// or a bare CSV. Parsing validates the whole file before anything is
// applied, and every rejection carries a safe diagnostic detail.

import JSZip from "jszip";
import type { BuyerChangeLogEntry } from "../orders/types";

export type TransferKind = "customer" | "produk";

export interface CustomerRecord {
  id: number;
  name: string;
  city: string;
  wa: string;
  note: string;
  custId: string;
  createdDate: string;
  changeLog: BuyerChangeLogEntry[];
}

export interface ProductRecord {
  id: number;
  code: string;
  name: string;
  currency: "jpy" | "idr";
  jpy: number;
  idr: number;
  hargaBeli: number;
  kursBeli: number;
  weight: number;
  note: string;
  kursJual?: number;
  image: string;
}

// One parsed import file: validated records plus, for produk, the
// photo bytes keyed by the filename each record references.
export interface ParsedTransferFile {
  kind: TransferKind;
  source: "zip" | "json" | "csv";
  records: CustomerRecord[] | ProductRecord[];
  images: Map<string, string>;
}

// A diagnosable import/export rejection: the Indonesian message is
// shown to the user, the detail is the safe context that lands in the
// error log and the Salin detail copy (never record contents).
export class TransferError extends Error {
  readonly detail: string;
  constructor(message: string, detail: string) {
    super(message);
    this.name = "TransferError";
    this.detail = detail;
  }
}

const MAX_RECORDS = 20000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

// Download filename for an export, dated in local time.
export function transferFilename(kind: TransferKind, date = new Date()): string {
  const stamp =
    `${date.getFullYear()}` +
    `${String(date.getMonth() + 1).padStart(2, "0")}` +
    `${String(date.getDate()).padStart(2, "0")}`;
  return `${kind}-byshu-${stamp}.zip`;
}

// The JSON envelope written into the ZIP (and accepted bare on import).
export function buildEnvelope(
  kind: TransferKind,
  records: CustomerRecord[] | ProductRecord[],
  exportedAt = new Date(),
): string {
  return JSON.stringify(
    {
      app: "byshu",
      kind,
      version: 1,
      exportedAt: exportedAt.toISOString(),
      records,
    },
    null,
    2,
  );
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CUSTOMER_CSV_HEADER =
  "id,name,city,wa,note,custId,createdDate,changeLog";
export const PRODUK_CSV_HEADER =
  "id,code,name,currency,jpy,idr,hargaBeli,kursBeli,weight,note,kursJual,image";

// CSV twin of the JSON records (no photos; produk keeps only the
// image filename). BOM-prefixed so Excel opens it as UTF-8.
export function buildTransferCsv(
  kind: TransferKind,
  records: CustomerRecord[] | ProductRecord[],
): string {
  const rows: string[] = [];
  if (kind === "customer") {
    rows.push(CUSTOMER_CSV_HEADER);
    for (const r of records as CustomerRecord[]) {
      rows.push(
        [r.id, r.name, r.city, r.wa, r.note, r.custId, r.createdDate, JSON.stringify(r.changeLog)]
          .map(csvCell)
          .join(","),
      );
    }
  } else {
    rows.push(PRODUK_CSV_HEADER);
    for (const r of records as ProductRecord[]) {
      rows.push(
        [r.id, r.code, r.name, r.currency, r.jpy, r.idr, r.hargaBeli, r.kursBeli, r.weight, r.note, r.kursJual ?? "", r.image]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return "﻿" + rows.join("\r\n") + "\r\n";
}

// Splits CSV text into rows of cells, honoring quoted commas, quotes
// and newlines (RFC 4180 shape, the same quoting buildTransferCsv
// writes).
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (quoted) {
    throw new TransferError(
      "File CSV rusak: ada tanda kutip yang tidak tertutup. Tidak ada data yang berubah.",
      "csv: unterminated quote",
    );
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || (r[0] ?? "").trim() !== "");
}

// Decodes a data URL into raw bytes plus its file extension, for
// writing a product photo into the ZIP as its own file.
export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const match = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const subtype = match[1].toLowerCase();
  const ext = subtype === "jpeg" ? "jpg" : subtype === "svg+xml" ? "svg" : subtype;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { bytes, ext };
  } catch {
    return null;
  }
}

// Encodes raw image bytes back into the data URL shape the images
// store holds, keyed by the filename's extension.
export function bytesToDataUrl(bytes: Uint8Array, filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const mime = IMAGE_MIME[ext];
  if (!mime) {
    throw new TransferError(
      `Format gambar ${filename} tidak didukung. Tidak ada data yang berubah.`,
      `image: unsupported extension .${ext}`,
    );
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

// Safe ZIP entry name for a product photo: the product code when it is
// filename-friendly, deduplicated against names already taken.
export function imageFilenameFor(code: string, id: number, ext: string, taken: Set<string>): string {
  const base =
    code.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || `produk-${id}`;
  let name = `${base}.${ext}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base}-${n}.${ext}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

// Builds the export ZIP: JSON + CSV at DEFLATE level 9, photos under
// images/. onCompressProgress reports JSZip's percent for the overlay.
export async function buildTransferZip(
  kind: TransferKind,
  records: CustomerRecord[] | ProductRecord[],
  images: Map<string, Uint8Array>,
  options: { date?: Date; onCompressProgress?: (percent: number) => void } = {},
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const entryOptions = {
    compression: "DEFLATE" as const,
    compressionOptions: { level: 9 },
  };
  zip.file(`${kind}.json`, buildEnvelope(kind, records, options.date), entryOptions);
  zip.file(`${kind}.csv`, buildTransferCsv(kind, records), entryOptions);
  for (const [name, bytes] of images) {
    zip.file(`images/${name}`, bytes, entryOptions);
  }
  const blob = await zip.generateAsync(
    {
      type: "blob",
      mimeType: "application/zip",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    },
    (metadata) => options.onCompressProgress?.(metadata.percent),
  );
  return { blob, filename: transferFilename(kind, options.date) };
}

function badRecord(index: number, field: string, why: string): TransferError {
  return new TransferError(
    `Data ke-${index + 1} di file tidak valid (${field}: ${why}). Tidak ada data yang berubah.`,
    `record[${index}].${field}: ${why}`,
  );
}

function reqString(raw: Record<string, unknown>, field: string, index: number, max: number): string {
  const v = raw[field];
  if (typeof v !== "string") throw badRecord(index, field, "harus teks");
  if (v.length > max) throw badRecord(index, field, `lebih dari ${max} karakter`);
  return v;
}

function optString(raw: Record<string, unknown>, field: string, index: number, max: number): string {
  if (raw[field] === undefined || raw[field] === null) return "";
  return reqString(raw, field, index, max);
}

function reqNumber(raw: Record<string, unknown>, field: string, index: number): number {
  const v = raw[field];
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw badRecord(index, field, "harus angka 0 atau lebih");
  }
  return v;
}

function optNumber(raw: Record<string, unknown>, field: string, index: number): number {
  if (raw[field] === undefined || raw[field] === null) return 0;
  return reqNumber(raw, field, index);
}

// Validates one raw customer record from JSON or CSV into the typed
// shape; anything off-shape rejects the whole file diagnosably.
export function validateCustomerRecord(raw: unknown, index: number): CustomerRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw badRecord(index, "record", "bukan objek");
  }
  const r = raw as Record<string, unknown>;
  const name = reqString(r, "name", index, 500).trim();
  if (!name) throw badRecord(index, "name", "nama kosong");
  let changeLog: BuyerChangeLogEntry[] = [];
  if (r.changeLog !== undefined && r.changeLog !== null) {
    if (!Array.isArray(r.changeLog) || r.changeLog.length > 500) {
      throw badRecord(index, "changeLog", "harus daftar maksimal 500 entri");
    }
    changeLog = r.changeLog.map((entry, i) => {
      if (typeof entry !== "object" || entry === null) {
        throw badRecord(index, `changeLog[${i}]`, "bukan objek");
      }
      const e = entry as Record<string, unknown>;
      return {
        field: reqString(e, "field", index, 100),
        at: reqString(e, "at", index, 64),
      };
    });
  }
  return {
    id: optNumber(r, "id", index),
    name,
    city: optString(r, "city", index, 500),
    wa: optString(r, "wa", index, 100),
    note: optString(r, "note", index, 2000),
    custId: optString(r, "custId", index, 100).trim(),
    createdDate: optString(r, "createdDate", index, 32),
    changeLog,
  };
}

// Validates one raw produk record; the image reference must be a bare
// filename (photos travel as ZIP entries, never paths or base64).
export function validateProductRecord(raw: unknown, index: number): ProductRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw badRecord(index, "record", "bukan objek");
  }
  const r = raw as Record<string, unknown>;
  const code = reqString(r, "code", index, 500).trim();
  if (!code) throw badRecord(index, "code", "kode kosong");
  const currency = r.currency === undefined ? "jpy" : r.currency;
  if (currency !== "jpy" && currency !== "idr") {
    throw badRecord(index, "currency", 'harus "jpy" atau "idr"');
  }
  // The old single-file app writes the ref with its images/ prefix;
  // normalize to the bare filename the ZIP reader resolves.
  const image = optString(r, "image", index, 300).trim().replace(/^images\//, "");
  if (image && (image.includes("/") || image.includes("\\") || image.startsWith("data:"))) {
    throw badRecord(index, "image", "harus nama file gambar saja");
  }
  const record: ProductRecord = {
    id: optNumber(r, "id", index),
    code,
    name: optString(r, "name", index, 500),
    currency,
    jpy: optNumber(r, "jpy", index),
    idr: optNumber(r, "idr", index),
    hargaBeli: optNumber(r, "hargaBeli", index),
    kursBeli: optNumber(r, "kursBeli", index),
    weight: optNumber(r, "weight", index),
    note: optString(r, "note", index, 2000),
    image,
  };
  if (r.kursJual !== undefined && r.kursJual !== null) {
    record.kursJual = reqNumber(r, "kursJual", index);
  }
  return record;
}

function validateRecords(
  kind: TransferKind,
  rawRecords: unknown[],
): CustomerRecord[] | ProductRecord[] {
  if (rawRecords.length > MAX_RECORDS) {
    throw new TransferError(
      `File berisi ${rawRecords.length} data, melebihi batas ${MAX_RECORDS}. Tidak ada data yang berubah.`,
      `records: ${rawRecords.length} over limit ${MAX_RECORDS}`,
    );
  }
  return kind === "customer"
    ? rawRecords.map((r, i) => validateCustomerRecord(r, i))
    : rawRecords.map((r, i) => validateProductRecord(r, i));
}

const KIND_LABEL: Record<TransferKind, string> = {
  customer: "customer",
  produk: "produk",
};

// Parses and validates a JSON envelope, checking it belongs to the
// menu the user imported from; a wrong-kind file changes nothing.
export function parseEnvelope(
  text: string,
  menuKind: TransferKind,
): CustomerRecord[] | ProductRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TransferError(
      "Isi file bukan JSON yang valid. Tidak ada data yang berubah.",
      "json: parse failed",
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new TransferError(
      "File JSON ini bukan file export ByShu. Tidak ada data yang berubah.",
      "json: envelope is not an object",
    );
  }
  const env = parsed as Record<string, unknown>;
  if (env.app !== "byshu" || (env.kind !== "customer" && env.kind !== "produk")) {
    throw new TransferError(
      "File JSON ini bukan file export ByShu. Tidak ada data yang berubah.",
      `json: app=${String(env.app)} kind=${String(env.kind)}`,
    );
  }
  if (env.kind !== menuKind) {
    throw new TransferError(
      `File ini berisi data ${KIND_LABEL[env.kind as TransferKind]}, bukan ${KIND_LABEL[menuKind]}. Tidak ada data yang berubah.`,
      `file kind=${String(env.kind)}, menu=${menuKind}`,
    );
  }
  if (env.version !== 1) {
    throw new TransferError(
      "Versi file export ini tidak didukung aplikasi. Tidak ada data yang berubah.",
      `json: version=${String(env.version)}`,
    );
  }
  if (!Array.isArray(env.records)) {
    throw new TransferError(
      "File export rusak: daftar data tidak ditemukan. Tidak ada data yang berubah.",
      "json: records is not a list",
    );
  }
  return validateRecords(menuKind, env.records);
}

function csvNumber(cell: string, index: number, field: string): number {
  if (cell.trim() === "") return 0;
  const n = Number(cell);
  if (!Number.isFinite(n) || n < 0) throw badRecord(index, field, "harus angka 0 atau lebih");
  return n;
}

// Parses a bare CSV export; the header row identifies the kind, so a
// customer CSV dropped on the Produk menu is refused by name.
export function parseTransferCsv(
  text: string,
  menuKind: TransferKind,
): CustomerRecord[] | ProductRecord[] {
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    throw new TransferError(
      "File CSV kosong. Tidak ada data yang berubah.",
      "csv: empty file",
    );
  }
  const header = rows[0].map((h) => h.trim()).join(",");
  // Old single-file exports carry slightly different columns (no
  // changeLog / image, different order); columns map by name either way.
  const fileKind: TransferKind | null =
    header === CUSTOMER_CSV_HEADER || header === "id,custId,name,city,wa,note,createdDate"
      ? "customer"
      : header === PRODUK_CSV_HEADER ||
          header === "id,code,name,currency,jpy,idr,hargaBeli,kursBeli,kursJual,weight,note"
        ? "produk"
        : null;
  if (!fileKind) {
    throw new TransferError(
      "File CSV ini bukan file export ByShu. Tidak ada data yang berubah.",
      `csv: unknown header "${header.slice(0, 80)}"`,
    );
  }
  if (fileKind !== menuKind) {
    throw new TransferError(
      `File ini berisi data ${KIND_LABEL[fileKind]}, bukan ${KIND_LABEL[menuKind]}. Tidak ada data yang berubah.`,
      `file kind=${fileKind}, menu=${menuKind}`,
    );
  }
  const columns = header.split(",");
  const rawRecords = rows.slice(1).map((cells, index) => {
    if (cells.length !== columns.length) {
      throw badRecord(index, "csv", `${cells.length} kolom, seharusnya ${columns.length}`);
    }
    const raw: Record<string, unknown> = {};
    columns.forEach((column, i) => {
      raw[column] = cells[i];
    });
    for (const field of ["id", "jpy", "idr", "hargaBeli", "kursBeli", "weight", "kursJual"]) {
      if (field in raw) raw[field] = csvNumber(String(raw[field]), index, field);
    }
    if (menuKind === "customer" && typeof raw.changeLog === "string") {
      const cell = raw.changeLog.trim();
      if (!cell) {
        raw.changeLog = [];
      } else {
        try {
          raw.changeLog = JSON.parse(cell);
        } catch {
          throw badRecord(index, "changeLog", "bukan JSON yang valid");
        }
      }
    }
    return raw;
  });
  return validateRecords(menuKind, rawRecords);
}

// Reads an import file of any accepted shape (export ZIP, bare JSON,
// bare CSV), auto-picking the JSON inside a ZIP and resolving every
// referenced product photo before returning.
export async function parseTransferFile(
  file: Blob,
  menuKind: TransferKind,
): Promise<ParsedTransferFile> {
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 4));
  const isZip =
    head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (!isZip) {
    const text = new TextDecoder().decode(buffer);
    if (text.trimStart().startsWith("{")) {
      const records = parseEnvelope(text, menuKind);
      const withPhoto =
        menuKind === "produk" &&
        (records as ProductRecord[]).some((r) => r.image);
      if (withPhoto) {
        throw new TransferError(
          "File JSON ini menyebut foto produk, tapi fotonya hanya ada di file ZIP export. Import file ZIP-nya. Tidak ada data yang berubah.",
          "json: product image refs without zip",
        );
      }
      return { kind: menuKind, source: "json", records, images: new Map() };
    }
    return { kind: menuKind, source: "csv", records: parseTransferCsv(text, menuKind), images: new Map() };
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new TransferError(
      "File ZIP rusak dan tidak bisa dibuka. Tidak ada data yang berubah.",
      "zip: load failed",
    );
  }
  const jsonEntries = Object.values(zip.files).filter(
    (entry) => !entry.dir && entry.name.toLowerCase().endsWith(".json") && !entry.name.includes("/"),
  );
  const entry =
    jsonEntries.find((e) => e.name.toLowerCase() === `${menuKind}.json`) ??
    jsonEntries.find((e) => e.name.toLowerCase() === "customer.json" || e.name.toLowerCase() === "produk.json") ??
    jsonEntries[0];
  if (!entry) {
    throw new TransferError(
      "Di dalam ZIP tidak ada file data JSON. Tidak ada data yang berubah.",
      "zip: no json entry",
    );
  }
  const records = parseEnvelope(await entry.async("string"), menuKind);
  const images = new Map<string, string>();
  if (menuKind === "produk") {
    for (const record of records as ProductRecord[]) {
      if (!record.image || images.has(record.image)) continue;
      const imageEntry =
        zip.file(`images/${record.image}`) ?? zip.file(record.image);
      if (!imageEntry) {
        throw new TransferError(
          `Gambar ${record.image} tidak ditemukan di dalam ZIP. Tidak ada data yang berubah.`,
          `zip: missing image ${record.image}`,
        );
      }
      const bytes = await imageEntry.async("uint8array");
      if (bytes.length > MAX_IMAGE_BYTES) {
        throw new TransferError(
          `Gambar ${record.image} terlalu besar. Tidak ada data yang berubah.`,
          `zip: image ${record.image} is ${bytes.length} bytes`,
        );
      }
      images.set(record.image, bytesToDataUrl(bytes, record.image));
    }
  }
  return { kind: menuKind, source: "zip", records, images };
}
