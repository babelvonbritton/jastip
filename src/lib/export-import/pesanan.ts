import JSZip from "jszip";
import { unescapeCsvCell } from "../csv";
import { sha256Hex } from "../orders/images";
import { itemSell, rp } from "../orders/money";
import {
  STATUSES,
  type Buyer,
  type InvoiceRef,
  type Order,
  type OrderStatus,
  type Payment,
  type StatusLogEntry,
} from "../orders/types";
import {
  bytesToDataUrl,
  dataUrlToBytes,
  MAX_IMAGE_BYTES,
  parseCsvRows,
  TransferError,
} from "./format";
import { normalizeWa, type FieldDiff } from "./merge";
import {
  decodeTextEntry,
  loadZipGuarded,
  ZipEntryRejectedError,
  ZipTooLargeError,
} from "../zip-guard";

export interface PesananRecord {
  id: number;
  buyerId: number | null;
  buyerName: string;
  buyerCity: string;
  custId: string;
  wa: string;
  productId: number | null;
  code: string;
  name: string;
  currency: "jpy" | "idr";
  jpy: number;
  idr: number;
  qty: number;
  kursJualCustom: number;
  extraFeeJpy: number;
  extraFeeIdr: number;
  extraFeeCurrency: "jpy" | "idr";
  hargaBeli: number;
  diskonModal: number;
  weight: number;
  shippingRatePerGram: number;
  shippingRateCurrency: "jpy" | "idr";
  kursBeli: number;
  reseller: string;
  status: OrderStatus;
  date: string;
  invNo: number | null;
  batch: string | null;
  note: string;
  image: string;
  unitSell: number;
  sell: number;
  extraFee: number;
  total: number;
  paid: number;
  sisa: number;
  payments: Payment[];
  statusLog: StatusLogEntry[];
}

export interface ParsedPesananFile {
  source: "zip" | "json" | "csv";
  batch: string;
  records: PesananRecord[];
  images: Map<string, string>;
}

export const PESANAN_CSV_HEADER =
  "id,date,customer,city,wa,code,name,qty,currency,jpy,idr,status,invNo,unitSell,sell,extraFee,total,paid,sisa";

const MAX_PESANAN_RECORDS = 20000;
const PAYMENT_TYPES: Payment["type"][] = [
  "DP",
  "LUNAS",
  "PELUNASAN",
  "REFUND",
  "REVERSAL",
];

function bad(index: number, field: string, why: string): TransferError {
  return new TransferError(
    `Data pesanan ke-${index + 1} di file tidak valid (${field}: ${why}). Tidak ada data yang berubah.`,
    `pesanan[${index}].${field}: ${why}`,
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

function signedNum(raw: Record<string, unknown>, field: string, index: number): number {
  const v = raw[field];
  if (v === undefined || v === null || v === "") return 0;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw bad(index, field, "harus angka");
  }
  return v;
}

function nullableNum(
  raw: Record<string, unknown>,
  field: string,
  index: number,
): number | null {
  const v = raw[field];
  if (v === undefined || v === null || v === "") return null;
  return num(raw, field, index) || null;
}

function currencyOf(
  raw: Record<string, unknown>,
  field: string,
  index: number,
): "jpy" | "idr" {
  const v = raw[field] === undefined || raw[field] === null ? "jpy" : raw[field];
  if (v !== "jpy" && v !== "idr") throw bad(index, field, "tidak dikenal");
  return v;
}

function validatePayments(raw: Record<string, unknown>, index: number): Payment[] {
  const list = raw.payments === undefined || raw.payments === null ? [] : raw.payments;
  if (!Array.isArray(list) || list.length > 500) {
    throw bad(index, "payments", "harus daftar pembayaran maksimal 500");
  }
  return list.map((entry, at) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw bad(index, `payments[${at}]`, "bukan objek");
    }
    const p = entry as Record<string, unknown>;
    const type = str(p, "type", index, 20) as Payment["type"];
    const payment: Payment = {
      id: num(p, "id", index) || at + 1,
      amount: signedNum(p, "amount", index),
      type: PAYMENT_TYPES.includes(type) ? type : "DP",
      date: str(p, "date", index, 32),
      note: str(p, "note", index, 500),
    };
    const method = str(p, "method", index, 100);
    if (method) payment.method = method;
    const actualDate = str(p, "actualDate", index, 32);
    if (actualDate) payment.actualDate = actualDate;
    if (p.status === "COMPLETED" || p.status === "REVERSED") {
      payment.status = p.status;
    }
    const atText = str(p, "at", index, 64);
    if (atText) payment.at = atText;
    return payment;
  });
}

