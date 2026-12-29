import JSZip from "jszip";
import { csvCell } from "../csv";
import { invoiceTotals } from "../invoices/totals";
import { sha256Hex } from "../orders/images";
import { itemSell } from "../orders/money";
import type { InvoiceRef, Order } from "../orders/types";

export interface InvoiceBatchItem {
  id: number;
  code: string;
  name: string;
  qty: number;
  currency: "jpy" | "idr";
  jpy: number;
  idr: number;
  unitSell: number;
  sell: number;
  extraFee: number;
  weight: number;
  shippingRatePerGram: number;
  shippingRateCurrency: "jpy" | "idr";
  total: number;
  status: string;
  date: string;
  note: string;
  payments: Order["payments"];
  image: string;
}

export interface InvoiceBatchRecord {
  id: number;
  invNo: number;
  batch: string;
  month: string;
  date: string;
  buyerId: number | null;
  buyerName: string;
  buyerCity: string;
  kursJual: number;
  status: "Lunas" | "Belum Lunas";
  itemCount: number;
  subtotal: number;
  ongkir: number;
  diskon: number;
  manualPrice: number | null;
  grandTotal: number;
  paid: number;
  sisa: number;
  note: string;
  items: InvoiceBatchItem[];
}

export interface InvoiceBatchTotals {
  invoiceCount: number;
  itemCount: number;
  grandTotal: number;
  paid: number;
  sisa: number;
}

