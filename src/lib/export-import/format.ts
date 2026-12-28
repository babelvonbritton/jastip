import JSZip from "jszip";
import { csvCell, unescapeCsvCell } from "../csv";
import {
  decodeTextEntry,
  loadZipGuarded,
  ZipEntryRejectedError,
  ZipTooLargeError,
} from "../zip-guard";
import { sniffRasterImage } from "../orders/images";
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

export interface ParsedTransferFile {
  kind: TransferKind;
  source: "zip" | "json" | "csv";
  records: CustomerRecord[] | ProductRecord[];
  images: Map<string, string>;
}

export class TransferError extends Error {
  readonly detail: string;
  constructor(message: string, detail: string) {
    super(message);
    this.name = "TransferError";
    this.detail = detail;
  }
}

const MAX_RECORDS = 20000;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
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


export const CUSTOMER_CSV_HEADER =
  "id,name,city,wa,note,custId,createdDate,changeLog";
export const PRODUK_CSV_HEADER =
  "id,code,name,currency,jpy,idr,hargaBeli,kursBeli,weight,note,kursJual,image";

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

export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const match = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const subtype = match[1].toLowerCase();
  if (!["jpeg", "png", "webp", "gif"].includes(subtype)) return null;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (sniffRasterImage(bytes) !== subtype) return null;
    return { bytes, ext: subtype === "jpeg" ? "jpg" : subtype };
  } catch {
    return null;
  }
}

export function bytesToDataUrl(bytes: Uint8Array, filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const mime = IMAGE_MIME[ext];
  const kind = ext === "jpg" ? "jpeg" : ext;
  if (!mime || sniffRasterImage(bytes) !== kind) {
    throw new TransferError(
      `Isi berkas gambar ${filename} tidak sesuai formatnya. Tidak ada data yang berubah.`,
      `image: content mismatch for .${ext}`,
    );
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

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
      raw[column] = unescapeCsvCell(cells[i]);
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

export async function parseTransferFile(
  file: Blob,
  menuKind: TransferKind,
): Promise<ParsedTransferFile> {
  if (file.size > 128 * 1024 * 1024) {
    throw new TransferError(
      "File terlalu besar untuk diimport. Tidak ada data yang berubah.",
      `file: ${file.size} bytes`,
    );
  }
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 4));
  const isZip =
    head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (!isZip) {
    let text: string;
    try {
      text = decodeTextEntry(new Uint8Array(buffer), "file");
    } catch (err) {
      if (err instanceof ZipEntryRejectedError) {
        throw new TransferError(
          "Isi file bukan teks JSON/CSV yang valid. Tidak ada data yang berubah.",
          err.detail,
        );
      }
      throw err;
    }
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
    zip = await loadZipGuarded(
      buffer,
      {
        maxCompressedBytes: 128 * 1024 * 1024,
        maxTotalUncompressedBytes: 256 * 1024 * 1024,
        maxEntryBytes: 64 * 1024 * 1024,
        maxEntries: 5000,
      },
      (name, dir) => {
        if (dir) return menuKind === "produk" && name === "images/";
        if (/^(customer|produk)\.(json|csv)$/.test(name)) return true;
        return (
          menuKind === "produk" &&
          /^images\/[^/]+\.(jpg|jpeg|png|webp|gif)$/i.test(name)
        );
      },
    );
  } catch (err) {
    if (err instanceof ZipEntryRejectedError) {
      throw new TransferError(err.message, err.detail);
    }
    if (err instanceof ZipTooLargeError) {
      throw new TransferError(
        "File ZIP terlalu besar untuk diimport. Tidak ada data yang berubah.",
        err.message,
      );
    }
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
  for (const csvEntry of Object.values(zip.files).filter(
    (e) => !e.dir && e.name.toLowerCase().endsWith(".csv"),
  )) {
    try {
      decodeTextEntry(await csvEntry.async("uint8array"), csvEntry.name);
    } catch (err) {
      if (err instanceof ZipEntryRejectedError) {
        throw new TransferError(err.message, err.detail);
      }
      throw err;
    }
  }
  let jsonText: string;
  try {
    jsonText = decodeTextEntry(await entry.async("uint8array"), entry.name);
  } catch (err) {
    if (err instanceof ZipEntryRejectedError) {
      throw new TransferError(err.message, err.detail);
    }
    throw err;
  }
  const records = parseEnvelope(jsonText, menuKind);
  const images = new Map<string, string>();
  if (menuKind === "produk") {
    for (const record of records as ProductRecord[]) {
      if (!record.image || images.has(record.image)) continue;
      const imageEntry = zip.file(`images/${record.image}`);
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