function validateStatusLog(raw: Record<string, unknown>, index: number): StatusLogEntry[] {
  const list = raw.statusLog === undefined || raw.statusLog === null ? [] : raw.statusLog;
  if (!Array.isArray(list) || list.length > 500) {
    throw bad(index, "statusLog", "harus daftar maksimal 500 entri");
  }
  const entries: StatusLogEntry[] = [];
  for (const [at, entry] of list.entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw bad(index, `statusLog[${at}]`, "bukan objek");
    }
    const e = entry as Record<string, unknown>;
    const status = str(e, "status", index, 32);
    if (!(STATUSES as string[]).includes(status)) continue;
    entries.push({
      status: status as OrderStatus,
      at: str(e, "at", index, 64),
      note: str(e, "note", index, 500),
    });
  }
  return entries;
}

// Validates one imported pesanan record.
export function validatePesananRecord(raw: unknown, index: number): PesananRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw bad(index, "record", "bukan objek");
  }
  const r = raw as Record<string, unknown>;
  const buyerName = (str(r, "buyerName", index, 500) || str(r, "customer", index, 500)).trim();
  if (!buyerName) throw bad(index, "buyerName", "nama customer kosong");
  const status = str(r, "status", index, 32) || "ORDERED";
  if (!(STATUSES as string[]).includes(status)) throw bad(index, "status", "tidak dikenal");
  const image = str(r, "image", index, 300).trim().replace(/^images\//, "");
  if (image && !/^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp|gif)$/i.test(image)) {
    throw bad(index, "image", "harus nama file gambar saja");
  }
  const batchRaw = r.batch;
  if (batchRaw !== undefined && batchRaw !== null && typeof batchRaw !== "string") {
    throw bad(index, "batch", "harus teks");
  }
  const batch = typeof batchRaw === "string" && batchRaw.trim() ? batchRaw.trim() : null;
  return {
    id: num(r, "id", index),
    buyerId: nullableNum(r, "buyerId", index),
    buyerName,
    buyerCity: str(r, "buyerCity", index, 500) || str(r, "city", index, 500),
    custId: str(r, "custId", index, 100).trim(),
    wa: str(r, "wa", index, 100),
    productId: nullableNum(r, "productId", index),
    code: str(r, "code", index, 500),
    name: str(r, "name", index, 500),
    currency: currencyOf(r, "currency", index),
    jpy: num(r, "jpy", index),
    idr: num(r, "idr", index),
    qty: Math.max(1, Math.round(num(r, "qty", index) || 1)),
    kursJualCustom: num(r, "kursJualCustom", index),
    extraFeeJpy: num(r, "extraFeeJpy", index),
    extraFeeIdr: num(r, "extraFeeIdr", index),
    extraFeeCurrency: currencyOf(r, "extraFeeCurrency", index),
    hargaBeli: num(r, "hargaBeli", index),
    diskonModal: Math.min(100, Math.max(0, signedNum(r, "diskonModal", index))),
    weight: num(r, "weight", index),
    shippingRatePerGram: num(r, "shippingRatePerGram", index),
    shippingRateCurrency: currencyOf(r, "shippingRateCurrency", index),
    kursBeli: num(r, "kursBeli", index),
    reseller: str(r, "reseller", index, 500),
    status: status as OrderStatus,
    date: str(r, "date", index, 32),
    invNo: nullableNum(r, "invNo", index),
    batch,
    note: str(r, "note", index, 2000),
    image,
    unitSell: num(r, "unitSell", index),
    sell: num(r, "sell", index),
    extraFee: num(r, "extraFee", index),
    total: num(r, "total", index),
    paid: signedNum(r, "paid", index),
    sisa: signedNum(r, "sisa", index),
    payments: validatePayments(r, index),
    statusLog: validateStatusLog(r, index),
  };
}