// Batch name as a safe filename slug.
export function invoiceBatchSlug(batch: string): string {
  const slug = batch
    .replace(/🛒/g, " keranjang ")
    .replace(/❌/g, " silang ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "batch";
}

// Download filename for a batch export, dated in local time.
export function invoiceBatchFilename(batch: string, date = new Date()): string {
  const stamp =
    `${date.getFullYear()}` +
    `${String(date.getMonth() + 1).padStart(2, "0")}` +
    `${String(date.getDate()).padStart(2, "0")}`;
  return `invoice-${invoiceBatchSlug(batch)}-${stamp}.zip`;
}

// One invoice with its items and totals, same math as the batch card.
export function buildInvoiceBatchRecord(
  inv: InvoiceRef,
  items: Order[],
  kursJual: number,
  imageOf?: (order: Order) => string,
): InvoiceBatchRecord {
  const t = invoiceTotals(inv, items, kursJual);
  const paid = t.paid + t.ongkirPaid;
  return {
    id: inv.id,
    invNo: inv.invNo,
    batch: inv.batch || "",
    month: inv.month || "",
    date: inv.date || "",
    buyerId: inv.buyerId || null,
    buyerName: inv.buyerName || "",
    buyerCity: inv.buyerCity || "",
    kursJual: inv.kursJual || kursJual,
    status: t.isLunas ? "Lunas" : "Belum Lunas",
    itemCount: items.length,
    subtotal: t.sub,
    ongkir: (inv.ongkir || 0) + (inv.ongkir2 || 0) + (inv.ongkir3 || 0),
    diskon: inv.diskon || 0,
    manualPrice: inv.manualPrice ?? null,
    grandTotal: t.grand,
    paid,
    sisa: t.grand - paid,
    note: inv.note || "",
    items: items.map((o) => {
      const s = itemSell(o, kursJual);
      return {
        id: o.id,
        code: o.code || "",
        name: o.name || "",
        qty: s.qty,
        currency: o.currency || "jpy",
        jpy: o.jpy || 0,
        idr: o.idr || 0,
        unitSell: s.unitSell,
        sell: s.sell,
        extraFee: s.extra,
        weight: o.weight || 0,
        shippingRatePerGram: o.shippingRatePerGram || 0,
        shippingRateCurrency: o.shippingRateCurrency || o.extraFeeCurrency || "jpy",
        total: s.sell + s.extra,
        status: o.status || "",
        date: o.date || "",
        note: o.note || "",
        payments: o.payments ?? [],
        image: imageOf?.(o) ?? "",
      };
    }),
  };
}

// Batch totals summed from the exported records.
export function invoiceBatchTotals(records: InvoiceBatchRecord[]): InvoiceBatchTotals {
  return records.reduce<InvoiceBatchTotals>(
    (t, r) => ({
      invoiceCount: records.length,
      itemCount: t.itemCount + r.itemCount,
      grandTotal: t.grandTotal + r.grandTotal,
      paid: t.paid + r.paid,
      sisa: t.sisa + r.sisa,
    }),
    { invoiceCount: records.length, itemCount: 0, grandTotal: 0, paid: 0, sisa: 0 },
  );
}

export const INVOICE_CSV_HEADER =
  "invNo,batch,date,customer,city,status,itemCount,subtotal,ongkir,diskon,grandTotal,paid,sisa";

// One CSV row per invoice, text cells formula-neutralized.
export function buildInvoiceBatchCsv(records: InvoiceBatchRecord[]): string {
  const rows = [INVOICE_CSV_HEADER];
  for (const r of records) {
    rows.push(
      [
        r.invNo, r.batch, r.date, r.buyerName, r.buyerCity, r.status,
        r.itemCount, r.subtotal, r.ongkir, r.diskon, r.grandTotal, r.paid, r.sisa,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return "﻿" + rows.join("\r\n") + "\r\n";
}

// Decodes one item photo to its content-hash filename and bytes.
async function decodeItemPhoto(
  dataUrl: string,
): Promise<{ filename: string; bytes: Uint8Array } | null> {
  const decoded = dataUrlToBytes(dataUrl);
  if (!decoded) return null;
  return {
    filename: `${await sha256Hex(decoded.bytes)}.${decoded.ext}`,
    bytes: decoded.bytes,
  };
}

// Attaches item photos as hash-named files; identical photos share one file.
export async function attachInvoiceItemPhotos(
  records: InvoiceBatchRecord[],
  loadPhoto: (orderId: number) => Promise<string>,
): Promise<{ images: Map<string, Uint8Array>; failedIds: number[] }> {
  const images = new Map<string, Uint8Array>();
  const failedIds: number[] = [];
  for (const record of records) {
    for (const item of record.items) {
      const dataUrl = await loadPhoto(item.id);
      if (!dataUrl) continue;
      const photo = await decodeItemPhoto(dataUrl);
      if (!photo) {
        failedIds.push(item.id);
        continue;
      }
      item.image = photo.filename;
      if (!images.has(photo.filename)) images.set(photo.filename, photo.bytes);
    }
  }
  return { images, failedIds };
}

// Hash filenames of existing item photos, for merge comparison.
export async function itemPhotoFilenames(
  orderIds: number[],
  loadPhoto: (orderId: number) => Promise<string>,
): Promise<Map<number, string>> {
  const filenames = new Map<number, string>();
  for (const orderId of orderIds) {
    const dataUrl = await loadPhoto(orderId);
    const photo = dataUrl ? await decodeItemPhoto(dataUrl) : null;
    filenames.set(orderId, photo?.filename ?? "");
  }
  return filenames;
}

// ZIP with invoice.json envelope + invoice.csv + item photos for one batch.
export async function buildInvoiceBatchZip(
  batch: string,
  records: InvoiceBatchRecord[],
  images: Map<string, Uint8Array>,
  options: { date?: Date; onCompressProgress?: (percent: number) => void } = {},
): Promise<{ blob: Blob; filename: string; totals: InvoiceBatchTotals }> {
  const totals = invoiceBatchTotals(records);
  const envelope = JSON.stringify(
    {
      app: "byshu",
      kind: "invoice",
      version: 1,
      exportedAt: (options.date ?? new Date()).toISOString(),
      batch,
      totals,
      records,
    },
    null,
    2,
  );
  const entryOptions = {
    compression: "DEFLATE" as const,
    compressionOptions: { level: 9 },
  };
  const zip = new JSZip();
  zip.file("invoice.json", envelope, entryOptions);
  zip.file("invoice.csv", buildInvoiceBatchCsv(records), entryOptions);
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
  return { blob, filename: invoiceBatchFilename(batch, options.date), totals };
}

import {
  bytesToDataUrl,
  dataUrlToBytes,
  MAX_IMAGE_BYTES,
  parseCsvRows,
  TransferError,
} from "./format";
import { unescapeCsvCell as unescapeCell } from "../csv";
import { decodeTextEntry, loadZipGuarded, ZipEntryRejectedError, ZipTooLargeError } from "../zip-guard";
import { STATUSES, type OrderStatus } from "../orders/types";
import type { FieldDiff } from "./merge";

export interface ParsedInvoiceFile {
  source: "zip" | "json" | "csv";
  batch: string;
  records: InvoiceBatchRecord[];
  hasItems: boolean;
  images: Map<string, string>;
}

const MAX_INVOICE_RECORDS = 20000;
const MAX_ITEMS_PER_INVOICE = 2000;

function bad(index: number, field: string, why: string): TransferError {
  return new TransferError(
    `Data invoice ke-${index + 1} di file tidak valid (${field}: ${why}). Tidak ada data yang berubah.`,
    `invoice[${index}].${field}: ${why}`,
  );
}

function str(raw: Record<string, unknown>, field: string, index: number, max: number): string {
  const v = raw[field];
  if (v === undefined || v === null) return "";
  if (typeof v !== "string" || v.length > max) throw bad(index, field, "harus teks");
  return v;
}

function num(raw: Record<string, unknown>, field: string, index: number): number {
  const v = raw[field];
  if (v === undefined || v === null || v === "") return 0;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw bad(index, field, "harus angka 0 atau lebih");
  }
  return v;
}

function validateItem(raw: unknown, index: number, at: number): InvoiceBatchItem {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw bad(index, `items[${at}]`, "bukan objek");
  }
  const r = raw as Record<string, unknown>;
  const currency = r.currency === undefined ? "jpy" : r.currency;
  if (currency !== "jpy" && currency !== "idr") throw bad(index, `items[${at}].currency`, "tidak dikenal");
  const status = str(r, "status", index, 32) || "ORDERED";
  if (!(STATUSES as string[]).includes(status)) throw bad(index, `items[${at}].status`, "tidak dikenal");
  const paymentsRaw = r.payments === undefined || r.payments === null ? [] : r.payments;
  if (!Array.isArray(paymentsRaw) || paymentsRaw.length > 500) {
    throw bad(index, `items[${at}].payments`, "harus daftar pembayaran");
  }
  const payments = paymentsRaw.map((p, pi) => {
    if (typeof p !== "object" || p === null) throw bad(index, `items[${at}].payments[${pi}]`, "bukan objek");
    const pay = p as Record<string, unknown>;
    return {
      id: num(pay, "id", index) || pi + 1,
      amount: num(pay, "amount", index),
      type: (str(pay, "type", index, 20) || "DP") as Order["payments"][number]["type"],
      date: str(pay, "date", index, 32),
      note: str(pay, "note", index, 500),
    };
  });
  const image = str(r, "image", index, 300).trim().replace(/^images\//, "");
  if (image && !/^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp|gif)$/i.test(image)) {
    throw bad(index, `items[${at}].image`, "harus nama file gambar saja");
  }
  return {
    id: num(r, "id", index),
    code: str(r, "code", index, 500),
    name: str(r, "name", index, 500),
    qty: Math.max(1, Math.round(num(r, "qty", index) || 1)),
    currency,
    jpy: num(r, "jpy", index),
    idr: num(r, "idr", index),
    unitSell: num(r, "unitSell", index),
    sell: num(r, "sell", index),
    extraFee: num(r, "extraFee", index),
    weight: num(r, "weight", index),
    shippingRatePerGram: num(r, "shippingRatePerGram", index),
    shippingRateCurrency: (r.shippingRateCurrency === "idr" ? "idr" : "jpy") as "jpy" | "idr",
    total: num(r, "total", index),
    status: status as OrderStatus,
    date: str(r, "date", index, 32),
    note: str(r, "note", index, 2000),
    payments,
    image,
  };
}

// Validates one imported invoice record.
export function validateInvoiceRecord(raw: unknown, index: number): InvoiceBatchRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw bad(index, "record", "bukan objek");
  }
  const r = raw as Record<string, unknown>;
  const invNo = num(r, "invNo", index);
  if (!Number.isInteger(invNo) || invNo <= 0) throw bad(index, "invNo", "harus bilangan positif");
  const batch = str(r, "batch", index, 500).trim();
  if (!batch) throw bad(index, "batch", "batch kosong");
  const itemsRaw = r.items === undefined || r.items === null ? [] : r.items;
  if (!Array.isArray(itemsRaw) || itemsRaw.length > MAX_ITEMS_PER_INVOICE) {
    throw bad(index, "items", `harus daftar maksimal ${MAX_ITEMS_PER_INVOICE}`);
  }
  const status = str(r, "status", index, 32);
  if (status && status !== "Lunas" && status !== "Belum Lunas") throw bad(index, "status", "tidak dikenal");
  return {
    id: num(r, "id", index),
    invNo,
    batch,
    month: str(r, "month", index, 32),
    date: str(r, "date", index, 32),
    buyerId: r.buyerId === null || r.buyerId === undefined ? null : num(r, "buyerId", index) || null,
    buyerName: str(r, "buyerName", index, 500) || str(r, "customer", index, 500),
    buyerCity: str(r, "buyerCity", index, 500) || str(r, "city", index, 500),
    kursJual: num(r, "kursJual", index),
    status: status === "Lunas" ? "Lunas" : "Belum Lunas",
    itemCount: num(r, "itemCount", index) || itemsRaw.length,
    subtotal: num(r, "subtotal", index),
    ongkir: num(r, "ongkir", index),
    diskon: num(r, "diskon", index),
    manualPrice:
      r.manualPrice === null || r.manualPrice === undefined ? null : num(r, "manualPrice", index),
    grandTotal: num(r, "grandTotal", index),
    paid: num(r, "paid", index),
    sisa: typeof r.sisa === "number" && Number.isFinite(r.sisa) ? r.sisa : 0,
    note: str(r, "note", index, 2000),
    items: itemsRaw.map((item, at) => validateItem(item, index, at)),
  };
}