function validatePesananRecords(raw: unknown[]): PesananRecord[] {
  if (raw.length > MAX_PESANAN_RECORDS) {
    throw new TransferError(
      `File berisi ${raw.length} pesanan, melebihi batas ${MAX_PESANAN_RECORDS}. Tidak ada data yang berubah.`,
      `records: ${raw.length} over limit`,
    );
  }
  return raw.map((r, i) => validatePesananRecord(r, i));
}

// Parses the pesanan JSON envelope, rejecting other kinds.
export function parsePesananEnvelope(
  text: string,
): { batch: string; records: PesananRecord[] } {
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
      "File JSON ini bukan file export pesanan. Tidak ada data yang berubah.",
      "json: envelope is not an object",
    );
  }
  const env = parsed as Record<string, unknown>;
  if (env.app !== "byshu" || env.kind !== "pesanan") {
    throw new TransferError(
      "File ini bukan export pesanan. Tidak ada data yang berubah.",
      `json: app=${String(env.app)} kind=${String(env.kind)}`,
    );
  }
  if (env.version !== 1 || !Array.isArray(env.records)) {
    throw new TransferError(
      "Versi atau isi file export pesanan tidak didukung. Tidak ada data yang berubah.",
      `json: version=${String(env.version)}`,
    );
  }
  return {
    batch: typeof env.batch === "string" ? env.batch : "",
    records: validatePesananRecords(env.records),
  };
}

// Parses pesanan CSV; photos, payments, and notes are not carried by CSV.
export function parsePesananCsv(text: string): PesananRecord[] {
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    throw new TransferError("File CSV kosong. Tidak ada data yang berubah.", "csv: empty file");
  }
  const header = rows[0].map((h) => h.trim()).join(",");
  if (header !== PESANAN_CSV_HEADER) {
    throw new TransferError(
      "File CSV ini bukan export pesanan. Tidak ada data yang berubah.",
      `csv: unknown header "${header.slice(0, 80)}"`,
    );
  }
  const columns = header.split(",");
  const numeric = new Set([
    "id", "qty", "jpy", "idr", "invNo", "unitSell", "sell", "extraFee",
    "total", "paid", "sisa",
  ]);
  const raw = rows.slice(1).map((cells, index) => {
    if (cells.length !== columns.length) {
      throw bad(index, "csv", `${cells.length} kolom, seharusnya ${columns.length}`);
    }
    const record: Record<string, unknown> = {};
    columns.forEach((column, i) => {
      const cell = unescapeCsvCell(cells[i]);
      record[column] = numeric.has(column)
        ? cell.trim() === ""
          ? 0
          : Number(cell)
        : cell;
    });
    record.buyerName = record.customer;
    record.buyerCity = record.city;
    record.extraFeeIdr = record.extraFee;
    record.extraFeeCurrency = "idr";
    record.payments = [];
    record.statusLog = [];
    return record;
  });
  return validatePesananRecords(raw);
}

// Reads a pesanan ZIP, bare JSON, or bare CSV with strict allowlist.
// Photo refs may be bare hash names or prefixed code-based names; the
// hash-vs-filename check applies only to hash names, the raster sniff always.
export async function parsePesananFile(file: Blob): Promise<ParsedPesananFile> {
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
      const parsed = parsePesananEnvelope(text);
      if (parsed.records.some((r) => r.image)) {
        throw new TransferError(
          "File JSON ini menyebut foto pesanan, tapi fotonya hanya ada di file ZIP export. Import file ZIP-nya. Tidak ada data yang berubah.",
          "json: pesanan image refs without zip",
        );
      }
      return { source: "json", batch: parsed.batch, records: parsed.records, images: new Map() };
    }
    return { source: "csv", batch: "", records: parsePesananCsv(text), images: new Map() };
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
        if (/^pesanan\.(json|csv)$/.test(name)) return true;
        return /^images\/[^/]+\.(jpg|jpeg|png|webp|gif)$/i.test(name);
      },
    );
  } catch (err) {
    if (err instanceof ZipEntryRejectedError) throw new TransferError(err.message, err.detail);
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
  const entry = zip.file("pesanan.json");
  if (!entry) {
    throw new TransferError(
      "Di dalam ZIP tidak ada pesanan.json. Tidak ada data yang berubah.",
      "zip: no pesanan.json",
    );
  }
  const csvEntry = zip.file("pesanan.csv");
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
  const parsed = parsePesananEnvelope(text);
  const images = new Map<string, string>();
  for (const record of parsed.records) {
    if (!record.image || images.has(record.image)) continue;
    const label = `Foto pesanan ${record.code || record.name || record.id} untuk ${record.buyerName}`;
    const imageEntry = zip.file(`images/${record.image}`);
    if (!imageEntry) {
      throw new TransferError(
        `${label} (${record.image}) tidak ditemukan di dalam ZIP. Tidak ada data yang berubah.`,
        `zip: missing image ${record.image} for pesanan ${record.id}`,
      );
    }
    const bytes = await imageEntry.async("uint8array");
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new TransferError(
        `${label} (${record.image}) terlalu besar. Tidak ada data yang berubah.`,
        `zip: image ${record.image} is ${bytes.length} bytes`,
      );
    }
    const stem = record.image.replace(/\.[^.]+$/, "");
    if (/^[0-9a-f]{64}$/.test(stem) && (await sha256Hex(bytes)) !== stem) {
      throw new TransferError(
        `${label} (${record.image}) rusak: isinya tidak cocok dengan nama berkasnya. Tidak ada data yang berubah.`,
        `zip: image hash mismatch for ${record.image}`,
      );
    }
    try {
      images.set(record.image, bytesToDataUrl(bytes, record.image));
    } catch (err) {
      if (err instanceof TransferError) {
        throw new TransferError(
          `${label} (${record.image}) rusak: isi berkas tidak sesuai format gambarnya. Tidak ada data yang berubah.`,
          err.detail,
        );
      }
      throw err;
    }
  }
  return { source: "zip", batch: parsed.batch, records: parsed.records, images };
}

// Buyer match for an imported record: custId, then WA, then name.
export function matchPesananBuyer(
  buyers: Buyer[],
  record: Pick<PesananRecord, "custId" | "wa" | "buyerName">,
): Buyer | undefined {
  const custId = record.custId.trim().toLowerCase();
  if (custId) {
    const byCust = buyers.find((b) => b.custId.trim().toLowerCase() === custId);
    if (byCust) return byCust;
  }
  const wa = normalizeWa(record.wa);
  if (wa) {
    const byWa = buyers.find((b) => normalizeWa(b.wa) === wa);
    if (byWa) return byWa;
  }
  const name = record.buyerName.trim().toLowerCase();
  return buyers.find((b) => b.name.trim().toLowerCase() === name);
}

// Batch label an unlinked imported order lands with.
export function pesananLandingBatch(record: Pick<PesananRecord, "batch">): string {
  const batch = record.batch?.trim() ?? "";
  return batch && batch !== "🛒" ? batch : "🛒";
}

export interface PesananLanding {
  invNo: number | null;
  batch: string | null;
}

// Invoice link only when that invoice exists locally for the same buyer;
// otherwise the order lands unlinked with its batch label (or the cart).
export function pesananLanding(
  record: PesananRecord,
  buyers: Buyer[],
  invoices: InvoiceRef[],
): PesananLanding {
  if (record.invNo) {
    const invoice = invoices.find((inv) => inv.invNo === record.invNo && !inv.merged);
    if (invoice) {
      const matched = matchPesananBuyer(buyers, record);
      const sameBuyer =
        (matched != null && invoice.buyerId === matched.id) ||
        norm(invoice.buyerName) === norm(record.buyerName);
      if (sameBuyer) return { invNo: record.invNo, batch: null };
    }
  }
  return { invNo: null, batch: pesananLandingBatch(record) };
}