function validateInvoiceRecords(raw: unknown[]): InvoiceBatchRecord[] {
  if (raw.length > MAX_INVOICE_RECORDS) {
    throw new TransferError(
      `File berisi ${raw.length} invoice, melebihi batas ${MAX_INVOICE_RECORDS}. Tidak ada data yang berubah.`,
      `records: ${raw.length} over limit`,
    );
  }
  const records = raw.map((r, i) => validateInvoiceRecord(r, i));
  const seen = new Set<string>();
  for (const record of records) {
    const key = invoiceIdentity(record.invNo, record.batch);
    if (seen.has(key)) {
      throw new TransferError(
        `File berisi invoice ganda #INV${record.invNo} pada batch yang sama. Tidak ada data yang berubah.`,
        `duplicate invoice ${key}`,
      );
    }
    seen.add(key);
  }
  return records;
}

// Merge identity for an invoice: number within its batch.
export function invoiceIdentity(invNo: number, batch: string): string {
  return `${invNo}::${batch.trim().toLowerCase()}`;
}

// Parses the invoice JSON envelope, rejecting other kinds.
export function parseInvoiceEnvelope(text: string): { batch: string; records: InvoiceBatchRecord[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TransferError("Isi file bukan JSON yang valid. Tidak ada data yang berubah.", "json: parse failed");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new TransferError("File JSON ini bukan file export invoice. Tidak ada data yang berubah.", "json: envelope is not an object");
  }
  const env = parsed as Record<string, unknown>;
  if (env.app !== "byshu" || env.kind !== "invoice") {
    throw new TransferError(
      "File ini bukan export invoice batch. Tidak ada data yang berubah.",
      `json: app=${String(env.app)} kind=${String(env.kind)}`,
    );
  }
  if (env.version !== 1 || !Array.isArray(env.records)) {
    throw new TransferError("Versi atau isi file export invoice tidak didukung. Tidak ada data yang berubah.", `json: version=${String(env.version)}`);
  }
  return {
    batch: typeof env.batch === "string" ? env.batch : "",
    records: validateInvoiceRecords(env.records),
  };
}