// Content-hash filename per imported photo ref, for merge comparison.
export async function pesananImageHashNames(
  images: Map<string, string>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const [name, dataUrl] of images) {
    const decoded = dataUrlToBytes(dataUrl);
    names.set(name, decoded ? `${await sha256Hex(decoded.bytes)}.${decoded.ext}` : name);
  }
  return names;
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function buyerKeyOfOrder(order: Order, buyers: Buyer[]): string {
  if (order.buyerId != null) return `id:${order.buyerId}`;
  const byName = buyers.find((b) => norm(b.name) === norm(order.buyerName));
  return byName ? `id:${byName.id}` : `name:${norm(order.buyerName)}`;
}

function buyerKeyOfRecord(record: PesananRecord, buyers: Buyer[]): string {
  const matched = matchPesananBuyer(buyers, record);
  return matched ? `id:${matched.id}` : `name:${norm(record.buyerName)}`;
}

function orderTotal(order: Order, kursJual: number): number {
  const { sell, extra } = itemSell(order, kursJual);
  return sell + extra;
}

// Merge identity: buyer + code/name + date + qty + total. Source ids are
// not stable across devices, so they never take part.
export function pesananOrderIdentity(
  order: Order,
  buyers: Buyer[],
  kursJual: number,
): string {
  return [
    buyerKeyOfOrder(order, buyers),
    norm(order.code || order.name || ""),
    order.date || "",
    order.qty > 0 ? order.qty : 1,
    Math.round(orderTotal(order, kursJual)),
  ].join("::");
}

export function pesananRecordIdentity(record: PesananRecord, buyers: Buyer[]): string {
  return [
    buyerKeyOfRecord(record, buyers),
    norm(record.code || record.name),
    record.date,
    record.qty,
    Math.round(record.total),
  ].join("::");
}

// Existing orders that could match an imported record, for photo hashing.
export function pesananCandidateOrderIds(
  orders: Order[],
  buyers: Buyer[],
  kursJual: number,
  records: PesananRecord[],
): number[] {
  const keys = new Set(records.map((r) => pesananRecordIdentity(r, buyers)));
  return orders
    .filter((o) => keys.has(pesananOrderIdentity(o, buyers, kursJual)))
    .map((o) => o.id);
}

export interface PesananImportConflict {
  key: string;
  title: string;
  diffs: FieldDiff[];
  existing: Order;
  incoming: PesananRecord;
}

export interface PesananImportPlan {
  news: PesananRecord[];
  conflicts: PesananImportConflict[];
  identical: number;
  newBuyers: PesananRecord[];
}

function paidOf(payments: Payment[]): number {
  return payments.reduce((a, p) => a + p.amount, 0);
}

function recordPaid(record: PesananRecord): number {
  return record.payments.length > 0 ? paidOf(record.payments) : record.paid;
}

function orderFingerprint(
  order: Order,
  kursJual: number,
  source: ParsedPesananFile["source"],
  imageName: string,
): string {
  const base = [
    norm(order.buyerName),
    norm(order.buyerCity),
    norm(order.code),
    norm(order.name || ""),
    order.currency,
    order.jpy,
    order.idr,
    order.qty > 0 ? order.qty : 1,
    order.status,
    order.date || "",
    Math.round(orderTotal(order, kursJual)),
    paidOf(order.payments ?? []),
  ];
  if (source === "csv") return JSON.stringify(base);
  return JSON.stringify([
    ...base,
    order.note || "",
    order.invNo ?? null,
    order.invNo ? null : order.batch || "🛒",
    (order.payments ?? []).map((p) => [p.amount, p.type, p.date]),
    imageName,
  ]);
}

function recordFingerprint(
  record: PesananRecord,
  source: ParsedPesananFile["source"],
  landing: PesananLanding,
  imageName: string,
): string {
  const base = [
    norm(record.buyerName),
    norm(record.buyerCity),
    norm(record.code),
    norm(record.name),
    record.currency,
    record.jpy,
    record.idr,
    record.qty,
    record.status,
    record.date,
    Math.round(record.total),
    recordPaid(record),
  ];
  if (source === "csv") return JSON.stringify(base);
  return JSON.stringify([
    ...base,
    record.note,
    landing.invNo,
    landing.invNo ? null : landing.batch,
    record.payments.map((p) => [p.amount, p.type, p.date]),
    imageName,
  ]);
}

function pesananDiffs(
  order: Order,
  record: PesananRecord,
  kursJual: number,
  source: ParsedPesananFile["source"],
  imageName: string,
  landing: PesananLanding,
  incomingImageName: string,
): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const push = (field: string, label: string, mine: string, file: string) => {
    if (mine !== file) diffs.push({ field, label, mine, file });
  };
  push("buyerName", "Customer", order.buyerName, record.buyerName);
  push("buyerCity", "Kota", order.buyerCity || "(kosong)", record.buyerCity || "(kosong)");
  push("code", "Kode", order.code || "(kosong)", record.code || "(kosong)");
  push("status", "Status", order.status, record.status);
  push("date", "Tanggal", order.date || "(kosong)", record.date || "(kosong)");
  push("qty", "Qty", String(order.qty), String(record.qty));
  push("total", "Total", rp(orderTotal(order, kursJual)), rp(record.total));
  push("paid", "Dibayar", rp(paidOf(order.payments ?? [])), rp(recordPaid(record)));
  if (source !== "csv") {
    push(
      "batch",
      "Batch",
      order.invNo ? `#INV${order.invNo}` : order.batch || "🛒",
      landing.invNo ? `#INV${landing.invNo}` : landing.batch || "🛒",
    );
    push("note", "Catatan", order.note || "(kosong)", record.note || "(kosong)");
    if (imageName !== incomingImageName) {
      diffs.push({
        field: "image",
        label: "Foto",
        mine: imageName ? "Ada foto" : "Tidak ada foto",
        file: incomingImageName ? "Ada foto" : "Tidak ada foto",
      });
    }
  }
  if (diffs.length === 0) {
    diffs.push({
      field: "payments",
      label: "Pembayaran",
      mine: `${(order.payments ?? []).length} pembayaran`,
      file: `${record.payments.length} pembayaran`,
    });
  }
  return diffs;
}

// Plans merge as a multiset: identical orders may legitimately repeat, so
// each incoming record consumes at most one existing order.
export function planPesananImport(
  orders: Order[],
  buyers: Buyer[],
  invoices: InvoiceRef[],
  kursJual: number,
  records: PesananRecord[],
  source: ParsedPesananFile["source"],
  existingImages?: Map<number, string>,
  incomingImages?: Map<string, string>,
): PesananImportPlan {
  const groups = new Map<string, Order[]>();
  for (const order of orders) {
    if (order.archived) continue;
    const key = pesananOrderIdentity(order, buyers, kursJual);
    const group = groups.get(key) ?? [];
    group.push(order);
    groups.set(key, group);
  }
  const news: PesananRecord[] = [];
  const conflicts: PesananImportConflict[] = [];
  let identical = 0;
  records.forEach((record, index) => {
    const key = pesananRecordIdentity(record, buyers);
    const group = groups.get(key) ?? [];
    if (group.length === 0) {
      news.push(record);
      return;
    }
    const landing = pesananLanding(record, buyers, invoices);
    const incomingImageName = record.image
      ? (incomingImages?.get(record.image) ?? record.image)
      : "";
    const wanted = recordFingerprint(record, source, landing, incomingImageName);
    const exactAt = group.findIndex(
      (order) =>
        orderFingerprint(order, kursJual, source, existingImages?.get(order.id) ?? "") ===
        wanted,
    );
    if (exactAt >= 0) {
      group.splice(exactAt, 1);
      identical++;
      return;
    }
    const existing = group.shift()!;
    conflicts.push({
      key: `${key}::${index}`,
      title: `${record.code || record.name || "Pesanan"} · ${record.buyerName}`,
      diffs: pesananDiffs(
        existing,
        record,
        kursJual,
        source,
        existingImages?.get(existing.id) ?? "",
        landing,
        incomingImageName,
      ),
      existing,
      incoming: record,
    });
  });
  const newBuyers: PesananRecord[] = [];
  const seenBuyers = new Set<string>();
  for (const record of records) {
    if (matchPesananBuyer(buyers, record)) continue;
    const key = record.custId.trim().toLowerCase() || normalizeWa(record.wa) || norm(record.buyerName);
    if (seenBuyers.has(key)) continue;
    seenBuyers.add(key);
    newBuyers.push(record);
  }
  return { news, conflicts, identical, newBuyers };
}