// Parses invoice CSV; items are not carried by CSV.
export function parseInvoiceCsv(text: string): InvoiceBatchRecord[] {
  const rows = parseCsvRows(text);
  if (rows.length === 0) throw new TransferError("File CSV kosong. Tidak ada data yang berubah.", "csv: empty file");
  const header = rows[0].map((h) => h.trim()).join(",");
  if (header !== INVOICE_CSV_HEADER) {
    throw new TransferError("File CSV ini bukan export invoice batch. Tidak ada data yang berubah.", `csv: unknown header "${header.slice(0, 80)}"`);
  }
  const columns = header.split(",");
  const raw = rows.slice(1).map((cells, index) => {
    if (cells.length !== columns.length) throw bad(index, "csv", `${cells.length} kolom, seharusnya ${columns.length}`);
    const record: Record<string, unknown> = {};
    columns.forEach((column, i) => {
      const cell = unescapeCell(cells[i]);
      record[column] = ["invNo", "itemCount", "subtotal", "ongkir", "diskon", "grandTotal", "paid", "sisa"].includes(column)
        ? cell.trim() === "" ? 0 : Number(cell)
        : cell;
    });
    record.buyerName = record.customer;
    record.buyerCity = record.city;
    record.items = [];
    return record;
  });
  return validateInvoiceRecords(raw);
}

// Reads an invoice batch ZIP, bare JSON, or bare CSV with strict allowlist.
// Item photo refs may be bare hash names or prefixed code-based names; the
// hash-vs-filename check applies only to hash names, the raster sniff always.
export async function parseInvoiceFile(file: Blob): Promise<ParsedInvoiceFile> {
  if (file.size > 128 * 1024 * 1024) {
    throw new TransferError("File terlalu besar untuk diimport. Tidak ada data yang berubah.", `file: ${file.size} bytes`);
  }
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (!isZip) {
    let text: string;
    try {
      text = decodeTextEntry(new Uint8Array(buffer), "file");
    } catch (err) {
      if (err instanceof ZipEntryRejectedError) {
        throw new TransferError("Isi file bukan teks JSON/CSV yang valid. Tidak ada data yang berubah.", err.detail);
      }
      throw err;
    }
    if (text.trimStart().startsWith("{")) {
      const parsed = parseInvoiceEnvelope(text);
      if (parsed.records.some((r) => r.items.some((item) => item.image))) {
        throw new TransferError(
          "File JSON ini menyebut foto item, tapi fotonya hanya ada di file ZIP export. Import file ZIP-nya. Tidak ada data yang berubah.",
          "json: item image refs without zip",
        );
      }
      return {
        source: "json",
        batch: parsed.batch,
        records: parsed.records,
        hasItems: true,
        images: new Map(),
      };
    }
    const records = parseInvoiceCsv(text);
    return {
      source: "csv",
      batch: records[0]?.batch ?? "",
      records,
      hasItems: false,
      images: new Map(),
    };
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
        if (dir) return name === "images/";
        if (/^invoice\.(json|csv)$/.test(name)) return true;
        return /^images\/[^/]+\.(jpg|jpeg|png|webp|gif)$/i.test(name);
      },
    );
  } catch (err) {
    if (err instanceof ZipEntryRejectedError) throw new TransferError(err.message, err.detail);
    if (err instanceof ZipTooLargeError) {
      throw new TransferError("File ZIP terlalu besar untuk diimport. Tidak ada data yang berubah.", err.message);
    }
    throw new TransferError("File ZIP rusak dan tidak bisa dibuka. Tidak ada data yang berubah.", "zip: load failed");
  }
  const entry = zip.file("invoice.json");
  if (!entry) {
    throw new TransferError("Di dalam ZIP tidak ada invoice.json. Tidak ada data yang berubah.", "zip: no invoice.json");
  }
  const csvEntry = zip.file("invoice.csv");
  if (csvEntry) {
    try {
      decodeTextEntry(await csvEntry.async("uint8array"), csvEntry.name);
    } catch (err) {
      if (err instanceof ZipEntryRejectedError) throw new TransferError(err.message, err.detail);
      throw err;
    }
  }
  let text: string;
  try {
    text = decodeTextEntry(await entry.async("uint8array"), entry.name);
  } catch (err) {
    if (err instanceof ZipEntryRejectedError) throw new TransferError(err.message, err.detail);
    throw err;
  }
  const parsed = parseInvoiceEnvelope(text);
  const images = new Map<string, string>();
  for (const record of parsed.records) {
    for (const item of record.items) {
      if (!item.image || images.has(item.image)) continue;
      const label = `Foto item ${item.code || item.name || item.id} pada #INV${record.invNo}`;
      const imageEntry = zip.file(`images/${item.image}`);
      if (!imageEntry) {
        throw new TransferError(
          `${label} (${item.image}) tidak ditemukan di dalam ZIP. Tidak ada data yang berubah.`,
          `zip: missing image ${item.image} for invoice ${record.invNo} item ${item.id}`,
        );
      }
      const bytes = await imageEntry.async("uint8array");
      if (bytes.length > MAX_IMAGE_BYTES) {
        throw new TransferError(
          `${label} (${item.image}) terlalu besar. Tidak ada data yang berubah.`,
          `zip: image ${item.image} is ${bytes.length} bytes`,
        );
      }
      const stem = item.image.replace(/\.[^.]+$/, "");
      if (/^[0-9a-f]{64}$/.test(stem) && (await sha256Hex(bytes)) !== stem) {
        throw new TransferError(
          `${label} (${item.image}) rusak: isinya tidak cocok dengan nama berkasnya. Tidak ada data yang berubah.`,
          `zip: image hash mismatch for ${item.image}`,
        );
      }
      try {
        images.set(item.image, bytesToDataUrl(bytes, item.image));
      } catch (err) {
        if (err instanceof TransferError) {
          throw new TransferError(
            `${label} (${item.image}) rusak: isi berkas tidak sesuai format gambarnya. Tidak ada data yang berubah.`,
            err.detail,
          );
        }
        throw err;
      }
    }
  }
  return {
    source: "zip",
    batch: parsed.batch,
    records: parsed.records,
    hasItems: true,
    images,
  };
}

export interface InvoiceImportConflict {
  key: string;
  title: string;
  diffs: FieldDiff[];
  existing: InvoiceRef;
  incoming: InvoiceBatchRecord;
}

export interface InvoiceImportPlan {
  news: InvoiceBatchRecord[];
  conflicts: InvoiceImportConflict[];
  identical: number;
}

function recordFingerprint(r: InvoiceBatchRecord): string {
  return JSON.stringify([
    r.buyerName, r.buyerCity, r.month, r.date, r.ongkir, r.diskon, r.manualPrice,
    r.note, r.items.map((i) => [i.code, i.name, i.qty, i.currency, i.jpy, i.idr, i.status, i.image, i.payments.map((p) => p.amount)]),
  ]);
}

// Plans merge by invNo+batch against existing invoices.
export function planInvoiceImport(
  existing: InvoiceRef[],
  orders: Order[],
  kursJual: number,
  records: InvoiceBatchRecord[],
  hasItems: boolean,
  existingImages?: Map<number, string>,
): InvoiceImportPlan {
  const byKey = new Map(existing.map((inv) => [invoiceIdentity(inv.invNo, inv.batch || `#INV${inv.invNo}`), inv]));
  const ordersById = new Map(orders.map((o) => [o.id, o]));
  const news: InvoiceBatchRecord[] = [];
  const conflicts: InvoiceImportConflict[] = [];
  let identical = 0;
  for (const record of records) {
    const key = invoiceIdentity(record.invNo, record.batch);
    const found = byKey.get(key);
    if (!found) {
      news.push(record);
      continue;
    }
    const current = buildInvoiceBatchRecord(
      found,
      found.orderIds.map((id) => ordersById.get(id)).filter((o): o is Order => Boolean(o)),
      kursJual,
      (o) => existingImages?.get(o.id) ?? "",
    );
    const comparable = hasItems ? record : { ...record, items: current.items };
    if (recordFingerprint(current) === recordFingerprint(comparable)) {
      identical++;
      continue;
    }
    const diffs: FieldDiff[] = [];
    const fields: [string, string, string, string][] = [
      ["buyerName", "Customer", current.buyerName, record.buyerName],
      ["date", "Tanggal", current.date, record.date],
      ["itemCount", "Item", String(current.itemCount), String(record.itemCount)],
      ["grandTotal", "Grand total", String(current.grandTotal), String(record.grandTotal)],
      ["paid", "Dibayar", String(current.paid), String(record.paid)],
      ["sisa", "Sisa", String(current.sisa), String(record.sisa)],
      ["status", "Status", current.status, record.status],
    ];
    for (const [field, label, mine, file] of fields) {
      if (mine !== file) diffs.push({ field, label, mine, file });
    }
    const minePhotos = current.items.filter((i) => i.image).length;
    const filePhotos = comparable.items.filter((i) => i.image).length;
    if (
      current.items.map((i) => i.image).join() !==
      comparable.items.map((i) => i.image).join()
    ) {
      diffs.push({
        field: "image",
        label: "Foto item",
        mine: `${minePhotos} foto`,
        file: `${filePhotos} foto`,
      });
    }
    if (diffs.length === 0) diffs.push({ field: "items", label: "Item", mine: `${current.itemCount} item`, file: `${record.itemCount} item` });
    conflicts.push({
      key,
      title: `#INV${record.invNo} · ${record.buyerName || record.batch}`,
      diffs,
      existing: found,
      incoming: record,
    });
  }
  return { news, conflicts, identical };
}
